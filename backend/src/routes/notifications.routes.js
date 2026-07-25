import { Router } from 'express';
import { db, persist, id, nowIso, matchesSearch, paginate, byId } from '../db.js';
import { wrap, requireFields, badRequest, conflict } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireCapability, scopeOrgId, assertSameOrg } from '../auth/roles.js';
import { writeAuditLog } from '../audit.js';

const router = Router();
router.use(requireAuth);

const CHANNELS = ['email', 'sms', 'whatsapp', 'push'];
const DELIVERY_STATUSES = ['queued', 'sent', 'delivered', 'failed', 'bounced'];

/**
 * No mail/SMS transport is wired up yet. Broadcasts are recorded and their
 * deliveries are written as "queued" so the log and the UI are truthful about
 * what has actually left the building. Swap dispatch() for a real provider.
 */
const TRANSPORT_CONFIGURED = false;

const PLACEHOLDER_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;
const KNOWN_PLACEHOLDERS = new Set([
  'customer_name', 'service', 'date', 'time', 'branch', 'ticket_code', 'counter',
  'position', 'eta', 'appointment_id', 'event_name', 'guest_code', 'booking_link',
  'organization', 'staff_name',
]);

function placeholdersIn(text) {
  return [...new Set([...String(text || '').matchAll(PLACEHOLDER_RE)].map((m) => m[1].toLowerCase()))];
}

const AUDIENCES = {
  all_customers: 'Everyone with an appointment or ticket on record',
  upcoming_appointments: 'Customers with an upcoming appointment',
  waiting_now: 'Everyone currently in a queue',
  branch_staff: 'Active staff at the selected branch',
  all_staff: 'Every active member of the organization',
  event_guests: 'Registered guests for the selected event',
};

/** Resolves an audience key into concrete recipients. */
function resolveAudience(orgId, audience, { branchId, eventId } = {}) {
  const data = db();
  const staffToRecipient = (u) => ({ name: u.name, email: u.email, phone: u.phone, kind: 'staff', userId: u.id });

  switch (audience) {
    case 'all_customers': {
      const seen = new Map();
      for (const a of data.appointments.filter((x) => x.orgId === orgId)) {
        const key = a.customerEmail || a.customerName;
        if (!seen.has(key)) seen.set(key, { name: a.customerName, email: a.customerEmail, phone: null, kind: 'customer' });
      }
      for (const t of data.queueTickets.filter((x) => x.orgId === orgId)) {
        if (!seen.has(t.customerName)) seen.set(t.customerName, { name: t.customerName, email: null, phone: null, kind: 'customer' });
      }
      return [...seen.values()];
    }
    case 'upcoming_appointments':
      return data.appointments
        .filter((a) => a.orgId === orgId && ['booked', 'checked_in'].includes(a.status)
          && new Date(a.startsAt).getTime() >= Date.now()
          && (!branchId || a.branchId === branchId))
        .map((a) => ({ name: a.customerName, email: a.customerEmail, phone: null, kind: 'customer', appointmentId: a.id }));
    case 'waiting_now':
      return data.queueTickets
        .filter((t) => t.orgId === orgId && ['waiting', 'called'].includes(t.status)
          && (!branchId || t.branchId === branchId))
        .map((t) => ({ name: t.customerName, email: null, phone: null, kind: 'customer', ticketCode: t.code }));
    case 'branch_staff':
      if (!branchId) throw badRequest('branchId is required for the branch_staff audience');
      return data.users.filter((u) => u.orgId === orgId && u.status === 'active' && u.branchId === branchId).map(staffToRecipient);
    case 'all_staff':
      return data.users.filter((u) => u.orgId === orgId && u.status === 'active').map(staffToRecipient);
    case 'event_guests': {
      if (!eventId) throw badRequest('eventId is required for the event_guests audience');
      const event = byId(data.events, eventId);
      if (!event || event.orgId !== orgId) throw badRequest('Unknown event');
      return data.guests.filter((g) => g.eventId === eventId)
        .map((g) => ({ name: g.name, email: g.email, phone: null, kind: 'guest', guestId: g.id }));
    }
    default:
      throw badRequest(`Unknown audience. Valid: ${Object.keys(AUDIENCES).join(', ')}`);
  }
}

