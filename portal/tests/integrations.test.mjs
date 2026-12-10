import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import {
  integrationConfiguration,
  loadIntegratedHealth,
  loadIntegratedNotifications,
  loadIntegratedTasks,
  normalizeBusinessMetrics,
  normalizeCal,
  normalizeCcc,
  normalizeDcc,
  normalizeGeneric,
  normalizeLegal,
  normalizeQms,
  normalizeQsa,
  normalizeYsp,
  summaryHighlights
} from '../server/integrations.mjs';

function restoreEnvironment(snapshot) {
  Object.entries(snapshot).forEach(([key, value]) => {
    if (value == null) delete process.env[key];
    else process.env[key] = value;
  });
}

test('generic summary keeps only non-negative numeric metrics', () => {
  assert.deepEqual(normalizeGeneric({ metrics: { total: 12, pending: '3', risk: -1, completed: null } }), { total: 12, pending: 3, risk: null, completed: null });
});

test('cal summary maps business volume, pending work and due risk', () => {
  assert.deepEqual(normalizeCal({ devices: 20, pendingTasks: 4, expired: 2, due30: 3 }), { total: 20, pending: 4, risk: 5, completed: null });
});

test('dcc summary maps visible document workflow without inventing due risk', () => {
  assert.deepEqual(normalizeDcc({ items: [{ workflow: { status: 'draft' } }, { workflow: { status: 'approved' } }] }), { total: 2, pending: 1, risk: null, completed: 1 });
});

test('qsa summary maps audit plan completion from compatibility payload', () => {
  assert.deepEqual(normalizeQsa({ audits: [{ status: 'preparing' }, { status: 'completed' }] }), { total: 2, pending: 1, risk: null, completed: 1 });
});

test('ccc summary maps project completion and keeps unconfirmed risk empty', () => {
  assert.deepEqual(normalizeCcc({ state: { projects: [{ id: 1 }, { id: 2, finishedAt: '2026-07-23' }] } }), { total: 2, pending: 1, risk: null, completed: 1 });
});

test('qms summary maps scoped cases, open cases and overdue cases', () => {
  assert.deepEqual(normalizeQms({ scope: { case_count: 9 }, kpis: { open: 8, overdue: 1 } }), { total: 9, pending: 8, risk: 1, completed: 1 });
});

test('seven platform summaries load together and isolate one unavailable source', async () => {
  const keys = ['DCC', 'QSA', 'YSP', 'CCC', 'QMS', 'CAL', 'LEGAL'];
  const environmentKeys = [
    ...keys.map((key) => `PORTAL_${key}_SUMMARY_URL`),
    'PORTAL_YSP_KEY', 'PORTAL_CAL_KEY', 'PORTAL_LEGAL_TOKEN'
  ];
  const snapshot = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  delete process.env.PORTAL_YSP_KEY;
  delete process.env.PORTAL_CAL_KEY;
  delete process.env.PORTAL_LEGAL_TOKEN;
  const fixtures = {
    DCC: { items: [{ workflow: { status: 'approved' } }] },
    QSA: { audits: [{ status: 'completed' }, { status: 'preparing' }] },
    YSP: { state: { tasks: [{ status: 'done' }, { status: 'open' }] } },
    CCC: { state: { projects: [{ finishedAt: '2026-07-23' }, {}] } },
    QMS: { scope: { case_count: 4 }, kpis: { open: 3, overdue: 1 } },
    CAL: { devices: 10, pendingTasks: 2, expired: 1, due30: 1, completed: 8 },
    LEGAL: { regulations: 20, pendingVerification: 2, pendingApplicability: 1, activeIssues: 1, verified: 18 }
  };
  keys.forEach((key) => {
    process.env[`PORTAL_${key}_SUMMARY_URL`] = `data:application/json,${encodeURIComponent(JSON.stringify(fixtures[key]))}`;
  });
  process.env.PORTAL_CAL_SUMMARY_URL = 'data:application/json,%7Bbroken';
  const fallback = keys.map((key) => ({
    appKey: key.toLowerCase(),
    metrics: { total: null, pending: null, risk: null, completed: null }
  }));
  const result = await loadIntegratedHealth(fallback, { id: 'u-1', roles: ['employee'] });
  assert.equal(result.items.length, 7);
  assert.equal(result.items.find((item) => item.appKey === 'qms').metrics.completed, 1);
  assert.equal(result.items.find((item) => item.appKey === 'cal').sourceStatus, 'unavailable');
  assert.equal(result.items.filter((item) => item.sourceStatus === 'ready').length, 6);
  const runtime = integrationConfiguration(keys.map((key) => ({ key: key.toLowerCase() })));
  assert.equal(runtime.find((item) => item.appKey === 'qms').summaryState.status, 'ready');
  assert.equal(runtime.find((item) => item.appKey === 'cal').summaryState.status, 'unavailable');
  restoreEnvironment(snapshot);
});

