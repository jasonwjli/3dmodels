const { deflateSync } = require('node:zlib');

const size = 256;
function chunk(type, payload) {
  const data = Buffer.concat([Buffer.from(type), payload]);
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE((~crc) >>> 0);
  return Buffer.concat([length, data, checksum]);
}

function png(sample) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = size * 3 + 1;
  const pixels = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const rgb = sample(x, y);
      for (let i = 0; i < 3; i++) {
        pixels[y * stride + 1 + x * 3 + i] = Math.round(Math.max(0, Math.min(255, rgb[i])));
      }
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function noise(x, y) {
  let n = Math.imul(x & 255, 374761393) + Math.imul(y & 255, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

module.exports = function equipmentTextures(grip) {
  const relief = (x, y) => {
    const grain = noise(x, y);
    if (!grip) return .24 * grain + .24 * noise(0, y) + .18 * noise(x >> 3, y >> 3);
    const knurl = Math.abs(Math.sin(Math.PI * (x + y) / 8) * Math.sin(Math.PI * (x - y) / 8));
    return .77 * knurl + .23 * grain;
  };
  return {
    color: png((x, y) => {
      const value = 168 + relief(x, y) * 70 + (grip ? 0 : 14 * noise(x >> 4, y >> 4));
      return [value, value, value];
    }),
    normal: png((x, y) => {
      const nx = (relief(x - 1, y) - relief(x + 1, y)) * .7;
      const ny = (relief(x, y + 1) - relief(x, y - 1)) * .7;
      const length = Math.hypot(nx, ny, 1);
      return [128 + 127 * nx / length, 128 + 127 * ny / length, 128 + 127 / length];
    }),
    finish: png((x, y) => [255, 191 + 63 * relief(x, y), 255]),
  };
};