/* =========================================================== function 30
   manageNotificationTemplates
   ========================================================================= */
router.get('/notifications/templates', requireCapability('notifications.templates'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.notificationTemplates.filter((t) => t.orgId === orgId);
  if (req.query.channel) rows = rows.filter((t) => t.channel === req.query.channel);
  if (req.query.search) rows = rows.filter((t) => matchesSearch(t, req.query.search, ['name', 'key', 'subject', 'body']));
  rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  res.json({
    rows: rows.map((t) => ({ ...t, placeholders: placeholdersIn(`${t.subject ?? ''} ${t.body}`) })),
    total: rows.length,
    channels: CHANNELS,
    knownPlaceholders: [...KNOWN_PLACEHOLDERS].sort(),
  });
}));

router.post('/notifications/templates', requireCapability('notifications.templates'), wrap(async (req, res) => {
  requireFields(req.body, ['key', 'name', 'channel', 'body']);
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  if (!CHANNELS.includes(req.body.channel)) throw badRequest(`channel must be one of: ${CHANNELS.join(', ')}`);
  if (data.notificationTemplates.some((t) => t.orgId === orgId && t.key === req.body.key)) {
    throw conflict(`A template with key "${req.body.key}" already exists`);
  }
  const unknown = placeholdersIn(`${req.body.subject ?? ''} ${req.body.body}`).filter((p) => !KNOWN_PLACEHOLDERS.has(p));
  if (unknown.length) throw badRequest(`Unknown placeholder(s): ${unknown.map((u) => `{{${u}}}`).join(', ')}`);

  const template = {
    id: id('tpl'), orgId, key: String(req.body.key).trim(), name: req.body.name.trim(),
    channel: req.body.channel, subject: req.body.subject || null, body: req.body.body,
    enabled: req.body.enabled === undefined ? true : Boolean(req.body.enabled),
    updatedAt: nowIso(), updatedBy: req.auth.user.id, createdAt: nowIso(),
  };
  data.notificationTemplates.push(template);
  persist();
  writeAuditLog(req, { action: 'notification.template.created', targetType: 'template', targetId: template.id, orgId, meta: { key: template.key } });
  res.status(201).json(template);
}));

router.patch('/notifications/templates/:id', requireCapability('notifications.templates'), wrap(async (req, res) => {
  const template = assertSameOrg(req, byId(db().notificationTemplates, req.params.id), 'template');
  const nextSubject = req.body.subject !== undefined ? req.body.subject : template.subject;
  const nextBody = req.body.body !== undefined ? req.body.body : template.body;
  const unknown = placeholdersIn(`${nextSubject ?? ''} ${nextBody}`).filter((p) => !KNOWN_PLACEHOLDERS.has(p));
  if (unknown.length) throw badRequest(`Unknown placeholder(s): ${unknown.map((u) => `{{${u}}}`).join(', ')}`);

  const before = { subject: template.subject, body: template.body, enabled: template.enabled, channel: template.channel };
  if (req.body.name !== undefined) template.name = String(req.body.name).trim();
  if (req.body.channel !== undefined) {
    if (!CHANNELS.includes(req.body.channel)) throw badRequest(`channel must be one of: ${CHANNELS.join(', ')}`);
    template.channel = req.body.channel;
  }
  if (req.body.subject !== undefined) template.subject = req.body.subject || null;
  if (req.body.body !== undefined) template.body = req.body.body;
  if (req.body.enabled !== undefined) template.enabled = Boolean(req.body.enabled);
  template.updatedAt = nowIso();
  template.updatedBy = req.auth.user.id;
  persist();
  writeAuditLog(req, {
    action: 'notification.template.updated', targetType: 'template', targetId: template.id, orgId: template.orgId,
    meta: { key: template.key, before },
  });
  res.json({ ...template, placeholders: placeholdersIn(`${template.subject ?? ''} ${template.body}`) });
}));

router.delete('/notifications/templates/:id', requireCapability('notifications.templates'), wrap(async (req, res) => {
  const data = db();
  const template = assertSameOrg(req, byId(data.notificationTemplates, req.params.id), 'template');
  data.notificationTemplates = data.notificationTemplates.filter((t) => t.id !== template.id);
  persist();
  writeAuditLog(req, { action: 'notification.template.deleted', targetType: 'template', targetId: template.id, orgId: template.orgId });
  res.json({ ok: true, id: template.id });
}));