test('legal summary maps verified records as completed business objects', () => {
  assert.deepEqual(normalizeLegal({ regulations: 30, pendingVerification: 3, pendingApplicability: 2, activeIssues: 1, verified: 27 }), { total: 30, pending: 5, risk: 1, completed: 27 });
});

test('ysp summary derives task totals without inventing risk values', () => {
  assert.deepEqual(normalizeYsp({ state: { tasks: [{ status: 'done' }, { status: 'open' }, { status: 'completed' }] } }), { total: 3, pending: 1, risk: null, completed: 2 });
});

test('business metrics use source-specific names and source-provided values', () => {
  assert.deepEqual(
    normalizeBusinessMetrics(
      'dcc',
      {
        returnedToCurrentUser: 2,
        attention: { pendingApproval: 3 },
        metrics: { total: 12, pending: 5, risk: null, completed: 7 }
      }
    ),
    [
      { key: 'visibleDocuments', label: '可见文件', value: 12, unit: '份', tone: 'neutral' },
      { key: 'approvedDocuments', label: '已批准文件', value: 7, unit: '份', tone: 'success' },
      { key: 'processingDocuments', label: '流程处理中', value: 5, unit: '份', tone: 'attention' },
      { key: 'pendingReview', label: '待我审核', value: 3, unit: '份', tone: 'attention' },
      { key: 'returnedToMe', label: '退回给我', value: 2, unit: '份', tone: 'danger' }
    ]
  );
  assert.deepEqual(
    normalizeBusinessMetrics(
      'legal',
      {
        regulations: 30,
        verified: 27,
        verificationRate: 90,
        pendingVerification: 3,
        pendingApplicability: 2,
        activeIssues: 1,
        changes: 4
      },
      { total: 30, pending: 5, risk: 1, completed: 27 }
    ).map(({ label, value, unit }) => ({ label, value, unit })),
    [
      { label: '法规台账', value: 30, unit: '项' },
      { label: '核验完成率', value: 90, unit: '%' },
      { label: '待核验法规', value: 3, unit: '项' },
      { label: '待适用判定', value: 2, unit: '项' },
      { label: '未关闭问题', value: 1, unit: '项' },
      { label: '法规变更', value: 4, unit: '项' }
    ]
  );
});

