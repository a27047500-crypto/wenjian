import { normalizeYspSummaryMetrics, normalizeYspSummaryBusinessMetrics } from './ysp-summary-metrics.mjs';

const metricKeys = ['total', 'pending', 'risk', 'completed'];
const attentionKeys = ['overdue', 'dueToday', 'pendingApproval', 'pendingVerification'];
const terminalStatuses = new Set([
  'done', 'completed', 'closed', 'verified', 'archived', 'approved',
  '已完成', '已关闭', '已归档', '已发布', '有效'
]);
const approvalKinds = new Set([
  'approval', 'review', 'classification', 'dispute_resolution',
  'rca_review', 'action_review', 'closure_review'
]);
const verificationKinds = new Set([
  'verification', 'quality_verification', 'short_verification', 'long_verification'
]);
const integrationRuntime = new Map();

function recordIntegrationState(appKey, kind, status) {
  const current = integrationRuntime.get(appKey) || {};
  integrationRuntime.set(appKey, {
    ...current,
    [kind]: { status, checkedAt: new Date().toISOString() }
  });
}

function integrationState(appKey, kind, configured) {
  if (!configured) return { status: 'unconfigured', checkedAt: null };
  return integrationRuntime.get(appKey)?.[kind] || { status: 'unchecked', checkedAt: null };
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function addKnown(...values) {
  const known = values.map(numberOrNull).filter((value) => value != null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
}

function firstArray(...values) {
  return values.find(Array.isArray);
}

function parseObject(value) {
  if (value && typeof value === 'object') return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function statusOf(item = {}) {
  return String(item.workflow?.status ?? item.task_status ?? item.status ?? '').trim().toLowerCase();
}

function isTerminal(item = {}) {
  return terminalStatuses.has(statusOf(item));
}

export function normalizeGeneric(payload = {}) {
  const source = payload.metrics || payload.data?.metrics || payload;
  return Object.fromEntries(metricKeys.map((key) => [key, numberOrNull(source[key])]));
}

function isIssuedDocument(item) {
  return ['issued', '已发行'].includes(statusOf(item));
}

export function normalizeDcc(payload = {}) {
  if (payload.metrics || payload.data?.metrics) {
    const metrics = normalizeGeneric(payload);
    // Older services counted approval as completion; only an explicit issue count is comparable.
    const issued = numberOrNull((payload.data ?? payload).issuedDocuments);
    return { ...metrics, completed: issued,
      pending: issued == null || metrics.total == null ? null : Math.max(0, metrics.total - issued) };
  }
  const documents = firstArray(payload.items, payload.documents, payload.data?.items, payload.data?.documents);
  if (!documents) return Object.fromEntries(metricKeys.map((key) => [key, null]));
  const completed = documents.filter(isIssuedDocument).length;
  return {
    total: documents.length,
    pending: Math.max(0, documents.length - completed),
    risk: null,
    completed
  };
}

export function normalizeQsa(payload = {}) {
  if (payload.metrics || payload.data?.metrics) return normalizeGeneric(payload);
  const audits = firstArray(payload.audits, payload.data?.audits);
  if (!audits) return Object.fromEntries(metricKeys.map((key) => [key, null]));
  const completed = audits.filter(isTerminal).length;
  return {
    total: audits.length,
    pending: Math.max(0, audits.length - completed),
    risk: null,
    completed
  };
}

export function normalizeCcc(payload = {}) {
  if (payload.metrics || payload.data?.metrics) return normalizeGeneric(payload);
  const state = parseObject(payload.state ?? payload.data?.state ?? payload);
  const projects = firstArray(state.projects, payload.projects);
  if (!projects) return Object.fromEntries(metricKeys.map((key) => [key, null]));
  const completed = projects.filter((project) => project.finishedAt || isTerminal(project)).length;
  return {
    total: projects.length,
    pending: Math.max(0, projects.length - completed),
    risk: numberOrNull(payload.risk ?? payload.data?.risk),
    completed
  };
}

export function normalizeQms(payload = {}) {
  if (payload.metrics?.total != null || payload.data?.metrics?.total != null) return normalizeGeneric(payload);
  const source = payload.data ?? payload;
  const total = numberOrNull(source.scope?.case_count ?? source.total);
  const pending = numberOrNull(source.kpis?.open ?? source.case_situation?.kpis?.open ?? source.pending);
  const risk = numberOrNull(source.kpis?.overdue ?? source.case_situation?.kpis?.overdue ?? source.risk);
  return {
    total,
    pending,
    risk,
    completed: total != null && pending != null ? Math.max(0, total - pending) : numberOrNull(source.completed)
  };
}

export function normalizeCal(payload = {}) {
  if (payload.metrics || payload.data?.metrics) return normalizeGeneric(payload);
  return {
    total: numberOrNull(payload.devices),
    pending: numberOrNull(payload.pendingTasks),
    risk: addKnown(payload.expired, payload.due30),
    completed: numberOrNull(payload.completed)
  };
}

export function normalizeLegal(payload = {}) {
  if (payload.metrics || payload.data?.metrics) return normalizeGeneric(payload);
  return {
    total: numberOrNull(payload.regulations),
    pending: addKnown(payload.pendingVerification, payload.pendingApplicability),
    risk: numberOrNull(payload.activeIssues),
    completed: numberOrNull(payload.verified)
  };
}

export function normalizeYsp(payload = {}) {
  const summaryMetrics = normalizeYspSummaryMetrics(payload);
  if (summaryMetrics) return summaryMetrics;
  if (payload.metrics || payload.data?.metrics) return normalizeGeneric(payload);
  const state = parseObject(payload.state ?? payload.data?.state ?? payload);
  if (!Array.isArray(state.tasks)) return Object.fromEntries(metricKeys.map((key) => [key, null]));
  const tasks = state.tasks;
  const completed = tasks.filter((task) => terminalStatuses.has(String(task.status || '').toLowerCase())).length;
  return {
    total: tasks.length,
    pending: Math.max(0, tasks.length - completed),
    risk: null,
    completed
  };
}

function resolveUrl(value, origin) {
  if (!value) return null;
  try {
    const resolved = new URL(value, origin);
    if (resolved.protocol === 'data:') return resolved.toString();
    if (!['http:', 'https:'].includes(resolved.protocol)) return null;
    const base = new URL(origin);
    if (resolved.origin !== base.origin && process.env.PORTAL_ALLOW_EXTERNAL_UPSTREAMS !== '1') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function safePortalPath(value, fallback) {
  const path = String(value || '');
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : fallback;
}

function localizePortalPath(value, key, fallback) {
  const safePath = safePortalPath(value, fallback);
  if (process.env.PORTAL_MODE !== 'local-integrated') return safePath;
  const localRoot = process.env[`PORTAL_LOCAL_${key.toUpperCase()}_ROOT_URL`];
  if (!localRoot) return fallback;
  const prefixes = {
    dcc: '/sop/',
    qsa: '/qsa/',
    ysp: '/ysp/',
    ccc: '/ccc/',
    qms: '/qms/',
    cal: '/cal/',
    legal: '/legal/'
  };
  const prefix = prefixes[key];
  if (!prefix || !safePath.startsWith(prefix)) return fallback;
  try {
    return new URL(safePath.slice(prefix.length), localRoot).toString();
  } catch {
    return fallback;
  }
}

async function fetchJson(url, headers = {}) {
  const controller = new AbortController();
  const configuredTimeout = Number(process.env.PORTAL_UPSTREAM_TIMEOUT_MS);
  const timeout = Number.isFinite(configuredTimeout)
    ? Math.min(15000, Math.max(500, configuredTimeout))
    : 4500;
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', ...headers },
      redirect: 'manual',
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`upstream_${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function genericSource(key, origin) {
  const prefix = `PORTAL_${key.toUpperCase()}`;
  const url = resolveUrl(process.env[`${prefix}_SUMMARY_URL`], origin);
  if (!url) return null;
  const token = process.env[`${prefix}_TOKEN`];
  const tokenHeader = process.env[`${prefix}_TOKEN_HEADER`] || 'X-Portal-Token';
  const normalizers = {
    dcc: normalizeDcc,
    qsa: normalizeQsa,
    ysp: normalizeYsp,
    ccc: normalizeCcc,
    qms: normalizeQms,
    cal: normalizeCal,
    legal: normalizeLegal
  };
  return { key, url, headers: token ? { [tokenHeader]: token } : {}, normalize: normalizers[key] || normalizeGeneric };
}

function sourceHeaders(key) {
  const upper = key.toUpperCase();
  if (key === 'ysp' && process.env.PORTAL_YSP_KEY) return { 'X-API-Key': process.env.PORTAL_YSP_KEY };
  if (key === 'cal' && process.env.PORTAL_CAL_KEY) return { 'X-API-Key': process.env.PORTAL_CAL_KEY };
  if (key === 'legal' && process.env.PORTAL_LEGAL_TOKEN) return { 'X-Portal-Token': process.env.PORTAL_LEGAL_TOKEN };
  const token = process.env[`PORTAL_${upper}_TOKEN`];
  const tokenHeader = process.env[`PORTAL_${upper}_TOKEN_HEADER`] || 'X-Portal-Token';
  return token ? { [tokenHeader]: token } : {};
}

function identityHeaders(identity) {
  if (process.env.PORTAL_FORWARD_IDENTITY !== '1' || !identity?.id) return {};
  return {
    'X-Portal-User-Id': encodeURIComponent(identity.id),
    'X-Portal-Display-Name': encodeURIComponent(identity.displayName || ''),
    'X-Portal-Department': encodeURIComponent(identity.department || ''),
    'X-Portal-Roles': (identity.roles || []).map(encodeURIComponent).join(','),
    'X-Portal-Apps': (identity.apps || []).map(encodeURIComponent).join(',')
  };
}

function sourceIdentity(key, identity) {
  if (!identity?.localIntegrated) return identity;
  const userId = String(process.env[`PORTAL_LOCAL_${key.toUpperCase()}_USER_ID`] || identity.id || '').trim();
  return {
    ...identity,
    id: userId,
    apps: [key]
  };
}

function collectionSource(key, kind, origin, identity) {
  if (!identity?.id || process.env.PORTAL_FORWARD_IDENTITY !== '1') return null;
  const url = resolveUrl(process.env[`PORTAL_${key.toUpperCase()}_${kind.toUpperCase()}_URL`], origin);
  return url ? { key, url, headers: { ...sourceHeaders(key), ...identityHeaders(sourceIdentity(key, identity)) } } : null;
}

function payloadItems(payload, kind) {
  const candidates = [
    payload?.items,
    payload?.[kind],
    payload?.data?.items,
    payload?.data?.[kind]
  ];
  return Array.isArray(payload) ? payload : candidates.find(Array.isArray);
}

function sourceDate(value, appKey) {
  if (value == null || value === '') return null;
  // The QMS database stores UTC timestamps without an explicit time-zone offset.
  const naiveUtc = appKey === 'qms' && typeof value === 'string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/u.test(value);
  const stamp = typeof value === 'number' && value < 1e12 ? value * 1000 : value;
  const date = new Date(naiveUtc ? `${value}Z` : stamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

const businessDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
});

// 体系管理 sends type TASK / ISSUE plus its own status instead of a task kind.
function yspTaskKind(item = {}) {
  const type = String(item.type ?? '').trim().toUpperCase();
  const status = String(item.status ?? '').trim().toUpperCase();
  if (type === 'TASK' && status === 'SUBMITTED') return 'review';
  if (type === 'ISSUE' && status === 'PENDING_VERIFICATION') return 'verification';
  return type ? type.toLowerCase() : '';
}

function taskAttention(item, appKey) {
  const source = item.attention || {};
  const rawDue = item.due_at ?? item.dueAt ?? item.dueOn ?? item.due_on ?? item.deadline;
  // QMS serializes its UTC database timestamps without an offset. QMS, QSA and
  // YSP compare dates to the UTC day in their own task/summary endpoints.
  const due = sourceDate(rawDue, appKey);
  const now = new Date();
  const sourceDay = ['qms', 'qsa', 'ysp'].includes(appKey) ? (date) => date.toISOString().slice(0, 10) : businessDay.format;
  const today = sourceDay(now);
  // A bare date (供应商审核 auditEndDate, 体系管理 dueOn) means the whole calendar day:
  // overdue only from the next day on, never "overdue and due today" at once.
  const dateOnly = typeof rawDue === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(rawDue.trim());
  const dueDay = dateOnly ? rawDue.trim() : (due ? sourceDay(due) : null);
  const open = !(appKey === 'dcc' ? (isIssuedDocument(item) || ['closed', 'done', 'completed'].includes(statusOf(item))) : isTerminal(item));
  const pastDue = dateOnly ? dueDay < today : (due ? due < now : null);
  const kind = String(item.task_kind ?? item.taskKind ?? item.kind ?? yspTaskKind(item)).trim().toLowerCase();
  const knownKind = Boolean(kind);
  return {
    overdue: numberOrNull(source.overdue ?? item.overdue) ?? (due ? Number(pastDue && open) : null),
    dueToday: numberOrNull(source.dueToday ?? source.due_today) ?? (due ? Number(dueDay === today && open) : null),
    pendingApproval: numberOrNull(source.pendingApproval ?? source.pending_approval) ?? (knownKind ? Number(approvalKinds.has(kind)) : null),
    pendingVerification: numberOrNull(source.pendingVerification ?? source.pending_verification) ?? (knownKind ? Number(verificationKinds.has(kind)) : null)
  };
}

function yspObjectDeepLink(fallbackUrl, view, objectParameter, objectId) {
  const fallbackText = String(fallbackUrl || '').trim();
  try {
    const absolute = /^[a-z][a-z\d+.-]*:/iu.test(fallbackText);
    const target = new URL(fallbackText, 'https://portal.invalid/');
    if (!['http:', 'https:'].includes(target.protocol)) return fallbackUrl;
    target.hash = `/${view}?${objectParameter}=${encodeURIComponent(objectId)}`;
    return absolute ? target.toString() : `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return fallbackUrl;
  }
}

function taskDeepLink(item, key, fallbackUrl) {
  const explicit = item.url ?? item.deepLink ?? item.link;
  if (key === 'ysp') {
    const sourceId = String(item.id ?? item.taskId ?? item.task_id ?? '').trim();
    if (sourceId) {
      const explicitText = String(explicit || '');
      const isIssue = sourceId.startsWith('issue:')
        || explicitText.includes('#issues')
        || explicitText.includes('#/issues')
        || String(item.type || '').toUpperCase() === 'ISSUE'
        || ['corrective', 'verification'].includes(String(item.task_kind ?? item.taskKind ?? '').trim().toLowerCase());
      const objectId = sourceId.replace(/^issue:/u, '');
      const view = isIssue ? 'issues' : 'tasks';
      const objectParameter = isIssue ? 'issue' : 'task';
      return yspObjectDeepLink(fallbackUrl, view, objectParameter, objectId);
    }
  }
  if (explicit) return localizePortalPath(explicit, key, fallbackUrl);
  if (key === 'qms') {
    const caseId = item.case_id ?? item.caseId ?? item.id;
    if (caseId != null && String(caseId).trim()) {
      return localizePortalPath(`/qms/?portal=portal-v2#/cases/${encodeURIComponent(String(caseId))}`, key, fallbackUrl);
    }
  }
  return fallbackUrl;
}

function normalizeTask(item, key, fallbackUrl, index) {
  const workflowTask = item.task_id ?? item.taskId;
  const id = key === 'qms' && workflowTask != null
    ? `task:${workflowTask}`
    : item.id ?? workflowTask ?? `row:${index}`;
  const title = item.title ?? item.name ?? item.subject;
  if (title == null || title === '') return null;
  return {
    id: key === 'ysp' && item.type === 'ISSUE' && !String(id).startsWith('issue:')
      ? `ysp:issue:${id}` : `${key}:${id}`,
    appKey: key,
    title: String(title),
    meta: String(item.meta ?? item.description ?? item.statusText ?? item.task_kind ?? item.taskKind ?? item.status ?? ''),
    state: 'ready',
    url: taskDeepLink(item, key, fallbackUrl),
    attention: taskAttention(item, key)
  };
}

function notificationDeepLink(item, key, fallbackUrl) {
  const explicit = item.url ?? item.deepLink ?? item.link;
  if (explicit) return localizePortalPath(explicit, key, fallbackUrl);
  if (key === 'qms') {
    const caseId = item.case_id ?? item.caseId;
    if (caseId != null && String(caseId).trim()) {
      return localizePortalPath(`/qms/?portal=portal-v2#/cases/${encodeURIComponent(String(caseId))}`, key, fallbackUrl);
    }
  }
  return fallbackUrl;
}

// Event time for the Portal activity timeline (ISO string or null).
function notificationTime(item, key) {
  const raw = item.time ?? item.createdAt ?? item.created_at ?? item.updatedAt ?? item.updated_at ?? item.at ?? item.date;
  return sourceDate(raw, key)?.toISOString() ?? null;
}

function notificationContent(item) {
  const raw = item.content ?? item.detailText ?? (typeof item.detail === 'string' ? item.detail : item.detail?.content);
  return raw == null ? '' : String(raw);
}

function notificationFields(item) {
  const raw = item.fields ?? item.details ?? (item.detail && typeof item.detail === 'object' ? item.detail.fields : null);
  const plain = (value) => value != null && value !== '' && typeof value !== 'object';
  if (Array.isArray(raw)) {
    return raw
      .map((field) => ({ label: String(field?.label ?? field?.name ?? field?.key ?? ''), value: plain(field?.value) ? String(field.value) : '' }))
      .filter((field) => field.label && field.value);
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw).filter(([, value]) => plain(value)).map(([label, value]) => ({ label, value: String(value) }));
  }
  return [];
}

function normalizeNotification(item, key, fallbackUrl, index) {
  const id = item.id ?? item.notificationId ?? item.notification_id ?? index;
  const title = item.title ?? item.name ?? item.subject;
  if (title == null || title === '') return null;
  return {
    id: `${key}:${id}`,
    appKey: key,
    title: String(title),
    body: String(item.body ?? item.message ?? item.description ?? ''),
    read: Boolean(item.read ?? item.isRead ?? item.is_read),
    time: notificationTime(item, key),
    url: notificationDeepLink(item, key, fallbackUrl),
    content: notificationContent(item),
    fields: notificationFields(item)
  };
}

function normalizeAttention(payload = {}) {
  const root = payload.data ?? payload;
  const source = root.attention || {};
  const myTasks = root.my_tasks || root.myTasks || {};
  return {
    overdue: numberOrNull(source.overdue ?? myTasks.overdue),
    dueToday: numberOrNull(source.dueToday ?? source.due_today ?? myTasks.dueToday ?? myTasks.due_today),
    pendingApproval: numberOrNull(source.pendingApproval ?? source.pending_approval ?? myTasks.pendingApproval ?? myTasks.pending_approval ?? myTasks.pending_review),
    pendingVerification: numberOrNull(source.pendingVerification ?? source.pending_verification ?? myTasks.pendingVerification ?? myTasks.pending_verification ?? myTasks.pending_verify)
  };
}

function businessMetric(key, label, value, unit, tone = 'neutral') {
  return { key, label, value: numberOrNull(value), unit, tone };
}

export function normalizeBusinessMetrics(appKey, payload = {}, metrics = null, attention = null) {
  const root = payload.data ?? payload;
  const normalizedMetrics = metrics || (appKey === 'dcc' ? normalizeDcc(payload) : normalizeGeneric(payload));
  const normalizedAttention = attention || normalizeAttention(payload);
  const metric = (key) => normalizedMetrics[key];
  const completionRate = metric('total')
    ? Math.round((metric('completed') || 0) / metric('total') * 100)
    : null;

  if (appKey === 'dcc') {
    return [
      businessMetric('visibleDocuments', '可见文件', metric('total'), '份'),
      businessMetric('approvedDocuments', '已批准待会签', root.approvedDocuments, '份', 'attention'),
      businessMetric('countersigningDocuments', '会签中', root.countersigningDocuments, '份', 'attention'),
      businessMetric('issuedDocuments', '已发行文件', metric('completed'), '份', 'success'),
      businessMetric('processingDocuments', '流程处理中', metric('pending'), '份', 'attention'),
      businessMetric('pendingReview', '待我审核', normalizedAttention.pendingApproval, '份', 'attention'),
      businessMetric('returnedToMe', '退回给我', root.returnedToCurrentUser, '份', 'danger')
    ];
  }
  if (appKey === 'qsa') {
    return [
      businessMetric('auditPlans', '审核计划', metric('total'), '项'),
      businessMetric('completedAudits', '已完成审核', metric('completed'), '项', 'success'),
      businessMetric('activeAudits', '执行中计划', metric('pending'), '项', 'attention'),
      businessMetric('overdueAudits', '逾期计划', normalizedAttention.overdue ?? metric('risk'), '项', 'danger'),
      businessMetric('pendingApproval', '待审批计划', normalizedAttention.pendingApproval, '项', 'attention')
    ];
  }
  if (appKey === 'ysp') {
    const summaryMetrics = normalizeYspSummaryBusinessMetrics(payload);
    if (summaryMetrics) return summaryMetrics;
    return [
      businessMetric('auditTasks', '迎审任务', metric('total'), '项'),
      businessMetric('closedTasks', '已闭环任务', metric('completed'), '项', 'success'),
      businessMetric('openTasks', '待完成任务', metric('pending'), '项', 'attention'),
      businessMetric('overdueTasks', '逾期任务', normalizedAttention.overdue ?? metric('risk'), '项', 'danger'),
      businessMetric('pendingVerification', '待验证问题', normalizedAttention.pendingVerification, '项', 'attention')
    ];
  }
  if (appKey === 'ccc') {
    return [
      businessMetric('certificationProjects', '认证项目', metric('total'), '项'),
      businessMetric('completionRate', '项目完成率', completionRate, '%', 'success'),
      businessMetric('activeProjects', '在办项目', metric('pending'), '项'),
      businessMetric('pendingScope', '待范围判定', normalizedAttention.pendingApproval, '项', 'attention')
    ];
  }
  if (appKey === 'qms') {
    return [
      businessMetric('nonconformities', '不符合项', metric('total'), '项'),
      businessMetric('openCases', '未关闭案件', metric('pending'), '项', 'attention'),
      businessMetric('closureRate', '案件闭环率', completionRate, '%', 'success'),
      businessMetric('overdueCases', '逾期未关闭', metric('risk'), '项', 'danger'),
      businessMetric('pendingVerification', '待验证任务', normalizedAttention.pendingVerification, '项', 'attention')
    ];
  }
  if (appKey === 'cal') {
    return [
      businessMetric('equipment', '设备台账', root.devices ?? metric('total'), '台'),
      businessMetric('pendingCalibration', '待校准设备', root.pendingTasks ?? metric('pending'), '台', 'attention'),
      businessMetric('dueEquipment', '临期或超期', addKnown(root.expired, root.due30) ?? metric('risk'), '台', 'danger'),
      businessMetric('completedCalibration', '已完成校准', root.completed ?? metric('completed'), '台', 'success')
    ];
  }
  if (appKey === 'legal') {
    const verificationRate = numberOrNull(root.verificationRate) ?? completionRate;
    return [
      businessMetric('regulations', '法规台账', root.regulations ?? metric('total'), '项'),
      businessMetric('verificationRate', '核验完成率', verificationRate, '%', 'success'),
      businessMetric('pendingVerification', '待核验法规', root.pendingVerification, '项', 'attention'),
      businessMetric('pendingApplicability', '待适用判定', root.pendingApplicability, '项', 'attention'),
      businessMetric('activeIssues', '未关闭问题', root.activeIssues ?? metric('risk'), '项', 'danger'),
      businessMetric('changes', '法规变更', root.changes, '项')
    ];
  }
  return [
    businessMetric('businessObjects', '业务对象', metric('total'), '项'),
    businessMetric('completed', '已完成', metric('completed'), '项', 'success'),
    businessMetric('pending', '进行中', metric('pending'), '项', 'attention'),
    businessMetric('risk', '业务风险', metric('risk'), '项', 'danger')
  ];
}

function configuredSources(origin) {
  const sources = ['dcc', 'qsa', 'ccc', 'qms'].map((key) => genericSource(key, origin)).filter(Boolean);
  if (process.env.PORTAL_YSP_KEY) {
    sources.push({ key: 'ysp', url: resolveUrl(process.env.PORTAL_YSP_SUMMARY_URL || '/ysp/api/state', origin), headers: { 'X-API-Key': process.env.PORTAL_YSP_KEY }, normalize: normalizeYsp });
  } else {
    const generic = genericSource('ysp', origin);
    if (generic) sources.push(generic);
  }
  if (process.env.PORTAL_CAL_KEY) {
    sources.push({ key: 'cal', url: resolveUrl(process.env.PORTAL_CAL_SUMMARY_URL || '/cal/api/summary', origin), headers: { 'X-API-Key': process.env.PORTAL_CAL_KEY }, normalize: normalizeCal });
  } else {
    const generic = genericSource('cal', origin);
    if (generic) sources.push(generic);
  }
  if (process.env.PORTAL_LEGAL_TOKEN) {
    sources.push({ key: 'legal', url: resolveUrl(process.env.PORTAL_LEGAL_SUMMARY_URL || '/legal/api/portal-summary', origin), headers: { 'X-Portal-Token': process.env.PORTAL_LEGAL_TOKEN }, normalize: normalizeLegal });
  } else {
    const generic = genericSource('legal', origin);
    if (generic) sources.push(generic);
  }
  return sources;
}

// Items a system's summary flags besides the user's own to-dos (体系管理: requirements
// still missing evidence in the projects the user can see). TASK / ISSUE entries are
// skipped because the same items already arrive through the tasks endpoint.
export function summaryHighlights(key, payload = {}) {
  const root = payload?.data ?? payload;
  if (!Array.isArray(root?.attention)) return [];
  return root.attention
    .filter((item) => item && typeof item === 'object' && !['TASK', 'ISSUE'].includes(String(item.type ?? '').toUpperCase()))
    .map((item, index) => {
      const title = item.title ?? item.name;
      if (title == null || title === '') return null;
      const gap = String(item.type ?? '').toUpperCase() === 'EVIDENCE_GAP';
      return {
        id: `${key}:${item.id ?? index}`,
        title: gap ? `缺少资料：${title}` : String(title),
        meta: String(item.projectName ?? item.meta ?? ''),
        url: item.url ? localizePortalPath(item.url, key, null) : null
      };
    })
    .filter(Boolean)
    .slice(0, 10);
}

export async function loadIntegratedHealth(fallbackItems = [], identity = null) {
  const origin = process.env.PORTAL_UPSTREAM_ORIGIN || 'http://127.0.0.1';
  const sources = configuredSources(origin);
  const sourceByKey = new Map(sources.map((source) => [source.key, source]));
  let successCount = 0;
  const attentionValues = Object.fromEntries(attentionKeys.map((key) => [key, []]));
  const items = await Promise.all(fallbackItems.map(async (fallback) => {
    const source = sourceByKey.get(fallback.appKey);
    const noData = { ...fallback, metrics: Object.fromEntries(metricKeys.map((key) => [key, null])), businessMetrics: [], highlights: [] };
    if (!source) {
      recordIntegrationState(fallback.appKey, 'summary', 'unconfigured');
      return { ...noData, sourceStatus: 'unconfigured' };
    }
    try {
      const payload = await fetchJson(source.url, {
        ...source.headers,
        ...identityHeaders(sourceIdentity(source.key, identity))
      });
      successCount += 1;
      recordIntegrationState(fallback.appKey, 'summary', 'ready');
      const attention = normalizeAttention(payload);
      attentionKeys.forEach((key) => {
        if (attention[key] != null) attentionValues[key].push(attention[key]);
      });
      const metrics = source.normalize(payload);
      return {
        ...fallback,
        metrics,
        businessMetrics: normalizeBusinessMetrics(source.key, payload, metrics, attention),
        highlights: summaryHighlights(source.key, payload),
        sourceStatus: 'ready'
      };
    } catch {
      recordIntegrationState(fallback.appKey, 'summary', 'unavailable');
      return { ...noData, sourceStatus: 'unavailable' };
    }
  }));
  const attention = Object.fromEntries(attentionKeys.map((key) => [
    key,
    attentionValues[key].length ? attentionValues[key].reduce((sum, value) => sum + value, 0) : null
  ]));
  return { items, attention, updatedAt: successCount ? new Date().toISOString() : null };
}

// Legacy activity APIs return everything the source lets this account browse.
const recipientFields = ['recipientUserId', 'recipientUserIds', 'recipient_user_id', 'recipient_user_ids'];

function includedNotification(item, { accountId, activity, personalSource }) {
  if (!item || typeof item !== 'object' || !accountId) return false;
  const addressed = recipientFields.filter((field) => Object.hasOwn(item, field));
  if (!addressed.length) return activity || personalSource;
  return addressed.every((field) => {
    const recipients = Array.isArray(item[field]) ? item[field] : [item[field]];
    return recipients.some((id) => (typeof id === 'string' || typeof id === 'number') && String(id) === accountId);
  });
}

function readCollection(app, kind, payload, audience = {}) {
  if (payload?.supported === false || payload?.data?.supported === false) return { status: 'unsupported' };
  if (payload?.ok === false || payload?.error) return { status: 'unavailable' };
  const entries = payloadItems(payload, kind);
  if (!entries) return { status: 'unavailable' };
  if (kind === 'notifications') {
    const items = [];
    let hasUnaddressedActivity = false;
    for (const [index, item] of entries.entries()) {
      if (item && typeof item === 'object' && !recipientFields.some(field => Object.hasOwn(item, field))) hasUnaddressedActivity = true;
      if (!includedNotification(item, audience)) continue;
      // Personal read receipts require a durable upstream identity, not a position in a list.
      if (!audience.activity && !String(item.id ?? item.notificationId ?? item.notification_id ?? '').trim()) continue;
      const record = normalizeNotification(item, app.key, app.homeUrl, index);
      if (record) items.push(record);
    }
    const activityOnly = !audience.activity && !audience.personalSource && !items.length && hasUnaddressedActivity;
    return { status: activityOnly ? 'activity-only' : 'ready', items };
  }
  const tasks = new Map();
  const reminders = new Map();
  let hasSummaryOnly = false;
  for (const [index, entry] of entries.entries()) {
    if (!entry || typeof entry !== 'object') return { status: 'unavailable' };
    const taskStatus = String(entry.task_status ?? entry.taskStatus ?? entry.status ?? '').toLowerCase();
    if (['completed', 'closed', 'cancelled', 'canceled', 'archived', 'verified', 'done'].includes(taskStatus)) continue;
    if (app.key === 'dcc' && (isIssuedDocument(entry) || taskStatus === 'issued')) continue;
    const task = normalizeTask(entry, app.key, app.homeUrl, index);
    if (!task) return { status: 'unavailable' };
    // DCC's plan-attention counts visible plans. A single plan can occur in both
    // buckets; the source gives neither distinct IDs nor personal assignments.
    const planReminder = app.key === 'dcc' && entry.id === 'plan-attention';
    const summary = entry.scope === 'summary' || entry.id === `${app.key}-work`
      || attentionKeys.some((key) => task.attention[key] > 1);
    if (planReminder || summary) {
      if (planReminder) task.title = '月度计划节点';
      reminders.set(task.id, task);
      if (!planReminder) hasSummaryOnly = true;
    } else {
      tasks.set(task.id, task);
    }
  }
  return { status: hasSummaryOnly && !tasks.size ? 'summary-only' : 'ready', items: [...tasks.values()], reminders: [...reminders.values()] };
}

function collectionResult(kind, groups, updatedAt) {
  return {
    items: groups.flatMap((group) => group.items || []),
    ...(kind === 'tasks' ? { reminders: groups.flatMap((group) => group.reminders || []) } : {}),
    sources: groups.map(({ appKey, status }) => ({ appKey, status })),
    updatedAt
  };
}

export function localCollection(kind, apps, state, identity = null, activity = false) {
  const groups = apps.map((app) => {
    const items = state[kind].filter((item) => item.appKey === app.key);
    const supported = kind !== 'tasks' || !state.unsupportedTaskApps?.includes(app.key);
    return { appKey: app.key, ...readCollection(app, kind, { supported, items }, { accountId: identity?.id, activity }) };
  });
  return collectionResult(kind, groups, null);
}

async function loadIntegratedCollection(kind, appItems = [], identity = null, activity = false) {
  const origin = process.env.PORTAL_UPSTREAM_ORIGIN || 'http://127.0.0.1';
  const groups = await Promise.all(appItems.map(async (app) => {
    const source = collectionSource(app.key, kind, origin, identity);
    let result = { status: 'unconfigured' };
    if (source) {
      try {
        // QMS authenticates the forwarded username, then queries its inbox by the
        // mapped local user ID. Its verified v1 contract omits recipient IDs on rows.
        const feedUrl = new URL(source.url);
        const personalSource = app.key === 'qms' && (
          feedUrl.pathname === '/qms/api/v1/portal/notifications' ||
          (feedUrl.origin === 'http://127.0.0.1:5001' && feedUrl.pathname === '/api/v1/portal/notifications')
        );
        const accountId = sourceIdentity(app.key, identity).id;
        const collectionUrl = new URL(source.url);
        if (kind === 'notifications' && app.key === 'dcc' && !activity) collectionUrl.searchParams.set('audience', 'personal');
        result = readCollection(app, kind, await fetchJson(collectionUrl.href, source.headers), { accountId, activity, personalSource });
      } catch {
        result = { status: 'unavailable' };
      }
    }
    recordIntegrationState(app.key, kind, result.status);
    return { appKey: app.key, ...result };
  }));
  const updatedAt = groups.some((group) => group.status === 'ready' || group.status === 'summary-only') ? new Date().toISOString() : null;
  return collectionResult(kind, groups, updatedAt);
}

export function loadIntegratedTasks(appItems = [], identity = null) {
  return loadIntegratedCollection('tasks', appItems, identity);
}

export function loadIntegratedNotifications(appItems = [], identity = null) {
  return loadIntegratedCollection('notifications', appItems, identity);
}

export function loadIntegratedActivity(appItems = [], identity = null) {
  return loadIntegratedCollection('notifications', appItems, identity, true);
}

export function integrationConfiguration(appItems = []) {
  const origin = process.env.PORTAL_UPSTREAM_ORIGIN || 'http://127.0.0.1';
  const summaries = new Set(configuredSources(origin).map((source) => source.key));
  return appItems.map((app) => {
    const summary = summaries.has(app.key);
    const tasks = process.env.PORTAL_FORWARD_IDENTITY === '1' && Boolean(process.env[`PORTAL_${app.key.toUpperCase()}_TASKS_URL`]);
    const notifications = process.env.PORTAL_FORWARD_IDENTITY === '1' && Boolean(process.env[`PORTAL_${app.key.toUpperCase()}_NOTIFICATIONS_URL`]);
    return {
      appKey: app.key,
      summary,
      tasks,
      notifications,
      summaryState: integrationState(app.key, 'summary', summary),
      tasksState: integrationState(app.key, 'tasks', tasks),
      notificationsState: integrationState(app.key, 'notifications', notifications)
    };
  });
}
