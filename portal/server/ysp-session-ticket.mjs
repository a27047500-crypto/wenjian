import { createHmac, randomBytes } from 'node:crypto';

const MAX_TTL_SECONDS = 60;
const MIN_SECRET_BYTES = 32;

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function errorResult(status, error) {
  return {
    status,
    headers: { 'Cache-Control': 'no-store' },
    body: { error }
  };
}

function stringList(value) {
  return Array.isArray(value)
    ? [...new Set(value.map((item) => String(item || '').trim()).filter(Boolean))]
    : [];
}

export function issueYspSessionTicket(identity, {
  secret = process.env.PORTAL_YSP_TOKEN,
  now = () => Date.now(),
  ttlSeconds = MAX_TTL_SECONDS,
  nonce = () => randomBytes(16).toString('base64url')
} = {}) {
  if (!identity?.id) return errorResult(401, 'authentication_required');

  const apps = stringList(identity.apps);
  if (!apps.includes('ysp')) return errorResult(403, 'ysp_access_forbidden');

  const secretText = typeof secret === 'string' ? secret : '';
  if (Buffer.byteLength(secretText, 'utf8') < MIN_SECRET_BYTES) {
    return errorResult(503, 'ysp_ticket_unavailable');
  }

  const requestedTtl = Number(ttlSeconds);
  const safeTtl = Number.isFinite(requestedTtl)
    ? Math.min(MAX_TTL_SECONDS, Math.max(1, Math.floor(requestedTtl)))
    : MAX_TTL_SECONDS;
  const iat = Math.floor(Number(now()) / 1000);
  if (!Number.isSafeInteger(iat) || iat < 0) {
    return errorResult(503, 'ysp_ticket_unavailable');
  }

  const payload = {
    sub: String(identity.id),
    name: String(identity.displayName || identity.id),
    department: String(identity.department || '').trim() || 'Portal 未分配部门',
    roles: stringList(identity.roles),
    apps,
    iat,
    exp: iat + safeTtl,
    nonce: String(nonce())
  };
  const signingInput = encodeJson(payload);
  const signature = createHmac('sha256', secretText).update(signingInput).digest('base64url');

  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: { ticket: `${signingInput}.${signature}` }
  };
}
