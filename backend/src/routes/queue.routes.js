import { Router } from 'express';
import { db, persist, id, nowIso, byId } from '../db.js';
import { wrap, requireFields, badRequest, conflict } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireCapability, scopeOrgId, assertSameOrg } from '../auth/roles.js';
import { writeAuditLog } from '../audit.js';

const router = Router();
router.use(requireAuth);

const OPEN_STATUSES = ['waiting', 'called', 'serving'];
const minutesSince = (iso) => (iso ? Math.round((Date.now() - new Date(iso).getTime()) / 60000) : null);

/** Waiting tickets ordered the way the queue actually serves them. */
function orderedWaiting(tickets) {
  return tickets
    .filter((t) => t.status === 'waiting')
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority === 'priority' ? -1 : 1;
      return a.joinedAt.localeCompare(b.joinedAt);
    });
}

function decorateTicket(ticket) {
  const data = db();
  return {
    ...ticket,
    serviceName: byId(data.services, ticket.serviceId)?.name ?? null,
    branchName: byId(data.branches, ticket.branchId)?.name ?? null,
    staffName: ticket.staffId ? (byId(data.users, ticket.staffId)?.name ?? null) : null,
    waitingMinutes: minutesSince(ticket.joinedAt),
    servingMinutes: ticket.servedAt && !ticket.completedAt ? minutesSince(ticket.servedAt) : null,
  };
}

/* =========================================================== function 23
   renderLiveQueueMonitor — every open queue, grouped by branch
   ========================================================================= */
router.get('/queue/live', requireCapability('queue.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const user = req.auth.user;

  let branches = data.branches.filter((b) => b.orgId === orgId && b.status !== 'archived');
  if (req.query.branchId) branches = branches.filter((b) => b.id === req.query.branchId);
  // Branch-scoped roles only ever see their own branch.
  if (user.branchId && !['superadmin', 'org_admin'].includes(user.role)) {
    branches = branches.filter((b) => b.id === user.branchId);
  }

  const boards = branches.map((branch) => {
    const tickets = data.queueTickets.filter((t) => t.branchId === branch.id);
    const waiting = orderedWaiting(tickets);
    const called = tickets.filter((t) => t.status === 'called');
    const serving = tickets.filter((t) => t.status === 'serving');
    const completedToday = tickets.filter((t) => t.status === 'completed'
      && t.completedAt && new Date(t.completedAt).toDateString() === new Date().toDateString());

    const waits = completedToday.map((t) => (t.servedAt && t.joinedAt
      ? (new Date(t.servedAt) - new Date(t.joinedAt)) / 60000 : null)).filter((n) => n !== null);
    const avgWait = waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null;
    const longestWait = waiting.length ? Math.max(...waiting.map((t) => minutesSince(t.joinedAt))) : 0;
    const rules = branch.queueRules || {};

    return {
      branchId: branch.id,
      branchName: branch.name,
      rules,
      columns: {
        waiting: waiting.map((t, i) => ({ ...decorateTicket(t), position: i + 1 })),
        called: called.map(decorateTicket),
        serving: serving.map(decorateTicket),
        completed: completedToday.slice(-10).map(decorateTicket),
      },
      stats: {
        waitingCount: waiting.length,
        calledCount: called.length,
        servingCount: serving.length,
        completedTodayCount: completedToday.length,
        skippedCount: tickets.filter((t) => t.status === 'skipped').length,
        avgWaitMinutes: avgWait,
        longestWaitMinutes: longestWait,
        capacity: rules.capacity ?? null,
        capacityUsedPct: rules.capacity ? Math.round((waiting.length / rules.capacity) * 100) : null,
      },
      alerts: [
        ...(rules.maxWaitAlertMinutes && longestWait > rules.maxWaitAlertMinutes
          ? [{ level: 'warning', message: `Longest wait is ${longestWait}m, above the ${rules.maxWaitAlertMinutes}m alert threshold.` }] : []),
        ...(rules.capacity && waiting.length >= rules.capacity
          ? [{ level: 'critical', message: `Queue is at capacity (${waiting.length}/${rules.capacity}).` }] : []),
        ...(rules.slaMinutes && avgWait !== null && avgWait > rules.slaMinutes
          ? [{ level: 'warning', message: `Average wait ${avgWait}m breaches the ${rules.slaMinutes}m SLA.` }] : []),
      ],
    };
  });

  res.json({
    boards,
    generatedAt: nowIso(),
    totals: {
      waiting: boards.reduce((s, b) => s + b.stats.waitingCount, 0),
      serving: boards.reduce((s, b) => s + b.stats.servingCount, 0),
      completedToday: boards.reduce((s, b) => s + b.stats.completedTodayCount, 0),
      alerting: boards.filter((b) => b.alerts.length).length,
    },
  });
}));

