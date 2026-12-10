const fs = require('node:fs');
const path = require('node:path');
const [source, output, mode] = process.argv.slice(2);
const fullBody = mode === 'full-body';
if (!output || path.resolve(source) === path.resolve(output)) throw Error('Use a separate output GLB');
const file = fs.readFileSync(source);
const length = file.readUInt32LE(12);
const g = JSON.parse(file.subarray(20, 20 + length));
const data = file.subarray(28 + length);
const body = g.nodes.find(node => node.mesh != null && g.meshes[node.mesh].name === 'Torso');
const primitive = g.meshes[body.mesh].primitives[0];

function stream(id, width) {
  const accessor = g.accessors[id];
  const view = g.bufferViews[accessor.bufferView];
  const bytes = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const offset = (i, j) => start + i * (view.byteStride ?? width * bytes) + j * bytes;
  const float = accessor.componentType === 5126;
  return {
    count: accessor.count,
    get: (i, j = 0) => float ? data.readFloatLE(offset(i, j)) : data.readUIntLE(offset(i, j), bytes),
    set: (i, j, value) => float ? data.writeFloatLE(value, offset(i, j)) : data.writeUIntLE(value, offset(i, j), bytes),
  };
}

const positions = stream(primitive.attributes.POSITION, 3);
const normals = stream(primitive.attributes.NORMAL, 3);
const joints = stream(primitive.attributes.JOINTS_0, 4);
const weights = stream(primitive.attributes.WEIGHTS_0, 4);
const indices = stream(primitive.indices, 1);
const jointIDs = g.skins[body.skin].joints.map(i => g.nodes[i].name);
const hip = jointIDs.indexOf('mixamorig:Hips');
const thighs = ['LeftUpLeg', 'RightUpLeg'].map(name => jointIDs.indexOf('mixamorig:' + name));
if ([hip, ...thighs].some(id => id < 0)) throw Error('Missing hip or thigh joint');

