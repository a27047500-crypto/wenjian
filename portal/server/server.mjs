import http from 'node:http';
import { homedir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  integrationConfiguration,
  loadIntegratedHealth,
  loadIntegratedActivity,
  loadIntegratedNotifications,
  loadIntegratedTasks,
  localCollection
} from './integrations.mjs';
import { canAccessApp, parseTrustedIdentity } from './identity.mjs';
import { createSessionAuth, readJsonBody } from './session-auth.mjs';
import { AvatarInputError, maxAvatarBodyBytes } from './avatar-png.mjs';
import { avatarChoices, readAvatar, readAvatarImage, saveAvatar } from './avatars.mjs';
import { issueYspSessionTicket } from './ysp-session-ticket.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicRoot = join(root, 'public');
const apps = JSON.parse(await readFile(join(root, 'config', 'apps.json'), 'utf8'));
const state = JSON.parse(await readFile(join(root, 'config', 'local-state.json'), 'utf8'));
const notificationReadOverrides = new Map();
const port = Number(process.env.PORT || 4186);
const mode = process.env.PORTAL_MODE || state.mode;
const avatarDirectory = process.env.PORTAL_AVATAR_DIR || join(
  process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'hollyland-portal', mode, 'avatars'
);
const liveIntegration = mode === 'integrated' || mode === 'local-integrated' || mode === 'session-integrated';
const sessionAuth = createSessionAuth();

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp'
};

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(JSON.stringify(body));
}

function visibleApps(identity) {
  return apps
    .filter((app) => canAccessApp(identity, app))
    .map((app) => mode === 'local-integrated' && app.localHomeUrl
      ? {
          ...app,
          homeUrl: app.localHomeUrl,
          accountUrl: app.localAccountUrl || app.accountUrl || null
        }
      : app);
}

function visibleAppKeys(identity) {
  return new Set(visibleApps(identity).map((app) => app.key));
}

function validDisplayName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 64 && !/[\u0000-\u001f\u007f]/u.test(value);
}

async function ownFileProfile(identity, displayName) {
  try {
    const upstream = new URL(process.env.PORTAL_FILE_LOGOUT_URL || 'http://127.0.0.1:3181/api/logout');
    if (upstream.protocol !== 'http:' || upstream.hostname !== '127.0.0.1' || upstream.username || upstream.password) return { status: 503 };
    const key = (await readFile(process.env.WENJIAN_PORTAL_PROFILE_KEY_FILE || '/etc/wenjian-portal/self-profile.key', 'utf8')).trim();
    if (key.length < 32) return { status: 503 };
    const updating = displayName !== undefined;
    const response = await fetch(new URL('/api/portal/self-profile', upstream.origin), {
      method: updating ? 'PUT' : 'GET',
      headers: {
        'X-Portal-Profile-Key': key,
        'X-Portal-User-Id': encodeURIComponent(identity.id),
        'X-Portal-Apps': 'dcc',
        'X-Portal-Roles': 'portal_admin',
        ...(updating ? { 'Content-Type': 'application/json' } : {})
      },
      body: updating ? JSON.stringify({ displayName }) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { status: [401, 403, 404].includes(response.status) ? 403 : 503 };
    }
    const profile = await response.json();
    if (profile?.username !== identity.id || !validDisplayName(profile.displayName)) return { status: 503 };
    return { status: 200, displayName: profile.displayName };
  } catch {
    return { status: 503 };
  }
}

// Portal and the file platform use separate HttpOnly cookies on the same site.
// On a Portal account change, revoke just this browser's existing file session.
async function sessionResponse(req, res, result) {
  if (mode === 'session-integrated' && result.status === 200) {
    const cookie = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('sop_session='));
    if (cookie) {
      try {
        const response = await fetch(process.env.PORTAL_FILE_LOGOUT_URL || 'http://127.0.0.1:3181/api/logout', {
          method: 'POST', headers: { Cookie: cookie }, redirect: 'error', signal: AbortSignal.timeout(1800)
        });
        await response.arrayBuffer();
        if (!response.ok) console.warn('File platform logout returned', response.status);
      } catch {
        console.warn('File logout unavailable; clearing the file cookie for this browser');
      }
      const sessionCookie = result.headers['Set-Cookie'];
      const secure = /;\s*Secure(?:;|$)/i.test(sessionCookie) ? '; Secure' : '';
      result.headers['Set-Cookie'] = [sessionCookie, 'sop_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' + secure];
    }
  }
  return json(res, result.status, result.body, result.headers);
}

