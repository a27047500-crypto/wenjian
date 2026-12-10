import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeYspSummaryMetrics, normalizeYspSummaryBusinessMetrics } from '../server/ysp-summary-metrics.mjs';
import { normalizeYsp, normalizeBusinessMetrics, loadIntegratedHealth } from '../server/integrations.mjs';

const fixture = () => ({
  generatedAt: '2026-09-07T00:00:00.000Z',
  metrics: {
    systems: { total: 3 },
    projects: { total: 7, annualAudits: 4, completed: 2 },
    evidencePreparation: { required: 25, ready: 5, missing: 20, readyRate: 20 },
    tasks: { total: 11, pending: 2 },
    issues: { total: 12, closed: 8, open: 4, overdue: 3, pendingVerification: 1 }
  },
  attention: Array.from({ length: 10 }, (_, id) => ({ id, type: 'TASK', overdue: true }))
});
const values = (payload) => normalizeBusinessMetrics('ysp', payload).map(({ value }) => value);

test('nested YSP contract maps five source metrics in the existing chart order', () => {
  assert.deepEqual(values(fixture()), [4, 5, 8, 3, 1]);
  assert.deepEqual(normalizeBusinessMetrics('ysp', fixture()).map(({ label }) => label),
    ['2026年审核', '资料就绪', '问题关闭', '逾期问题', '待验证']);
});

test('native businessMetrics, wrapped contract and nested fallback agree', () => {
  const payload = fixture();
  payload.businessMetrics = normalizeYspSummaryBusinessMetrics(payload);
  assert.deepEqual(values({ data: payload }), [4, 5, 8, 3, 1]);
  assert.deepEqual(values({ businessMetrics: payload.businessMetrics }), [4, 5, 8, 3, 1]);
  assert.equal(normalizeBusinessMetrics('ysp', { businessMetrics: payload.businessMetrics })[0].label, '2026年审核');
});

test('zero counts remain known zero, not the unconnected placeholder', () => {
  const payload = fixture();
  for (const group of Object.values(payload.metrics)) {
    for (const key of Object.keys(group)) group[key] = 0;
  }
  const result = normalizeBusinessMetrics('ysp', payload);
  assert.deepEqual(result.map(({ value }) => value), [0, 0, 0, 0, 0]);
  assert.equal(result.some(({ value }) => value != null), true);
  assert.equal(result.some(({ unit }) => unit === '%'), false);
});

test('missing fields stay unknown and attention is never used as a total', () => {
  const payload = { metrics: { projects: { annualAudits: 2 } }, attention: fixture().attention };
  assert.deepEqual(values(payload), [2, null, null, null, null]);
  assert.equal(normalizeBusinessMetrics('ysp', payload)[0].label, '年度审核');
});

test('invalid counts are rejected without turning null or booleans into zero', () => {
  for (const invalid of [null, undefined, '', ' ', false, true, [], {}, -1, '-1', NaN, Infinity, 1.5, '1.5', Number.MAX_SAFE_INTEGER + 1]) {
    const payload = fixture();
    payload.businessMetrics = [{ key: 'annualAudits', value: invalid }];
    assert.equal(values(payload)[0], null, `invalid count ${String(invalid)}`);
  }
  const payload = fixture();
  payload.businessMetrics = [{ key: 'annualAudits', value: '12' }];
  assert.equal(values(payload)[0], 12);
});

test('source cannot insert new metrics, markup labels, units or unsafe tones', () => {
  const result = normalizeYspSummaryBusinessMetrics({ businessMetrics: [
    { key: 'annualAudits', label: '<img src=x>', value: 2, unit: '<script>', tone: 'red' },
    { key: 'extra', value: 10000 }
  ] });
  assert.equal(result.length, 5);
  assert.deepEqual(result[0], { key: 'annualAudits', label: '年度审核', value: 2, unit: '次', tone: 'neutral' });
});

test('personal task backlog does not imply total closed tasks or overdue-task counts', () => {
  assert.deepEqual(normalizeYsp(fixture()), { total: 11, pending: 2, risk: null, completed: null });
  assert.deepEqual(normalizeYspSummaryMetrics({ data: fixture() }), { total: 11, pending: 2, risk: null, completed: null });
});

