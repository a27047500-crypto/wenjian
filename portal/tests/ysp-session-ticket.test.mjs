import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { issueYspSessionTicket } from '../server/ysp-session-ticket.mjs';

const secret = 'synthetic-ysp-ticket-secret-32-bytes-minimum';
const syntheticTicket = 'eyJzdWIiOiJxdWFsaXR5LWFkbWluIiwibmFtZSI6Iui0qOmHj-euoeeQhuWRmCIsImRlcGFydG1lbnQiOiLotKjph4_nrqHnkIbpg6giLCJyb2xlcyI6WyJlbXBsb3llZSIsInBvcnRhbF9hZG1pbiJdLCJhcHBzIjpbInlzcCIsInFtcyJdLCJpYXQiOjE3MDAwMDAwMDAsImV4cCI6MTcwMDAwMDA2MCwibm9uY2UiOiJzeW50aGV0aWMtbm9uY2UifQ.wjs3A0v54RXGDJp7tSQrKCwU4KA6fLNNV2Hxs_gseno';
const identity = {
  id: 'quality-admin',
  displayName: '质量管理员',
  department: '质量管理部',
  roles: ['employee', 'portal_admin'],
  apps: ['ysp', 'qms']
};

function decodeTicket(ticket) {
  const [payloadPart, signature] = ticket.split('.');
  return {
    payload: JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')),
    signingInput: payloadPart,
    signature
  };
}

test('YSP session ticket is a verifiable two-part compact HS256 assertion for the current identity', async () => {
  const result = issueYspSessionTicket(identity, {
    secret,
    now: () => 1_700_000_000_000,
    nonce: () => 'synthetic-nonce'
  });
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(Object.keys(result.body), ['ticket']);

  const decoded = decodeTicket(result.body.ticket);
  assert.deepEqual(decoded.payload, {
    sub: 'quality-admin',
    name: '质量管理员',
    department: '质量管理部',
    roles: ['employee', 'portal_admin'],
    apps: ['ysp', 'qms'],
    iat: 1_700_000_000,
    exp: 1_700_000_060,
    nonce: 'synthetic-nonce'
  });
  const expectedSignature = createHmac('sha256', secret)
    .update(decoded.signingInput)
    .digest('base64url');
  assert.equal(decoded.signature, expectedSignature);
  assert.equal(result.body.ticket.split('.').length, 2);
  assert.equal(result.body.ticket, syntheticTicket);

  const serverSource = await readFile(new URL('../server/server.mjs', import.meta.url), 'utf8');
  assert.match(serverSource, /url\.pathname === '\/portal-api\/ysp-session-ticket'/u);
  assert.match(serverSource, /issueYspSessionTicket\(identity\)/u);
});

test('YSP session ticket expiry is capped at 60 seconds', () => {
  const result = issueYspSessionTicket(identity, {
    secret,
    ttlSeconds: 600,
    now: () => 1_700_000_000_999,
    nonce: () => 'synthetic-nonce'
  });
  const { payload } = decodeTicket(result.body.ticket);
  assert.equal(payload.exp - payload.iat, 60);
});

test('YSP session ticket rejects a request without a Portal session identity', () => {
  assert.deepEqual(issueYspSessionTicket(null, { secret }), {
    status: 401,
    headers: { 'Cache-Control': 'no-store' },
    body: { error: 'authentication_required' }
  });
});

test('YSP session ticket rejects an identity without YSP application access', () => {
  assert.deepEqual(issueYspSessionTicket({ ...identity, apps: ['qms'] }, { secret }), {
    status: 403,
    headers: { 'Cache-Control': 'no-store' },
    body: { error: 'ysp_access_forbidden' }
  });
});

test('YSP session ticket is unavailable when the shared secret is missing or too short', () => {
  for (const unavailableSecret of ['', 'too-short']) {
    assert.deepEqual(issueYspSessionTicket(identity, { secret: unavailableSecret }), {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
      body: { error: 'ysp_ticket_unavailable' }
    });
  }
});

test('YSP session ticket uses a stable non-empty department fallback', () => {
  const result = issueYspSessionTicket({ ...identity, department: '' }, {
    secret,
    now: () => 1_700_000_000_000,
    nonce: () => 'synthetic-nonce'
  });
  const { payload } = decodeTicket(result.body.ticket);
  assert.equal(payload.department, 'Portal 未分配部门');
});
