import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionAuth } from '../server/session-auth.mjs';
import { issueYspSessionTicket } from '../server/ysp-session-ticket.mjs';

function request(body = null, cookie = '') {
  return {
    headers: { cookie },
    async *[Symbol.asyncIterator]() {
      if (body != null) yield Buffer.from(JSON.stringify(body));
    }
  };
}

test('Portal session uses QMS username and maps administrator to Portal admin', async () => {
  const auth = createSessionAuth({
    authUrl: 'http://127.0.0.1:5001/api/v1/auth/login',
    fetchImpl: async () => new Response(JSON.stringify({
      user: {
        username: 'quality-admin',
        display_name: '质量管理员',
        department_name: '质量管理部',
        department: '不应优先使用的部门',
        department_id: 'D-QA',
        active: true,
        roles: ['administrator']
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  });
  const result = await auth.login(request({ username: 'quality-admin', password: 'synthetic-password', remember: false }));
  assert.equal(result.status, 200);
  assert.match(result.headers['Set-Cookie'], /^portal_session=/u);
  assert.doesNotMatch(result.headers['Set-Cookie'], /synthetic-password/u);
  const cookie = result.headers['Set-Cookie'].split(';')[0];
  const identity = auth.identityFromRequest(request(null, cookie));
  assert.equal(identity.id, 'quality-admin');
  assert.equal(identity.department, '质量管理部');
  assert.ok(identity.roles.includes('portal_admin'));
  assert.ok(identity.apps.includes('qms'));

  const ticketResult = issueYspSessionTicket(identity, {
    secret: 'synthetic-ysp-ticket-secret-32-bytes-minimum',
    now: () => 1_700_000_000_000,
    nonce: () => 'session-integrated-nonce'
  });
  const [payloadPart, signaturePart] = ticketResult.body.ticket.split('.');
  const ticketPayload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  assert.equal(ticketResult.status, 200);
  assert.ok(signaturePart);
  assert.equal(ticketPayload.department, '质量管理部');

  const fallbackCases = [
    { user: { department: '供应链中心', department_id: 'D-SC' }, expected: '供应链中心' },
    { user: { department_id: 108 }, expected: '108' },
    { user: {}, expected: '' }
  ];
  for (const { user: departmentFields, expected } of fallbackCases) {
    const fallbackAuth = createSessionAuth({
      authUrl: 'http://127.0.0.1:5001/api/v1/auth/login',
      fetchImpl: async () => new Response(JSON.stringify({
        user: {
          username: `department-case-${expected || 'empty'}`,
          display_name: '部门字段测试',
          active: true,
          roles: [],
          ...departmentFields
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    });
    const fallbackResult = await fallbackAuth.login(request({
      username: 'department-case',
      password: 'synthetic-password'
    }));
    assert.equal(fallbackResult.body.user.department, expected);
    if (!expected) {
      const fallbackTicket = issueYspSessionTicket(fallbackResult.body.user, {
        secret: 'synthetic-ysp-ticket-secret-32-bytes-minimum',
        now: () => 1_700_000_000_000,
        nonce: () => 'session-integrated-empty-department'
      });
      const [fallbackPayloadPart] = fallbackTicket.body.ticket.split('.');
      const fallbackPayload = JSON.parse(Buffer.from(fallbackPayloadPart, 'base64url').toString('utf8'));
      assert.equal(fallbackPayload.department, 'Portal 未分配部门');
    }
  }
});

test('Portal session rejects invalid credentials without storing password data', async () => {
  const auth = createSessionAuth({
    authUrl: 'http://127.0.0.1:5001/api/v1/auth/login',
    fetchImpl: async () => new Response('{}', { status: 401 })
  });
  const result = await auth.login(request({ username: 'unknown', password: 'synthetic-password' }));
  assert.deepEqual(result, { status: 401, body: { error: '账号或密码错误' } });
  assert.equal(auth.identityFromRequest(request()), null);
});

test('Portal authentication upstream is restricted to loopback HTTP', () => {
  assert.throws(
    () => createSessionAuth({ authUrl: 'https://example.com/login' }),
    /loopback HTTP/u
  );
});
