// Adapt only the scoped, read-only YSP portal summary. Never infer aggregate
// counts from `attention`: that array is a permission-filtered, truncated list.
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const definitions = [
  ['annualAudits', '年度审核', '次', 'neutral', 'projects', 'annualAudits'],
  ['evidenceReady', '资料就绪', '项', 'success', 'evidencePreparation', 'ready'],
  ['issueClosure', '问题关闭', '项', 'success', 'issues', 'closed'],
  ['overdueIssues', '逾期问题', '项', 'danger', 'issues', 'overdue'],
  ['pendingVerification', '待验证', '项', 'attention', 'issues', 'pendingVerification']
];

function countOrNull(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function summaryRoot(payload) {
  if (!isRecord(payload)) return null;
  const root = isRecord(payload.data) ? payload.data : payload;
  const metrics = isRecord(root.metrics) ? root.metrics : {};
  const hasNestedMetrics = ['systems', 'projects', 'evidencePreparation', 'tasks', 'issues']
    .some((key) => isRecord(metrics[key]));
  const hasBusinessMetrics = Array.isArray(root.businessMetrics) && root.businessMetrics
    .some((item) => isRecord(item) && definitions.some(([key]) => item.key === key));
  // During rolling upgrades, unrelated nested metadata must not displace a
  // complete or partial legacy summary. Explicit businessMetrics opt in.
  const hasFlatMetrics = ['total', 'pending', 'risk', 'completed'].some((key) => Object.hasOwn(metrics, key));
  if (hasFlatMetrics && !hasBusinessMetrics) return null;
  return hasNestedMetrics || hasBusinessMetrics ? root : null;
}

export function normalizeYspSummaryMetrics(payload) {
  const root = summaryRoot(payload);
  if (!root) return null;
  if (isRecord(root.metrics) && ['total', 'pending', 'risk', 'completed'].some((key) => Object.hasOwn(root.metrics, key))) return null;
  const tasks = root.metrics?.tasks;
  return {
    total: countOrNull(tasks?.total),
    pending: countOrNull(tasks?.pending),
    // `pending` is personal actionable work, not all unfinished tasks.
    // Subtracting it from total would manufacture a completed-task count.
    risk: null,
    completed: null
  };
}

export function normalizeYspSummaryBusinessMetrics(payload) {
  const root = summaryRoot(payload);
  if (!root) return null;
  const sourceMetrics = Array.isArray(root.businessMetrics) ? root.businessMetrics : [];
  return definitions.map(([key, defaultLabel, unit, tone, group, field]) => {
    const entry = sourceMetrics.find((item) => isRecord(item) && item.key === key);
    let label = defaultLabel;
    if (key === 'annualAudits') {
      const year = /^(\d{4})-\d{2}-\d{2}T/.exec(String(root.generatedAt ?? ''))?.[1];
      if (year) label = `${year}年审核`;
      else if (/^\d{4}年审核$/.test(String(entry?.label ?? ''))) label = entry.label;
    }
    const value = entry && Object.hasOwn(entry, 'value')
      ? entry.value
      : root.metrics?.[group]?.[field];
    return { key, label, value: countOrNull(value), unit, tone };
  });
}
