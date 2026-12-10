const fs = require('node:fs');
const path = require('node:path');
const { Quaternion, Vector3 } = require('../character-creator/node_modules/three');

const [source, destination] = process.argv.slice(2);
if (!destination || path.resolve(source) === path.resolve(destination)) {
  throw Error('Supply separate source and destination GLBs');
}
const file = fs.readFileSync(source);
const jsonSize = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + jsonSize));
const binary = file.subarray(28 + jsonSize);
const chunks = [binary];
let size = binary.length;

const names = ['Walk', 'Walk in place', 'Run in place'];
const idle = gltf.animations.find(clip => clip.name === 'Idle');
const shoulderNodes = ['LeftShoulder', 'RightShoulder'].map(name =>
  gltf.nodes.findIndex(node => node.name === 'mixamorig:' + name));
const shoulderTrack = (clip, node) => clip.channels.find(channel =>
  channel.target.node === node && channel.target.path === 'translation');
function readRows(index, type = 'VEC3') {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  if (accessor.componentType !== 5126 || accessor.type !== type || accessor.sparse) {
    throw Error('Expected a dense ' + type + ' track');
  }
  const columns = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return Array.from({ length: accessor.count }, (_, row) =>
    Array.from({ length: columns }, (_, axis) =>
      binary.readFloatLE(start + row * (view.byteStride ?? columns * 4) + axis * 4)));
}
function output(rows, type = 'VEC3') {
  const stride = rows[0].length * 4;
  const data = Buffer.alloc(rows.length * stride);
  rows.forEach((row, i) => row.forEach((value, axis) => data.writeFloatLE(value, i * stride + axis * 4)));
  const bufferView = gltf.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: data.length }) - 1;
  chunks.push(data);
  size += data.length;
  return gltf.accessors.push({ bufferView, componentType: 5126, count: rows.length, type }) - 1;
}
function replace(clip, channel, fixed) {
  const original = clip.samplers[channel.sampler];
  if (clip.channels.filter(other => other.sampler === channel.sampler).length === 1) original.output = fixed;
  else channel.sampler = clip.samplers.push({ ...original, output: fixed }) - 1;
}
const parents = new Map(gltf.nodes.flatMap((node, i) => (node.children ?? []).map(child => [child, i])));
function preserveArmClearance(clip, angles) {
  const rotations = new Map(clip.channels.filter(c => c.target.path === 'rotation').map(c => {
    const sampler = clip.samplers[c.sampler];
    if (sampler.interpolation === 'CUBICSPLINE') throw Error('Unexpected cubic rotation track');
    return [c.target.node, { c, times: readRows(sampler.input, 'SCALAR').flat(),
      rows: readRows(sampler.output, 'VEC4') }];
  }));
  function orientation(node, time) {
    const ref = rotations.get(node);
    if (!ref) return new Quaternion().fromArray(gltf.nodes[node].rotation ?? [0, 0, 0, 1]);
    const upper = ref.times.findIndex(t => t > time);
    if (upper === 0) return new Quaternion().fromArray(ref.rows[0]);
    if (upper < 0) return new Quaternion().fromArray(ref.rows.at(-1));
    const low = upper - 1;
    const fraction = (time - ref.times[low]) / (ref.times[upper] - ref.times[low]);
    return new Quaternion().fromArray(ref.rows[low]).slerp(new Quaternion().fromArray(ref.rows[upper]), fraction);
  }
  function worldRotation(node, time) {
    const local = orientation(node, time);
    return parents.has(node) ? worldRotation(parents.get(node), time).multiply(local) : local;
  }
  const spine = gltf.nodes.findIndex(node => node.name === 'mixamorig:Spine2');
  for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
    const node = gltf.nodes.findIndex(n => n.name === 'mixamorig:' + side + 'Arm');
    const ref = rotations.get(node);
    const rows = ref.rows.map((row, i) => {
      const t = ref.times[i];
      const parent = worldRotation(parents.get(node), t);
      const axis = new Vector3(0, 0, 1).applyQuaternion(worldRotation(spine, t))
        .applyQuaternion(parent.invert()).normalize();
      return new Quaternion().setFromAxisAngle(axis, sign * angles).multiply(new Quaternion().fromArray(row))
        .normalize().toArray();
    });
    replace(clip, ref.c, output(rows, 'VEC4'));
  }
}
for (const name of names) {
  const clip = gltf.animations.find(clip => clip.name === name);
  if (!clip) throw Error('Missing ' + name);
  for (const node of shoulderNodes) {
    const standing = shoulderTrack(idle, node);
    const moving = shoulderTrack(clip, node);
    if (!standing || !moving) throw Error('Missing shoulder translation in ' + name);
    const idleRows = readRows(idle.samplers[standing.sampler].output);
    const baseline = idleRows.reduce((sum, row) => sum + row[0], 0) / idleRows.length;
    const original = clip.samplers[moving.sampler];
    if (original.interpolation === 'CUBICSPLINE') throw Error('Unexpected cubic shoulder track');
    const rows = readRows(original.output);
    console.log(`${name} ${gltf.nodes[node].name}: ${(rows[0][0] * 100).toFixed(2)} → ${(baseline * 100).toFixed(2)} cm`);
    const fixed = output(rows.map(([, y, z]) => [baseline, y, z]));
    replace(clip, moving, fixed);
  }
  preserveArmClearance(clip, (name === 'Run in place' ? 9 : 11) * Math.PI / 180);
}
gltf.buffers[0].byteLength = size;
const json = Buffer.from(JSON.stringify(gltf));
const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
json.copy(padded);
const header = Buffer.from(file.subarray(0, 20));
header.writeUInt32LE(28 + padded.length + size, 8);
header.writeUInt32LE(padded.length, 12);
const binHeader = Buffer.from(file.subarray(20 + jsonSize, 28 + jsonSize));
binHeader.writeUInt32LE(size, 0);
fs.writeFileSync(destination, Buffer.concat([header, padded, binHeader, ...chunks]));
