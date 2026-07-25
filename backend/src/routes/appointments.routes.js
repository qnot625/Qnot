import { Router } from 'express';
import { db, persist, nowIso, matchesSearch, paginate, byId } from '../db.js';
import { wrap, requireFields, badRequest, conflict } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireCapability, scopeOrgId, assertSameOrg } from '../auth/roles.js';
import { writeAuditLog } from '../audit.js';

const router = Router();
router.use(requireAuth);

const STATUSES = ['booked', 'checked_in', 'completed', 'cancelled', 'no_show'];

function decorate(appt) {
  const data = db();
  return {
    ...appt,
    serviceName: byId(data.services, appt.serviceId)?.name ?? null,
    branchName: byId(data.branches, appt.branchId)?.name ?? null,
    staffName: appt.staffId ? (byId(data.users, appt.staffId)?.name ?? null) : 'Unassigned',
  };
}

/** GET /api/appointments — list with the filters the table needs. */
router.get('/appointments', requireCapability('appointments.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.appointments.filter((a) => a.orgId === orgId);

  if (req.query.branchId) rows = rows.filter((a) => a.branchId === req.query.branchId);
  if (req.query.serviceId) rows = rows.filter((a) => a.serviceId === req.query.serviceId);
  if (req.query.staffId) rows = rows.filter((a) => a.staffId === req.query.staffId);
  if (req.query.status) rows = rows.filter((a) => a.status === req.query.status);
  if (req.query.from) rows = rows.filter((a) => a.startsAt >= req.query.from);
  if (req.query.to) rows = rows.filter((a) => a.startsAt <= req.query.to);
  if (req.query.scope === 'upcoming') rows = rows.filter((a) => new Date(a.startsAt).getTime() >= Date.now());
  if (req.query.scope === 'today') {
    const today = new Date().toDateString();
    rows = rows.filter((a) => new Date(a.startsAt).toDateString() === today);
  }
  if (req.query.search) rows = rows.filter((a) => matchesSearch(a, req.query.search, ['customerName', 'customerEmail', 'id']));

  const dir = req.query.dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => a.startsAt.localeCompare(b.startsAt) * dir);

  const page = paginate(rows, req.query);
  res.json({
    ...page,
    rows: page.rows.map(decorate),
    facets: { statuses: STATUSES },
    counts: STATUSES.reduce((acc, s) => {
      acc[s] = rows.filter((a) => a.status === s).length;
      return acc;
    }, {}),
  });
}));

/* =========================================================== function 26a
   reassignAppointment(apptId, staffId)
   ========================================================================= */
router.patch('/appointments/:id/assign', requireCapability('appointments.write'), wrap(async (req, res) => {
  requireFields(req.body, ['staffId']);
  const data = db();
  const appt = assertSameOrg(req, byId(data.appointments, req.params.id), 'appointment');
  if (['completed', 'cancelled', 'no_show'].includes(appt.status)) {
    throw conflict(`Cannot reassign an appointment that is "${appt.status}"`);
  }
  const staff = assertSameOrg(req, byId(data.users, req.body.staffId), 'staff member');
  if (staff.status !== 'active') throw badRequest('That staff member is not active');
  if (staff.branchId && staff.branchId !== appt.branchId) {
    throw badRequest(`${staff.name} is assigned to a different branch`);
  }

  // Warn on a clash rather than silently double-booking.
  const clash = data.appointments.find((a) => a.id !== appt.id && a.staffId === staff.id
    && ['booked', 'checked_in'].includes(a.status) && a.startsAt === appt.startsAt);
  if (clash && !req.body.force) {
    throw conflict(`${staff.name} already has an appointment at that time. Resend with force:true to override.`);
  }

  const from = appt.staffId;
  appt.staffId = staff.id;
  appt.updatedAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: 'appointment.reassigned', targetType: 'appointment', targetId: appt.id, orgId: appt.orgId,
    meta: { from, to: staff.id, forced: Boolean(clash && req.body.force) },
  });
  res.json({ ...decorate(appt), clashOverridden: Boolean(clash && req.body.force) });
}));

/* =========================================================== function 26b
   cancelAppointment(apptId, reason)
   ========================================================================= */
