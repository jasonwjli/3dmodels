const fs = require('node:fs');
const path = require('node:path');
const equipmentTextures = require('./equipment-textures.cjs');
const { Quaternion } = require('../character-creator/node_modules/three');

const [source, output, directory] = process.argv.slice(2);
if (!directory || path.resolve(source) === path.resolve(output)) {
  throw Error('Usage: node build-equipment-props.cjs source.glb candidate.glb props-directory');
}

const designs = require('./equipment-shells.cjs');

function meshData(design) {
  const batches = new Map();
  design.sculpt(surface => {
    if (!batches.has(surface)) batches.set(surface, []);
    return batches.get(surface);
  });
  if (design.silhouette) {
    const {rear, front} = design.silhouette;
    const frontBlendStart = .205;
    // Rings may be shared by faces with different materials.
    for (const point of new Set([...batches.values()].flat())) {
      const y = point[1];
      if (y < 0) point[1] = y * rear;
      else if (y > frontBlendStart) point[1] = frontBlendStart + (y - frontBlendStart) * front;
    }
  }
  return batches;
}
function builder(g, original = Buffer.alloc(0)) {
  const chunks = [original];
  const finishes = new Map();
  let length = original.length;
  function bufferView(data, target) {
    const view = { buffer: 0, byteOffset: length, byteLength: data.length };
    if (target) view.target = target;
    const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4);
    data.copy(padded);
    chunks.push(padded);
    length += padded.length;
    return g.bufferViews.push(view) - 1;
  }
  function accessor(rows, position, target = 34962) {
    const width = rows[0].length;
    const data = Buffer.alloc(rows.length * width * 4);
    rows.forEach((row, i) => row.forEach((v, axis) => data.writeFloatLE(v, (i * width + axis) * 4)));
    const entry = { bufferView: bufferView(data, target), componentType: 5126, count: rows.length, type: 'VEC' + width };
    if (position) {
      entry.min = [0, 1, 2].map(i => Math.min(...rows.map(row => row[i])));
      entry.max = [0, 1, 2].map(i => Math.max(...rows.map(row => row[i])));
    }
    return g.accessors.push(entry) - 1;
  }
  function finish(surface) {
    if (!finishes.has(surface)) {
      const maps = {};
      for (const [name, data] of Object.entries(equipmentTextures(surface))) {
        const source = (g.images ??= []).push({
          name: surface + ' ' + name,
          mimeType: 'image/png', bufferView: bufferView(data),
        }) - 1;
        maps[name] = { index: (g.textures ??= []).push({ source }) - 1 };
      }
      finishes.set(surface, maps);
    }
    return finishes.get(surface);
  }
  return {
    polishPreviewHeads() {
      const head = g.nodes.findIndex(node => node.name === 'mixamorig:Head');
      for (const clip of g.animations ?? []) {
        if (!/^(Pistol|Rifle|MP5|MK4|Sniper)-(Standing|Kneeling|Prone)-(Hold|Fire)$/.test(clip.name)) continue;
        const channel = clip.channels.find(item => item.target.node === head && item.target.path === 'rotation');
        if (!channel) continue;
        const track = clip.samplers[channel.sampler];
        const keys = g.accessors[track.output];
        if (keys.type !== 'VEC4' || keys.componentType !== 5126 || keys.sparse ||
            (track.interpolation && track.interpolation !== 'LINEAR')) continue;
        const view = g.bufferViews[keys.bufferView];
        if (clip.extras?.headMotionPolished) {
          delete view.target;
          continue;
        }
        const start = (view.byteOffset ?? 0) + (keys.byteOffset ?? 0);
        const rows = Array.from({length:keys.count}, (_, index) =>
          new Quaternion().fromArray(Array.from({length:4}, (_, axis) =>
            original.readFloatLE(start + index * (view.byteStride ?? 16) + axis * 4))));
        const eased = rows.map((rotation, index) => {
          if (index === 0 || index === rows.length - 1) return rotation.toArray();
          const midpoint = rows[index - 1].clone().slerp(rows[index + 1], .5);
          return rotation.clone().slerp(midpoint, .28).normalize().toArray();
        });
        channel.sampler = clip.samplers.push({...track, output:accessor(eased, false, null)}) - 1;
        clip.extras = {...clip.extras, headMotionPolished:true};
      }
    },
    mesh(name, design) {
      const tones = { shell: design.color, grip: [.048, .051, .054], trim: [.12, .132, .145],
        tip: [.31, .098, .028], glass: [.041, .125, .114] };
      const primitives = [];
      for (const [surface, positions] of meshData(design)) {
        const normals = [];
        const uv = [];
        const shared = new Map();
        for (let i = 0; i < positions.length; i += 3) {
          const [a, b, c] = positions.slice(i, i + 3);
          const [x, y, z] = b.map((v, axis) => v - a[axis]);
          const [u, v, w] = c.map((n, axis) => n - a[axis]);
          const vector = [y * w - z * v, z * u - x * w, x * v - y * u];
          const normal = vector.map(value => value / Math.hypot(...vector));
          normals.push(normal, normal, normal);
          for (const point of [a, b, c]) {
            const key = point.join(',');
            if (!shared.has(key)) shared.set(key, []);
            const incident = shared.get(key);
            if (!incident.some(n => n.reduce((dot, v, axis) => dot + v * normal[axis], 0) > .999999)) {
              incident.push(normal);
            }
          }
          const axis = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
          const plane = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [1, 0];
          uv.push(...[a, b, c].map(point => plane.map(dim => point[dim] * 16)));
        }
        const maps = finish(surface);
        const softened = normals.map((normal, index) => {
          const sum = [0, 0, 0];
          for (const adjacent of shared.get(positions[index].join(','))) {
            const dot = adjacent.reduce((value, component, axis) => value + component * normal[axis], 0);
            if (dot > .94) adjacent.forEach((component, axis) => {sum[axis] += component;});
          }
          return sum.map(value => value / Math.hypot(...sum));
        });
        const material = g.materials.push({ name: name + ' ' + surface, pbrMetallicRoughness: {
          baseColorFactor: [...tones[surface], 1], baseColorTexture: maps.color,
          metallicRoughnessTexture: maps.finish, metallicFactor: {shell:.46, trim:.78}[surface] ?? 0,
          roughnessFactor: {shell:.61, trim:.49, grip:.9, glass:.19, tip:.72}[surface],
        }, normalTexture: { ...maps.normal, scale: {shell:.24, trim:.15, grip:.42}[surface] ?? .06 } }) - 1;
        primitives.push({ attributes: {
          POSITION: accessor(positions, true), NORMAL: accessor(softened), TEXCOORD_0: accessor(uv),
        }, material });
      }
      return { name: name + ' game prop', primitives };
    },
    write(file) {
      g.buffers[0].byteLength = length;
      const json = Buffer.from(JSON.stringify(g));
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
      fs.writeFileSync(file, Buffer.concat([header, padded, bin, ...chunks]));
    },
  };
}