/** Render a template against sample values, so admins can preview before saving. */
router.post('/notifications/templates/:id/preview', requireCapability('notifications.templates'), wrap(async (req, res) => {
  const template = assertSameOrg(req, byId(db().notificationTemplates, req.params.id), 'template');
  const sample = {
    customer_name: 'Rahman Ali', service: 'Blood Test', date: 'Friday 14 March',
    time: '10:30', branch: 'Main Branch', ticket_code: 'A-014', counter: 'Counter 3',
    position: '3', eta: '12', appointment_id: 'APT-88213', event_name: 'Community Health Open Day',
    guest_code: 'OPEN-7F2', booking_link: 'https://q-not.app/b/city-health',
    organization: 'City Health Group', staff_name: 'Dr. Marcus Vance',
    ...(req.body?.values || {}),
  };
  const fill = (text) => String(text || '').replace(PLACEHOLDER_RE, (_m, key) => sample[key.toLowerCase()] ?? `{{${key}}}`);
  res.json({
    channel: template.channel,
    subject: fill(template.subject),
    body: fill(template.body),
    unresolved: placeholdersIn(fill(`${template.subject ?? ''} ${template.body}`)),
  });
}));

/* =========================================================== function 31
   sendBroadcast(audience, channel, message)
   ========================================================================= */
router.get('/notifications/audiences', requireCapability('notifications.broadcast'), wrap(async (req, res) => {
  const orgId = scopeOrgId(req, req.query.orgId);
  res.json({
    audiences: Object.entries(AUDIENCES).map(([key, description]) => {
      let size = null;
      try {
        size = resolveAudience(orgId, key, { branchId: req.query.branchId, eventId: req.query.eventId }).length;
      } catch {
        size = null; // needs a branchId/eventId the caller hasn't chosen yet
      }
      return { key, description, size, requiresBranch: key === 'branch_staff', requiresEvent: key === 'event_guests' };
    }),
    channels: CHANNELS,
    transportConfigured: TRANSPORT_CONFIGURED,
  });
}));

router.post('/notifications/broadcast', requireCapability('notifications.broadcast'), wrap(async (req, res) => {
  requireFields(req.body, ['audience', 'channel', 'message']);
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  if (!CHANNELS.includes(req.body.channel)) throw badRequest(`channel must be one of: ${CHANNELS.join(', ')}`);
  if (String(req.body.message).trim().length < 4) throw badRequest('Message is too short');
  if (req.body.channel === 'email' && !req.body.subject) throw badRequest('Email broadcasts need a subject');

  const recipients = resolveAudience(orgId, req.body.audience, {
    branchId: req.body.branchId, eventId: req.body.eventId,
  });
  // Only recipients we can actually reach on the chosen channel.
  const reachable = recipients.filter((r) => (req.body.channel === 'email' ? Boolean(r.email) : Boolean(r.phone) || req.body.channel === 'push'));

  if (req.body.dryRun) {
    return res.json({
      dryRun: true, audience: req.body.audience, channel: req.body.channel,
      matched: recipients.length, reachable: reachable.length,
      unreachable: recipients.length - reachable.length,
      sample: reachable.slice(0, 10).map((r) => ({ name: r.name, to: r.email || r.phone })),
      transportConfigured: TRANSPORT_CONFIGURED,
    });
  }
  if (!reachable.length) throw badRequest(`No ${req.body.channel} recipients in that audience.`);

  const broadcast = {
    id: id('bcs'), orgId, audience: req.body.audience, channel: req.body.channel,
    subject: req.body.subject || null, message: String(req.body.message),
    branchId: req.body.branchId || null, eventId: req.body.eventId || null,
    sentBy: req.auth.user.id, sentAt: nowIso(), recipientCount: reachable.length,
    // Honest status: rows exist, nothing has actually been transmitted.
    status: TRANSPORT_CONFIGURED ? 'sent' : 'queued',
  };
  data.broadcasts.push(broadcast);

  for (const recipient of reachable) {
    data.deliveries.push({
      id: id('dlv'), orgId, broadcastId: broadcast.id, channel: broadcast.channel,
      templateKey: null, to: recipient.email || recipient.phone || recipient.name,
      recipientName: recipient.name,
      status: TRANSPORT_CONFIGURED ? 'sent' : 'queued',
      error: null, createdAt: nowIso(),
    });
  }
  persist();
  writeAuditLog(req, {
    action: 'notification.broadcast.sent', targetType: 'broadcast', targetId: broadcast.id, orgId,
    meta: { audience: broadcast.audience, channel: broadcast.channel, recipientCount: broadcast.recipientCount, transportConfigured: TRANSPORT_CONFIGURED },
  });
  res.status(201).json({
    ...broadcast,
    unreachable: recipients.length - reachable.length,
    note: TRANSPORT_CONFIGURED ? undefined
      : 'No email/SMS provider is configured, so deliveries are recorded as "queued" and nothing was transmitted.',
  });
}));

