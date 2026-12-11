import {Quaternion, Vector3} from 'three';

export const movementNames = [
  'Idle', 'Walk', 'Walk in place', 'Run in place', 'Lie down', 'Sleep', 'Get up',
  'Ride idle', 'Ride walk', 'Ride run', 'Swim breaststroke', 'Tread water',
];
export const propNames = ['Pistol','Rifle','MP5','MK4','Sniper'];
export const webPropNames = ['Pistol','MP5','Sniper'];

export function isWebAnimation(name) {
  const family = name.split('-')[0];
  return !propNames.includes(family) || webPropNames.includes(family);
}

function jointFrames(json) {
  const parents = new Map(json.nodes.flatMap((node, index) =>
    (node.children ?? []).map(child => [child, index])));
  const frames = new Map();
  function frame(index) {
    if (!frames.has(index)) {
      const parent = parents.has(index) ? frame(parents.get(index)).world : new Quaternion();
      const node = json.nodes[index];
      const world = parent.clone().multiply(new Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]));
      frames.set(index, {index, node, parent, world});
    }
    return frames.get(index);
  }
  return new Map(json.skins.flatMap(skin => skin.joints.map(index => [json.nodes[index].name, frame(index)])));
}

export function retargetMovement(source, target) {
  const {json, bytes} = target;
  const from = jointFrames(source.json);
  const to = jointFrames(json);
  const hip = 'mixamorig:Hips';
  const ratio = to.get(hip).node.translation[1] / from.get(hip).node.translation[1];
  const chunks = [bytes];
  let length = bytes.length;
  const times = new Map();
  function transfer(index, convert) {
    if (!convert && times.has(index)) return times.get(index);
    const accessor = source.json.accessors[index];
    const view = source.json.bufferViews[accessor.bufferView];
    const size = {SCALAR:1,VEC3:3,VEC4:4}[accessor.type];
    if (!size || accessor.componentType !== 5126 || accessor.sparse) throw Error('Unsupported movement accessor');
    const stride = view.byteStride ?? size * 4;
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const data = Buffer.alloc(accessor.count * size * 4);
    for (let i = 0; i < accessor.count; i++) {
      const row = Array.from({length:size}, (_, k) => source.bytes.readFloatLE(start + i * stride + k * 4));
      (convert ? convert(row) : row).forEach((value, k) => data.writeFloatLE(value, (i * size + k) * 4));
    }
    const bufferView = json.bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length}) - 1;
    chunks.push(data);
    length += data.length;
    const output = {...accessor,bufferView,byteOffset:0};
    if (convert) { delete output.min; delete output.max; }
    const result = json.accessors.push(output) - 1;
    if (!convert) times.set(index,result);
    return result;
  }

  const equipmentClips = source.json.animations.filter(clip =>
    webPropNames.some(prop => clip.name.startsWith(prop+'-')));
  json.animations = [...movementNames,...equipmentClips.map(clip=>clip.name)].map(name => {
    const original = source.json.animations.find(clip => clip.name === name);
    const clip = {name,channels:[],samplers:[]};
    for (const channel of original.channels) {
      const bone = source.json.nodes[channel.target.node].name;
      const a = from.get(bone), b = to.get(bone);
      const path = channel.target.path;
      if (!a || !b || !['rotation','translation'].includes(path)) continue;
      const input = original.samplers[channel.sampler];
      if (input.interpolation === 'CUBICSPLINE') throw Error('Unsupported cubic movement track');
      const parentBasis = b.parent.clone().invert().multiply(a.parent);
      const boneBasis = a.world.clone().invert().multiply(b.world);
      const base = new Vector3().fromArray(b.node.translation ?? [0,0,0]);
      const origin = new Vector3().fromArray(a.node.translation ?? [0,0,0]);
      const convert = path === 'rotation'
        ? row => parentBasis.clone().multiply(new Quaternion().fromArray(row)).multiply(boneBasis).normalize().toArray()
        : row => new Vector3().fromArray(row).sub(origin).applyQuaternion(parentBasis).multiplyScalar(ratio).add(base).toArray();
      const sampler = clip.samplers.push({
        input:transfer(input.input),output:transfer(input.output,convert),interpolation:input.interpolation,
      }) - 1;
      clip.channels.push({sampler,target:{node:b.index,path}});
    }
    return clip;
  });
  return {json, bytes:Buffer.concat(chunks,length)};
}
