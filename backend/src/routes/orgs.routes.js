import { Router } from 'express';
import { db, persist, id, nowIso, matchesSearch, paginate, byId } from '../db.js';
import { wrap, requireFields, badRequest, notFound, conflict } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireCapability, scopeOrgId, assertSameOrg, isSuperadmin } from '../auth/roles.js';
import { writeAuditLog } from '../audit.js';

const router = Router();
router.use(requireAuth);

const ORG_STATUSES = ['pending', 'active', 'suspended', 'archived'];
const PLANS = {
  starter: { label: 'Starter', priceCents: 4900, maxSeats: 10, maxBranches: 1 },
  professional: { label: 'Professional', priceCents: 14900, maxSeats: 50, maxBranches: 5 },
  enterprise: { label: 'Enterprise', priceCents: 49900, maxSeats: 500, maxBranches: 100 },
};
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function orgStats(orgId) {
  const data = db();
  return {
    userCount: data.users.filter((u) => u.orgId === orgId).length,
    activeUserCount: data.users.filter((u) => u.orgId === orgId && u.status === 'active').length,
    branchCount: data.branches.filter((b) => b.orgId === orgId).length,
    appointmentCount: data.appointments.filter((a) => a.orgId === orgId).length,
    openQueueCount: data.queueTickets.filter((t) => t.orgId === orgId && ['waiting', 'called', 'serving'].includes(t.status)).length,
  };
}

/* =========================================================== function 17
   listOrganizations(filters) — superadmin only
   ========================================================================= */
router.get('/organizations', requireCapability('orgs.read'), wrap(async (req, res) => {
  const data = db();
  let rows = data.organizations.slice();
  if (req.query.status) rows = rows.filter((o) => o.status === req.query.status);
  if (req.query.plan) rows = rows.filter((o) => o.plan === req.query.plan);
  if (req.query.industry) rows = rows.filter((o) => o.industry === req.query.industry);
  if (req.query.search) rows = rows.filter((o) => matchesSearch(o, req.query.search, ['name', 'slug', 'ownerEmail', 'industry']));

  rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const page = paginate(rows, req.query);
  res.json({
    ...page,
    rows: page.rows.map((o) => ({ ...o, ...orgStats(o.id), planLabel: PLANS[o.plan]?.label ?? o.plan })),
    facets: {
      statuses: ORG_STATUSES,
      plans: Object.entries(PLANS).map(([k, v]) => ({ value: k, label: v.label })),
      industries: [...new Set(data.organizations.map((o) => o.industry))].filter(Boolean).sort(),
    },
    summary: {
      total: data.organizations.length,
      active: data.organizations.filter((o) => o.status === 'active').length,
      pending: data.organizations.filter((o) => o.status === 'pending').length,
      suspended: data.organizations.filter((o) => o.status === 'suspended').length,
    },
  });
}));

/** The current tenant — available to any signed-in admin, not just superadmins. */
router.get('/organizations/current', wrap(async (req, res) => {
  const org = byId(db().organizations, req.auth.user.orgId);
  if (!org) throw notFound('Your organization record is missing');
  res.json({ ...org, ...orgStats(org.id), planLabel: PLANS[org.plan]?.label ?? org.plan });
}));

router.get('/organizations/:id', requireCapability('orgs.read'), wrap(async (req, res) => {
  const org = byId(db().organizations, req.params.id);
  if (!org) throw notFound('Unknown organization');
  res.json({ ...org, ...orgStats(org.id), planLabel: PLANS[org.plan]?.label ?? org.plan });
}));

router.post('/organizations', requireCapability('orgs.write'), wrap(async (req, res) => {
  requireFields(req.body, ['name', 'ownerEmail']);
  const data = db();
  const slug = (req.body.slug || req.body.name).toString().toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (data.organizations.some((o) => o.slug === slug)) throw conflict('That slug is already taken');

  const org = {
    id: id('org'), name: req.body.name.trim(), slug,
    industry: req.body.industry || 'Other', status: 'pending',
    plan: PLANS[req.body.plan] ? req.body.plan : 'starter',
    seats: Number(req.body.seats) || 10, ownerEmail: String(req.body.ownerEmail).toLowerCase(),
    country: req.body.country || null, createdAt: nowIso(),
  };
  data.organizations.push(org);
  persist();
  writeAuditLog(req, { action: 'org.created', targetType: 'organization', targetId: org.id, orgId: org.id, meta: { name: org.name } });
  res.status(201).json({ ...org, ...orgStats(org.id) });
}));

/* =========================================================== function 18
   setOrganizationStatus(orgId, status)
   ========================================================================= */
