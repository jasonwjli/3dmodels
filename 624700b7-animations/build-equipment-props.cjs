const fs = require('node:fs');
const path = require('node:path');
const equipmentTextures = require('./equipment-textures.cjs');

const [source, output, directory] = process.argv.slice(2);
if (!directory || path.resolve(source) === path.resolve(output)) {
  throw Error('Usage: node build-equipment-props.cjs source.glb candidate.glb props-directory');
}

// Local dimensions follow the four existing hand mounts. Each piece is a
// closed, solid visual shell with a chamfered silhouette.
const designs = {
  Pistol: { color: [.083, .092, .103], parts: [
    [.079, .035, .133, .033, .034, .006, 'shell'],
    [.046, .004, .032, .056, .027, .005, 'grip', .27],
    [.095, .020, .075, .012, .026, 0, 'grip'],
    [.147, .034, .023, .038, .036, .005, 'tip'],
    [.041, -.023, .029, .006, .029, 0, 'trim'],
    [.075, -.010, .031, .006, .013, 0, 'grip'],
    [.091, .001, .007, .026, .014, 0, 'grip'],
    [.065, .054, .050, .006, .028, 0, 'trim'],
  ] },
  Rifle: { color: [.19, .16, .105], parts: [
    [.123, .049, .149, .054, .053, .008, 'shell'],
    [.247, .050, .116, .029, .037, .006, 'trim'],
    [.020, .048, .081, .048, .049, .012, 'grip'],
    [.047, .001, .040, .063, .035, .006, 'grip', .24],
    [.313, .050, .032, .029, .041, .006, 'tip'],
    [.158, .073, .056, .009, .026, 0, 'trim'],
  ] },
  MP5: { color: [.059, .065, .070], parts: [
    [.106, .056, .164, .042, .058, .008, 'shell'],
    [.203, .043, .061, .040, .053, .007, 'trim'],
    [.045, .003, .036, .065, .035, .006, 'grip', .20],
    [.092, .009, .039, .058, .029, .008, 'grip', -.20],
    [.249, .047, .035, .036, .058, .007, 'tip'],
    [.131, .076, .072, .007, .023, 0, 'trim'],
  ] },
  MK4: { color: [.115, .138, .112], parts: [
    [.104, .055, .176, .064, .053, .009, 'shell'],
    [.265, .054, .155, .044, .042, .008, 'trim'],
    [.049, .002, .042, .074, .033, .007, 'grip', .26],
    [-.035, .046, .106, .048, .035, 0, 'shell', .19],
    [.352, .054, .024, .025, .024, .009, 'tip'],
    [.131, .008, .042, .048, .032, 0, 'grip', -.22],
  ] },
  Sniper: { color: [.112, .127, .088], parts: [
    [.148, .056, .298, .063, .053, .011, 'shell'],
    [.380, .054, .276, .025, .026, .008, 'trim', 0, 'round'],
    [.528, .054, .028, .029, .030, .009, 'tip', 0, 'round'],
    [.043, .003, .036, .064, .034, .005, 'grip', .18],
    [-.059, .047, .154, .071, .041, .020, 'grip', .38],
    [.123, .095, .088, .030, .023, 0, 'trim'],
    [.134, .125, .174, .042, .041, .008, 'trim', 0, 'optic'],
  ] },
};