router.post('/appointments/:id/cancel', requireCapability('appointments.write'), wrap(async (req, res) => {
  requireFields(req.body, ['reason']);
  const appt = assertSameOrg(req, byId(db().appointments, req.params.id), 'appointment');
  if (appt.status === 'cancelled') throw conflict('That appointment is already cancelled');
  if (appt.status === 'completed') throw conflict('Cannot cancel a completed appointment');

  const from = appt.status;
  appt.status = 'cancelled';
  appt.cancelReason = String(req.body.reason);
  appt.cancelledAt = nowIso();
  appt.cancelledBy = req.auth.user.id;
  persist();
  writeAuditLog(req, {
    action: 'appointment.cancelled', targetType: 'appointment', targetId: appt.id, orgId: appt.orgId,
    meta: { from, reason: appt.cancelReason },
  });
  res.json(decorate(appt));
}));

/** Mark attendance outcomes, which feeds the no-show report. */
router.patch('/appointments/:id/status', requireCapability('appointments.write'), wrap(async (req, res) => {
  requireFields(req.body, ['status']);
  if (!STATUSES.includes(req.body.status)) throw badRequest(`status must be one of: ${STATUSES.join(', ')}`);
  const appt = assertSameOrg(req, byId(db().appointments, req.params.id), 'appointment');
  const from = appt.status;
  appt.status = req.body.status;
  if (req.body.status === 'completed') appt.completedAt = nowIso();
  if (req.body.status === 'checked_in') appt.checkedInAt = nowIso();
  appt.updatedAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: 'appointment.status.changed', targetType: 'appointment', targetId: appt.id, orgId: appt.orgId,
    meta: { from, to: appt.status },
  });
  res.json(decorate(appt));
}));

/* =========================================================== function 27
   bulkRescheduleAppointments(filter, newSlot)
   Shifts every matching appointment by a number of minutes, or onto a new date.
   Supports dryRun so an admin can preview the blast radius first.
   ========================================================================= */
router.post('/appointments/bulk-reschedule', requireCapability('appointments.write'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  const { branchId, serviceId, staffId, from, to, shiftMinutes, targetDate, reason, dryRun } = req.body || {};

  if (shiftMinutes === undefined && !targetDate) {
    throw badRequest('Supply either shiftMinutes (e.g. 60 / -30) or targetDate (YYYY-MM-DD)');
  }
  if (shiftMinutes !== undefined && targetDate) {
    throw badRequest('Supply shiftMinutes or targetDate, not both');
  }
  if (!from && !to && !branchId && !serviceId && !staffId) {
    throw badRequest('Refusing to reschedule every appointment — narrow it with a date range, branch, service or staff filter.');
  }

  let matches = data.appointments.filter((a) => a.orgId === orgId
    && ['booked', 'checked_in'].includes(a.status));
  if (branchId) matches = matches.filter((a) => a.branchId === branchId);
  if (serviceId) matches = matches.filter((a) => a.serviceId === serviceId);
  if (staffId) matches = matches.filter((a) => a.staffId === staffId);
  if (from) matches = matches.filter((a) => a.startsAt >= from);
  if (to) matches = matches.filter((a) => a.startsAt <= to);

  const shift = shiftMinutes === undefined ? null : Number(shiftMinutes);
  if (shift !== null && (!Number.isFinite(shift) || Math.abs(shift) > 60 * 24 * 30)) {
    throw badRequest('shiftMinutes must be a number within +/- 30 days');
  }
  if (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    throw badRequest('targetDate must be YYYY-MM-DD');
  }

  const plan = matches.map((appt) => {
    const original = new Date(appt.startsAt);
    let next;
    if (shift !== null) {
      next = new Date(original.getTime() + shift * 60000);
    } else {
      // Keep the time-of-day, move the calendar date.
      const [y, m, d] = targetDate.split('-').map(Number);
      next = new Date(original);
      next.setFullYear(y, m - 1, d);
    }
    return { id: appt.id, customerName: appt.customerName, from: appt.startsAt, to: next.toISOString() };
  });

  const intoPast = plan.filter((p) => new Date(p.to).getTime() < Date.now());
  if (intoPast.length && !req.body.allowPast) {
    throw badRequest(`${intoPast.length} appointment(s) would land in the past. Adjust the shift or resend with allowPast:true.`);
  }

  if (dryRun) {
    return res.json({ dryRun: true, matched: plan.length, plan: plan.slice(0, 100), wouldLandInPast: intoPast.length });
  }

  const byIdMap = new Map(plan.map((p) => [p.id, p]));
  for (const appt of matches) {
    const change = byIdMap.get(appt.id);
    if (!change) continue;
    appt.rescheduleHistory = appt.rescheduleHistory || [];
    appt.rescheduleHistory.push({ at: nowIso(), by: req.auth.user.id, from: change.from, to: change.to, reason: reason || null });
    appt.startsAt = change.to;
    appt.updatedAt = nowIso();
  }
  persist();
  writeAuditLog(req, {
    action: 'appointment.bulk_rescheduled', targetType: 'appointment', targetId: `${plan.length} appointments`, orgId,
    meta: { matched: plan.length, shiftMinutes: shift, targetDate: targetDate || null, reason: reason || null, filter: { branchId, serviceId, staffId, from, to } },
  });
  res.json({ dryRun: false, rescheduled: plan.length, plan: plan.slice(0, 100) });
}));