router.patch('/organizations/:id/status', requireCapability('orgs.write'), wrap(async (req, res) => {
  requireFields(req.body, ['status']);
  if (!ORG_STATUSES.includes(req.body.status)) {
    throw badRequest(`status must be one of: ${ORG_STATUSES.join(', ')}`);
  }
  const data = db();
  const org = byId(data.organizations, req.params.id);
  if (!org) throw notFound('Unknown organization');
  if (org.id === req.auth.user.orgId && req.body.status !== 'active') {
    throw badRequest('You cannot suspend the organization you are signed in to');
  }

  const from = org.status;
  org.status = req.body.status;
  org.updatedAt = nowIso();
  if (req.body.status === 'suspended') {
    org.suspendedAt = nowIso();
    org.suspendReason = req.body.reason || null;
    // Cut every live session for that tenant.
    data.sessions = data.sessions.filter((s) => {
      const u = byId(data.users, s.userId);
      return !u || u.orgId !== org.id;
    });
  } else {
    org.suspendedAt = null;
    org.suspendReason = null;
    if (req.body.status === 'active' && !org.activatedAt) org.activatedAt = nowIso();
  }
  persist();
  writeAuditLog(req, {
    action: 'org.status.changed', targetType: 'organization', targetId: org.id, orgId: org.id,
    meta: { from, to: org.status, reason: req.body.reason || null },
  });
  res.json({ ...org, ...orgStats(org.id) });
}));

router.patch('/organizations/:id', requireCapability('orgs.write'), wrap(async (req, res) => {
  const org = byId(db().organizations, req.params.id);
  if (!org) throw notFound('Unknown organization');
  for (const field of ['name', 'industry', 'country', 'ownerEmail']) {
    if (req.body[field] !== undefined) org[field] = req.body[field];
  }
  org.updatedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'org.updated', targetType: 'organization', targetId: org.id, orgId: org.id });
  res.json({ ...org, ...orgStats(org.id) });
}));

/* =========================================================== function 19
   manageBranches(orgId) — list / create / update / archive
   ========================================================================= */
const BLANK_WEEK = () => Object.fromEntries(
  DAY_KEYS.map((d) => [d, { open: '09:00', close: '17:00', closed: d === 'sun' }]),
);

router.get('/branches', requireCapability('branches.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.branches.filter((b) => b.orgId === orgId);
  if (req.query.search) rows = rows.filter((b) => matchesSearch(b, req.query.search, ['name', 'address']));
  rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  res.json({
    rows: rows.map((b) => ({
      ...b,
      staffCount: data.users.filter((u) => u.branchId === b.id).length,
      serviceCount: data.services.filter((s) => s.branchId === b.id).length,
      waitingCount: data.queueTickets.filter((t) => t.branchId === b.id && t.status === 'waiting').length,
    })),
    total: rows.length,
  });
}));

router.post('/branches', requireCapability('branches.write'), wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  const org = byId(data.organizations, orgId);
  const limit = PLANS[org?.plan]?.maxBranches ?? 1;
  const existing = data.branches.filter((b) => b.orgId === orgId && b.status !== 'archived').length;
  if (existing >= limit) {
    throw conflict(`The ${PLANS[org.plan].label} plan allows ${limit} branch${limit === 1 ? '' : 'es'}. Upgrade to add more.`);
  }

  const branch = {
    id: id('br'), orgId, name: req.body.name.trim(),
    address: req.body.address || null, timezone: req.body.timezone || 'Africa/Lagos',
    status: 'active', hours: req.body.hours || BLANK_WEEK(), holidays: [],
    queueRules: {
      capacity: 50, slaMinutes: 15, maxWaitAlertMinutes: 25,
      priorityLanes: [], allowWalkIns: true, autoSkipAfterMinutes: 5,
    },
    createdAt: nowIso(),
  };
  data.branches.push(branch);
  persist();
  writeAuditLog(req, { action: 'org.branch.created', targetType: 'branch', targetId: branch.id, orgId, meta: { name: branch.name } });
  res.status(201).json(branch);
}));

router.patch('/branches/:id', requireCapability('branches.write'), wrap(async (req, res) => {
  const branch = assertSameOrg(req, byId(db().branches, req.params.id), 'branch');
  for (const field of ['name', 'address', 'timezone', 'status']) {
    if (req.body[field] !== undefined) branch[field] = req.body[field];
  }
  branch.updatedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'org.branch.updated', targetType: 'branch', targetId: branch.id, orgId: branch.orgId });
  res.json(branch);
}));

