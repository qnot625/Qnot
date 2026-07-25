import { db, persist, id, nowIso, matchesSearch, paginate } from './db.js';
import { isSuperadmin } from './auth/roles.js';

/**
 * Function 36 — writeAuditLog. Called by every mutating route in the app.
 * Function 37 (renderAuditTrail) reads through queryAuditLog below.
 */

export function writeAuditLog(req, { action, targetType = null, targetId = null, meta = null, orgId }) {
  const actor = req.auth?.user || null;
  const entry = {
    id: id('aud'),
    orgId: orgId ?? actor?.orgId ?? null,
    actorId: actor?.id ?? null,
    actorName: actor?.name ?? 'system',
    actorRole: actor?.role ?? null,
    // Set when the action happened inside an impersonation session, so
    // "who really did this" survives in the trail.
    impersonatorId: req.auth?.session?.impersonatorId ?? null,
    action,
    targetType,
    targetId,
    meta,
    ip: req.ip ?? null,
    createdAt: nowIso(),
  };
  const data = db();
  data.auditLog.push(entry);
  persist();
  return entry;
}

export function queryAuditLog(req, query = {}) {
  const data = db();
  const user = req.auth.user;
  let rows = data.auditLog.slice();

  if (!isSuperadmin(user)) rows = rows.filter((r) => r.orgId === user.orgId);
  else if (query.orgId) rows = rows.filter((r) => r.orgId === query.orgId);

  if (query.action) rows = rows.filter((r) => r.action === query.action);
  if (query.actorId) rows = rows.filter((r) => r.actorId === query.actorId);
  if (query.targetType) rows = rows.filter((r) => r.targetType === query.targetType);
  if (query.from) {
    const from = new Date(query.from).getTime();
    rows = rows.filter((r) => new Date(r.createdAt).getTime() >= from);
  }
  if (query.to) {
    const to = new Date(query.to).getTime();
    rows = rows.filter((r) => new Date(r.createdAt).getTime() <= to);
  }
  if (query.search) {
    rows = rows.filter((r) => matchesSearch(r, query.search, ['action', 'actorName', 'targetId', 'targetType']));
  }

  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return paginate(rows, query);
}

/** Distinct action names, for the audit page's filter dropdown. */
export function auditActions() {
  return [...new Set(db().auditLog.map((r) => r.action))].sort();
}