async function handleApi(req, res, url, identity) {
  if (url.pathname === '/portal-api/auth/session') {
    return json(res, 200, { authenticated: Boolean(identity), user: identity || null });
  }
  if (url.pathname === '/portal-api/auth/login' && req.method === 'POST') {
    if (mode !== 'session-integrated') return json(res, 409, { error: '当前环境不使用账号登录' });
    try {
      const result = await sessionAuth.login(req);
      return sessionResponse(req, res, result);
    } catch (error) {
      const status = error.message === 'request_too_large' ? 413 : 400;
      return json(res, status, { error: '登录请求无效' });
    }
  }
  if (url.pathname === '/portal-api/auth/logout' && req.method === 'POST') {
    const result = sessionAuth.logout(req);
    return sessionResponse(req, res, result);
  }
  if (url.pathname === '/portal-api/ysp-session-ticket') {
    if (req.method !== 'GET') return json(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
    const result = issueYspSessionTicket(identity);
    return json(res, result.status, result.body, result.headers);
  }
  const allowed = visibleAppKeys(identity);
  const businessApps = visibleApps(identity).filter((app) => app.key !== 'admin');
  if (url.pathname === '/portal-api/health') return json(res, 200, { ok: true, mode, time: new Date().toISOString() });
  if (!identity) return json(res, 401, { error: 'authentication_required' });
  const mayManageOwnProfile = mode === 'session-integrated' && identity.identitySource === 'qms-session'
    && identity.roles.includes('portal_admin') && allowed.has('dcc');
  if (url.pathname === '/portal-api/me/display-name') {
    if (req.method !== 'PUT') return json(res, 405, { error: 'method_not_allowed' }, { Allow: 'PUT' });
    if (!mayManageOwnProfile) return json(res, 403, { error: '无权修改显示名称' });
    if (url.search) return json(res, 400, { error: '仅允许修改自己的显示名称' });
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return json(res, 415, { error: '需要 JSON 请求' });
    let body;
    try {
      body = await readJsonBody(req.iterator({ destroyOnReturn: false }), 1024);
    } catch (error) {
      return json(res, error.message === 'request_too_large' ? 413 : 400, { error: '名称格式无效' });
    }
    if (!body || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'displayName') || !validDisplayName(body.displayName)) {
      return json(res, 400, { error: '请输入 1 至 64 个字符的显示名称' });
    }
    const result = await ownFileProfile(identity, body.displayName.trim());
    if (result.status !== 200) return json(res, result.status, { error: result.status === 403 ? '无权修改显示名称' : '暂时无法保存显示名称' });
    sessionAuth.updateDisplayName(req, identity.id, result.displayName);
    return json(res, 200, { displayName: result.displayName });
  }
  if (url.pathname === '/portal-api/me') {
    let avatar = null;
    try {
      avatar = await readAvatar(avatarDirectory, identity.id);
    } catch (error) {
      console.error('Portal avatar read failed:', error.code);
    }
    const profile = mayManageOwnProfile ? await ownFileProfile(identity) : null;
    if (profile?.status === 200) {
      identity.displayName = profile.displayName;
      sessionAuth.updateDisplayName(req, identity.id, profile.displayName);
    }
    return json(res, 200, { ...identity, avatar, avatarChoices, canRename: profile?.status === 200 });
  }
  if (url.pathname === '/portal-api/me/avatar/image') {
    if (req.method !== 'GET') return json(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
    try {
      const image = await readAvatarImage(avatarDirectory, identity.id, url.searchParams.get('v'));
      if (!image) return json(res, 404, { error: 'avatar_not_found' });
      res.writeHead(200, {
        'Content-Type': 'image/png', 'Content-Length': image.length,
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin'
      });
      return res.end(image);
    } catch (error) {
      console.error('Portal avatar image read failed:', error.code);
      return json(res, 503, { error: '头像暂时无法读取，请重试' });
    }
  }
  if (url.pathname === '/portal-api/me/avatar') {
    if (req.method !== 'PUT') return json(res, 405, { error: 'method_not_allowed' }, { Allow: 'PUT' });
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return json(res, 415, { error: '需要 JSON 请求' });
    if (Number(req.headers['content-length']) > maxAvatarBodyBytes) return json(res, 413, { error: '头像图片过大' }, { Connection: 'close' });
    let body;
    try {
      // Keep the socket open long enough to return 413 for oversized chunked uploads.
      body = await readJsonBody(req.iterator({ destroyOnReturn: false }), maxAvatarBodyBytes);
    } catch (error) {
      if (error.message === 'request_too_large') return json(res, 413, { error: '头像图片过大' }, { Connection: 'close' });
      return json(res, 400, { error: '头像设置格式无效' });
    }
    if (!body || !Object.hasOwn(body, 'avatar') || Object.keys(body).length !== 1) return json(res, 400, { error: '头像设置格式无效' });
    try {
      const avatar = await saveAvatar(avatarDirectory, identity.id, body.avatar);
      return json(res, 200, { avatar });
    } catch (error) {
      if (error instanceof AvatarInputError) return json(res, error.status, { error: error.message });
      console.error('Portal avatar save failed:', error.code);
      return json(res, 503, { error: '头像暂时无法保存，请重试' });
    }
  }
  if (url.pathname === '/portal-api/apps') return json(res, 200, { items: visibleApps(identity) });
  if (url.pathname === '/portal-api/dashboard') {
    const visibleHealth = state.health.filter((item) => allowed.has(item.appKey));
    const live = liveIntegration ? await loadIntegratedHealth(visibleHealth, identity) : { items: visibleHealth, updatedAt: null };
    return json(res, 200, { attention: liveIntegration ? live.attention : state.attention, health: live.items, mode, updatedAt: live.updatedAt });
  }
  if (url.pathname === '/portal-api/tasks') {
    if (liveIntegration) {
      const live = await loadIntegratedTasks(businessApps, identity);
      return json(res, 200, live);
    }
    return json(res, 200, localCollection('tasks', businessApps, state));
  }
  const personalInbox = (visibleApps) => liveIntegration
    ? loadIntegratedNotifications(visibleApps, identity)
    : localCollection('notifications', visibleApps, state, identity);
  if (url.pathname === '/portal-api/activity' && req.method === 'GET') {
    const activity = liveIntegration ? await loadIntegratedActivity(businessApps, identity) : localCollection('notifications', businessApps, state, identity, true);
    return json(res, 200, { ...activity, accountId: identity.id });
  }
  if (url.pathname === '/portal-api/notifications' && req.method === 'GET') {
    const feed = await personalInbox(businessApps);
    const readIds = notificationReadOverrides.get(identity.id);
    if (readIds) feed.items = feed.items.map((item) => readIds.has(item.id) ? { ...item, read: true } : item);
    return json(res, 200, { ...feed, accountId: identity.id });
  }
  const readMatch = url.pathname.match(/^\/portal-api\/notifications\/([^/]+)\/read$/u);
  if (readMatch && req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req.iterator({destroyOnReturn: false}));
    } catch (error) {
      return json(res, error.message === 'request_too_large' ? 413 : 400, { error: error.message });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json(res, 400, { error: 'invalid_json' });
    }
    // A tab can still show the previous inbox after another tab changed accounts.
    // This precondition only checks freshness; the session identifies the reader.
    if (Object.hasOwn(body, 'expectedAccountId') && body.expectedAccountId !== identity.id) {
      return json(res, 409, { error: 'account_changed' });
    }
    const id = decodeURIComponent(readMatch[1]);
    const app = businessApps.find((item) => item.key === id.split(':', 1)[0]);
    const inbox = app ? await personalInbox([app]) : null;
    if (inbox?.sources.some((source) => source.status === 'unavailable')) {
      return json(res, 503, { error: 'notification_source_unavailable' });
    }
    if (!inbox?.items.some((item) => item.id === id)) {
      return json(res, 404, { error: 'notification_not_found' });
    }
    const readIds = notificationReadOverrides.get(identity.id) || new Set();
    readIds.add(id);
    notificationReadOverrides.set(identity.id, readIds);
    return json(res, 200, { id, read: true, accountId: identity.id });
  }
  if (url.pathname === '/portal-api/admin/status') {
    if (!(identity.roles || []).includes('portal_admin')) return json(res, 403, { error: 'forbidden' });
    const configuration = integrationConfiguration(businessApps);
    const appByKey = new Map(businessApps.map((app) => [app.key, app]));
    return json(res, 200, {
      mode,
      identitySource: mode === 'integrated'
        ? 'trusted-proxy'
        : mode === 'local-integrated'
          ? 'local-integration'
          : mode === 'session-integrated'
            ? 'qms-session'
            : 'local-safe',
      items: configuration.map((item) => {
        const app = appByKey.get(item.appKey) || {};
        return {
          ...item,
          name: app.name || item.appKey.toUpperCase(),
          code: app.code || item.appKey.toUpperCase(),
          homeUrl: app.homeUrl || null,
          accountUrl: app.accountUrl || null,
          accountManagement: Boolean(app.accountUrl)
        };
      })
    });
  }
  if (url.pathname === '/portal-api/search') {
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    if (!q) return json(res, 200, { items: [] });
    const results = [];
    visibleApps(identity).forEach((app) => {
      if (`${app.name} ${app.code} ${app.summary}`.toLowerCase().includes(q)) results.push({ type: 'app', id: app.key, appKey: app.key, title: app.name, meta: app.summary, url: app.homeUrl });
    });
    const searchableTasks = (liveIntegration ? await loadIntegratedTasks(businessApps, identity) : localCollection('tasks', businessApps, state)).items;
    searchableTasks.forEach((item) => {
      if (`${item.title} ${item.meta} ${item.appKey}`.toLowerCase().includes(q)) results.push({ type: 'task', id: item.id, appKey: item.appKey, title: item.title, meta: item.meta, url: item.url });
    });
    return json(res, 200, { items: results.slice(0, 12) });
  }
  return json(res, 404, { error: 'not_found' });
}