router.delete('/branches/:id', requireCapability('branches.write'), wrap(async (req, res) => {
  const data = db();
  const branch = assertSameOrg(req, byId(data.branches, req.params.id), 'branch');
  const openTickets = data.queueTickets.filter((t) => t.branchId === branch.id && ['waiting', 'called', 'serving'].includes(t.status));
  if (openTickets.length) throw conflict(`${openTickets.length} ticket(s) are still open at this branch`);

  // Archive rather than delete so historical appointments keep a valid reference.
  branch.status = 'archived';
  branch.archivedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'org.branch.archived', targetType: 'branch', targetId: branch.id, orgId: branch.orgId });
  res.json(branch);
}));

/* =========================================================== function 20
   updateBusinessHours(branchId, schedule) / setHolidayCalendar(branchId, dates)
   ========================================================================= */
router.put('/branches/:id/hours', requireCapability('branches.write'), wrap(async (req, res) => {
  requireFields(req.body, ['hours']);
  const branch = assertSameOrg(req, byId(db().branches, req.params.id), 'branch');

  const next = {};
  for (const day of DAY_KEYS) {
    const incoming = req.body.hours[day];
    if (!incoming) throw badRequest(`Missing hours for ${day}`);
    const closed = Boolean(incoming.closed);
    const open = incoming.open ?? '09:00';
    const close = incoming.close ?? '17:00';
    if (!closed) {
      if (!TIME_RE.test(open) || !TIME_RE.test(close)) {
        throw badRequest(`${day}: times must be HH:MM (24h)`);
      }
      if (open >= close) throw badRequest(`${day}: opening time must be before closing time`);
    }
    next[day] = { open, close, closed };
  }

  const from = branch.hours;
  branch.hours = next;
  branch.updatedAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: 'org.branch.hours.updated', targetType: 'branch', targetId: branch.id, orgId: branch.orgId,
    meta: { from, to: next },
  });
  res.json(branch);
}));

router.put('/branches/:id/holidays', requireCapability('branches.write'), wrap(async (req, res) => {
  if (!Array.isArray(req.body?.holidays)) throw badRequest('holidays must be an array');
  const branch = assertSameOrg(req, byId(db().branches, req.params.id), 'branch');

  const seen = new Set();
  const cleaned = [];
  for (const entry of req.body.holidays) {
    const date = String(entry?.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest(`Invalid holiday date: ${entry?.date}`);
    if (seen.has(date)) throw badRequest(`Duplicate holiday date: ${date}`);
    seen.add(date);
    cleaned.push({ date, label: entry.label || 'Closed', closesEarlyAt: entry.closesEarlyAt || null });
  }
  cleaned.sort((a, b) => a.date.localeCompare(b.date));

  branch.holidays = cleaned;
  branch.updatedAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: 'org.branch.holidays.updated', targetType: 'branch', targetId: branch.id, orgId: branch.orgId,
    meta: { count: cleaned.length },
  });
  res.json(branch);
}));

/* =========================================================== function 21
   manageServices(branchId) — the service catalogue
   ========================================================================= */
router.get('/services', requireCapability('branches.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.services.filter((s) => s.orgId === orgId);
  if (req.query.branchId) rows = rows.filter((s) => s.branchId === req.query.branchId);
  if (req.query.active !== undefined) rows = rows.filter((s) => String(s.active) === String(req.query.active));
  if (req.query.search) rows = rows.filter((s) => matchesSearch(s, req.query.search, ['name']));
  rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  res.json({
    rows: rows.map((s) => ({
      ...s,
      branchName: byId(data.branches, s.branchId)?.name ?? null,
      bookingCount: data.appointments.filter((a) => a.serviceId === s.id).length,
    })),
    total: rows.length,
  });
}));

router.post('/services', requireCapability('services.write'), wrap(async (req, res) => {
  requireFields(req.body, ['name', 'branchId', 'durationMin']);
  const data = db();
  const branch = assertSameOrg(req, byId(data.branches, req.body.branchId), 'branch');
  const durationMin = Number(req.body.durationMin);
  if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 480) {
    throw badRequest('durationMin must be between 1 and 480');
  }
  const service = {
    id: id('svc'), orgId: branch.orgId, branchId: branch.id,
    name: req.body.name.trim(), durationMin,
    priceCents: Number(req.body.priceCents) || 0,
    currency: req.body.currency || 'NGN',
    active: req.body.active === undefined ? true : Boolean(req.body.active),
    createdAt: nowIso(),
  };
  data.services.push(service);
  persist();
  writeAuditLog(req, { action: 'org.service.created', targetType: 'service', targetId: service.id, orgId: service.orgId, meta: { name: service.name } });
  res.status(201).json(service);
}));

