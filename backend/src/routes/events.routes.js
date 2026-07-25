import { Router } from 'express';
import { db, persist, id, nowIso, matchesSearch, byId } from '../db.js';
import { wrap, requireFields, badRequest, notFound, conflict } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireCapability, scopeOrgId, assertSameOrg } from '../auth/roles.js';
import { randomToken } from '../auth/passwords.js';
import { writeAuditLog } from '../audit.js';

const router = Router();
router.use(requireAuth);

const EVENT_STATUSES = ['draft', 'published', 'cancelled', 'completed'];

function decorateEvent(event) {
  const data = db();
  const guests = data.guests.filter((g) => g.eventId === event.id);
  const checkedIn = guests.filter((g) => g.status === 'checked_in').length;
  return {
    ...event,
    branchName: byId(data.branches, event.branchId)?.name ?? null,
    registeredCount: guests.length,
    checkedInCount: checkedIn,
    capacityUsedPct: event.capacity ? Math.round((guests.length / event.capacity) * 100) : null,
    attendanceRatePct: guests.length ? Math.round((checkedIn / guests.length) * 100) : 0,
    seatsLeft: event.capacity ? Math.max(0, event.capacity - guests.length) : null,
  };
}

/* =========================================================== function 29a
   manageEvent(eventId) — list / create / update / cancel
   ========================================================================= */
router.get('/events', requireCapability('events.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.events.filter((e) => e.orgId === orgId);
  if (req.query.status) rows = rows.filter((e) => e.status === req.query.status);
  if (req.query.branchId) rows = rows.filter((e) => e.branchId === req.query.branchId);
  if (req.query.search) rows = rows.filter((e) => matchesSearch(e, req.query.search, ['name', 'description']));
  rows.sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  res.json({
    rows: rows.map(decorateEvent),
    total: rows.length,
    facets: { statuses: EVENT_STATUSES },
  });
}));

router.get('/events/:id', requireCapability('events.read'), wrap(async (req, res) => {
  const data = db();
  const event = assertSameOrg(req, byId(data.events, req.params.id), 'event');
  res.json({
    ...decorateEvent(event),
    guests: data.guests.filter((g) => g.eventId === event.id)
      .sort((a, b) => String(a.name).localeCompare(String(b.name))),
  });
}));

router.post('/events', requireCapability('events.write'), wrap(async (req, res) => {
  requireFields(req.body, ['name', 'branchId', 'startsAt']);
  const data = db();
  const branch = assertSameOrg(req, byId(data.branches, req.body.branchId), 'branch');
  const startsAt = new Date(req.body.startsAt);
  if (Number.isNaN(startsAt.getTime())) throw badRequest('startsAt is not a valid date');
  const endsAt = req.body.endsAt ? new Date(req.body.endsAt) : null;
  if (endsAt && endsAt <= startsAt) throw badRequest('endsAt must be after startsAt');

  const event = {
    id: id('evt'), orgId: branch.orgId, branchId: branch.id,
    name: req.body.name.trim(), description: req.body.description || null,
    startsAt: startsAt.toISOString(), endsAt: endsAt ? endsAt.toISOString() : null,
    capacity: Number(req.body.capacity) || null,
    status: EVENT_STATUSES.includes(req.body.status) ? req.body.status : 'draft',
    createdAt: nowIso(), createdBy: req.auth.user.id,
  };
  data.events.push(event);
  persist();
  writeAuditLog(req, { action: 'event.created', targetType: 'event', targetId: event.id, orgId: event.orgId, meta: { name: event.name } });
  res.status(201).json(decorateEvent(event));
}));

router.patch('/events/:id', requireCapability('events.write'), wrap(async (req, res) => {
  const data = db();
  const event = assertSameOrg(req, byId(data.events, req.params.id), 'event');
  if (req.body.name !== undefined) event.name = String(req.body.name).trim();
  if (req.body.description !== undefined) event.description = req.body.description;
  if (req.body.startsAt !== undefined) {
    const d = new Date(req.body.startsAt);
    if (Number.isNaN(d.getTime())) throw badRequest('startsAt is not a valid date');
    event.startsAt = d.toISOString();
  }
  if (req.body.endsAt !== undefined) {
    const d = req.body.endsAt ? new Date(req.body.endsAt) : null;
    if (d && Number.isNaN(d.getTime())) throw badRequest('endsAt is not a valid date');
    if (d && d <= new Date(event.startsAt)) throw badRequest('endsAt must be after startsAt');
    event.endsAt = d ? d.toISOString() : null;
  }
  if (req.body.capacity !== undefined) {
    const capacity = Number(req.body.capacity) || null;
    const registered = data.guests.filter((g) => g.eventId === event.id).length;
    if (capacity && capacity < registered) {
      throw badRequest(`${registered} guests are already registered — capacity cannot drop below that.`);
    }
    event.capacity = capacity;
  }
  if (req.body.status !== undefined) {
    if (!EVENT_STATUSES.includes(req.body.status)) throw badRequest(`status must be one of: ${EVENT_STATUSES.join(', ')}`);
    event.status = req.body.status;
  }
  event.updatedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'event.updated', targetType: 'event', targetId: event.id, orgId: event.orgId });
  res.json(decorateEvent(event));
}));