test('task adapter normalizes source items and rejects external deep links', async () => {
  const previous = process.env.PORTAL_QMS_TASKS_URL;
  const previousForward = process.env.PORTAL_FORWARD_IDENTITY;
  process.env.PORTAL_QMS_TASKS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({ tasks: [{ id: 7, title: '质量审核', status: 'open', url: 'https://example.com/unsafe' }] }))}`;
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  const result = await loadIntegratedTasks([{ key: 'qms', homeUrl: '/qms/' }], { id: 'u-1', roles: ['employee'] });
  assert.deepEqual(result.items, [{
    id: 'qms:7',
    appKey: 'qms',
    title: '质量审核',
    meta: 'open',
    state: 'ready',
    url: '/qms/',
    attention: {
      overdue: null,
      dueToday: null,
      pendingApproval: null,
      pendingVerification: null
    }
  }]);
  if (previous == null) delete process.env.PORTAL_QMS_TASKS_URL;
  else process.env.PORTAL_QMS_TASKS_URL = previous;
  if (previousForward == null) delete process.env.PORTAL_FORWARD_IDENTITY;
  else process.env.PORTAL_FORWARD_IDENTITY = previousForward;
});

test('qms task adapter builds case deep link and per-task workflow attention', async () => {
  const previous = process.env.PORTAL_QMS_TASKS_URL;
  const previousForward = process.env.PORTAL_FORWARD_IDENTITY;
  process.env.PORTAL_QMS_TASKS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({ items: [{ id: 9, title: '独立验证', task_kind: 'quality_verification' }] }))}`;
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  const result = await loadIntegratedTasks([{ key: 'qms', homeUrl: '/qms/' }], { id: 'u-1', roles: ['employee'] });
  assert.equal(result.items[0].url, '/qms/?portal=portal-v2#/cases/9');
  assert.deepEqual(result.items[0].attention, {
    overdue: null,
    dueToday: null,
    pendingApproval: 0,
    pendingVerification: 1
  });
  if (previous == null) delete process.env.PORTAL_QMS_TASKS_URL;
  else process.env.PORTAL_QMS_TASKS_URL = previous;
  if (previousForward == null) delete process.env.PORTAL_FORWARD_IDENTITY;
  else process.env.PORTAL_FORWARD_IDENTITY = previousForward;
});

test('ysp task adapter preserves the business object in the embedded handoff link', async () => {
  const environmentKeys = ['PORTAL_YSP_TASKS_URL', 'PORTAL_FORWARD_IDENTITY', 'PORTAL_MODE'];
  const snapshot = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  process.env.PORTAL_YSP_TASKS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({
    items: [
      { id: 'task-7', title: '补齐迎审资料', task_kind: 'preparation', url: '/ysp/#tasks' },
      { id: 'issue:issue-9', title: '关闭审核问题', task_kind: 'verification', url: '/ysp/#issues' }
    ]
  }))}`;
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  delete process.env.PORTAL_MODE;
  const result = await loadIntegratedTasks(
    [{ key: 'ysp', homeUrl: '/ysp-preview/#/dashboard' }],
    { id: 'u-1', roles: ['employee'] }
  );
  assert.equal(result.items[0].url, '/ysp-preview/#/tasks?task=task-7');
  assert.equal(result.items[1].url, '/ysp-preview/#/issues?issue=issue-9');
  restoreEnvironment(snapshot);
});

test('local integrated YSP task links keep the new hash route and object selector', async () => {
  const environmentKeys = [
    'PORTAL_MODE',
    'PORTAL_YSP_TASKS_URL',
    'PORTAL_FORWARD_IDENTITY'
  ];
  const snapshot = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  process.env.PORTAL_MODE = 'local-integrated';
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  process.env.PORTAL_YSP_TASKS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({
    items: [{ id: 'task-7', title: '补齐体系资料', task_kind: 'preparation' }]
  }))}`;
  const result = await loadIntegratedTasks(
    [{ key: 'ysp', homeUrl: 'http://127.0.0.1:3222/ysp/#/dashboard' }],
    { id: 'u-1', roles: ['employee'] }
  );
  assert.equal(result.items[0].url, 'http://127.0.0.1:3222/ysp/#/tasks?task=task-7');
  restoreEnvironment(snapshot);
});

