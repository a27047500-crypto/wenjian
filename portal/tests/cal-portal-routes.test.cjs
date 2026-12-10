'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildPortalNotifications,
  buildPortalSummary,
  buildPortalTasks,
  portalIdentity,
  registerPortalRoutes
} = require('../server/cal-portal-routes.cjs');

const state = {
  users: [
    { id: 'U1', username: 'active', name: '在用账号', status: '启用' },
    { id: 'U2', username: 'disabled', name: '禁用账号', status: '禁用' }
  ],
  departments: [{ id: 'D1', name: '质量管理部' }],
  vendors: [{ id: 'V1', name: '计量机构' }],
  devices: [
    { id: 'E1', code: 'CAL-001', name: '压力表', deptId: 'D1', status: '在用', lastCalDate: '2025-12-01', nextCalDate: '2026-07-20' },
    { id: 'E2', code: 'CAL-002', name: '温度计', deptId: 'D1', status: '送校中', lastCalDate: '2026-01-02', nextCalDate: '2026-08-01' },
    { id: 'E3', code: 'CAL-003', name: '报废设备', deptId: 'D1', status: '报废', nextCalDate: '2020-01-01' }
  ],
  tasks: [
    { id: 'T1', batchNo: 'SJ-001', vendorId: 'V1', deviceIds: ['E2'], status: '校准中', expectedReturnDate: '2026-07-22', sentDate: '2026-07-01', totalCost: 500 },
    { id: 'T2', batchNo: 'SJ-002', vendorId: 'V1', deviceIds: ['E1'], status: '已完成', expectedReturnDate: '2026-07-01', actualReturnDate: '2026-07-02', totalCost: 800 }
  ],
  certs: [{ id: 'C1' }]
};

const now = new Date('2026-07-23T10:00:00+08:00');

test('CAL portal summary uses live date and excludes scrapped devices from due risk', () => {
  assert.deepEqual(buildPortalSummary(state, now), {
    devices: 3,
    inUse: 1,
    sending: 1,
    expired: 1,
    due30: 1,
    completed: 2,
    monthCost: 1300,
    vendors: 1,
    certs: 1,
    tasks: 2,
    pendingTasks: 1
  });
});

test('CAL portal tasks return only active calibration batches with safe deep links', () => {
  const items = buildPortalTasks(state, now);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'T1');
  assert.equal(items[0].status, 'open');
  assert.equal(items[0].attention.overdue, 1);
  assert.equal(items[0].url, '/cal/#/tasks/T1');
});

test('CAL portal notifications match the same due-risk scope as summary', () => {
  const items = buildPortalNotifications(state, now);
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((item) => item.severity), ['danger', 'warning']);
  assert.match(items[0].message, /1 台设备/u);
  assert.match(items[1].message, /1 台设备/u);
  assert.ok(items.every((item) => item.url === '/cal/#/alerts'));
});

test('CAL portal identity accepts active source accounts or Portal administrators only', () => {
  assert.equal(portalIdentity({
    'x-portal-user-id': 'active',
    'x-portal-apps': 'cal'
  }, state).allowed, true);
  assert.equal(portalIdentity({
    'x-portal-user-id': 'disabled',
    'x-portal-apps': 'cal'
  }, state).allowed, false);
  assert.equal(portalIdentity({
    'x-portal-user-id': 'portal-admin',
    'x-portal-roles': 'portal_admin',
    'x-portal-apps': 'cal'
  }, state).allowed, true);
  assert.equal(portalIdentity({
    'x-portal-user-id': 'active',
    'x-portal-apps': 'qms'
  }, state).allowed, false);
});

test('CAL portal routes require API key middleware before identity and data handlers', () => {
  const routes = [];
  const app = { get: (...args) => routes.push(args) };
  registerPortalRoutes(app, {
    requireApiKey: function requireApiKey() {},
    ensureState: () => state,
    now: () => now
  });
  assert.deepEqual(routes.map((route) => route[0]), [
    '/portal/summary',
    '/portal/tasks',
    '/portal/notifications'
  ]);
  assert.ok(routes.every((route) => route.length === 4));
});
