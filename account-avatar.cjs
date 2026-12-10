const { createHash, randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { AvatarInputError, decodeAvatar, maxAvatarBodyBytes, prefix } = require('./avatar-png.cjs');

const presets = new Set(['dcc', 'qsa', 'ysp', 'ccc', 'qms', 'cal', 'legal']);

async function readAvatarBody(req) {
  if ((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new AvatarInputError('请使用 JSON 上传头像', 415);
  const tooLarge = () => new AvatarInputError('头像图片不能超过 512 KiB', 413);
  if (Number(req.headers['content-length']) > maxAvatarBodyBytes) throw tooLarge();
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maxAvatarBodyBytes) {
      req.resume();
      throw tooLarge();
    }
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AvatarInputError('头像请求格式无效');
  }
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !Object.hasOwn(body, 'avatar')
  )
    throw new AvatarInputError('头像请求格式无效');
  if (body.avatar === null) return null;
  if (!body.avatar || typeof body.avatar !== 'object' || Object.keys(body.avatar).length !== 1)
    throw new AvatarInputError('请选择头像图片');
  if (Object.hasOwn(body.avatar, 'imageData')) return decodeAvatar(body.avatar.imageData);
  if (presets.has(body.avatar.preset)) return Buffer.from(body.avatar.preset);
  throw new AvatarInputError('头像选项无效');
}
function respond(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}
function createAvatarHandler(directory, getUser) {
  return async (req, res) => {
    try {
      const user = await getUser(req);
      if (typeof user?.username !== 'string' || !user.username)
        return respond(res, 401, { error: '请先登录' });
      const expectedAccount = req.headers['x-avatar-account'];
      if (expectedAccount !== undefined && expectedAccount !== encodeURIComponent(user.username))
        return respond(res, 409, { error: '登录账号已切换，请刷新页面后重新选择头像' });
      if (req.method !== 'GET' && req.method !== 'PUT') {
        res.setHeader('allow', 'GET, PUT');
        return respond(res, 405, { error: '不支持的请求方式' });
      }
      const target = join(
        directory,
        createHash('sha256').update(user.username).digest('hex') + '.avatar',
      );
      let image;
      if (req.method === 'GET') {
        try {
          image = await readFile(target);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      } else {
        if (req.headers['sec-fetch-site'] === 'cross-site')
          return respond(res, 403, { error: '请求来源无效' });
        image = await readAvatarBody(req);
        if (image === null) {
          await rm(target, { force: true });
        } else {
          await mkdir(directory, { recursive: true, mode: 0o700 });
          const temp = target + '.' + randomUUID() + '.tmp';
          try {
            await writeFile(temp, image, { flag: 'wx', mode: 0o600 });
            await rename(temp, target);
          } finally {
            await rm(temp, { force: true });
          }
        }
      }
      let avatar = null;
      if (image) {
        const preset = image.length <= 5 ? image.toString('utf8') : null;
        if (presets.has(preset)) avatar = { preset };
        else if (image.readUInt32BE(0) === 0x89504e47)
          avatar = { imageData: prefix + image.toString('base64') };
        else throw new Error('Invalid stored avatar');
      }
      respond(res, 200, { avatar });
    } catch (error) {
      if (error instanceof AvatarInputError)
        return respond(res, error.status, { error: error.message });
      respond(res, 500, { error: '头像暂时无法读取或保存' });
    }
  };
}
module.exports = { createAvatarHandler };
