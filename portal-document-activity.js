'use strict';

const stages = ['drafted', 'submitted', 'returned', 'approved', 'countersigning', 'issued'];

function timestamp(value) {
  if (!value || typeof value !== 'string') return '';
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

// Snapshots carry older workflow fields forward. A content save never supplies
// the timestamp of a submission or review. Only explicit action snapshots can.
function activityEvidence(doc, action = '', recordedAt = '') {
  const workflow = doc.workflow || {};
  const actedAt = timestamp(doc.updatedAt) || timestamp(recordedAt);
  const revisionStarted = timestamp(doc.revisionSource?.startedAt);
  const created = revisionStarted || timestamp(doc.createdAt)
    || (['create','start-revision'].includes(action) ? actedAt : '');
  const submitted = timestamp(workflow.submittedAt) || (action === 'submit' ? actedAt : '');
  const evidence = [];
  if (created) {
    const note = revisionStarted && typeof doc.revisionSource.reason === 'string' ? doc.revisionSource.reason.trim() : '';
    evidence.push({ type: 'drafted', at: created, actor: doc.revisionSource?.startedBy || doc.owner, note });
  }
  if (submitted) evidence.push({ type: 'submitted', at: submitted, actor: workflow.submittedBy || (action === 'submit' ? doc.updatedBy : '') });
  const reviewAction = action === 'approve' ? 'approved' : ['return', 'return-approved'].includes(action) ? 'returned' : '';
  const reviewed = timestamp(workflow.reviewedAt) || (reviewAction ? actedAt : '');
  const outcome = reviewAction || (['countersigning', 'issued'].includes(workflow.status) ? 'approved' : workflow.status);
  if (reviewed && ['approved', 'returned'].includes(outcome)) {
    const actor = workflow.reviewedBy || (reviewAction ? doc.updatedBy : '')
      || (reviewed === timestamp(workflow.lastActionAt) ? workflow.lastActionBy : '');
    evidence.push({ type: outcome, at: reviewed, actor, note: typeof workflow.reviewNote === 'string' ? workflow.reviewNote.trim() : '' });
  }
  const countersigned = timestamp(workflow.countersignedAt);
  if (countersigned) evidence.push({ type: 'countersigning', at: countersigned, actor: workflow.countersignedBy, note: workflow.countersignReference });
  const issued = timestamp(workflow.issuedAt);
  if (issued) evidence.push({ type: 'issued', at: issued, actor: workflow.issuedBy, note: workflow.issueReference });
  return evidence;
}

function officeDraftEvidence(record) {
  // Rebuilding a missing DOCX index creates a placeholder createdAt. Only a
  // retained version explicitly written by the create operation proves origin.
  const created = record?.versions?.find(version => version.source === 'create' && timestamp(version.savedAt));
  if (!created) return [];
  const recordedStart = timestamp(record.createdAt);
  const savedAt = timestamp(created.savedAt);
  return [{ type: 'drafted', at: recordedStart && recordedStart <= savedAt ? recordedStart : savedAt,
    actor: created.savedBy || record.createdBy || '' }];
}

function documentTimeline(current, history, updates = []) {
  const events = new Map();
  for (const entry of [activityEvidence(current), ...history]) {
    for (const {type, at, actor, note} of entry) {
      const key = type + ':' + at;
      if (!events.has(key)) events.set(key, {type, at, actors: new Set()});
      const event = events.get(key);
      if (actor) event.actors.add(String(actor).trim());
      if (note && !event.note) event.note = note;
    }
  }
  const sorted = [...events.values()].sort((a, b) =>
    a.at.localeCompare(b.at) || stages.indexOf(a.type) - stages.indexOf(b.type));
  const draft = sorted.find(event => event.type === 'drafted');
  // Legacy saves could fill createdAt for an already-existing document. An
  // earlier retained save disproves that origin, even without a workflow node.
  const startedAt = draft && sorted[0] === draft && ![...updates].some(at => at < draft.at) ? draft.at : '';
  const timeline = sorted.filter(event => event.type !== 'drafted' || (event === draft && startedAt));
  const last = timeline.at(-1);
  const completedAt = current.workflow?.status === 'issued' && last?.type === 'issued' ? last.at : '';
  return {startedAt, completedAt, timeline};
}

function publicCycle(doc, { startedAt, completedAt, timeline }, detailed) {
  return {
    id: doc.id, title: doc.title || doc.id, docNo: doc.docNo || '', department: String(doc.department || '').trim() || '未分配部门',
    status: doc.workflow?.status || 'draft', startedAt, completedAt,
    ...(detailed ? {
      updatedAt: timestamp(doc.updatedAt), version: doc.version, saveVersion: doc.saveVersion, revision: doc.revision,
      startedByRevision: Boolean(doc.revisionSource),
      ...doc.ledgerBinding?.milestones,
    } : {}),
    events: timeline.map(({type, at, actors, note}) => {
      const actor = detailed && actors.values().next().value;
      return {type, at, ...(actor ? {actor} : {}), ...(detailed && note ? {note} : {})};
    }),
  };
}

module.exports = {timestamp, activityEvidence, documentTimeline, officeDraftEvidence, publicCycle};