async function serveStatic(res, pathname) {
  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(pathname);
  } catch {
    return json(res, 400, { error: 'invalid_path' });
  }
  const requested = decodedPathname === '/' ? '/index.html' : decodedPathname;
  const safePath = normalize(requested).replace(/^(\.\.(\/|\\|$))+/u, '');
  const target = join(publicRoot, safePath);
  if (!target.startsWith(publicRoot)) return json(res, 403, { error: 'forbidden' });
  try {
    const body = await readFile(target);
    const frameSources = mode === 'local-integrated' || mode === 'local-safe'
      ? "'self' http://127.0.0.1:* http://localhost:*"
      : "'self'";
    res.writeHead(200, {
      'Content-Type': mime[extname(target)] || 'application/octet-stream',
      'Cache-Control': extname(target) === '.html' || ['app.js', 'ysp-release.js'].includes(target.split('/').pop())
        ? 'no-store, max-age=0'
        : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': `default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src ${frameSources}; frame-ancestors 'self'`
    });
    res.end(body);
  } catch {
    json(res, 404, { error: 'not_found' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  if (url.pathname.startsWith('/portal-api/')) {
    const identity = mode === 'session-integrated'
      ? sessionAuth.identityFromRequest(req)
      : parseTrustedIdentity(req, mode, state.me);
    return await handleApi(req, res, url, identity);
  }
  return serveStatic(res, url.pathname);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Portal local server: http://127.0.0.1:${server.address().port}`);
});