/* =========================================================== function 24
   overrideQueueTicket(ticketId, action)
   actions: call | recall | serve | complete | skip | requeue | transfer | cancel | prioritise
   ========================================================================= */
const ACTIONS = ['call', 'recall', 'serve', 'complete', 'skip', 'requeue', 'transfer', 'cancel', 'prioritise'];

router.post('/queue/tickets/:id/override', requireCapability('queue.override'), wrap(async (req, res) => {
  requireFields(req.body, ['action']);
  const action = String(req.body.action);
  if (!ACTIONS.includes(action)) throw badRequest(`action must be one of: ${ACTIONS.join(', ')}`);

  const data = db();
  const ticket = assertSameOrg(req, byId(data.queueTickets, req.params.id), 'ticket');
  const from = ticket.status;
  ticket.history = ticket.history || [];

  switch (action) {
    case 'call':
    case 'recall': {
      if (!['waiting', 'called', 'skipped'].includes(from)) {
        throw conflict(`Cannot call a ticket that is "${from}"`);
      }
      ticket.status = 'called';
      ticket.calledAt = nowIso();
      ticket.counter = req.body.counter || ticket.counter || 'Counter 1';
      break;
    }
    case 'serve': {
      if (!['called', 'waiting'].includes(from)) throw conflict(`Cannot start serving from "${from}"`);
      ticket.status = 'serving';
      ticket.servedAt = nowIso();
      ticket.staffId = req.body.staffId || ticket.staffId || req.auth.user.id;
      ticket.counter = req.body.counter || ticket.counter || 'Counter 1';
      break;
    }
    case 'complete': {
      if (!['serving', 'called'].includes(from)) throw conflict(`Cannot complete a ticket that is "${from}"`);
      ticket.status = 'completed';
      ticket.completedAt = nowIso();
      break;
    }
    case 'skip': {
      if (!OPEN_STATUSES.includes(from)) throw conflict(`Cannot skip a ticket that is "${from}"`);
      ticket.status = 'skipped';
      ticket.skippedAt = nowIso();
      ticket.skipReason = req.body.reason || 'No response when called';
      break;
    }
    case 'requeue': {
      if (!['skipped', 'completed', 'cancelled'].includes(from)) {
        throw conflict(`Only skipped, completed or cancelled tickets can be requeued (this is "${from}")`);
      }
      ticket.status = 'waiting';
      // Re-join at the current time rather than the original, so it doesn't
      // jump the whole queue on a stale joinedAt.
      ticket.joinedAt = nowIso();
      ticket.calledAt = null;
      ticket.servedAt = null;
      ticket.completedAt = null;
      ticket.counter = null;
      break;
    }
    case 'transfer': {
      requireFields(req.body, ['targetBranchId']);
      const target = assertSameOrg(req, byId(data.branches, req.body.targetBranchId), 'branch');
      if (target.id === ticket.branchId) throw badRequest('That ticket is already at this branch');
      ticket.branchId = target.id;
      ticket.status = 'waiting';
      ticket.joinedAt = nowIso();
      ticket.calledAt = null;
      ticket.servedAt = null;
      ticket.counter = null;
      if (req.body.targetServiceId) {
        const svc = assertSameOrg(req, byId(data.services, req.body.targetServiceId), 'service');
        ticket.serviceId = svc.id;
      }
      break;
    }
    case 'cancel': {
      if (!OPEN_STATUSES.includes(from)) throw conflict(`Cannot cancel a ticket that is "${from}"`);
      ticket.status = 'cancelled';
      ticket.cancelledAt = nowIso();
      ticket.cancelReason = req.body.reason || 'Cancelled by admin';
      break;
    }
    case 'prioritise': {
      ticket.priority = ticket.priority === 'priority' ? 'standard' : 'priority';
      ticket.priorityLane = req.body.lane || null;
      break;
    }
  }

  ticket.history.push({ at: nowIso(), by: req.auth.user.id, action, from, to: ticket.status });
  ticket.updatedAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: `queue.ticket.${action}`, targetType: 'queue_ticket', targetId: ticket.id, orgId: ticket.orgId,
    meta: { code: ticket.code, from, to: ticket.status, reason: req.body.reason || null },
  });
  res.json(decorateTicket(ticket));
}));