function meshData(design) {
  const batches = new Map();
  for (const [y, z, depth, height, width, corner, surface, lean = 0, profile] of design.parts) {
    if (!batches.has(surface)) batches.set(surface, []);
    const output = batches.get(surface);
    const a = depth / 2, b = height / 2, x = width / 2;
    if (profile) {
      const ring = (sign, scale) => Array.from({length:8}, (_, i) => {
        const angle = i * Math.PI / 4;
        return [x * scale * Math.sin(angle), y + sign * a, z + b * scale * Math.cos(angle)];
      });
      const rear = ring(-1, profile === 'optic' ? .80 : 1);
      const front = ring(1, profile === 'optic' ? 1 : .81);
      let caps = output;
      if (profile === 'optic') {
        if (!batches.has('glass')) batches.set('glass', []);
        caps = batches.get('glass');
      }
      for (let i = 1; i < 7; i++) caps.push(rear[0], rear[i + 1], rear[i], front[0], front[i], front[i + 1]);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        output.push(rear[i], rear[j], front[j], rear[i], front[j], front[i]);
      }
      continue;
    }
    const outline = corner
      ? [[-a + corner, -b], [a - corner, -b], [a, -b + corner], [a, b - corner],
        [a - corner, b], [-a + corner, b], [-a, b - corner], [-a, -b + corner]]
      : [[-a, -b], [a, -b], [a, b], [-a, b]];
    const side = sign => outline.map(([dy, dz]) => [sign * x, y + dy + dz * lean, z + dz]);
    const left = side(-1), right = side(1);
    const bevel = surface === 'shell' ? Math.min(.0025, x / 3, corner / 2) : 0;
    const inset = ring => ring.map(([px, py, pz]) => [
      px, y + (py - y) * (1 - bevel / a), z + (pz - z) * (1 - bevel / b),
    ]);
    const leftFace = inset(left), rightFace = inset(right);
    for (let i = 1; i < outline.length - 1; i++) {
      output.push(leftFace[0], leftFace[i + 1], leftFace[i], rightFace[0], rightFace[i], rightFace[i + 1]);
    }
    const rings = bevel ? [
      leftFace, left.map(([px, py, pz]) => [px + bevel, py, pz]),
      right.map(([px, py, pz]) => [px - bevel, py, pz]), rightFace,
    ] : [left, right];
    for (let ring = 1; ring < rings.length; ring++) {
      const from = rings[ring - 1], to = rings[ring];
      for (let i = 0; i < outline.length; i++) {
        const j = (i + 1) % outline.length;
        output.push(from[i], from[j], to[j], from[i], to[j], to[i]);
      }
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
  function accessor(rows, position) {
    const width = rows[0].length;
    const data = Buffer.alloc(rows.length * width * 4);
    rows.forEach((row, i) => row.forEach((v, axis) => data.writeFloatLE(v, (i * width + axis) * 4)));
    const entry = { bufferView: bufferView(data, 34962), componentType: 5126, count: rows.length, type: 'VEC' + width };
    if (position) {
      entry.min = [0, 1, 2].map(i => Math.min(...rows.map(row => row[i])));
      entry.max = [0, 1, 2].map(i => Math.max(...rows.map(row => row[i])));
    }
    return g.accessors.push(entry) - 1;
  }
  function finish(grip) {
    if (!finishes.has(grip)) {
      const maps = {};
      for (const [name, data] of Object.entries(equipmentTextures(grip))) {
        const source = (g.images ??= []).push({
          name: (grip ? 'Molded polymer ' : 'Coated metal ') + name,
          mimeType: 'image/png', bufferView: bufferView(data),
        }) - 1;
        maps[name] = { index: (g.textures ??= []).push({ source }) - 1 };
      }
      finishes.set(grip, maps);
    }
    return finishes.get(grip);
  }
  return {
    mesh(name, design) {
      const tones = { shell: design.color, grip: [.048, .051, .054], trim: [.12, .132, .145],
        tip: [.31, .098, .028], glass: [.041, .125, .114] };
      const primitives = [];
      for (const [surface, positions] of meshData(design)) {
        const normals = [];
        const uv = [];
        for (let i = 0; i < positions.length; i += 3) {
          const [a, b, c] = positions.slice(i, i + 3);
          const [x, y, z] = b.map((v, axis) => v - a[axis]);
          const [u, v, w] = c.map((n, axis) => n - a[axis]);
          const vector = [y * w - z * v, z * u - x * w, x * v - y * u];
          const normal = vector.map(value => value / Math.hypot(...vector));
          normals.push(normal, normal, normal);
          const axis = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
          const plane = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [1, 0];
          uv.push(...[a, b, c].map(point => plane.map(dim => point[dim] * 16)));
        }
        const maps = finish(surface === 'grip');
        const material = g.materials.push({ name: name + ' ' + surface, pbrMetallicRoughness: {
          baseColorFactor: [...tones[surface], 1], baseColorTexture: maps.color,
          metallicRoughnessTexture: maps.finish, metallicFactor: surface === 'trim' ? .68 : .08,
          roughnessFactor: surface === 'glass' ? .16 : surface === 'grip' ? .95 : .69,
        }, normalTexture: { ...maps.normal, scale: surface === 'grip' ? .57 : .32 } }) - 1;
        primitives.push({ attributes: {
          POSITION: accessor(positions, true), NORMAL: accessor(normals), TEXCOORD_0: accessor(uv),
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
embedded.write(output);
