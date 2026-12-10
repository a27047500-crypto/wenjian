'use strict';

const openTaskStatuses = new Set(['待送出', '已送出', '校准中', '已返回']);
const terminalDeviceStatuses = new Set(['报废']);

function numberDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dayDifference(value, now = new Date()) {
  const date = numberDate(value);
  if (!date) return null;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((target - start) / 86400000);
}

function decodeHeader(value) {
  try {
    return decodeURIComponent(String(value || '').trim());
  } catch {
    return String(value || '').trim();
  }
}

function headerList(value) {
  return String(value || '')
    .split(',')
    .map(decodeHeader)
    .map((item) => item.toLowerCase())
    .filter(Boolean);
}

function portalIdentity(headers = {}, state = {}) {
  const get = (name) => headers[name] ?? headers[name.toLowerCase()] ?? '';
  const userId = decodeHeader(get('X-Portal-User-Id'));
  const displayName = decodeHeader(get('X-Portal-Display-Name'));
  const roles = headerList(get('X-Portal-Roles'));
  const apps = headerList(get('X-Portal-Apps'));
  if (!userId) return { allowed: false, reason: 'missing_portal_identity' };
  if (apps.length && !apps.includes('cal')) return { allowed: false, reason: 'cal_not_authorized' };

  const portalAdmin = roles.some((role) => ['portal_admin', 'super_admin', 'admin'].includes(role));
  const account = (state.users || []).find((user) => {
    if (String(user.status || '') === '禁用') return false;
    return [user.id, user.username, user.name].some((value) => {
      const text = String(value || '').trim();
      return text && (text === userId || text === displayName);
    });
  });
  if (!portalAdmin && !account) return { allowed: false, reason: 'cal_account_not_mapped' };
  return { allowed: true, account: account || null, portalAdmin };
}

function buildPortalSummary(state = {}, now = new Date()) {
  const devices = state.devices || [];
  const tasks = state.tasks || [];
  const activeDevices = devices.filter((device) => !terminalDeviceStatuses.has(String(device.status || '')));
  const differences = activeDevices.map((device) => dayDifference(device.nextCalDate, now));
  const monthKey = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0')
  ].join('-');
  const monthCost = tasks
    .filter((task) => String(task.actualReturnDate || task.sentDate || '').startsWith(monthKey))
    .reduce((sum, task) => sum + (Number(task.totalCost) || 0), 0);
  return {
    devices: devices.length,
    inUse: devices.filter((device) => device.status === '在用').length,
    sending: devices.filter((device) => device.status === '送校中').length,
    expired: differences.filter((value) => value != null && value < 0).length,
    due30: differences.filter((value) => value != null && value >= 0 && value <= 30).length,
    completed: devices.filter((device) => Boolean(device.lastCalDate)).length,
    monthCost,
    vendors: (state.vendors || []).length,
    certs: (state.certs || []).length,
    tasks: tasks.length,
    pendingTasks: tasks.filter((task) => openTaskStatuses.has(String(task.status || ''))).length
  };
}

function buildPortalTasks(state = {}, now = new Date()) {
  const vendors = new Map((state.vendors || []).map((vendor) => [String(vendor.id), vendor]));
  return (state.tasks || [])
    .filter((task) => openTaskStatuses.has(String(task.status || '')))
    .map((task, index) => {
      const id = String(task.id || task.batchNo || index);
      const batchNo = String(task.batchNo || id);
      const statusText = String(task.status || '待处理');
      const deviceCount = Array.isArray(task.deviceIds) ? task.deviceIds.length : 0;
      const vendor = vendors.get(String(task.vendorId || ''));
      const due = task.expectedReturnDate || null;
      const dueDays = dayDifference(due, now);
      return {
        id,
        title: `送检批次 ${batchNo}`,
        meta: [statusText, vendor?.name, `${deviceCount} 台设备`].filter(Boolean).join(' · '),
        status: 'open',
        statusText,
        task_kind: 'calibration',
        due_at: due,
        attention: {
          overdue: dueDays == null ? null : Number(dueDays < 0),
          dueToday: dueDays == null ? null : Number(dueDays === 0),
          pendingApproval: 0,
          pendingVerification: 0
        },
        url: `/cal/#/tasks/${encodeURIComponent(id)}`
      };
    });
}

function buildPortalNotifications(state = {}, now = new Date()) {
  const riskDevices = (state.devices || [])
    .filter((device) => !terminalDeviceStatuses.has(String(device.status || '')))
    .map((device) => {
      const dueDays = dayDifference(device.nextCalDate, now);
      return dueDays != null && dueDays <= 30 ? { device, dueDays } : null;
    })
    .filter(Boolean);
  const expired = riskDevices.filter((item) => item.dueDays < 0);
  const due30 = riskDevices.filter((item) => item.dueDays >= 0);
  const updatedAt = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')
  ].join('-');
  return [
    expired.length ? {
      id: 'cal-expired',
      title: 'CAL 设备校准超期',
      message: `${expired.length} 台设备已超过校准日期，请进入 CAL 预警中心处理`,
      severity: 'danger',
      read: false,
      createdAt: updatedAt,
      url: '/cal/#/alerts'
    } : null,
    due30.length ? {
      id: 'cal-due-30',
      title: 'CAL 设备即将到期',
      message: `${due30.length} 台设备将在 30 天内到期，请进入 CAL 预警中心查看`,
      severity: 'warning',
      read: false,
      createdAt: updatedAt,
      url: '/cal/#/alerts'
    } : null
  ].filter(Boolean);
}

function registerPortalRoutes(app, { requireApiKey, ensureState, now = () => new Date() }) {
  const authorize = (req, res, next) => {
    const identity = portalIdentity(req.headers || {}, ensureState());
    if (!identity.allowed) return res.status(403).json({ error: identity.reason });
    req.portalIdentity = identity;
    next();
  };

  app.get('/portal/summary', requireApiKey, authorize, (req, res) => {
    res.json(buildPortalSummary(ensureState(), now()));
  });
  app.get('/portal/tasks', requireApiKey, authorize, (req, res) => {
    res.json({ items: buildPortalTasks(ensureState(), now()) });
  });
  app.get('/portal/notifications', requireApiKey, authorize, (req, res) => {
    res.json({ items: buildPortalNotifications(ensureState(), now()) });
  });
}

module.exports = {
  buildPortalNotifications,
  buildPortalSummary,
  buildPortalTasks,
  portalIdentity,
  registerPortalRoutes
};