const file = fs.readFileSync(source);
const size = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + size));
const embedded = builder(gltf, file.subarray(28 + size));
if (!gltf.nodes.some(node => node.name === 'Sniper Prop')) {
  const rifle = gltf.nodes.findIndex(node => node.name === 'Rifle Prop');
  const pistol = gltf.nodes.findIndex(node => node.name === 'Pistol Prop');
  const mount = gltf.nodes.find(node => node.children?.includes(rifle));
  if (rifle < 0 || pistol < 0 || !mount) throw Error('Missing existing prop rig');
  const sniper = gltf.nodes.push({
    ...gltf.nodes[rifle], name: 'Sniper Prop', mesh: gltf.meshes.length,
  }) - 1;
  mount.children.push(sniper);
  const isScale = (channel, node) => channel.target.node === node && channel.target.path === 'scale';
  const variant = clip => {
    const result = structuredClone(clip);
    result.name = clip.name.replace(/^Rifle-/, 'Sniper-');
    for (const channel of result.channels) {
      if (isScale(channel, rifle)) channel.target.node = sniper;
    }
    const hidden = result.channels.find(channel => isScale(channel, pistol));
    result.channels.push({ ...hidden, target: { ...hidden.target, node: rifle } });
    return result;
  };
  const clips = gltf.animations.filter(clip => clip.name.startsWith('Rifle-')).map(variant);
  if (clips.length !== 6) throw Error('Expected six game pose clips for the rifle');
  for (const clip of gltf.animations) {
    const hidden = clip.channels.find(channel => isScale(channel, pistol))?.sampler;
    const rifleHidden = clip.channels.find(channel => isScale(channel, rifle))?.sampler;
    const sampler = clip.name.startsWith('Pistol-') ? rifleHidden : hidden;
    if (sampler === undefined) throw Error('Missing hidden prop track for ' + clip.name);
    clip.channels.push({ sampler, target: { node: sniper, path: 'scale' } });
  }
  gltf.animations.push(...clips);
}
fs.mkdirSync(directory, { recursive: true });
for (const [name, design] of Object.entries(designs)) {
  const node = gltf.nodes.find(entry => entry.name === name + ' Prop');
  if (!node) throw Error('Missing equipment mount for ' + name);
  gltf.meshes[node.mesh] = embedded.mesh(name, design);
  const asset = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: name + ' Prop', mesh: 0 }], meshes: [], materials: [],
    accessors: [], bufferViews: [], buffers: [{}],
  };
  const standalone = builder(asset);
  asset.meshes.push(standalone.mesh(name, design));
  standalone.write(path.join(directory, name.toLowerCase() + '.glb'));
}
embedded.polishPreviewHeads();
embedded.write(output);
