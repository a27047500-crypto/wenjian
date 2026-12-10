import { inflateSync } from 'node:zlib';

export const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const prefix = 'data:image/png;base64,';
const maxImageBytes = 512 * 1024 - 1;
export const maxAvatarBodyBytes = 4 * Math.ceil(maxImageBytes / 3) + prefix.length + 256;
const dimension = 256;

export class AvatarInputError extends Error {
  constructor(message = '请上传 256 × 256 的有效 PNG 头像', status = 400) {
    super(message);
    this.status = status;
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

function check(condition) {
  if (!condition) throw new AvatarInputError();
}

function checkPixels(parts, channels) {
  const stride = 1 + dimension * channels;
  const compressed = Buffer.concat(parts);
  let decoded;
  try {
    decoded = inflateSync(compressed, { maxOutputLength: stride * dimension, info: true });
  } catch {
    throw new AvatarInputError();
  }
  check(decoded.engine.bytesWritten === compressed.length && decoded.buffer.length === stride * dimension);
  for (let offset = 0; offset < decoded.buffer.length; offset += stride) {
    check(decoded.buffer[offset] <= 4);
  }
}

// Only publish the standard 8-bit, non-interlaced raster emitted by the avatar canvas.
// Discard optional metadata (including profiles and compressed text) before storage.
export function decodeCanvasAvatar(value) {
  check(typeof value === 'string' && value.startsWith(prefix));
  const base64 = value.slice(prefix.length);
  if (Buffer.byteLength(base64, 'base64') > maxImageBytes) throw new AvatarInputError('头像图片须小于 512 KiB', 413);
  const png = Buffer.from(base64, 'base64');
  check(png.toString('base64') === base64 && png.subarray(0, 8).equals(pngSignature));

  const kept = [pngSignature];
  const data = [];
  let channels = 0;
  let dataEnded = false;
  let count = 0;
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset);
    const end = offset + 12 + length;
    check(end <= png.length && ++count <= 4096);
    const type = png.toString('latin1', offset + 4, offset + 8);
    const payload = png.subarray(offset + 8, end - 4);
    check(/^[a-zA-Z]{4}$/u.test(type) && crc32(png.subarray(offset + 4, end - 4)) === png.readUInt32BE(end - 4));
    if (offset === 8) {
      check(type === 'IHDR' && length === 13);
      check(payload.readUInt32BE(0) === dimension && payload.readUInt32BE(4) === dimension);
      channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 })[payload[9]];
      check(channels && payload[8] === 8 && payload[10] === 0 && payload[11] === 0 && payload[12] === 0);
    } else if (type === 'IDAT') {
      check(!dataEnded);
      data.push(payload);
    } else if (type === 'IEND') {
      check(length === 0 && data.length && end === png.length);
      checkPixels(data, channels);
      kept.push(png.subarray(offset, end));
      return Buffer.concat(kept);
    } else {
      check(/^[a-z]/u.test(type));
      if (data.length) dataEnded = true;
      offset = end;
      continue;
    }
    kept.push(png.subarray(offset, end));
    offset = end;
  }
  throw new AvatarInputError();
}