router.patch('/services/:id', requireCapability('services.write'), wrap(async (req, res) => {
  const service = assertSameOrg(req, byId(db().services, req.params.id), 'service');
  if (req.body.durationMin !== undefined) {
    const durationMin = Number(req.body.durationMin);
    if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 480) {
      throw badRequest('durationMin must be between 1 and 480');
    }
    service.durationMin = durationMin;
  }
  if (req.body.name !== undefined) service.name = String(req.body.name).trim();
  if (req.body.priceCents !== undefined) service.priceCents = Number(req.body.priceCents) || 0;
  if (req.body.currency !== undefined) service.currency = req.body.currency;
  if (req.body.active !== undefined) service.active = Boolean(req.body.active);
  service.updatedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'org.service.updated', targetType: 'service', targetId: service.id, orgId: service.orgId });
  res.json(service);
}));

router.delete('/services/:id', requireCapability('services.write'), wrap(async (req, res) => {
  const data = db();
  const service = assertSameOrg(req, byId(data.services, req.params.id), 'service');
  const upcoming = data.appointments.filter((a) => a.serviceId === service.id
    && ['booked', 'checked_in'].includes(a.status) && new Date(a.startsAt).getTime() > Date.now());
  if (upcoming.length) {
    throw conflict(`${upcoming.length} upcoming appointment(s) use this service. Deactivate it instead.`);
  }
  data.services = data.services.filter((s) => s.id !== service.id);
  persist();
  writeAuditLog(req, { action: 'org.service.deleted', targetType: 'service', targetId: service.id, orgId: service.orgId });
  res.json({ ok: true, id: service.id });
}));

/* =========================================================== function 22
   manageSubscription(orgId) + renderBillingPanel data
   ========================================================================= */
router.get('/billing', requireCapability('billing.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const org = byId(data.organizations, orgId);
  if (!org) throw notFound('Unknown organization');

  const invoices = data.invoices.filter((i) => i.orgId === orgId)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  const seatsUsed = data.users.filter((u) => u.orgId === orgId && u.status === 'active').length;
  const plan = PLANS[org.plan] ?? PLANS.starter;

  res.json({
    organization: { id: org.id, name: org.name, status: org.status },
    subscription: {
      plan: org.plan, planLabel: plan.label, priceCents: plan.priceCents,
      seats: org.seats, seatsUsed, seatsRemaining: Math.max(0, org.seats - seatsUsed),
      maxSeats: plan.maxSeats, maxBranches: plan.maxBranches,
      renewsAt: invoices[0]?.periodEnd ?? null,
      // Flagged so the UI can show a "seats over limit" warning.
      overSeatLimit: seatsUsed > org.seats,
    },
    plans: Object.entries(PLANS).map(([key, v]) => ({ key, ...v })),
    invoices,
    totals: {
      paidCents: invoices.filter((i) => i.status === 'paid').reduce((s, i) => s + i.amountCents, 0),
      openCents: invoices.filter((i) => i.status === 'open').reduce((s, i) => s + i.amountCents, 0),
    },
  });
}));

router.patch('/billing/subscription', requireCapability('billing.write'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  const org = byId(data.organizations, orgId);
  if (!org) throw notFound('Unknown organization');

  const from = { plan: org.plan, seats: org.seats };
  if (req.body.plan !== undefined) {
    if (!PLANS[req.body.plan]) throw badRequest(`Unknown plan: ${req.body.plan}`);
    org.plan = req.body.plan;
  }
  if (req.body.seats !== undefined) {
    const seats = Number(req.body.seats);
    const activeUsers = data.users.filter((u) => u.orgId === orgId && u.status === 'active').length;
    if (!Number.isInteger(seats) || seats < 1) throw badRequest('seats must be a positive integer');
    if (seats < activeUsers) throw badRequest(`You have ${activeUsers} active users — suspend some before dropping to ${seats} seats.`);
    if (seats > PLANS[org.plan].maxSeats) {
      throw badRequest(`The ${PLANS[org.plan].label} plan caps at ${PLANS[org.plan].maxSeats} seats.`);
    }
    org.seats = seats;
  }
  const branchCount = data.branches.filter((b) => b.orgId === orgId && b.status !== 'archived').length;
  if (branchCount > PLANS[org.plan].maxBranches) {
    org.plan = from.plan;
    throw badRequest(`You have ${branchCount} active branches — the ${PLANS[req.body.plan].label} plan allows ${PLANS[req.body.plan].maxBranches}.`);
  }

  org.updatedAt = nowIso();
  persist();
  writeAuditLog(req, {
    action: 'billing.subscription.updated', targetType: 'organization', targetId: org.id, orgId,
    meta: { from, to: { plan: org.plan, seats: org.seats } },
  });
  res.json({ plan: org.plan, seats: org.seats, planLabel: PLANS[org.plan].label });
}));

export default router;
export { PLANS, DAY_KEYS, ORG_STATUSES };
