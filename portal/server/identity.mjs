const portalRoles = new Set(['employee', 'manager', 'business_admin', 'portal_admin']);

function splitHeader(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function decodeHeader(value) {
  try {
    return decodeURIComponent(String(value || '')).trim();
  } catch {
    return '';
  }
}

function isLoopback(address = '') {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
}

export function parseTrustedIdentity(req, mode, fallbackIdentity) {
  if (mode === 'local-integrated') {
    return { ...fallbackIdentity, apps: null, localIntegrated: true };
  }
  if (mode !== 'integrated') return { ...fallbackIdentity, apps: null };
  if (process.env.PORTAL_TRUST_PROXY_IDENTITY !== '1') return null;
  if (!isLoopback(req.socket?.remoteAddress)) return null;

  const id = decodeHeader(req.headers['x-portal-user-id']);
  if (!id) return null;
  const roles = [...new Set(splitHeader(req.headers['x-portal-roles']).filter((role) => portalRoles.has(role)))];
  const apps = [...new Set(splitHeader(req.headers['x-portal-apps']))];

  return {
    id,
    displayName: decodeHeader(req.headers['x-portal-display-name']) || id,
    department: decodeHeader(req.headers['x-portal-department']),
    roles: roles.length ? roles : ['employee'],
    apps
  };
}

export function canAccessApp(identity, app) {
  if (!identity || !app) return false;
  const roles = new Set(identity.roles || []);
  const roleAllowed = app.roles.some((role) => roles.has(role));
  const appAllowed = !identity.apps || identity.apps.includes(app.key);
  return roleAllowed && appAllowed;
}
