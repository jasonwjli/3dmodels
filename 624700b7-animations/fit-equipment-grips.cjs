const fs = require('node:fs');
const { Vector3, Quaternion } = require('../character-creator/node_modules/three');

const [source, output] = process.argv.slice(2);
if (!source || !output || source === output) throw Error('Supply distinct source and candidate GLBs');
const file = fs.readFileSync(source);
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + jsonLength));
const binary = file.subarray(28 + jsonLength);
const buffers = [binary];
let size = binary.length;
const joints = new Map(gltf.nodes.map((node, i) => [node.name, i]));
const parents = new Map(gltf.nodes.flatMap((node, i) => (node.children ?? []).map(child => [child, i])));
const joint = name => joints.get('mixamorig:' + name);
const digits = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];

// Centers on the game meshes, in the existing prop mount coordinates.
const contacts = {
  Pistol: { points: [[0, .045, .004], [.023, .056, .006]], roll: -.19, curl: .82 },
  Rifle: { points: [[0, .047, .001], [.012, .164, .031]], roll: -.06, curl: .91 },
  MP5: { points: [[0, .045, .003], [.019, .176, .030]], roll: .08, curl: .87 },
  MK4: { points: [[0, .049, .002], [.014, .191, .038]], roll: .16, curl: .93 },
  Sniper: { points: [[0, .043, .003], [.008, .224, .031]], roll: -.32, curl: .78 },
};

function accessor(index, row) {
  const a = gltf.accessors[index];
  const view = gltf.bufferViews[a.bufferView];
  const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0) + row * (view.byteStride ?? width * 4);
  return Array.from({ length: width }, (_, axis) => binary.readFloatLE(start + axis * 4));
}

function writeRotations(rows) {
  const data = Buffer.alloc(rows.length * 16);
  rows.forEach((q, row) => q.toArray().forEach((value, axis) => data.writeFloatLE(value, row * 16 + axis * 4)));
  const bufferView = gltf.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: data.length }) - 1;
  size += data.length;
  buffers.push(data);
  return gltf.accessors.push({ bufferView, componentType: 5126, type: 'VEC4', count: rows.length }) - 1;
}

function pose(tracks, frame) {
  const rotations = new Map();
  const positions = new Map();
  function world(i) {
    const node = gltf.nodes[i];
    const parent = parents.has(i) ? world(parents.get(i)) : {
      position: new Vector3(), rotation: new Quaternion(),
    };
    const r = rotations.get(i) ?? new Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]);
    const p = positions.get(i) ?? new Vector3().fromArray(node.translation ?? [0, 0, 0]);
    return {
      position: p.clone().applyQuaternion(parent.rotation).add(parent.position),
      rotation: parent.rotation.clone().multiply(r),
    };
  }
  for (const [i, track] of tracks) rotations.set(i, new Quaternion().fromArray(accessor(track.output, frame)));
  return { rotations, positions, world };
}

function aim(pose, index, tip, target, maxAngle) {
  const origin = pose.world(index);
  const current = pose.world(tip).position.sub(origin.position).normalize();
  const desired = target.clone().sub(origin.position).normalize();
  if (desired.lengthSq() < .5) return;
  const swing = new Quaternion().setFromUnitVectors(current, desired);
  const angle = current.angleTo(desired);
  if (angle > maxAngle) swing.slerp(new Quaternion(), 1 - maxAngle / angle);
  const parent = pose.world(parents.get(index)).rotation;
  pose.rotations.set(index, parent.invert().multiply(swing).multiply(origin.rotation).normalize());
}

function supportArm(pose, target, rotation) {
  const upper = joint('LeftArm'), lower = joint('LeftForeArm'), hand = joint('LeftHand');
  const shoulder = pose.world(upper).position;
  const elbow = pose.world(lower).position;
  const wrist = pose.world(hand);
  const a = shoulder.distanceTo(elbow), b = elbow.distanceTo(wrist.position);
  const direction = target.clone().sub(shoulder);
  const distance = Math.min(a + b - .001, Math.max(Math.abs(a - b) + .001, direction.length()));
  direction.normalize();
  const offset = (a * a - b * b + distance * distance) / (2 * distance);
  const plane = elbow.clone().sub(shoulder);
  plane.addScaledVector(direction, -plane.dot(direction)).normalize();
  const nextElbow = shoulder.clone().addScaledVector(direction, offset)
    .addScaledVector(plane, Math.sqrt(Math.max(0, a * a - offset * offset)));
  aim(pose, upper, lower, nextElbow, .8);
  aim(pose, lower, hand, target, 1.25);
  pose.rotations.set(hand, pose.world(lower).rotation.invert().multiply(rotation).normalize());
}

