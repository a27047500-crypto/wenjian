import { createHash, randomBytes } from 'node:crypto';

const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const REMEMBER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_APPS = ['dcc', 'qsa', 'ysp', 'ccc', 'qms', 'cal', 'legal'];

function isLoopbackHost(hostname) {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(String(hostname || '').toLowerCase());
}

function parseCookies(value = '') {
  return Object.fromEntries(String(value)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const separator = part.indexOf('=');
      if (separator < 0) return [part, ''];
      return [part.slice(0, separator), decodeURIComponent(part.slice(separator + 1))];
    }));
}

function digest(value) {
  return createHash('sha256').update(String(value || '')).digest('hex');
}

function roleMapping(sourceRoles = []) {
  const source = new Set(Array.isArray(sourceRoles) ? sourceRoles : []);
  const roles = new Set(['employee']);
  if (source.has('quality_reviewer')) roles.add('manager');
  if (source.has('administrator')) {
    roles.add('manager');
    roles.add('business_admin');
    roles.add('portal_admin');
  }
  return [...roles];
}

function configuredApps() {
  const raw = String(process.env.PORTAL_DEFAULT_APPS || '').trim();
  if (!raw) return [...DEFAULT_APPS];
  return [...new Set(raw.split(',').map((item) => item.trim().toLowerCase()).filter((item) => DEFAULT_APPS.includes(item)))];
}

function sourceDepartment(user = {}) {
  for (const value of [user.department_name, user.department, user.department_id]) {
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}

export async function readJsonBody(req, limit = 8192) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('request_too_large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new Error('invalid_json');
  }
}

export function createSessionAuth({
  fetchImpl = globalThis.fetch,
  authUrl = process.env.PORTAL_AUTH_URL || 'http://127.0.0.1:5001/api/v1/auth/login',
  cookieName = process.env.PORTAL_SESSION_COOKIE_NAME || 'portal_session',
  cookiePath = process.env.PORTAL_SESSION_COOKIE_PATH || '/',
  secureCookie = process.env.PORTAL_SESSION_COOKIE_SECURE === '1',
  now = () => Date.now()
} = {}) {
  const endpoint = new URL(authUrl);
  if (endpoint.protocol !== 'http:' || !isLoopbackHost(endpoint.hostname)) {
    throw new Error('PORTAL_AUTH_URL must use loopback HTTP');
  }
  const sessions = new Map();

  function cleanup() {
    const stamp = now();
    for (const [key, session] of sessions) {
      if (session.expiresAt <= stamp) sessions.delete(key);
    }
  }

  function sessionFromRequest(req) {
    cleanup();
    const token = parseCookies(req.headers.cookie || '')[cookieName];
    if (!token) return null;
    const session = sessions.get(digest(token));
    if (!session || session.expiresAt <= now()) return null;
    return session;
  }

  function identityFromRequest(req) {
    const session = sessionFromRequest(req);
    return session ? { ...session.identity } : null;
  }

  function updateDisplayName(req, expectedId, displayName) {
    const session = sessionFromRequest(req);
    if (session?.identity.id === expectedId) session.identity.displayName = displayName;
  }

  function cookie(token, maxAgeSeconds) {
    const parts = [
      `${cookieName}=${encodeURIComponent(token)}`,
      `Path=${cookiePath}`,
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`
    ];
    if (secureCookie) parts.push('Secure');
    return parts.join('; ');
  }

  async function login(req) {
    const body = await readJsonBody(req);
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const remember = body.remember === true;
    if (!username || username.length > 64 || !password || password.length > 256) {
      return { status: 401, body: { error: '账号或密码错误' } };
    }

    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username, password, remember: false }),
        signal: AbortSignal.timeout(5000)
      });
    } catch {
      return { status: 503, body: { error: '登录服务暂不可用' } };
    }
    if (!response.ok) {
      return { status: response.status === 429 ? 429 : 401, body: { error: response.status === 429 ? '登录尝试过多，请稍后再试' : '账号或密码错误' } };
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      return { status: 502, body: { error: '登录服务响应异常' } };
    }
    const user = payload?.user;
    if (!user?.username || user.active === false) {
      return { status: 403, body: { error: '账号不可用' } };
    }

    const ttl = remember ? REMEMBER_SESSION_TTL_MS : DEFAULT_SESSION_TTL_MS;
    const token = randomBytes(32).toString('base64url');
    const identity = {
      id: String(user.username),
      displayName: String(user.display_name || user.username),
      department: sourceDepartment(user),
      roles: roleMapping(user.roles),
      apps: configuredApps(),
      identitySource: 'qms-session'
    };
    sessions.set(digest(token), { identity, expiresAt: now() + ttl });
    return {
      status: 200,
      headers: { 'Set-Cookie': cookie(token, ttl / 1000) },
      body: { authenticated: true, user: identity }
    };
  }

  function logout(req) {
    const token = parseCookies(req.headers.cookie || '')[cookieName];
    if (token) sessions.delete(digest(token));
    return {
      status: 200,
      headers: { 'Set-Cookie': cookie('', 0) },
      body: { authenticated: false }
    };
  }

  return { identityFromRequest, login, logout, updateDisplayName };
}