test('local integrated task links open the matching local application', async () => {
  const environmentKeys = [
    'PORTAL_MODE',
    'PORTAL_QMS_TASKS_URL',
    'PORTAL_FORWARD_IDENTITY',
    'PORTAL_LOCAL_QMS_ROOT_URL'
  ];
  const snapshot = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  process.env.PORTAL_MODE = 'local-integrated';
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  process.env.PORTAL_LOCAL_QMS_ROOT_URL = 'http://127.0.0.1:4173/qms/';
  process.env.PORTAL_QMS_TASKS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({
    items: [{ id: 12, title: '独立验证', url: '/qms/?portal=portal-v2#/cases/12' }]
  }))}`;
  const result = await loadIntegratedTasks(
    [{ key: 'qms', homeUrl: 'http://127.0.0.1:4173/qms/?portal=portal-v2#/dashboard' }],
    { id: 'u-1', roles: ['employee'] }
  );
  assert.equal(result.items[0].url, 'http://127.0.0.1:4173/qms/?portal=portal-v2#/cases/12');
  restoreEnvironment(snapshot);
});

test('task requests forward the complete trusted Portal identity to same-origin adapters', async (context) => {
  let receivedHeaders = {};
  const upstream = createServer((request, response) => {
    receivedHeaders = request.headers;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ items: [{ id: 3, title: '责任确认' }] }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  context.after(() => upstream.close());
  const { port } = upstream.address();
  const environmentKeys = ['PORTAL_UPSTREAM_ORIGIN', 'PORTAL_QMS_TASKS_URL', 'PORTAL_FORWARD_IDENTITY'];
  const snapshot = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  process.env.PORTAL_UPSTREAM_ORIGIN = `http://127.0.0.1:${port}`;
  process.env.PORTAL_QMS_TASKS_URL = '/tasks';
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  await loadIntegratedTasks([{ key: 'qms', homeUrl: '/qms/' }], {
    id: 'u-9',
    displayName: '验收用户',
    department: '质量部',
    roles: ['employee', 'manager'],
    apps: ['qms']
  });
  assert.equal(receivedHeaders['x-portal-user-id'], 'u-9');
  assert.equal(decodeURIComponent(receivedHeaders['x-portal-display-name']), '验收用户');
  assert.equal(decodeURIComponent(receivedHeaders['x-portal-department']), '质量部');
  assert.equal(receivedHeaders['x-portal-roles'], 'employee,manager');
  assert.equal(receivedHeaders['x-portal-apps'], 'qms');
  restoreEnvironment(snapshot);
});

test('notification adapter isolates configuration and preserves safe source links', async () => {
  const previous = process.env.PORTAL_LEGAL_NOTIFICATIONS_URL;
  const previousForward = process.env.PORTAL_FORWARD_IDENTITY;
  process.env.PORTAL_LEGAL_NOTIFICATIONS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({ notifications: [{ id: 'n1', title: '法规更新', message: '待确认适用性', link: '/legal/#/changes' }] }))}`;
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  const apps = [{ key: 'legal', homeUrl: '/legal/' }];
  const result = await loadIntegratedNotifications(apps, { id: 'u-1', roles: ['employee'] });
  assert.equal(result.items[0].url, '/legal/#/changes');
  assert.equal(integrationConfiguration(apps)[0].notifications, true);
  if (previous == null) delete process.env.PORTAL_LEGAL_NOTIFICATIONS_URL;
  else process.env.PORTAL_LEGAL_NOTIFICATIONS_URL = previous;
  if (previousForward == null) delete process.env.PORTAL_FORWARD_IDENTITY;
  else process.env.PORTAL_FORWARD_IDENTITY = previousForward;
});

test('collection adapter exposes unsupported capability instead of reporting a false ready state', async () => {
  const previous = process.env.PORTAL_CCC_NOTIFICATIONS_URL;
  const previousForward = process.env.PORTAL_FORWARD_IDENTITY;
  process.env.PORTAL_CCC_NOTIFICATIONS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({ supported: false, items: [] }))}`;
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  const apps = [{ key: 'ccc', homeUrl: '/ccc/' }];
  const result = await loadIntegratedNotifications(apps, { id: 'u-1', apps: ['ccc'] });
  assert.deepEqual(result.items, []);
  assert.equal(result.sources[0].status, 'unsupported');
  assert.equal(result.updatedAt, null);
  assert.equal(integrationConfiguration(apps)[0].notificationsState.status, 'unsupported');
  if (previous == null) delete process.env.PORTAL_CCC_NOTIFICATIONS_URL;
  else process.env.PORTAL_CCC_NOTIFICATIONS_URL = previous;
  if (previousForward == null) delete process.env.PORTAL_FORWARD_IDENTITY;
  else process.env.PORTAL_FORWARD_IDENTITY = previousForward;
});