test('legacy flat metrics and task arrays retain their existing behavior', () => {
  const legacy = { metrics: { total: 5, pending: 2, completed: 3, risk: 1 } };
  assert.equal(normalizeYspSummaryBusinessMetrics(legacy), null);
  assert.equal(normalizeYspSummaryMetrics(legacy), null);
  assert.deepEqual(normalizeYsp(legacy), legacy.metrics);
  assert.deepEqual(normalizeYsp({ state: { tasks: [{ status: 'done' }, { status: 'open' }] } }),
    { total: 2, pending: 1, risk: null, completed: 1 });
  for (const payload of [{}, null, [], { businessMetrics: [] }, { businessMetrics: [{ key: 'unknown', value: 1 }] }]) {
    assert.equal(normalizeYspSummaryBusinessMetrics(payload), null);
  }
});

test('mixed legacy metadata preserves flat counts until explicit business metrics opt in', () => {
  const flat = { total: 5, pending: 2, completed: 3, risk: 1 };
  const mixed = { metrics: { ...flat, projects: { total: 7 } } };
  assert.deepEqual(normalizeYsp(mixed), flat);
  assert.equal(normalizeYspSummaryBusinessMetrics(mixed), null);
  assert.deepEqual(normalizeBusinessMetrics('ysp', mixed), normalizeBusinessMetrics('ysp', { metrics: flat }));
  mixed.businessMetrics = [{ key: 'annualAudits', value: 4 }];
  assert.deepEqual(normalizeYsp(mixed), flat);
  assert.equal(values(mixed)[0], 4);
});

test('integrated loading preserves identity and token headers with failure isolation', async () => {
  const keys = ['PORTAL_YSP_SUMMARY_URL', 'PORTAL_YSP_KEY', 'PORTAL_YSP_TOKEN', 'PORTAL_YSP_TOKEN_HEADER', 'PORTAL_FORWARD_IDENTITY'];
  const previous = keys.map((key) => [key, process.env[key]]);
  const originalFetch = globalThis.fetch;
  const requests = [];
  try {
    delete process.env.PORTAL_YSP_KEY;
    delete process.env.PORTAL_YSP_TOKEN_HEADER;
    process.env.PORTAL_YSP_TOKEN = 'synthetic-summary-test-token';
    process.env.PORTAL_FORWARD_IDENTITY = '1';
    process.env.PORTAL_YSP_SUMMARY_URL = '/ysp/api/portal/summary';
    globalThis.fetch = async (url, options) => {
      requests.push({ url, options });
      return { ok: true, json: async () => fixture() };
    };
    const fallback = [{ appKey: 'ysp', metrics: { total: null, pending: null, risk: null, completed: null } }];
    const result = await loadIntegratedHealth(fallback, { id: 'synthetic-user', apps: ['ysp'], roles: ['employee'] });
    assert.equal(result.items[0].sourceStatus, 'ready');
    assert.deepEqual(result.items[0].businessMetrics.map(({ value }) => value), [4, 5, 8, 3, 1]);
    assert.equal(requests[0].options.method, 'GET');
    assert.equal(requests[0].options.headers['X-Portal-User-Id'], 'synthetic-user');
    assert.equal(requests[0].options.headers['X-Portal-Apps'], 'ysp');
    assert.equal(requests[0].options.headers['X-Portal-Token'], 'synthetic-summary-test-token');
    assert.equal(requests[0].options.headers['X-API-Key'], undefined);
    assert.deepEqual(result.attention, { overdue: null, dueToday: null, pendingApproval: null, pendingVerification: null });
    globalThis.fetch = async () => ({ ok: false, status: 503 });
    const failed = await loadIntegratedHealth(fallback, { id: 'synthetic-user', apps: ['ysp'] });
    assert.equal(failed.items[0].sourceStatus, 'unavailable');
    assert.deepEqual(failed.items[0].businessMetrics, []);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of previous) {
      if (value == null) delete process.env[key]; else process.env[key] = value;
    }
  }
});