/* =========================================================== function 28
   renderNoShowReport(range)
   ========================================================================= */
router.get('/reports/no-shows', requireCapability('analytics.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
  const since = new Date(Date.now() - days * 86400000).toISOString();

  let rows = data.appointments.filter((a) => a.orgId === orgId && a.startsAt >= since);
  if (req.query.branchId) rows = rows.filter((a) => a.branchId === req.query.branchId);

  // Only appointments whose outcome is settled belong in a no-show rate.
  const settled = rows.filter((a) => ['completed', 'no_show', 'cancelled'].includes(a.status));
  const noShows = settled.filter((a) => a.status === 'no_show');
  const rate = settled.length ? +((noShows.length / settled.length) * 100).toFixed(1) : 0;

  const group = (keyFn, labelFn) => {
    const map = new Map();
    for (const appt of settled) {
      const key = keyFn(appt);
      if (!map.has(key)) map.set(key, { key, label: labelFn(appt, key), settled: 0, noShows: 0 });
      const row = map.get(key);
      row.settled += 1;
      if (appt.status === 'no_show') row.noShows += 1;
    }
    return [...map.values()]
      .map((r) => ({ ...r, ratePct: r.settled ? +((r.noShows / r.settled) * 100).toFixed(1) : 0 }))
      .sort((a, b) => b.ratePct - a.ratePct);
  };

  const byDay = new Map();
  for (const appt of settled) {
    const day = appt.startsAt.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, { date: day, settled: 0, noShows: 0 });
    const row = byDay.get(day);
    row.settled += 1;
    if (appt.status === 'no_show') row.noShows += 1;
  }

  const repeatOffenders = [...settled.reduce((map, appt) => {
    if (appt.status !== 'no_show') return map;
    const key = appt.customerEmail || appt.customerName;
    map.set(key, { customer: appt.customerName, email: appt.customerEmail, count: (map.get(key)?.count ?? 0) + 1 });
    return map;
  }, new Map()).values()].filter((r) => r.count > 1).sort((a, b) => b.count - a.count);

  res.json({
    rangeDays: days,
    summary: {
      totalAppointments: rows.length,
      settled: settled.length,
      noShows: noShows.length,
      completed: settled.filter((a) => a.status === 'completed').length,
      cancelled: settled.filter((a) => a.status === 'cancelled').length,
      noShowRatePct: rate,
    },
    byBranch: group((a) => a.branchId, (a) => byId(data.branches, a.branchId)?.name ?? 'Unknown'),
    byService: group((a) => a.serviceId, (a) => byId(data.services, a.serviceId)?.name ?? 'Unknown'),
    byStaff: group((a) => a.staffId ?? 'unassigned', (a) => byId(data.users, a.staffId)?.name ?? 'Unassigned'),
    byDay: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => ({ ...r, ratePct: r.settled ? +((r.noShows / r.settled) * 100).toFixed(1) : 0 })),
    repeatOffenders,
    rows: noShows.slice(0, 200).map(decorate),
  });
}));

export default router;
export { decorate as decorateAppointment, STATUSES as APPOINTMENT_STATUSES };
