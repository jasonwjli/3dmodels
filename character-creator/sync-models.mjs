import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {compactModel} from './compact-model.mjs';
import {isWebAnimation,propNames,retargetMovement,webPropNames} from './retarget-movement.mjs';
import {generatedModels,generatedPublic} from './asset-paths.mjs';
import path from 'node:path';
import {encodeWebTextures} from './web-textures.mjs';

const at = path => new URL(path, import.meta.url);

async function readGlb(path) {
  const file = await fs.readFile(at(path));
  const size = file.readUInt32LE(12);
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  const json = JSON.parse(file.subarray(20, 20 + size));
  assert.equal(json.buffers.length, 1);
  return {json, bytes: file.subarray(28 + size)};
}

async function fieldAgent({json, bytes}) {
  const donor = await readGlb('../HumanModels/624700b7/624700b7.glb');
  const body = json.nodes.find(node => node.name === 'Continuous body');
  const replacement = donor.json.nodes.find(node => node.name === 'Torso');
  const mesh = json.meshes[body.mesh];
  const donorMesh = donor.json.meshes[replacement.mesh];
  assert.equal(mesh.primitives.length, 1);
  assert.equal(donorMesh.primitives.length, 1);
  const original = mesh.primitives[0];
  const source = donorMesh.primitives[0];
  const chunks = [bytes];
  let offset = bytes.length;

  function copyView(index, edit) {
    const view = donor.json.bufferViews[index];
    assert.equal(view.buffer, 0);
    const start = view.byteOffset ?? 0;
    const content = Buffer.from(donor.bytes.subarray(start, start + view.byteLength));
    if (edit) edit(content, view);
    const pad = Buffer.alloc((4 - offset % 4) % 4);
    chunks.push(pad, content);
    offset += pad.length;
    const bufferView = json.bufferViews.push({...view, byteOffset: offset}) - 1;
    offset += content.length;
    return bufferView;
  }

  function copyAccessor(index, edit) {
    const accessor = {...donor.json.accessors[index]};
    if (accessor.bufferView !== undefined) {
      accessor.bufferView = copyView(accessor.bufferView, edit &&
        ((content, view) => edit(content, accessor, view)));
    }
    if (accessor.sparse) {
      const {indices, values} = accessor.sparse;
      accessor.sparse = {
        ...accessor.sparse,
        indices: {...indices, bufferView: copyView(indices.bufferView)},
        values: {...values, bufferView: copyView(values.bufferView)},
      };
    }
    return json.accessors.push(accessor) - 1;
  }

  const targetJoints = json.skins[body.skin].joints.map(i => json.nodes[i].name);
  const sourceJoints = donor.json.skins[replacement.skin].joints.map(i => donor.json.nodes[i].name);
  const jointMap = sourceJoints.map(name => targetJoints.indexOf(name));
  assert(jointMap.every(index => index !== -1 && index < 256));
  const attributes = {};
  for (const [name, index] of Object.entries(source.attributes)) {
    attributes[name] = copyAccessor(index, name === 'JOINTS_0' ? (content, accessor, view) => {
      assert.equal(accessor.type, 'VEC4');
      assert([5121, 5123].includes(accessor.componentType));
      const wide = accessor.componentType === 5123;
      const size = wide ? 2 : 1;
      for (let row = 0; row < accessor.count; row++) {
        for (let column = 0; column < 4; column++) {
          const position = (accessor.byteOffset ?? 0) + row * (view.byteStride ?? 4 * size) + column * size;
          const mapped = jointMap[wide ? content.readUInt16LE(position) : content[position]];
          assert(Number.isInteger(mapped));
          if (wide) content.writeUInt16LE(mapped, position);
          else content[position] = mapped;
        }
      }
    } : undefined);
  }
  // Keep the full rig's morph ordering so its existing swim animation still binds.
  const targets = mesh.extras.targetNames.map(name => {
    const index = donorMesh.extras.targetNames.indexOf(name);
    assert(index >= 0, 'Updated body must include ' + name);
    return Object.fromEntries(Object.entries(source.targets[index]).map(([key, value]) => [key, copyAccessor(value)]));
  });
  mesh.primitives[0] = {...original, attributes, indices: copyAccessor(source.indices), targets};
  // Keep animated prop mounts. Their cosmetic meshes are loaded on demand.
  for(const node of json.nodes)if(propNames.some(name=>node.name===name+' Prop'))delete node.mesh;
  const usedMeshes=[...new Set(json.nodes.map(node=>node.mesh).filter(Number.isInteger))];
  const meshIndices=new Map(usedMeshes.map((index,next)=>[index,next]));
  json.meshes=usedMeshes.map(index=>json.meshes[index]);
  for(const node of json.nodes)if(node.mesh!==undefined)node.mesh=meshIndices.get(node.mesh);
  json.animations=json.animations.filter(clip=>isWebAnimation(clip.name));
  return {json, bytes: Buffer.concat(chunks, offset)};
}

