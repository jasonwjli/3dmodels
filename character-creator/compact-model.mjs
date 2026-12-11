import {createHash} from 'node:crypto';

export function compactModel(json, bytes, imageOverrides = new Map()) {
  // Keep accessor and node indices stable for the rig and animation tracks.
  const liveViews = new Set();
  const accessors = new Set();
  for (const mesh of json.meshes) {
    // Meshes can be retained without a scene node. Preserve their declarations.
    for (const primitive of mesh.primitives) {
      if (primitive.indices !== undefined) accessors.add(primitive.indices);
      for (const group of [primitive.attributes, ...(primitive.targets ?? [])]) {
        Object.values(group).forEach(index => accessors.add(index));
      }
    }
  }
  for (const skin of json.skins ?? []) accessors.add(skin.inverseBindMatrices);
  for (const clip of json.animations ?? []) {
    for (const sampler of clip.samplers) {
      accessors.add(sampler.input);
      accessors.add(sampler.output);
    }
  }
  const references = [];
  function reference(owner) {
    if (owner?.bufferView === undefined) return;
    liveViews.add(owner.bufferView);
    references.push(owner);
  }
  json.accessors.forEach((accessor, index) => {
    if (!accessors.has(index)) {
      delete accessor.bufferView;
      delete accessor.byteOffset;
      delete accessor.sparse;
      return;
    }
    reference(accessor);
    reference(accessor.sparse?.indices);
    reference(accessor.sparse?.values);
  });

  const materials = new Set(json.meshes.flatMap(mesh => mesh.primitives.map(item => item.material)));
  function textureReferences(value, output) {
    for (const [key, child] of Object.entries(value ?? {})) {
      if (!child || typeof child !== 'object') continue;
      if (key.endsWith('Texture') && Number.isInteger(child.index)) output.push(child);
      else textureReferences(child, output);
    }
  }
  const textureRefs = [];
  json.materials?.forEach((material, index) => {
    if (materials.has(index)) textureReferences(material, textureRefs);
    else json.materials[index] = {name: material.name};
  });
  const textureIndices = [...new Set(textureRefs.map(ref => ref.index))];
  const textureMap = new Map(textureIndices.map((old, index) => [old, index]));
  json.textures = textureIndices.map(index => json.textures[index]);
  textureRefs.forEach(ref => {ref.index = textureMap.get(ref.index);});
  const images = [];
  const imageHashes = new Map();
  const replacementViews = new Map();
  for (const texture of json.textures) {
    const image = json.images[texture.source];
    const view = json.bufferViews[image.bufferView];
    const start = view.byteOffset ?? 0;
    const replacement = imageOverrides.get(texture.source);
    const key = createHash('sha256').update(replacement ?? bytes.subarray(start, start + view.byteLength)).digest('hex');
    if (!imageHashes.has(key)) {
      imageHashes.set(key, images.length);
      const entry = {...image};
      if(replacement){
        entry.mimeType='image/webp';
        entry.bufferView=json.bufferViews.push({buffer:0,byteLength:replacement.length})-1;
        replacementViews.set(entry.bufferView,replacement);
      }
      images.push(entry);
      reference(entry);
    }
    const source = imageHashes.get(key);
    if(replacement){
      texture.extensions={...texture.extensions,EXT_texture_webp:{source}};
      delete texture.source;
    }else texture.source=source;
  }
  json.images = images;
  if(replacementViews.size){
    json.extensionsUsed=[...new Set([...(json.extensionsUsed??[]),'EXT_texture_webp'])];
    json.extensionsRequired=[...new Set([...(json.extensionsRequired??[]),'EXT_texture_webp'])];
  }

  const views = [];
  const chunks = [];
  const viewMap = new Map();
  let length = 0;
  json.bufferViews.forEach((view, index) => {
    if (!liveViews.has(index)) return;
    const start = view.byteOffset ?? 0;
    viewMap.set(index, views.length);
    views.push({...view, byteOffset: length});
    const padding = (4 - view.byteLength % 4) % 4;
    chunks.push(replacementViews.get(index)??bytes.subarray(start, start + view.byteLength), Buffer.alloc(padding));
    length += view.byteLength + padding;
  });
  references.forEach(ref => {ref.bufferView = viewMap.get(ref.bufferView);});
  json.bufferViews = views;
  json.buffers[0].byteLength = length;
  return Buffer.concat(chunks, length);
}