/** Convenience: call whoever is genuinely next, respecting priority lanes. */
router.post('/queue/:branchId/call-next', requireCapability('queue.override'), wrap(async (req, res) => {
  const data = db();
  const branch = assertSameOrg(req, byId(data.branches, req.params.branchId), 'branch');
  const waiting = orderedWaiting(data.queueTickets.filter((t) => t.branchId === branch.id));
  if (!waiting.length) throw conflict('Nobody is waiting at this branch');

  const ticket = waiting[0];
  ticket.status = 'called';
  ticket.calledAt = nowIso();
  ticket.counter = req.body?.counter || 'Counter 1';
  ticket.history = ticket.history || [];
  ticket.history.push({ at: nowIso(), by: req.auth.user.id, action: 'call-next', from: 'waiting', to: 'called' });
  persist();
  writeAuditLog(req, {
    action: 'queue.ticket.call', targetType: 'queue_ticket', targetId: ticket.id, orgId: ticket.orgId,
    meta: { code: ticket.code, via: 'call-next' },
  });
  res.json(decorateTicket(ticket));
}));

/** Add a walk-in, so the board is usable without the customer app. */
router.post('/queue/tickets', requireCapability('queue.override'), wrap(async (req, res) => {
  requireFields(req.body, ['branchId', 'serviceId', 'customerName']);
  const data = db();
  const branch = assertSameOrg(req, byId(data.branches, req.body.branchId), 'branch');
  const service = assertSameOrg(req, byId(data.services, req.body.serviceId), 'service');
  if (!service.active) throw badRequest('That service is not active');

  const rules = branch.queueRules || {};
  const waitingCount = data.queueTickets.filter((t) => t.branchId === branch.id && t.status === 'waiting').length;
  if (rules.allowWalkIns === false) throw conflict('Walk-ins are disabled for this branch');
  if (rules.capacity && waitingCount >= rules.capacity) throw conflict(`Queue is at capacity (${rules.capacity})`);

  const todayCount = data.queueTickets.filter((t) => t.branchId === branch.id).length + 1;
  const ticket = {
    id: id('tkt'), orgId: branch.orgId, branchId: branch.id, serviceId: service.id,
    code: `${branch.name.slice(0, 1).toUpperCase()}-${String(todayCount).padStart(3, '0')}`,
    customerName: req.body.customerName.trim(),
    status: 'waiting', priority: req.body.priority === 'priority' ? 'priority' : 'standard',
    counter: null, staffId: null, joinedAt: nowIso(),
    calledAt: null, servedAt: null, completedAt: null, history: [],
  };
  data.queueTickets.push(ticket);
  persist();
  writeAuditLog(req, {
    action: 'queue.ticket.created', targetType: 'queue_ticket', targetId: ticket.id, orgId: ticket.orgId,
    meta: { code: ticket.code, walkIn: true },
  });
  res.status(201).json(decorateTicket(ticket));
}));

/* =========================================================== function 25
   setQueueRules(branchId, rules)
   ========================================================================= */
router.put('/branches/:id/queue-rules', requireCapability('queue.rules'), wrap(async (req, res) => {
  const branch = assertSameOrg(req, byId(db().branches, req.params.id), 'branch');
  const current = branch.queueRules || {};
  const next = { ...current };

  const numeric = {
    capacity: [1, 1000],
    slaMinutes: [1, 480],
    maxWaitAlertMinutes: [1, 480],
    autoSkipAfterMinutes: [1, 120],
  };
  for (const [key, [min, max]] of Object.entries(numeric)) {
    if (req.body[key] === undefined) continue;
    const value = Number(req.body[key]);
    if (!Number.isFinite(value) || value < min || value > max) {
      throw badRequest(`${key} must be a number between ${min} and ${max}`);
    }
    next[key] = Math.round(value);
  }
  if (req.body.allowWalkIns !== undefined) next.allowWalkIns = Boolean(req.body.allowWalkIns);
  if (req.body.priorityLanes !== undefined) {
    if (!Array.isArray(req.body.priorityLanes)) throw badRequest('priorityLanes must be an array of strings');
    next.priorityLanes = req.body.priorityLanes.map((l) => String(l).trim()).filter(Boolean);
  }
  if (next.maxWaitAlertMinutes && next.slaMinutes && next.maxWaitAlertMinutes < next.slaMinutes) {
    throw badRequest('maxWaitAlertMinutes should be at or above slaMinutes, otherwise every queue alerts immediately.');
  }

  branch.queueRules = next;
  branch.updatedAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: 'queue.rules.updated', targetType: 'branch', targetId: branch.id, orgId: branch.orgId,
    meta: { from: current, to: next },
  });
  res.json({ branchId: branch.id, queueRules: next });
}));

export default router;
export { decorateTicket };