// Weld coincident positions for smoothing only, preserving the original
// indices, UV seams and morph accessors in the exported asset.
const unique = new Map();
const points = [], groups = [], neighbors = [], inverse = [];
for (let i = 0; i < positions.count; i++) {
  const point = [0, 1, 2].map(axis => positions.get(i, axis));
  const key = point.map(value => Math.round(value * 1e6)).join(',');
  if (!unique.has(key)) {
    unique.set(key, points.length);
    points.push(point);
    groups.push([]);
    neighbors.push(new Set());
  }
  const vertex = unique.get(key);
  inverse.push(vertex);
  groups[vertex].push(i);
}
const faces = [];
for (let i = 0; i < indices.count; i += 3) {
  const face = [0, 1, 2].map(j => inverse[indices.get(i + j)]);
  if (new Set(face).size !== 3) continue;
  faces.push(face);
  for (let j = 0; j < 3; j++) {
    neighbors[face[j]].add(face[(j + 1) % 3]);
    neighbors[face[j]].add(face[(j + 2) % 3]);
  }
}
const smooth = x => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const band = (value, center, radius) => 1 - smooth(Math.abs(value - center) / radius);
function hipMask([x, y]) {
  return smooth((y - .735) / .075) * smooth((1.025 - y) / .075) * smooth((Math.abs(x) - .012) / .034);
}
const jointCenters = [];
if (fullBody) {
  const { Vector3, Quaternion } = require('../character-creator/node_modules/three');
  const parents = new Map(g.nodes.flatMap((node, i) => (node.children ?? []).map(child => [child, i])));
  const world = index => {
    const n = g.nodes[index];
    const p = parents.has(index) ? world(parents.get(index)) : [new Vector3(), new Quaternion()];
    return [new Vector3().fromArray(n.translation ?? [0, 0, 0]).applyQuaternion(p[1]).add(p[0]),
      p[1].multiply(new Quaternion().fromArray(n.rotation ?? [0, 0, 0, 1]))];
  };
  const addCenter = (name, radius, strength) => {
    const node = g.nodes.findIndex(n => n.name === 'mixamorig:' + name);
    if (node >= 0) jointCenters.push([world(node)[0].toArray(), radius, strength]);
  };
  addCenter('Neck', .083, .57);
  for (const side of ['Left', 'Right']) {
    for (const [bone, radius, strength] of [
      ['Arm', .110, .95], ['ForeArm', .077, .70], ['Hand', .050, .68],
      ['Leg', .115, .83], ['Foot', .082, .82], ['ToeBase', .052, .55],
      ...['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].map(name => ['Hand' + name + '1', .026, .42]),
    ]) addCenter(side + bone, radius, strength);
  }
}
const masks = points.map(point => Math.max(hipMask(point), ...jointCenters.map(([center, radius, strength]) =>
  strength * (1 - smooth(Math.hypot(...point.map((value, axis) => value - center[axis])) / radius)))));
const active = masks.flatMap((mask, i) => mask > .001 && neighbors[i].size ? [i] : []);
let sculpt = points.slice();
for (const factor of [.58, -.38, .58, -.38, .45]) {
  const next = sculpt.slice();
  for (const i of active) {
    const average = [0, 0, 0];
    for (const j of neighbors[i]) for (let axis = 0; axis < 3; axis++) average[axis] += sculpt[j][axis];
    next[i] = sculpt[i].map((value, axis) =>
      value + masks[i] * factor * (average[axis] / neighbors[i].size - value));
  }
  sculpt = next;
}
for (const i of active) {
  const delta = sculpt[i].map((value, axis) => value - points[i][axis]);
  const amount = Math.hypot(...delta);
  const limit = .0035 * masks[i];
  if (amount > limit) sculpt[i] = points[i].map((value, axis) => value + delta[axis] * limit / amount);
}
if (fullBody) {
  sculpt = sculpt.map(([x, y, z]) => {
    const side = Math.abs(x);
    const shoulder = smooth((side - .076) / .117) * smooth((.335 - side) / .108)
      * smooth((y - 1.345) / .095) * smooth((1.552 - y) / .073);
    const waist = band(y, 1.107, .158) * smooth((.200 - side) / .041);
    return [x * (1 - .032 * waist), y - .013 * shoulder, z * (1 - .010 * waist)];
  });
}

function surfaceNormals(vertices) {
  const normals = vertices.map(() => [0, 0, 0]);
  for (const [a, b, c] of faces) {
    const [x, y, z] = vertices[b].map((value, i) => value - vertices[a][i]);
    const [u, v, w] = vertices[c].map((value, i) => value - vertices[a][i]);
    const face = [y * w - z * v, z * u - x * w, x * v - y * u];
    for (const i of [a, b, c]) for (let j = 0; j < 3; j++) normals[i][j] += face[j];
  }
  return normals.map(vector => {
    const size = Math.hypot(...vector);
    return size ? vector.map(value => value / size) : vector;
  });
}
const beforeNormals = surfaceNormals(points);
const afterNormals = surfaceNormals(sculpt);
const originalWeights = groups.map(([i]) => new Map([0, 1, 2, 3].map(slot => [joints.get(i, slot), weights.get(i, slot)])
  .filter(([, weight]) => weight > 0)));
let ratios = originalWeights.map((value, i) => {
  const leg = thighs[points[i][0] >= 0 ? 0 : 1];
  const thigh = value.get(leg) ?? 0;
  return thigh / Math.max(1e-8, thigh + (value.get(hip) ?? 0));
});
const localWeights = new Map();
if (fullBody) {
  for (const i of active) {
    if (hipMask(points[i]) > .08) continue;
    const current = originalWeights[i];
    const next = new Map();
    const blend = .20 * masks[i];
    for (const [bone, value] of current) next.set(bone, value * (1 - blend));
    for (const neighbor of neighbors[i]) {
      for (const [bone, value] of originalWeights[neighbor]) {
        next.set(bone, (next.get(bone) ?? 0) + blend * value / neighbors[i].size);
      }
    }
    localWeights.set(i, next);
  }
}
for (let pass = 0; pass < 5; pass++) {
  const next = ratios.slice();
  for (const i of active) {
    const sameSide = [...neighbors[i]].filter(j => Math.sign(points[j][0]) === Math.sign(points[i][0]));
    if (!sameSide.length) continue;
    const average = sameSide.reduce((sum, j) => sum + ratios[j], 0) / sameSide.length;
    next[i] += .52 * masks[i] * (average - ratios[i]);
  }
  ratios = next;
}

let peak = 0;
const adjusted = fullBody ? points.flatMap((point, i) =>
  masks[i] > .001 || point.some((value, axis) => value !== sculpt[i][axis]) ? [i] : []) : active;
for (const i of adjusted) {
  const displacement = sculpt[i].map((value, axis) => value - points[i][axis]);
  peak = Math.max(peak, Math.hypot(...displacement));
  const leg = thighs[points[i][0] >= 0 ? 0 : 1];
  const mixes = new Map(localWeights.get(i) ?? originalWeights[i]);
  if (hipMask(points[i]) > .001) {
    const paired = (mixes.get(hip) ?? 0) + (mixes.get(leg) ?? 0);
    mixes.set(hip, paired * (1 - ratios[i]));
    mixes.set(leg, paired * ratios[i]);
  }
  const strongest = [...mixes].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const total = strongest.reduce((sum, [, weight]) => sum + weight, 0);
  for (const vertex of groups[i]) {
    const normal = [0, 1, 2].map(axis => normals.get(vertex, axis) + afterNormals[i][axis] - beforeNormals[i][axis]);
    const norm = Math.hypot(...normal);
    for (let axis = 0; axis < 3; axis++) {
      positions.set(vertex, axis, sculpt[i][axis]);
      if (norm > 1e-5) normals.set(vertex, axis, normal[axis] / norm);
    }
    for (let slot = 0; slot < 4; slot++) {
      const [bone, weight] = strongest[slot] ?? [0, 0];
      joints.set(vertex, slot, bone);
      weights.set(vertex, slot, weight / total);
    }
  }
}
fs.writeFileSync(output, file);
console.log(`Updated ${adjusted.length} welded ${fullBody ? 'body' : 'hip'} vertices; peak rest displacement ${(peak * 1000).toFixed(2)} mm`);
