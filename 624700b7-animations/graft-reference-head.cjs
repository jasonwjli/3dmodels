const fs = require('node:fs');
const path = require('node:path');
const [source, prepared, output] = process.argv.slice(2);
if (!output || path.resolve(source) === path.resolve(output)) throw Error('Use a separate output GLB');
function read(file) {
  const data = fs.readFileSync(file);
  const size = data.readUInt32LE(12);
  return [JSON.parse(data.subarray(20, 20 + size)), data.subarray(28 + size)];
}
const [base, original] = read(source);
const [donor, headData] = read(prepared);
const offsets = Object.fromEntries(['bufferViews','accessors','materials','textures','images','samplers']
  .map(key => [key, (base[key] ??= []).length]));
const chunks = [original, headData];
let length = original.length + headData.length;
for (const view of donor.bufferViews) {
  base.bufferViews.push({ ...view, byteOffset: original.length + (view.byteOffset ?? 0) });
}
for (const accessor of donor.accessors) {
  const entry = structuredClone(accessor);
  if (entry.bufferView != null) entry.bufferView += offsets.bufferViews;
  if (entry.sparse) {
    entry.sparse.indices.bufferView += offsets.bufferViews;
    entry.sparse.values.bufferView += offsets.bufferViews;
  }
  base.accessors.push(entry);
}
for (const image of donor.images ?? []) base.images.push({ ...image, bufferView: image.bufferView + offsets.bufferViews });
base.samplers.push(...(donor.samplers ?? []));
for (const texture of donor.textures ?? []) {
  const result = { ...texture, source: texture.source + offsets.images };
  if (texture.sampler != null) result.sampler += offsets.samplers;
  base.textures.push(result);
}
function materialIndices(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(materialIndices);
  return Object.fromEntries(Object.entries(value).map(([key, entry]) =>
    [key, key === 'index' ? entry + offsets.textures : materialIndices(entry)]));
}
base.materials.push(...donor.materials.map(materialIndices));
base.extensionsUsed = [...new Set([...(base.extensionsUsed ?? []), ...(donor.extensionsUsed ?? [])])];

function attribute(data, count, type, componentType) {
  const view = base.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length, target: 34962 }) - 1;
  chunks.push(data);
  length += data.length;
  return base.accessors.push({ bufferView: view, count, type, componentType }) - 1;
}

const replaced = new Set();
for (const part of donor.nodes.filter(node => node.mesh != null)) {
  const target = base.nodes.find(node => node.name === part.name);
  if (!target || target.skin == null) throw Error('Missing original head binding for ' + part.name);
  if (['matrix','translation','rotation','scale'].some(key => part[key] != null)) {
    throw Error('Reference part must use baked object coordinates: ' + part.name);
  }
  const skin = base.skins[target.skin].joints.map(index => base.nodes[index].name);
  const neck = skin.indexOf('mixamorig:Neck'), head = skin.indexOf('mixamorig:Head');
  if (neck < 0 || head < 0) throw Error('Missing neck or head joint');
  const old = base.meshes[target.mesh];
  const mesh = structuredClone(donor.meshes[part.mesh]);
  if ((old.weights?.length ?? 0) !== (mesh.weights?.length ?? 0)) throw Error('Morph count changed for ' + part.name);
  mesh.name = old.name;
  if (old.weights) mesh.weights = old.weights;
  for (const primitive of mesh.primitives) {
    const p = donor.accessors[primitive.attributes.POSITION];
    const v = donor.bufferViews[p.bufferView];
    const start = (v.byteOffset ?? 0) + (p.byteOffset ?? 0);
    const indices = Buffer.alloc(p.count * 8);
    const weights = Buffer.alloc(p.count * 16);
    for (let i = 0; i < p.count; i++) {
      const y = headData.readFloatLE(start + i * (v.byteStride ?? 12) + 4);
      const t = Math.max(0, Math.min(1, (y - 1.489) / .057));
      const headShare = part.name === 'Head' ? t * t * (3 - 2 * t) : 1;
      indices.writeUInt16LE(head, i * 8);
      indices.writeUInt16LE(neck, i * 8 + 2);
      weights.writeFloatLE(headShare, i * 16);
      weights.writeFloatLE(1 - headShare, i * 16 + 4);
    }
    primitive.attributes = Object.fromEntries(Object.entries(primitive.attributes)
      .map(([key, value]) => [key, value + offsets.accessors]));
    primitive.attributes.JOINTS_0 = attribute(indices, p.count, 'VEC4', 5123);
    primitive.attributes.WEIGHTS_0 = attribute(weights, p.count, 'VEC4', 5126);
    if (primitive.indices != null) primitive.indices += offsets.accessors;
    primitive.material += offsets.materials;
    if (primitive.targets) primitive.targets = primitive.targets.map(target =>
      Object.fromEntries(Object.entries(target).map(([key, value]) => [key, value + offsets.accessors])));
  }
  base.meshes[target.mesh] = mesh;
  replaced.add(part.name);
}
if (replaced.size !== 7) throw Error('Expected seven donor parts, received ' + replaced.size);
base.buffers[0].byteLength = length;
const json = Buffer.from(JSON.stringify(base));
const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
json.copy(padded);
const header = Buffer.alloc(20);
header.write('glTF');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + padded.length + length, 8);
header.writeUInt32LE(padded.length, 12);
header.write('JSON', 16);
const bin = Buffer.alloc(8);
bin.writeUInt32LE(length);
bin.write('BIN', 4);
fs.writeFileSync(output, Buffer.concat([header, padded, bin, ...chunks]));
console.log('Replaced ' + [...replaced].join(', '));
