const { inflateSync } = require('node:zlib');

// Derived from Portal's avatar-png validator: verify CRC, bound inflation, discard
// optional metadata. Keep APNG's three animation chunks and validate each frame.
const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const prefix = 'data:image/png;base64,';
const maxFileBytes = 512 * 1024;
const maxAvatarBodyBytes = 4 * Math.ceil(maxFileBytes / 3) + prefix.length + 256;
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n >>> 0;
});
class AvatarInputError extends Error {
  constructor(message = '请选择有效的 PNG 或 APNG 图片', status = 400) {
    super(message);
    this.status = status;
  }
}
function check(condition) {
  if (!condition) throw new AvatarInputError();
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}
const passes = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];
const singlePass = [[0, 0, 1, 1]];
const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
function verifyRaster(frame, format, budget) {
  check(frame.parts.length > 0);
  const rows = [];
  let size = 0;
  for (const [x, y, dx, dy] of format.passes) {
    if (x >= frame.width || y >= frame.height) continue;
    const stride = 1 + Math.ceil((Math.ceil((frame.width - x) / dx) * format.bpp) / 8);
    const count = Math.ceil((frame.height - y) / dy);
    rows.push({ stride, count });
    size += stride * count;
  }
  budget.bytes += size;
  check(budget.bytes <= 32 * 1024 * 1024);
  const compressed = Buffer.concat(frame.parts);
  let decoded;
  try {
    decoded = inflateSync(compressed, { maxOutputLength: size, info: true });
  } catch {
    throw new AvatarInputError();
  }
  check(decoded.engine.bytesWritten === compressed.length && decoded.buffer.length === size);
  let offset = 0;
  for (const { stride, count } of rows) {
    for (let i = 0; i < count; i++, offset += stride) check(decoded.buffer[offset] <= 4);
  }
}
function decodeAvatar(value) {
  check(typeof value === 'string' && value.startsWith(prefix));
  const encoded = value.slice(prefix.length);
  if (Buffer.byteLength(encoded, 'base64') > maxFileBytes)
    throw new AvatarInputError('头像图片不能超过 512 KiB', 413);
  const image = Buffer.from(encoded, 'base64');
  check(image.toString('base64') === encoded && image.subarray(0, 8).equals(signature));
  const kept = [signature],
    budget = { bytes: 0 };
  let format,
    main,
    frame,
    frameCount = 0,
    expectedFrames = 0,
    seq = 0,
    chunks = 0;
  let palette = 0,
    transparent = false,
    sawIdat = false,
    idatEnded = false;
  for (let pos = 8; pos + 12 <= image.length; ) {
    const len = image.readUInt32BE(pos),
      end = pos + 12 + len;
    check(end <= image.length && ++chunks <= 8192);
    const type = image.toString('latin1', pos + 4, pos + 8),
      data = image.subarray(pos + 8, end - 4);
    check(
      /^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type) &&
        crc32(image.subarray(pos + 4, end - 4)) === image.readUInt32BE(end - 4),
    );
    if (type !== 'IDAT' && sawIdat) idatEnded = true;
    if (pos === 8) {
      check(type === 'IHDR' && len === 13);
      const width = data.readUInt32BE(0),
        height = data.readUInt32BE(4),
        depth = data[8],
        color = data[9];
      check(
        width > 0 &&
          height > 0 &&
          width <= 2048 &&
          height <= 2048 &&
          depths[color]?.includes(depth),
      );
      check(data[10] === 0 && data[11] === 0 && data[12] <= 1);
      format = {
        color,
        depth,
        bpp: channels[color] * depth,
        passes: data[12] ? passes : singlePass,
      };
      main = { width, height, parts: [] };
    } else if (type === 'PLTE') {
      check(
        !sawIdat &&
          !palette &&
          !transparent &&
          [2, 3, 6].includes(format.color) &&
          len > 0 &&
          len % 3 === 0 &&
          len <= 768,
      );
      palette = len / 3;
      check(format.color !== 3 || palette <= 2 ** format.depth);
    } else if (type === 'tRNS') {
      check(
        !sawIdat &&
          !transparent &&
          ((format.color === 0 && len === 2) ||
            (format.color === 2 && len === 6) ||
            (format.color === 3 && len > 0 && len <= palette)),
      );
      transparent = true;
    } else if (type === 'acTL') {
      check(!sawIdat && !expectedFrames && len === 8);
      expectedFrames = data.readUInt32BE(0);
      check(expectedFrames > 0 && expectedFrames <= 120);
    } else if (type === 'fcTL') {
      check(expectedFrames && len === 26 && data.readUInt32BE(0) === seq++);
      if (frame && frame !== main) verifyRaster(frame, format, budget);
      const width = data.readUInt32BE(4),
        height = data.readUInt32BE(8),
        x = data.readUInt32BE(12),
        y = data.readUInt32BE(16);
      check(
        ++frameCount <= expectedFrames &&
          width > 0 &&
          height > 0 &&
          x + width <= main.width &&
          y + height <= main.height &&
          data[24] <= 2 &&
          data[25] <= 1,
      );
      if (!sawIdat) check(frameCount === 1 && width === main.width && height === main.height);
      frame = sawIdat ? { width, height, parts: [] } : main;
    } else if (type === 'IDAT') {
      check(!idatEnded && (format.color !== 3 || palette));
      sawIdat = true;
      main.parts.push(data);
    } else if (type === 'fdAT') {
      check(sawIdat && frame && frame !== main && len >= 4 && data.readUInt32BE(0) === seq++);
      frame.parts.push(data.subarray(4));
    } else if (type === 'IEND') {
      check(len === 0 && end === image.length && sawIdat && frameCount === expectedFrames);
      verifyRaster(main, format, budget);
      if (frame && frame !== main) verifyRaster(frame, format, budget);
      kept.push(image.subarray(pos, end));
      return Buffer.concat(kept);
    } else {
      check(/^[a-z]/.test(type));
      pos = end;
      continue;
    }
    kept.push(image.subarray(pos, end));
    pos = end;
  }
  throw new AvatarInputError();
}
module.exports = { AvatarInputError, decodeAvatar, maxAvatarBodyBytes, prefix };
