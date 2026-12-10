import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessApp, parseTrustedIdentity } from '../server/identity.mjs';

const fallback = { id: 'local', displayName: '本地账号', department: '质量', roles: ['portal_admin'] };

test('local-safe mode uses synthetic local identity only', () => {
  const identity = parseTrustedIdentity({ headers: {}, socket: { remoteAddress: '10.0.0.8' } }, 'local-safe', fallback);
  assert.equal(identity.id, 'local');
  assert.equal(identity.apps, null);
});

test('local-integrated mode marks the synthetic identity for per-source account mapping', () => {
  const identity = parseTrustedIdentity({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }, 'local-integrated', fallback);
  assert.equal(identity.id, 'local');
  assert.equal(identity.localIntegrated, true);
  assert.equal(identity.apps, null);
});

test('integrated mode rejects missing proxy trust', () => {
  const original = process.env.PORTAL_TRUST_PROXY_IDENTITY;
  delete process.env.PORTAL_TRUST_PROXY_IDENTITY;
  assert.equal(parseTrustedIdentity({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }, 'integrated', fallback), null);
  if (original == null) delete process.env.PORTAL_TRUST_PROXY_IDENTITY;
  else process.env.PORTAL_TRUST_PROXY_IDENTITY = original;
});

test('trusted loopback identity filters unsupported roles and applications', () => {
  const original = process.env.PORTAL_TRUST_PROXY_IDENTITY;
  process.env.PORTAL_TRUST_PROXY_IDENTITY = '1';
  const identity = parseTrustedIdentity({
    headers: {
      'x-portal-user-id': 'u-1',
      'x-portal-display-name': '张三',
      'x-portal-roles': 'employee,unknown',
      'x-portal-apps': 'qms,cal'
    },
    socket: { remoteAddress: '127.0.0.1' }
  }, 'integrated', fallback);
  assert.deepEqual(identity.roles, ['employee']);
  assert.deepEqual(identity.apps, ['qms', 'cal']);
  assert.equal(canAccessApp(identity, { key: 'qms', roles: ['employee'] }), true);
  assert.equal(canAccessApp(identity, { key: 'legal', roles: ['employee'] }), false);
  if (original == null) delete process.env.PORTAL_TRUST_PROXY_IDENTITY;
  else process.env.PORTAL_TRUST_PROXY_IDENTITY = original;
});

test('integrated identity decodes trusted text and grants no applications when the app header is absent', () => {
  const original = process.env.PORTAL_TRUST_PROXY_IDENTITY;
  process.env.PORTAL_TRUST_PROXY_IDENTITY = '1';
  const identity = parseTrustedIdentity({
    headers: {
      'x-portal-user-id': 'zhang.san',
      'x-portal-display-name': encodeURIComponent('张三'),
      'x-portal-department': encodeURIComponent('质量管理部'),
      'x-portal-roles': 'employee'
    },
    socket: { remoteAddress: '127.0.0.1' }
  }, 'integrated', fallback);
  assert.equal(identity.displayName, '张三');
  assert.equal(identity.department, '质量管理部');
  assert.deepEqual(identity.apps, []);
  assert.equal(canAccessApp(identity, { key: 'qms', roles: ['employee'] }), false);
  if (original == null) delete process.env.PORTAL_TRUST_PROXY_IDENTITY;
  else process.env.PORTAL_TRUST_PROXY_IDENTITY = original;
});