router.post('/events/:id/cancel', requireCapability('events.write'), wrap(async (req, res) => {
  const event = assertSameOrg(req, byId(db().events, req.params.id), 'event');
  if (event.status === 'cancelled') throw conflict('That event is already cancelled');
  event.status = 'cancelled';
  event.cancelReason = req.body?.reason || null;
  event.cancelledAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: 'event.cancelled', targetType: 'event', targetId: event.id, orgId: event.orgId,
    meta: { reason: event.cancelReason },
  });
  res.json(decorateEvent(event));
}));

/** Register a guest and mint the code the gate will scan. */
router.post('/events/:id/guests', requireCapability('events.write'), wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const data = db();
  const event = assertSameOrg(req, byId(data.events, req.params.id), 'event');
  if (event.status === 'cancelled') throw conflict('That event is cancelled');

  const registered = data.guests.filter((g) => g.eventId === event.id).length;
  if (event.capacity && registered >= event.capacity) throw conflict(`Event is at capacity (${event.capacity})`);
  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  if (email && data.guests.some((g) => g.eventId === event.id && g.email === email)) {
    throw conflict('That email is already registered for this event');
  }

  const guest = {
    id: id('gst'), orgId: event.orgId, eventId: event.id,
    name: req.body.name.trim(), email,
    code: `${event.id.slice(4, 8).toUpperCase()}-${randomToken(3).toUpperCase()}`,
    status: 'registered', checkedInAt: null, checkedInBy: null, registeredAt: nowIso(),
  };
  data.guests.push(guest);
  persist();
  writeAuditLog(req, { action: 'event.guest.registered', targetType: 'guest', targetId: guest.id, orgId: guest.orgId, meta: { eventId: event.id } });
  res.status(201).json(guest);
}));

/* =========================================================== function 29b
   verifyGuestCheckIn(code) — what the gate scanner calls
   ========================================================================= */
router.post('/events/guests/verify', requireCapability('events.write'), wrap(async (req, res) => {
  requireFields(req.body, ['code']);
  const data = db();
  const code = String(req.body.code).trim().toUpperCase();
  const guest = data.guests.find((g) => g.code.toUpperCase() === code);

  // Never 404 here — the scanner UI needs a structured verdict either way.
  if (!guest) {
    return res.status(200).json({ valid: false, verdict: 'unknown_code', message: 'No guest matches that code.' });
  }
  try {
    assertSameOrg(req, guest, 'guest');
  } catch {
    return res.status(200).json({ valid: false, verdict: 'wrong_organization', message: 'That pass belongs to another organization.' });
  }

  const event = byId(data.events, guest.eventId);
  if (!event) throw notFound('The event for that pass no longer exists');

  if (event.status === 'cancelled') {
    return res.json({ valid: false, verdict: 'event_cancelled', guest, event: decorateEvent(event), message: `${event.name} was cancelled.` });
  }
  if (guest.status === 'checked_in') {
    return res.json({
      valid: false, verdict: 'already_checked_in', guest, event: decorateEvent(event),
      message: `${guest.name} was already checked in at ${new Date(guest.checkedInAt).toLocaleTimeString()}.`,
    });
  }

  // Only commit the check-in when the caller means it, so a scan can be a
  // dry "look up" as well as an admit.
  if (req.body.commit === false) {
    return res.json({ valid: true, verdict: 'ok_not_committed', guest, event: decorateEvent(event), message: `${guest.name} is valid for ${event.name}.` });
  }

  guest.status = 'checked_in';
  guest.checkedInAt = nowIso();
  guest.checkedInBy = req.auth.user.id;
  persist();
  writeAuditLog(req, {
    action: 'event.guest.checked_in', targetType: 'guest', targetId: guest.id, orgId: guest.orgId,
    meta: { eventId: event.id, code },
  });
  res.json({ valid: true, verdict: 'checked_in', guest, event: decorateEvent(event), message: `${guest.name} checked in to ${event.name}.` });
}));

/** Undo a mis-scan. */
router.post('/events/guests/:id/undo-check-in', requireCapability('events.write'), wrap(async (req, res) => {
  const guest = assertSameOrg(req, byId(db().guests, req.params.id), 'guest');
  if (guest.status !== 'checked_in') throw conflict('That guest is not checked in');
  guest.status = 'registered';
  guest.checkedInAt = null;
  guest.checkedInBy = null;
  persist();
  writeAuditLog(req, { action: 'event.guest.check_in_undone', targetType: 'guest', targetId: guest.id, orgId: guest.orgId });
  res.json(guest);
}));

export default router;
export { decorateEvent };