test('date-only due dates mean the whole day and 体系管理 type/status map to approval and verification', async () => {
  const day = (offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const saved = {
    qsa: process.env.PORTAL_QSA_TASKS_URL,
    ysp: process.env.PORTAL_YSP_TASKS_URL,
    forward: process.env.PORTAL_FORWARD_IDENTITY
  };
  process.env.PORTAL_FORWARD_IDENTITY = '1';
  process.env.PORTAL_QSA_TASKS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({ items: [
    { id: 'today', title: '今天截止', status: 'in_progress', due_at: day(0), task_kind: 'audit' },
    { id: 'late', title: '昨天截止', status: 'in_progress', due_at: day(-1), task_kind: 'approval' }
  ] }))}`;
  process.env.PORTAL_YSP_TASKS_URL = `data:application/json,${encodeURIComponent(JSON.stringify({ generatedAt: 'x', items: [
    { type: 'TASK', id: 't1', title: '审核任务', status: 'SUBMITTED', dueOn: null, overdue: false },
    { type: 'ISSUE', id: 'i1', title: '待验证问题', status: 'PENDING_VERIFICATION', dueOn: day(-2), overdue: true },
    { type: 'TASK', id: 't2', title: '进行中任务', status: 'IN_PROGRESS', dueOn: day(3), overdue: false }
  ] }))}`;
  const result = await loadIntegratedTasks([{ key: 'qsa', homeUrl: '/qsa/' }, { key: 'ysp', homeUrl: '/ysp/' }], { id: 'u-1', roles: ['employee'] });
  const byId = Object.fromEntries(result.items.map((item) => [item.id, item.attention]));
  assert.deepEqual(byId['qsa:today'], { overdue: 0, dueToday: 1, pendingApproval: 0, pendingVerification: 0 });
  assert.deepEqual(byId['qsa:late'], { overdue: 1, dueToday: 0, pendingApproval: 1, pendingVerification: 0 });
  assert.deepEqual(byId['ysp:t1'], { overdue: 0, dueToday: null, pendingApproval: 1, pendingVerification: 0 });
  assert.deepEqual(byId['ysp:i1'], { overdue: 1, dueToday: 0, pendingApproval: 0, pendingVerification: 1 });
  assert.deepEqual(byId['ysp:t2'], { overdue: 0, dueToday: 0, pendingApproval: 0, pendingVerification: 0 });
  for (const [key, name] of [['qsa', 'PORTAL_QSA_TASKS_URL'], ['ysp', 'PORTAL_YSP_TASKS_URL'], ['forward', 'PORTAL_FORWARD_IDENTITY']]) {
    if (saved[key] == null) delete process.env[name];
    else process.env[name] = saved[key];
  }
});

test('summary highlights pass 体系管理 evidence gaps through and skip items the tasks endpoint already sends', () => {
  const payload = { attention: [
    { type: 'TASK', id: 't1', title: '已在待办里的任务', url: '/ysp/#/tasks?task=t1' },
    { type: 'EVIDENCE_GAP', id: 'p1:r1', projectName: '2026 年度内审', title: '管理评审记录', status: 'MISSING', url: '/ysp/#/project-evidence?project=p1&requirement=r1' },
    { type: 'EVIDENCE_GAP', id: 'p1:r2', projectName: '2026 年度内审', title: '外部链接', url: 'https://example.com/x' }
  ] };
  assert.deepEqual(summaryHighlights('ysp', payload), [
    { id: 'ysp:p1:r1', title: '缺少资料：管理评审记录', meta: '2026 年度内审', url: '/ysp/#/project-evidence?project=p1&requirement=r1' },
    { id: 'ysp:p1:r2', title: '缺少资料：外部链接', meta: '2026 年度内审', url: null }
  ]);
  assert.deepEqual(summaryHighlights('qsa', { attention: { overdue: 1 } }), []);
});
