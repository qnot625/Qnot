import fs from 'node:fs';
import { config, ROLE_KEYS } from './config.js';
import { replaceAll, id, nowIso } from './db.js';
import { hashPassword, randomToken } from './auth/passwords.js';

/**
 * Deterministic demo dataset. Names/branches mirror frontend/team.html so the
 * admin console and the existing demo tell the same story.
 * Run: npm run seed   (add --force to overwrite an existing db.json)
 */

// Small seeded PRNG so repeated seeds produce the same numbers.
let seedState = 1337;
const rnd = () => {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296;
  return seedState / 4294967296;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (min, max) => Math.floor(rnd() * (max - min + 1)) + min;

const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const daysAgo = (n, hour = 9, minute = 0) => {
  const d = new Date(Date.now() - n * DAY);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
const inDays = (n, hour = 9, minute = 0) => {
  const d = new Date(Date.now() + n * DAY);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};

const WEEK_HOURS = {
  mon: { open: '08:00', close: '17:00', closed: false },
  tue: { open: '08:00', close: '17:00', closed: false },
  wed: { open: '08:00', close: '17:00', closed: false },
  thu: { open: '08:00', close: '17:00', closed: false },
  fri: { open: '08:00', close: '16:00', closed: false },
  sat: { open: '09:00', close: '13:00', closed: false },
  sun: { open: '00:00', close: '00:00', closed: true },
};

const DEFAULT_QUEUE_RULES = {
  capacity: 60,
  slaMinutes: 15,
  maxWaitAlertMinutes: 25,
  priorityLanes: ['accessibility', 'senior', 'staff-referral'],
  allowWalkIns: true,
  autoSkipAfterMinutes: 5,
};

export function buildDataset() {
  const password = 'Admin123!';
  const cred = hashPassword(password);

  /* ---------------------------------------------------------------- orgs */
  const org1 = {
    id: 'org_qnot_health', name: 'City Health Group', slug: 'city-health',
    industry: 'Healthcare', status: 'active', plan: 'professional', seats: 25,
    ownerEmail: 'amina@qnot.io', country: 'NG', createdAt: daysAgo(240),
  };
  const org2 = {
    id: 'org_unilag', name: 'University of Lagos', slug: 'unilag',
    industry: 'Education', status: 'active', plan: 'enterprise', seats: 120,
    ownerEmail: 'registrar@unilag.edu.ng', country: 'NG', createdAt: daysAgo(180),
  };
  const org3 = {
    id: 'org_embassy_ca', name: 'Embassy of Canada', slug: 'embassy-ca',
    industry: 'Government', status: 'pending', plan: 'starter', seats: 10,
    ownerEmail: 'consular@example.ca', country: 'CA', createdAt: daysAgo(6),
  };
  const org4 = {
    id: 'org_fastbank', name: 'FastBank Retail', slug: 'fastbank',
    industry: 'Financial', status: 'suspended', plan: 'professional', seats: 40,
    ownerEmail: 'ops@fastbank.example', country: 'GH', createdAt: daysAgo(400),
    suspendedAt: daysAgo(21), suspendReason: 'Payment failed 3 cycles',
  };
  const organizations = [org1, org2, org3, org4];

  /* ------------------------------------------------------------- branches */
  const branches = [
    { id: 'br_main', orgId: org1.id, name: 'Main Branch', address: '12 Awolowo Rd, Ikoyi, Lagos', timezone: 'Africa/Lagos', status: 'active', hours: structuredClone(WEEK_HOURS), holidays: [{ date: inDays(20).slice(0, 10), label: 'Independence Day' }], queueRules: { ...DEFAULT_QUEUE_RULES }, createdAt: daysAgo(240) },
    { id: 'br_north', orgId: org1.id, name: 'North Wing Clinic', address: '4 Herbert Macaulay Way, Yaba', timezone: 'Africa/Lagos', status: 'active', hours: structuredClone(WEEK_HOURS), holidays: [], queueRules: { ...DEFAULT_QUEUE_RULES, capacity: 40, slaMinutes: 12 }, createdAt: daysAgo(200) },
    { id: 'br_downtown', orgId: org1.id, name: 'Downtown Financial Center', address: '1 Broad St, Lagos Island', timezone: 'Africa/Lagos', status: 'active', hours: structuredClone(WEEK_HOURS), holidays: [], queueRules: { ...DEFAULT_QUEUE_RULES, capacity: 80, slaMinutes: 20 }, createdAt: daysAgo(150) },
    { id: 'br_campus', orgId: org2.id, name: 'City Campus', address: 'University Rd, Akoka', timezone: 'Africa/Lagos', status: 'active', hours: structuredClone(WEEK_HOURS), holidays: [], queueRules: { ...DEFAULT_QUEUE_RULES, capacity: 150 }, createdAt: daysAgo(180) },
  ];

  /* ------------------------------------------------------------- services */
  const services = [
    { id: 'svc_blood', orgId: org1.id, branchId: 'br_main', name: 'Blood Test', durationMin: 15, priceCents: 750000, currency: 'NGN', active: true },
    { id: 'svc_mri', orgId: org1.id, branchId: 'br_main', name: 'MRI Scan', durationMin: 45, priceCents: 12000000, currency: 'NGN', active: true },
    { id: 'svc_consult', orgId: org1.id, branchId: 'br_main', name: 'General Consultation', durationMin: 20, priceCents: 1500000, currency: 'NGN', active: true },
    { id: 'svc_triage', orgId: org1.id, branchId: 'br_north', name: 'Triage Assessment', durationMin: 10, priceCents: 0, currency: 'NGN', active: true },
    { id: 'svc_xray', orgId: org1.id, branchId: 'br_north', name: 'X-Ray', durationMin: 25, priceCents: 4500000, currency: 'NGN', active: true },
    { id: 'svc_teller', orgId: org1.id, branchId: 'br_downtown', name: 'Teller Service', durationMin: 8, priceCents: 0, currency: 'NGN', active: true },
    { id: 'svc_account', orgId: org1.id, branchId: 'br_downtown', name: 'Account Opening', durationMin: 30, priceCents: 0, currency: 'NGN', active: false },
    { id: 'svc_registry', orgId: org2.id, branchId: 'br_campus', name: 'Course Registration', durationMin: 12, priceCents: 0, currency: 'NGN', active: true },
  ];

  /* ---------------------------------------------------------------- users */
  const mkUser = (over) => ({
    id: id('usr'), orgId: org1.id, branchId: null, status: 'active',
    mustResetPassword: false, lastLoginAt: null, createdAt: daysAgo(120),
    phone: null, ...cred, ...over,
  });

  const superadmin = mkUser({
    id: 'usr_root', orgId: org1.id, name: 'Q-NOT Platform Root', email: 'root@qnot.io',
    role: 'superadmin', branchId: null, lastLoginAt: daysAgo(0, 8, 12), createdAt: daysAgo(400),
  });
  const amina = mkUser({
    id: 'usr_amina', name: 'Amina Khan', email: 'amina@qnot.io', role: 'org_admin',
    branchId: null, lastLoginAt: daysAgo(0, 9, 45), createdAt: daysAgo(240),
  });
  const marcus = mkUser({
    id: 'usr_marcus', name: 'Dr. Marcus Vance', email: 'm.vance@cityhospital.org',
    role: 'branch_manager', branchId: 'br_main', lastLoginAt: daysAgo(0, 8, 30),
  });
  const elena = mkUser({
    id: 'usr_elena', name: 'Elena Rostova', email: 'elena.r@qnot.io',
    role: 'receptionist', branchId: 'br_north', lastLoginAt: daysAgo(0, 9, 20),
  });
  const david = mkUser({
    id: 'usr_david', name: 'David Chen', email: 'd.chen@qnot.io',
    role: 'service_staff', branchId: 'br_main', lastLoginAt: daysAgo(0, 7, 5),
  });
  const samuel = mkUser({
    id: 'usr_samuel', name: 'Samuel Okafor', email: 's.okafor@qnot.io',
    role: 'security', branchId: 'br_downtown', lastLoginAt: daysAgo(1, 16, 40),
  });
  const grace = mkUser({
    id: 'usr_grace', name: 'Grace Adeyemi', email: 'g.adeyemi@qnot.io',
    role: 'event_manager', branchId: 'br_downtown', lastLoginAt: daysAgo(2, 11, 0),
  });
  const tunde = mkUser({
    id: 'usr_tunde', name: 'Tunde Bakare', email: 't.bakare@qnot.io',
    role: 'service_staff', branchId: 'br_north', status: 'suspended',
    suspendedAt: daysAgo(9), suspendReason: 'Extended leave of absence',
    lastLoginAt: daysAgo(30, 14, 0),
  });
  const registrar = mkUser({
    id: 'usr_registrar', orgId: org2.id, name: 'Bola Ogunlesi', email: 'registrar@unilag.edu.ng',
    role: 'org_admin', branchId: null, lastLoginAt: daysAgo(1, 10, 15), createdAt: daysAgo(180),
  });
  const clerk = mkUser({
    id: 'usr_clerk', orgId: org2.id, name: 'Ifeoma Nwosu', email: 'i.nwosu@unilag.edu.ng',
    role: 'receptionist', branchId: 'br_campus', lastLoginAt: daysAgo(0, 11, 30),
  });

  const users = [superadmin, amina, marcus, elena, david, samuel, grace, tunde, registrar, clerk];
  const org1Staff = [marcus, elena, david, grace, tunde];

  /* -------------------------------------------------------------- invites */
  const invites = [
    { id: id('inv'), orgId: org1.id, name: 'Sarah Jenkins', email: 's.jenkins@qnot.io', role: 'event_manager', branchId: 'br_downtown', status: 'pending', token: randomToken(), invitedBy: amina.id, createdAt: daysAgo(3), expiresAt: inDays(4) },
    { id: id('inv'), orgId: org1.id, name: 'Rachel Adams', email: 'rachel@organization.com', role: 'service_staff', branchId: 'br_main', status: 'pending', token: randomToken(), invitedBy: marcus.id, createdAt: daysAgo(1), expiresAt: inDays(6) },
    { id: id('inv'), orgId: org1.id, name: 'Peter Obi', email: 'p.obi@qnot.io', role: 'receptionist', branchId: 'br_north', status: 'expired', token: randomToken(), invitedBy: amina.id, createdAt: daysAgo(30), expiresAt: daysAgo(23) },
  ];

  /* --------------------------------------------------- role change requests */
  const roleRequests = [
    { id: id('rrq'), orgId: org1.id, userId: elena.id, currentRole: 'receptionist', requestedRole: 'branch_manager', reason: 'Covering North Wing while the manager is on leave.', status: 'pending', createdAt: daysAgo(2), decidedAt: null, decidedBy: null },
    { id: id('rrq'), orgId: org1.id, userId: david.id, currentRole: 'service_staff', requestedRole: 'receptionist', reason: 'Moving to the front desk rota next month.', status: 'pending', createdAt: daysAgo(1), decidedAt: null, decidedBy: null },
    { id: id('rrq'), orgId: org1.id, userId: samuel.id, currentRole: 'security', requestedRole: 'event_manager', reason: 'Ran the last three campus events.', status: 'pending', createdAt: daysAgo(0, 8, 0), decidedAt: null, decidedBy: null },
    { id: id('rrq'), orgId: org1.id, userId: grace.id, currentRole: 'event_manager', requestedRole: 'org_admin', reason: 'Requested full access.', status: 'rejected', createdAt: daysAgo(14), decidedAt: daysAgo(13), decidedBy: amina.id, decisionNote: 'Not required for the role.' },
  ];

  /* --------------------------------------------------------- appointments */
  const CUSTOMERS = [
    ['Rahman Ali', 'rahman.ali@example.com'], ['Sarah Osei', 's.osei@example.com'],
    ['David Mensah', 'd.mensah@example.com'], ['Chioma Eze', 'c.eze@example.com'],
    ['Musa Ibrahim', 'm.ibrahim@example.com'], ['Linda Baptiste', 'l.baptiste@example.com'],
    ['Kwame Boateng', 'k.boateng@example.com'], ['Zainab Yusuf', 'z.yusuf@example.com'],
    ['Peter Nkemdirim', 'p.nkem@example.com'], ['Fatima Bello', 'f.bello@example.com'],
  ];
  const org1Services = services.filter((s) => s.orgId === org1.id);
  const appointments = [];

  // 30 days of history: completed / no-show / cancelled mix for the no-show report.
  for (let d = 30; d >= 1; d -= 1) {
    for (let n = 0; n < int(2, 5); n += 1) {
      const svc = pick(org1Services);
      const [name, email] = pick(CUSTOMERS);
      const roll = rnd();
      const status = roll < 0.72 ? 'completed' : roll < 0.86 ? 'no_show' : 'cancelled';
      const startsAt = daysAgo(d, int(8, 15), pick([0, 15, 30, 45]));
      appointments.push({
        id: id('apt'), orgId: org1.id, branchId: svc.branchId, serviceId: svc.id,
        customerName: name, customerEmail: email,
        staffId: pick(org1Staff.filter((u) => u.branchId === svc.branchId))?.id ?? david.id,
        startsAt, durationMin: svc.durationMin, status,
        cancelReason: status === 'cancelled' ? pick(['Customer rescheduled', 'Branch closure', 'Staff unavailable']) : null,
        createdAt: daysAgo(d + int(1, 5)),
      });
    }
  }
  // Upcoming, so reassign / cancel / bulk-reschedule have live targets.
  for (let d = 0; d <= 6; d += 1) {
    for (let n = 0; n < int(3, 6); n += 1) {
      const svc = pick(org1Services);
      const [name, email] = pick(CUSTOMERS);
      appointments.push({
        id: id('apt'), orgId: org1.id, branchId: svc.branchId, serviceId: svc.id,
        customerName: name, customerEmail: email,
        staffId: pick(org1Staff.filter((u) => u.branchId === svc.branchId))?.id ?? david.id,
        startsAt: inDays(d, int(8, 15), pick([0, 15, 30, 45])), durationMin: svc.durationMin,
        status: d === 0 ? pick(['booked', 'checked_in']) : 'booked',
        cancelReason: null, createdAt: daysAgo(int(1, 10)),
      });
    }
  }
  for (let n = 0; n < 6; n += 1) {
    const [name, email] = pick(CUSTOMERS);
    appointments.push({
      id: id('apt'), orgId: org2.id, branchId: 'br_campus', serviceId: 'svc_registry',
      customerName: name, customerEmail: email, staffId: clerk.id,
      startsAt: inDays(int(0, 5), int(9, 15), 0), durationMin: 12,
      status: 'booked', cancelReason: null, createdAt: daysAgo(int(1, 8)),
    });
  }

  /* --------------------------------------------------------- queue tickets */
  const queueTickets = [];
  const QUEUE_PLAN = [
    ['br_main', 'svc_consult', 'A', ['serving', 'called', 'waiting', 'waiting', 'waiting', 'completed', 'completed']],
    ['br_north', 'svc_triage', 'B', ['serving', 'waiting', 'waiting', 'completed', 'skipped']],
    ['br_downtown', 'svc_teller', 'C', ['serving', 'called', 'waiting', 'waiting', 'waiting', 'waiting', 'completed']],
  ];
  for (const [branchId, serviceId, prefix, statuses] of QUEUE_PLAN) {
    statuses.forEach((status, i) => {
      const [name] = pick(CUSTOMERS);
      const joinedMinsAgo = (statuses.length - i) * int(3, 9);
      const joinedAt = iso(Date.now() - joinedMinsAgo * 60000);
      queueTickets.push({
        id: id('tkt'), orgId: org1.id, branchId, serviceId,
        code: `${prefix}-${String(i + 1).padStart(3, '0')}`,
        customerName: name, status,
        priority: rnd() < 0.15 ? 'priority' : 'standard',
        counter: status === 'serving' ? `Counter ${int(1, 4)}` : null,
        staffId: ['serving', 'completed'].includes(status)
          ? (pick(org1Staff.filter((u) => u.branchId === branchId))?.id ?? david.id) : null,
        joinedAt,
        calledAt: ['called', 'serving', 'completed'].includes(status) ? iso(Date.now() - (joinedMinsAgo - 2) * 60000) : null,
        servedAt: ['serving', 'completed'].includes(status) ? iso(Date.now() - (joinedMinsAgo - 3) * 60000) : null,
        completedAt: status === 'completed' ? iso(Date.now() - int(1, 20) * 60000) : null,
        history: [],
      });
    });
  }

  /* --------------------------------------------------------------- events */
  const events = [
    { id: 'evt_openday', orgId: org1.id, branchId: 'br_main', name: 'Community Health Open Day', description: 'Free screening and consultations.', startsAt: inDays(5, 9), endsAt: inDays(5, 16), capacity: 200, status: 'published', createdAt: daysAgo(20) },
    { id: 'evt_vaccine', orgId: org1.id, branchId: 'br_north', name: 'Vaccination Drive', description: 'Walk-in vaccination clinic.', startsAt: inDays(12, 8), endsAt: inDays(12, 14), capacity: 120, status: 'draft', createdAt: daysAgo(4) },
    { id: 'evt_finance', orgId: org1.id, branchId: 'br_downtown', name: 'SME Finance Clinic', description: 'Advisory sessions for small businesses.', startsAt: daysAgo(3, 10), endsAt: daysAgo(3, 15), capacity: 80, status: 'completed', createdAt: daysAgo(30) },
  ];
  const guests = [];
  for (const evt of events) {
    const count = evt.status === 'completed' ? 8 : 6;
    for (let i = 0; i < count; i += 1) {
      const [name, email] = pick(CUSTOMERS);
      const checked = evt.status === 'completed' ? rnd() < 0.75 : rnd() < 0.2;
      guests.push({
        id: id('gst'), orgId: org1.id, eventId: evt.id, name, email,
        code: `${evt.id.slice(4, 8).toUpperCase()}-${randomToken(3).toUpperCase()}`,
        status: checked ? 'checked_in' : 'registered',
        checkedInAt: checked ? daysAgo(evt.status === 'completed' ? 3 : 0, int(9, 14), int(0, 59)) : null,
        checkedInBy: checked ? samuel.id : null,
        registeredAt: daysAgo(int(2, 15)),
      });
    }
  }

  /* ------------------------------------------------ notification templates */
  const tpl = (over) => ({ id: id('tpl'), orgId: org1.id, updatedAt: daysAgo(int(2, 40)), updatedBy: amina.id, enabled: true, ...over });
  const notificationTemplates = [
    tpl({ key: 'appointment_reminder', channel: 'email', name: 'Appointment reminder', subject: 'Your appointment at {{branch}} is tomorrow', body: 'Hi {{customer_name}},\n\nThis is a reminder for your {{service}} appointment on {{date}} at {{time}}, {{branch}}.\n\nReply CANCEL to cancel.' }),
    tpl({ key: 'queue_called', channel: 'sms', name: 'Queue called', subject: null, body: 'Q-NOT: Ticket {{ticket_code}} — please proceed to {{counter}} now.' }),
    tpl({ key: 'queue_position', channel: 'whatsapp', name: 'Queue position update', subject: null, body: 'You are #{{position}} in line at {{branch}}. Estimated wait {{eta}} minutes.' }),
    tpl({ key: 'booking_confirmed', channel: 'email', name: 'Booking confirmation', subject: 'Booking confirmed — {{service}}', body: 'Your booking is confirmed.\n\nReference: {{appointment_id}}\nWhen: {{date}} {{time}}\nWhere: {{branch}}' }),
    tpl({ key: 'event_checkin', channel: 'email', name: 'Event check-in pass', subject: 'Your pass for {{event_name}}', body: 'Show this code at the gate: {{guest_code}}' }),
    tpl({ key: 'no_show_followup', channel: 'sms', name: 'No-show follow-up', subject: null, body: 'We missed you at {{branch}}. Rebook any time at {{booking_link}}.', enabled: false }),
  ];

  /* ------------------------------------------------ broadcasts + deliveries */
  const broadcasts = [
    { id: id('bcs'), orgId: org1.id, audience: 'all_customers', channel: 'email', subject: 'Holiday opening hours', message: 'Main Branch will close at 13:00 on Friday.', sentBy: amina.id, sentAt: daysAgo(5, 12), recipientCount: 412, status: 'sent' },
    { id: id('bcs'), orgId: org1.id, audience: 'branch_staff', channel: 'sms', subject: null, message: 'Team briefing moved to 08:15 tomorrow.', sentBy: marcus.id, sentAt: daysAgo(1, 17, 30), recipientCount: 14, status: 'sent' },
  ];
  const deliveries = [];
  const DELIVERY_STATUSES = ['delivered', 'delivered', 'delivered', 'delivered', 'failed', 'bounced', 'queued'];
  for (let i = 0; i < 40; i += 1) {
    const template = pick(notificationTemplates);
    const status = pick(DELIVERY_STATUSES);
    const [name, email] = pick(CUSTOMERS);
    deliveries.push({
      id: id('dlv'), orgId: org1.id,
      broadcastId: rnd() < 0.25 ? pick(broadcasts).id : null,
      channel: template.channel, templateKey: template.key,
      to: template.channel === 'email' ? email : `+2348${int(10000000, 99999999)}`,
      recipientName: name, status,
      error: status === 'failed' ? 'Upstream gateway timeout' : status === 'bounced' ? 'Mailbox does not exist' : null,
      createdAt: daysAgo(int(0, 14), int(8, 18), int(0, 59)),
    });
  }
  deliveries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  /* ------------------------------------------------------------- invoices */
  const PLAN_CENTS = { starter: 4900, professional: 14900, enterprise: 49900 };
  const invoices = [];
  for (const org of [org1, org2]) {
    for (let m = 3; m >= 0; m -= 1) {
      const periodStart = new Date(); periodStart.setMonth(periodStart.getMonth() - m, 1); periodStart.setHours(0, 0, 0, 0);
      const periodEnd = new Date(periodStart); periodEnd.setMonth(periodEnd.getMonth() + 1); periodEnd.setDate(0);
      invoices.push({
        id: id('inv'), orgId: org.id,
        number: `QN-${periodStart.getFullYear()}${String(periodStart.getMonth() + 1).padStart(2, '0')}-${org.slug.slice(0, 4).toUpperCase()}`,
        amountCents: PLAN_CENTS[org.plan] ?? 4900, currency: 'USD',
        status: m === 0 ? 'open' : 'paid',
        periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(),
        issuedAt: periodStart.toISOString(),
        paidAt: m === 0 ? null : new Date(periodStart.getTime() + 2 * DAY).toISOString(),
      });
    }
  }

  /* -------------------------------------------------------- Q-Guide usage */
  const qguideUsage = [];
  for (let d = 29; d >= 0; d -= 1) {
    for (const org of [org1, org2]) {
      const requests = org.id === org1.id ? int(40, 220) : int(10, 90);
      const inputTokens = requests * int(180, 420);
      const outputTokens = requests * int(90, 260);
      qguideUsage.push({
        id: id('qgu'), orgId: org.id, date: daysAgo(d, 0, 0).slice(0, 10),
        requests, inputTokens, outputTokens,
        // Illustrative unit economics; wire to real billing when Q-Guide ships.
        costCents: Math.round((inputTokens / 1000) * 0.3 + (outputTokens / 1000) * 1.5),
      });
    }
  }
  const qguideGuardrails = [
    { orgId: org1.id, enabled: true, allowedRoles: ['superadmin', 'org_admin', 'branch_manager', 'receptionist'], blockedTopics: ['patient diagnosis', 'staff salaries', 'legal advice'], maxTokensPerDay: 500000, maxRequestsPerUserPerDay: 80, exposeRevenue: false, exposeCustomerPII: false, systemNote: 'Never quote medical advice. Defer clinical questions to a practitioner.', updatedAt: daysAgo(7), updatedBy: amina.id },
    { orgId: org2.id, enabled: true, allowedRoles: ['superadmin', 'org_admin'], blockedTopics: ['student grades'], maxTokensPerDay: 200000, maxRequestsPerUserPerDay: 40, exposeRevenue: true, exposeCustomerPII: false, systemNote: '', updatedAt: daysAgo(12), updatedBy: registrar.id },
  ];

  /* ------------------------------------------------------- seed audit rows */
  const auditLog = [
    { id: id('aud'), orgId: org1.id, actorId: amina.id, actorName: amina.name, actorRole: 'org_admin', impersonatorId: null, action: 'org.branch.created', targetType: 'branch', targetId: 'br_downtown', meta: { name: 'Downtown Financial Center' }, ip: '102.89.34.10', createdAt: daysAgo(150, 11, 2) },
    { id: id('aud'), orgId: org1.id, actorId: amina.id, actorName: amina.name, actorRole: 'org_admin', impersonatorId: null, action: 'user.suspended', targetType: 'user', targetId: tunde.id, meta: { reason: 'Extended leave of absence' }, ip: '102.89.34.10', createdAt: daysAgo(9, 15, 20) },
    { id: id('aud'), orgId: org1.id, actorId: marcus.id, actorName: marcus.name, actorRole: 'branch_manager', impersonatorId: null, action: 'queue.rules.updated', targetType: 'branch', targetId: 'br_main', meta: { slaMinutes: 15 }, ip: '102.89.34.44', createdAt: daysAgo(4, 9, 5) },
    { id: id('aud'), orgId: org1.id, actorId: amina.id, actorName: amina.name, actorRole: 'org_admin', impersonatorId: null, action: 'notification.broadcast.sent', targetType: 'broadcast', targetId: broadcasts[0].id, meta: { recipientCount: 412 }, ip: '102.89.34.10', createdAt: daysAgo(5, 12, 1) },
    { id: id('aud'), orgId: org4.id, actorId: superadmin.id, actorName: superadmin.name, actorRole: 'superadmin', impersonatorId: null, action: 'org.status.changed', targetType: 'organization', targetId: org4.id, meta: { from: 'active', to: 'suspended', reason: 'Payment failed 3 cycles' }, ip: '41.58.12.9', createdAt: daysAgo(21, 10, 0) },
  ];

  return {
    dataset: {
      organizations, branches, services, users, invites, roleRequests,
      permissionOverrides: {}, appointments, queueTickets, events, guests,
      notificationTemplates, broadcasts, deliveries, invoices, auditLog,
      qguideUsage, qguideGuardrails, sessions: [],
      meta: { seededAt: nowIso(), roles: ROLE_KEYS },
    },
    password,
  };
}

export async function seed({ force = false } = {}) {
  if (fs.existsSync(config.dataFile) && !force) {
    return { skipped: true, file: config.dataFile };
  }
  const { dataset, password } = buildDataset();
  await replaceAll(dataset);
  return { skipped: false, file: config.dataFile, password, dataset };
}

// CLI entry
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const force = process.argv.includes('--force');
  const result = await seed({ force });
  if (result.skipped) {
    console.log(`db.json already exists at ${result.file} — pass --force to overwrite.`);
  } else {
    console.log(`Seeded ${result.file}`);
    console.log('\nSign in at http://localhost:4000/ with any of:');
    console.log('  root@qnot.io            superadmin   (sees every organization)');
    console.log('  amina@qnot.io           org_admin    (City Health Group)');
    console.log('  m.vance@cityhospital.org branch_manager');
    console.log('  elena.r@qnot.io         receptionist (deliberately limited)');
    console.log(`\n  password for all: ${result.password}\n`);
  }
}