async function writeModel(name, {json, bytes, imageOverrides}) {
  const binary = compactModel(json, bytes, imageOverrides);
  const encoded = Buffer.from(JSON.stringify(json));
  const metadata = Buffer.alloc(Math.ceil(encoded.length / 4) * 4, 0x20);
  encoded.copy(metadata);
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + metadata.length + binary.length, 8);
  header.writeUInt32LE(metadata.length, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binary.length);
  binHeader.write('BIN\0', 4);
  const asset = Buffer.concat([header, metadata, binHeader, binary]);
  await fs.writeFile(new URL(name,generatedModels), asset);
  return modelVersion(name, asset);
}

function modelVersion(name, bytes) {
  return [name, createHash('sha256').update(bytes).digest('hex').slice(0, 16)];
}

async function preparePublicFiles(){
  const root=await fs.realpath(at('./'));
  const generated=at('./.generated/');
  await fs.mkdir(generated,{recursive:true});
  const parent=await fs.realpath(generated);
  if(path.relative(root,parent)!=='.generated')throw Error('Generated asset directory is outside Character Creator');
  try{
    const destination=await fs.realpath(generatedPublic);
    if(path.relative(parent,destination)!=='public')throw Error('Generated public directory is outside its staging folder');
  }catch(error){
    if(error.code!=='ENOENT')throw error;
  }
  await fs.rm(generatedPublic,{recursive:true,force:true});
  await fs.cp(at('./public/'),generatedPublic,{recursive:true});
  await fs.mkdir(generatedModels);
}

await preparePublicFiles();
const source = await readGlb('../624700b7-animations/624700b7-female-animations.glb');
const pack=await fs.readFile(at('../assets/equipment/field-pack.glb'));
await fs.writeFile(new URL('field-pack.glb',generatedModels),pack);
const assets = await Promise.all([
  ...webPropNames.map(async prop => [prop.toLowerCase()+'.glb',await readGlb('../624700b7-animations/Equipment/'+prop.toLowerCase()+'.glb')]),
  fieldAgent({json:structuredClone(source.json),bytes:source.bytes})
    .then(asset => ['624700b7-female-animations.glb',asset]),
  ...['60171efe', '894b7e6b', '97861c5c'].map(async id => {
    const name = id + '.glb';
    const asset = await readGlb(`../HumanModels/${id}/${name}`);
    return [name,retargetMovement(source,asset)];
  }),
]);
await encodeWebTextures(assets);
const versions = await Promise.all(assets.map(([name,asset]) => writeModel(name,asset)));
versions.push(modelVersion('field-pack.glb',pack));
await fs.writeFile(at('./src/model-versions.generated.json'), JSON.stringify(Object.fromEntries(versions)));
const wardrobeIndex=await fs.readFile(at('./public/wardrobe/index.json'),'utf8').catch(error=>{
  if(error.code==='ENOENT')return '{}';
  throw error;
});
await fs.writeFile(at('./src/wardrobe-previews.generated.json'),wardrobeIndex);