router.get('/notifications/broadcasts', requireCapability('notifications.log'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const rows = data.broadcasts.filter((b) => b.orgId === orgId)
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  res.json({
    rows: rows.map((b) => ({
      ...b,
      sentByName: byId(data.users, b.sentBy)?.name ?? 'Unknown',
      branchName: b.branchId ? (byId(data.branches, b.branchId)?.name ?? null) : null,
      deliveredCount: data.deliveries.filter((d) => d.broadcastId === b.id && d.status === 'delivered').length,
      failedCount: data.deliveries.filter((d) => d.broadcastId === b.id && ['failed', 'bounced'].includes(d.status)).length,
    })),
    total: rows.length,
  });
}));

/* =========================================================== function 32
   renderDeliveryLog(filters)
   ========================================================================= */
router.get('/notifications/deliveries', requireCapability('notifications.log'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.deliveries.filter((d) => d.orgId === orgId);

  if (req.query.channel) rows = rows.filter((d) => d.channel === req.query.channel);
  if (req.query.status) rows = rows.filter((d) => d.status === req.query.status);
  if (req.query.templateKey) rows = rows.filter((d) => d.templateKey === req.query.templateKey);
  if (req.query.broadcastId) rows = rows.filter((d) => d.broadcastId === req.query.broadcastId);
  if (req.query.from) rows = rows.filter((d) => d.createdAt >= req.query.from);
  if (req.query.to) rows = rows.filter((d) => d.createdAt <= req.query.to);
  if (req.query.search) rows = rows.filter((d) => matchesSearch(d, req.query.search, ['to', 'recipientName', 'templateKey', 'error']));

  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const all = rows.slice();
  const page = paginate(rows, req.query);

  res.json({
    ...page,
    facets: { channels: CHANNELS, statuses: DELIVERY_STATUSES },
    summary: DELIVERY_STATUSES.reduce((acc, s) => {
      acc[s] = all.filter((d) => d.status === s).length;
      return acc;
    }, { total: all.length }),
    failureRatePct: all.length
      ? +((all.filter((d) => ['failed', 'bounced'].includes(d.status)).length / all.length) * 100).toFixed(1)
      : 0,
    transportConfigured: TRANSPORT_CONFIGURED,
  });
}));

/** Retry a failed delivery. Records the attempt; real send needs a transport. */
router.post('/notifications/deliveries/:id/retry', requireCapability('notifications.broadcast'), wrap(async (req, res) => {
  const delivery = assertSameOrg(req, byId(db().deliveries, req.params.id), 'delivery');
  if (!['failed', 'bounced'].includes(delivery.status)) throw conflict('Only failed or bounced deliveries can be retried');
  delivery.status = TRANSPORT_CONFIGURED ? 'sent' : 'queued';
  delivery.error = null;
  delivery.retryCount = (delivery.retryCount || 0) + 1;
  delivery.retriedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'notification.delivery.retried', targetType: 'delivery', targetId: delivery.id, orgId: delivery.orgId });
  res.json({ ...delivery, transportConfigured: TRANSPORT_CONFIGURED });
}));

export default router;
export { CHANNELS, AUDIENCES, TRANSPORT_CONFIGURED };