let count = 0;
for (const clip of gltf.animations) {
  const family = clip.name.split('-')[0];
  if (!contacts[family]) continue;
  const mount = joints.get(family + ' Prop');
  const tracks = new Map(clip.channels.filter(c => c.target.path === 'rotation')
    .map(c => [c.target.node, clip.samplers[c.sampler]]));
  const input = tracks.get(joint('RightHand')).input;
  const frames = gltf.accessors[input].count;
  if ([...tracks.values()].some(track => track.input !== input)) throw Error('Different rotation time grids in ' + clip.name);
  const affected = ['LeftArm', 'LeftForeArm', 'LeftHand',
    ...['Left', 'Right'].flatMap(side => digits.flatMap(digit => [1, 2].map(i => side + 'Hand' + digit + i)))];
  const rows = new Map(affected.map(name => [joint(name), []]));
  for (let frame = 0; frame < frames; frame++) {
    const p = pose(tracks, frame);
    const transform = p.world(mount);
    const profile = contacts[family];
    const targets = profile.points.map(offset => new Vector3().fromArray(offset)
      .applyQuaternion(transform.rotation).add(transform.position));
    const leftHand = p.world(joint('LeftHand'));
    const supportRotation = leftHand.rotation.multiply(new Quaternion()
      .setFromAxisAngle(new Vector3(0, 1, 0), profile.roll));
    const palmOffset = new Vector3(0, .055, 0).applyQuaternion(supportRotation);
    supportArm(p, targets[1].clone().sub(palmOffset), supportRotation);
    for (const [index, side] of ['Right', 'Left'].entries()) {
      for (const digit of digits) {
        const first = joint(side + 'Hand' + digit + '1');
        const second = joint(side + 'Hand' + digit + '2');
        const third = joint(side + 'Hand' + digit + '3');
        for (const node of [first, second]) {
          p.rotations.set(node, new Quaternion().fromArray(gltf.nodes[node].rotation ?? [0, 0, 0, 1]));
        }
        const tip = targets[index].clone();
        if (digit === 'Index') tip.add(new Vector3(.014, .034, .009).applyQuaternion(transform.rotation));
        aim(p, first, second, tip, digit === 'Thumb' ? .55 : profile.curl);
        aim(p, second, third, tip, digit === 'Index' ? .56 : profile.curl + .27);
      }
    }
    for (const [node, values] of rows) {
      const value = p.rotations.get(node);
      if (values.length && value.dot(values.at(-1)) < 0) value.set(-value.x, -value.y, -value.z, -value.w);
      values.push(value);
    }
  }
  for (const [node, values] of rows) {
    const track = tracks.get(node);
    const output = writeRotations(values);
    if (track) track.output = output;
    else {
      const sampler = clip.samplers.push({ input, output, interpolation: 'LINEAR' }) - 1;
      clip.channels.push({ sampler, target: { node, path: 'rotation' } });
    }
  }
  count++;
}
if (count !== 30) throw Error('Expected 30 equipment clips, found ' + count);
gltf.buffers[0].byteLength = size;
const json = Buffer.from(JSON.stringify(gltf));
const padding = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
json.copy(padding);
const header = Buffer.from(file.subarray(0, 20));
header.writeUInt32LE(28 + padding.length + size, 8);
header.writeUInt32LE(padding.length, 12);
const bin = Buffer.from(file.subarray(20 + jsonLength, 28 + jsonLength));
bin.writeUInt32LE(size, 0);
fs.writeFileSync(output, Buffer.concat([header, padding, bin, ...buffers]));
console.log('Updated grip animation on ' + count + ' clips');
