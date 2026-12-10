import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeCanvasAvatar, pngSignature } from './avatar-png.mjs';

export const avatarChoices = {
  dcc: '蓝衣记录员', qsa: '绿衣检查员', ysp: '橙衣联络员', ccc: '蓝帽巡检员',
  qms: '橙衣评审员', cal: '绿衣工程师', legal: '眼镜核验员'
};

export function isAvatarChoice(value) {
  return value === null || (typeof value === 'string' && Object.hasOwn(avatarChoices, value));
}

function preferenceFile(directory, userId) {
  return join(directory, createHash('sha256').update(userId).digest('hex'));
}

// The account has one atomic preference file: a legacy preset key or a sanitized PNG.
function customVersion(userId, image) {
  return 'custom:' + createHash('sha256').update(userId).update('\0').update(image).digest('hex');
}

async function readPreference(directory, userId) {
  try {
    return await readFile(preferenceFile(directory, userId));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function isImage(bytes) {
  return bytes && bytes.subarray(0, pngSignature.length).equals(pngSignature);
}

export async function readAvatar(directory, userId) {
  const bytes = await readPreference(directory, userId);
  if (isImage(bytes)) return customVersion(userId, bytes);
  const value = bytes?.toString('utf8');
  return isAvatarChoice(value) ? value : null;
}

export async function readAvatarImage(directory, userId, version) {
  const bytes = await readPreference(directory, userId);
  if (!isImage(bytes)) return null;
  const current = customVersion(userId, bytes);
  return !version || version === current || version === current.slice(7) ? bytes : null;
}

export async function saveAvatar(directory, userId, value) {
  const target = preferenceFile(directory, userId);
  if (value === null) {
    await rm(target, { force: true });
    return null;
  }
  const content = isAvatarChoice(value) ? value : decodeCanvasAvatar(value);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return typeof content === 'string' ? content : customVersion(userId, content);
}
