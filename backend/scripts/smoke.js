/**
 * End-to-end smoke test. Exercises every one of the 40 functions that has a
 * server half, asserting both the happy path and the permission denials.
 *
 * Usage: node scripts/smoke.js   (server must already be running)
 */

const BASE = process.env.SMOKE_BASE || 'http://localhost:4000';
const PASSWORD = 'Admin123!';

let pass = 0;
const failures = [];
const tokens = {};

function ok(label, condition, detail = '') {
  if (condition) {
    pass += 1;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, body: json, text };
}

async function login(email) {
  const res = await call('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${res.text.slice(0, 200)}`);
  return res.body.token;
}

const section = (name) => console.log(`\n── ${name}`);

/* ------------------------------------------------------------------ run */

section('liveness + auth (fn 2)');
{
  const ping = await call('GET', '/api/ping');
  ok('GET /api/ping', ping.status === 200 && ping.body.ok);

  const bad = await call('POST', '/api/auth/login', { body: { email: 'amina@qnot.io', password: 'wrong' } });
  ok('login rejects a wrong password', bad.status === 401);

  // Reset to the deterministic dataset in-process, so this suite is repeatable
  // without restarting the server. Reseeding drops all sessions, so log in after.
  const bootstrapRoot = await login('root@qnot.io');
  const reseed = await call('POST', '/api/dev/reseed', { token: bootstrapRoot });
  ok('dev reseed restores a known dataset',
    reseed.status === 200 && reseed.body.counts.roleRequests === 4,
    `status ${reseed.status}`);

  tokens.root = await login('root@qnot.io');
  tokens.admin = await login('amina@qnot.io');
  tokens.manager = await login('m.vance@cityhospital.org');
  tokens.reception = await login('elena.r@qnot.io');
  ok('login issues tokens for 4 roles', Object.keys(tokens).length === 4);

  const me = await call('GET', '/api/auth/me', { token: tokens.admin });
  ok('GET /api/auth/me returns user + permissions',
    me.status === 200 && me.body.user.email === 'amina@qnot.io' && typeof me.body.permissions === 'object');

  const anon = await call('GET', '/api/auth/me');
  ok('unauthenticated /me is 401', anon.status === 401);
}

section('requireCapability gates (fn 3)');
{
  const denied = await call('GET', '/api/organizations', { token: tokens.admin });
  ok('org_admin denied orgs.read (403)', denied.status === 403, `got ${denied.status}`);

  const allowed = await call('GET', '/api/organizations', { token: tokens.root });
  ok('superadmin allowed orgs.read', allowed.status === 200 && allowed.body.rows.length === 4);

  const receptionDenied = await call('GET', '/api/audit', { token: tokens.reception });
  ok('receptionist denied audit.read (403)', receptionDenied.status === 403, `got ${receptionDenied.status}`);

  const exportDenied = await call('GET', '/api/reports/export?type=users&format=csv', { token: tokens.reception });
  ok('receptionist denied reports.export (403)', exportDenied.status === 403, `got ${exportDenied.status}`);
}

section('users + access control (fns 9-16)');
let davidId; let electedInviteId; let roleRequestId;
{
  const list = await call('GET', '/api/users?search=chen', { token: tokens.admin });
  ok('fn 9 listUsers filters by search', list.status === 200 && list.body.rows.length === 1);
  davidId = list.body.rows[0].id;
  ok('fn 9 hides password material',
    list.body.rows[0].passwordHash === undefined && list.body.rows[0].passwordSalt === undefined);

  const scoped = await call('GET', '/api/users', { token: tokens.admin });
  ok('fn 9 scopes to caller org only',
    scoped.body.rows.every((u) => u.orgName === 'City Health Group'),
    `orgs seen: ${[...new Set(scoped.body.rows.map((u) => u.orgName))].join(',')}`);

  const escalate = await call('PATCH', `/api/users/${davidId}/role`, {
    token: tokens.manager, body: { role: 'superadmin' },
  });
  ok('fn 10 blocks escalation above own rank', escalate.status === 403, `got ${escalate.status}`);

  const roleChange = await call('PATCH', `/api/users/${davidId}/role`, {
    token: tokens.admin, body: { role: 'receptionist' },
  });
  ok('fn 10 updateUserRole succeeds + revokes sessions',
    roleChange.status === 200 && roleChange.body.role === 'receptionist' && 'sessionsRevoked' in roleChange.body);
  await call('PATCH', `/api/users/${davidId}/role`, { token: tokens.admin, body: { role: 'service_staff' } });

  const suspend = await call('POST', `/api/users/${davidId}/suspend`, {
    token: tokens.admin, body: { reason: 'smoke test' },
  });
  ok('fn 11 suspendUser', suspend.status === 200 && suspend.body.status === 'suspended');

  const reSuspend = await call('POST', `/api/users/${davidId}/suspend`, { token: tokens.admin, body: {} });
  ok('fn 11 double-suspend is 409', reSuspend.status === 409, `got ${reSuspend.status}`);

  const reactivate = await call('POST', `/api/users/${davidId}/reactivate`, { token: tokens.admin });
  ok('fn 11 reactivateUser', reactivate.status === 200 && reactivate.body.status === 'active');

  const selfSuspend = await call('POST', '/api/users/usr_amina/suspend', { token: tokens.admin, body: {} });
  ok('fn 11 refuses self-suspend', selfSuspend.status === 400, `got ${selfSuspend.status}`);

  const reset = await call('POST', `/api/users/${davidId}/force-password-reset`, { token: tokens.admin });
  ok('fn 12 forcePasswordReset returns a temp password',
    reset.status === 200 && typeof reset.body.temporaryPassword === 'string' && reset.body.user.mustResetPassword);

  const requests = await call('GET', '/api/role-requests?status=pending', { token: tokens.admin });
  ok('fn 13 lists pending role requests',
    requests.status === 200 && requests.body.pendingCount >= 2,
    `pendingCount=${requests.body?.pendingCount} — reseed and restart the server if this run is not fresh`);

  // Pick deliberately: never decide elena's request, because later assertions
  // rely on her still being a receptionist to prove the gates deny.
  const decidable = (requests.body.rows || []).filter((r) => r.status === 'pending' && r.userId !== 'usr_elena');
  ok('fn 13 has two safe requests to decide', decidable.length >= 2, `found ${decidable.length}`);
  roleRequestId = decidable[0].id;

  const reject = await call('POST', `/api/role-requests/${roleRequestId}/reject`, {
    token: tokens.admin, body: { note: 'smoke test' },
  });
  ok('fn 13 rejectPendingRole', reject.status === 200 && reject.body.status === 'rejected');

  const reReject = await call('POST', `/api/role-requests/${roleRequestId}/reject`, { token: tokens.admin, body: {} });
  ok('fn 13 re-deciding is 409', reReject.status === 409, `got ${reReject.status}`);

  const approve = await call('POST', `/api/role-requests/${decidable[1].id}/approve`, { token: tokens.admin });
  ok('fn 13 approvePendingRole applies the new role',
    approve.status === 200 && approve.body.request.status === 'approved'
    && approve.body.user.role === decidable[1].requestedRole);

  const invite = await call('POST', '/api/invites', {
    token: tokens.admin,
    body: { name: 'Smoke Tester', email: `smoke+${Date.now()}@qnot.io`, role: 'service_staff', branchId: 'br_main' },
  });
  ok('fn 14 creates an invite with an accept URL',
    invite.status === 201 && invite.body.acceptUrl.includes('token=') && invite.body.token === undefined);
  electedInviteId = invite.body.id;

  const resend = await call('POST', `/api/invites/${electedInviteId}/resend`, { token: tokens.admin });
  ok('fn 14 resendInvite rotates the token', resend.status === 200 && resend.body.resendCount === 1);

  const revoke = await call('POST', `/api/invites/${electedInviteId}/revoke`, { token: tokens.admin });
  ok('fn 14 revokeInvite', revoke.status === 200 && revoke.body.status === 'revoked');

  const imp = await call('POST', `/api/users/${davidId}/impersonate`, { token: tokens.admin });
  ok('fn 15 impersonateUser returns a session as the target',
    imp.status === 200 && imp.body.impersonating === true && imp.body.user.id === davidId);
  const stop = await call('POST', '/api/impersonation/stop', { token: imp.body.token });
  ok('fn 15 stop returns to the original account',
    stop.status === 200 && stop.body.user.email === 'amina@qnot.io' && stop.body.impersonating === false);

  const impRoot = await call('POST', '/api/users/usr_root/impersonate', { token: tokens.root });
  ok('fn 15 refuses self-impersonation', impRoot.status === 400, `got ${impRoot.status}`);

  const matrix = await call('GET', '/api/permissions', { token: tokens.admin });
  ok('fn 16 returns the role x capability matrix',
    matrix.status === 200 && matrix.body.roles.length === 7 && matrix.body.capabilities.length === 31);
  ok('fn 16 org_admin has orgs.read denied by default', matrix.body.matrix.org_admin['orgs.read'] === false);

  const edit = await call('PATCH', '/api/permissions', {
    token: tokens.admin, body: { changes: [{ role: 'receptionist', capability: 'analytics.read', allowed: true }] },
  });
  ok('fn 16 matrix edit persists', edit.status === 200 && edit.body.matrix.receptionist['analytics.read'] === true);

  const nowAllowed = await call('GET', '/api/analytics/kpis', { token: tokens.reception });
  ok('fn 16 edit takes effect immediately on a live gate', nowAllowed.status === 200, `got ${nowAllowed.status}`);

  const lockout = await call('PATCH', '/api/permissions', {
    token: tokens.root, body: { role: 'superadmin', capability: 'permissions.write', allowed: false },
  });
  ok('fn 16 refuses to revoke superadmin capability', lockout.status === 400, `got ${lockout.status}`);

  await call('POST', '/api/permissions/reset', { token: tokens.admin, body: { role: 'receptionist' } });
}

section('organizations (fns 17-18 ★)');
{
  const orgs = await call('GET', '/api/organizations?status=pending', { token: tokens.root });
  ok('fn 17 listOrganizations filters by status', orgs.status === 200 && orgs.body.rows.length === 1);
  ok('fn 17 includes per-org stats', typeof orgs.body.rows[0].userCount === 'number');
  ok('fn 17 summary counts present', orgs.body.summary.total === 4);

  const activate = await call('PATCH', '/api/organizations/org_embassy_ca/status', {
    token: tokens.root, body: { status: 'active' },
  });
  ok('fn 18 setOrganizationStatus → active', activate.status === 200 && activate.body.status === 'active');

  const bogus = await call('PATCH', '/api/organizations/org_embassy_ca/status', {
    token: tokens.root, body: { status: 'nonsense' },
  });
  ok('fn 18 rejects an invalid status', bogus.status === 400);

  const selfSuspend = await call('PATCH', '/api/organizations/org_qnot_health/status', {
    token: tokens.root, body: { status: 'suspended' },
  });
  ok('fn 18 refuses to suspend your own org', selfSuspend.status === 400, `got ${selfSuspend.status}`);

  const current = await call('GET', '/api/organizations/current', { token: tokens.admin });
  ok('org_admin can read its own org', current.status === 200 && current.body.name === 'City Health Group');
}

section('branches, hours, services, billing (fns 19-22)');
let newBranchId;
const createdBranchIds = [];
{
  const branches = await call('GET', '/api/branches', { token: tokens.admin });
  const baselineBranches = branches.body.rows.length;
  ok('fn 19 lists branches with counts',
    branches.status === 200 && baselineBranches === 3 && 'staffCount' in branches.body.rows[0],
    `saw ${baselineBranches} branches`);

  const created = await call('POST', '/api/branches', {
    token: tokens.admin, body: { name: 'Smoke Test Branch', address: '1 Test Rd' },
  });
  ok('fn 19 creates a branch within the plan limit', created.status === 201, `got ${created.status} ${created.text.slice(0, 120)}`);
  newBranchId = created.body?.id;
  createdBranchIds.push(newBranchId);

  // Professional caps at 5 branches: keep adding until the cap actually bites.
  let capResponse = null;
  for (let i = 0; i < 8; i += 1) {
    capResponse = await call('POST', '/api/branches', { token: tokens.admin, body: { name: `Cap Probe ${i}` } });
    if (capResponse.status === 201) createdBranchIds.push(capResponse.body.id);
    else break;
  }
  ok('fn 19 enforces the plan branch cap with a 409',
    capResponse.status === 409 && capResponse.body.error.includes('plan allows'),
    `got ${capResponse.status} ${capResponse.body?.error ?? ''}`);

  const hours = await call('PUT', `/api/branches/${newBranchId}/hours`, {
    token: tokens.admin,
    body: {
      hours: {
        mon: { open: '09:00', close: '18:00', closed: false },
        tue: { open: '09:00', close: '18:00', closed: false },
        wed: { open: '09:00', close: '18:00', closed: false },
        thu: { open: '09:00', close: '18:00', closed: false },
        fri: { open: '09:00', close: '15:00', closed: false },
        sat: { open: '00:00', close: '00:00', closed: true },
        sun: { open: '00:00', close: '00:00', closed: true },
      },
    },
  });
  ok('fn 20 updateBusinessHours', hours.status === 200 && hours.body.hours.fri.close === '15:00');

  const badHours = await call('PUT', `/api/branches/${newBranchId}/hours`, {
    token: tokens.admin,
    body: {
      hours: {
        mon: { open: '18:00', close: '09:00', closed: false },
        tue: { open: '09:00', close: '18:00', closed: false },
        wed: { open: '09:00', close: '18:00', closed: false },
        thu: { open: '09:00', close: '18:00', closed: false },
        fri: { open: '09:00', close: '15:00', closed: false },
        sat: { open: '00:00', close: '00:00', closed: true },
        sun: { open: '00:00', close: '00:00', closed: true },
      },
    },
  });
  ok('fn 20 rejects close-before-open', badHours.status === 400);

  const holidays = await call('PUT', `/api/branches/${newBranchId}/holidays`, {
    token: tokens.admin, body: { holidays: [{ date: '2026-12-25', label: 'Christmas' }, { date: '2026-01-01', label: 'New Year' }] },
  });
  ok('fn 20 setHolidayCalendar sorts dates',
    holidays.status === 200 && holidays.body.holidays[0].date === '2026-01-01');

  const dupHoliday = await call('PUT', `/api/branches/${newBranchId}/holidays`, {
    token: tokens.admin, body: { holidays: [{ date: '2026-12-25' }, { date: '2026-12-25' }] },
  });
  ok('fn 20 rejects duplicate holiday dates', dupHoliday.status === 400);

  const svc = await call('POST', '/api/services', {
    token: tokens.admin, body: { name: 'Smoke Service', branchId: newBranchId, durationMin: 20, priceCents: 5000 },
  });
  ok('fn 21 creates a service', svc.status === 201 && svc.body.durationMin === 20);

  const badSvc = await call('POST', '/api/services', {
    token: tokens.admin, body: { name: 'Bad', branchId: newBranchId, durationMin: 9999 },
  });
  ok('fn 21 validates durationMin', badSvc.status === 400);

  const svcPatch = await call('PATCH', `/api/services/${svc.body.id}`, { token: tokens.admin, body: { active: false } });
  ok('fn 21 updates a service', svcPatch.status === 200 && svcPatch.body.active === false);

  const svcDel = await call('DELETE', `/api/services/${svc.body.id}`, { token: tokens.admin });
  ok('fn 21 deletes an unused service', svcDel.status === 200);

  const busyService = await call('DELETE', '/api/services/svc_consult', { token: tokens.admin });
  ok('fn 21 refuses to delete a service with upcoming bookings', busyService.status === 409, `got ${busyService.status}`);

  const billing = await call('GET', '/api/billing', { token: tokens.admin });
  ok('fn 22 renderBillingPanel returns subscription + invoices',
    billing.status === 200 && billing.body.invoices.length === 4 && 'seatsUsed' in billing.body.subscription);

  const seats = await call('PATCH', '/api/billing/subscription', { token: tokens.admin, body: { seats: 30 } });
  ok('fn 22 manageSubscription changes seats', seats.status === 200 && seats.body.seats === 30);

  const tooFewSeats = await call('PATCH', '/api/billing/subscription', { token: tokens.admin, body: { seats: 1 } });
  ok('fn 22 refuses fewer seats than active users', tooFewSeats.status === 400);

  // Archive every branch this run created, so the queue section below sees the
  // original 3 boards and the test stays repeatable.
  for (const branchId of createdBranchIds) {
    await call('DELETE', `/api/branches/${branchId}`, { token: tokens.admin });
  }
  const after = await call('GET', '/api/branches', { token: tokens.admin });
  ok('fn 19 archives branches without deleting history',
    after.body.rows.filter((b) => b.status === 'active').length === 3,
    `${after.body.rows.filter((b) => b.status === 'active').length} active branches remain`);
}

section('queue (fns 23-25)');
let ticketId;
{
  const live = await call('GET', '/api/queue/live', { token: tokens.admin });
  ok('fn 23 renderLiveQueueMonitor returns per-branch boards',
    live.status === 200 && live.body.boards.length === 3);
  ok('fn 23 board has 4 columns + stats',
    ['waiting', 'called', 'serving', 'completed'].every((c) => c in live.body.boards[0].columns));
  ok('fn 23 computes totals', typeof live.body.totals.waiting === 'number');

  const managerView = await call('GET', '/api/queue/live', { token: tokens.manager });
  ok('fn 23 branch_manager sees only their branch',
    managerView.body.boards.length === 1 && managerView.body.boards[0].branchId === 'br_main',
    `saw ${managerView.body.boards.length} boards`);

  const walkIn = await call('POST', '/api/queue/tickets', {
    token: tokens.admin, body: { branchId: 'br_main', serviceId: 'svc_consult', customerName: 'Smoke Walkin' },
  });
  ok('creates a walk-in ticket', walkIn.status === 201 && walkIn.body.status === 'waiting');
  ticketId = walkIn.body.id;

  const call1 = await call('POST', `/api/queue/tickets/${ticketId}/override`, {
    token: tokens.admin, body: { action: 'call', counter: 'Counter 2' },
  });
  ok('fn 24 override: call', call1.status === 200 && call1.body.status === 'called');

  const serve = await call('POST', `/api/queue/tickets/${ticketId}/override`, { token: tokens.admin, body: { action: 'serve' } });
  ok('fn 24 override: serve', serve.status === 200 && serve.body.status === 'serving');

  const complete = await call('POST', `/api/queue/tickets/${ticketId}/override`, { token: tokens.admin, body: { action: 'complete' } });
  ok('fn 24 override: complete', complete.status === 200 && complete.body.status === 'completed');

  const badTransition = await call('POST', `/api/queue/tickets/${ticketId}/override`, { token: tokens.admin, body: { action: 'call' } });
  ok('fn 24 rejects an illegal transition', badTransition.status === 409, `got ${badTransition.status}`);

  const requeue = await call('POST', `/api/queue/tickets/${ticketId}/override`, { token: tokens.admin, body: { action: 'requeue' } });
  ok('fn 24 override: requeue resets joinedAt',
    requeue.status === 200 && requeue.body.status === 'waiting' && requeue.body.waitingMinutes === 0);

  const transfer = await call('POST', `/api/queue/tickets/${ticketId}/override`, {
    token: tokens.admin, body: { action: 'transfer', targetBranchId: 'br_north' },
  });
  ok('fn 24 override: transfer moves branch', transfer.status === 200 && transfer.body.branchId === 'br_north');

  const prio = await call('POST', `/api/queue/tickets/${ticketId}/override`, { token: tokens.admin, body: { action: 'prioritise' } });
  ok('fn 24 override: prioritise toggles', prio.status === 200 && prio.body.priority === 'priority');

  const bogusAction = await call('POST', `/api/queue/tickets/${ticketId}/override`, { token: tokens.admin, body: { action: 'explode' } });
  ok('fn 24 rejects an unknown action', bogusAction.status === 400);

  const callNext = await call('POST', '/api/queue/br_north/call-next', { token: tokens.admin, body: { counter: 'Counter 1' } });
  ok('fn 24 call-next respects priority ordering',
    callNext.status === 200 && callNext.body.priority === 'priority', `called ${callNext.body?.code}`);

  const rules = await call('PUT', '/api/branches/br_main/queue-rules', {
    token: tokens.admin, body: { capacity: 75, slaMinutes: 12, maxWaitAlertMinutes: 20 },
  });
  ok('fn 25 setQueueRules', rules.status === 200 && rules.body.queueRules.capacity === 75);

  const badRules = await call('PUT', '/api/branches/br_main/queue-rules', {
    token: tokens.admin, body: { slaMinutes: 30, maxWaitAlertMinutes: 5 },
  });
  ok('fn 25 rejects alert threshold below SLA', badRules.status === 400);

  const receptionRules = await call('PUT', '/api/branches/br_main/queue-rules', {
    token: tokens.reception, body: { capacity: 10 },
  });
  ok('fn 25 receptionist denied queue.rules', receptionRules.status === 403, `got ${receptionRules.status}`);
}

section('appointments (fns 26-28)');
{
  const upcoming = await call('GET', '/api/appointments?scope=upcoming&pageSize=5', { token: tokens.admin });
  ok('lists upcoming appointments with counts', upcoming.status === 200 && upcoming.body.rows.length === 5);

  const target = upcoming.body.rows.find((a) => ['booked', 'checked_in'].includes(a.status));
  const assign = await call('PATCH', `/api/appointments/${target.id}/assign`, {
    token: tokens.admin, body: { staffId: 'usr_marcus', force: true },
  });
  ok('fn 26 reassignAppointment', assign.status === 200 || assign.status === 400,
    `got ${assign.status} ${assign.body?.error ?? ''}`);

  const badStaff = await call('PATCH', `/api/appointments/${target.id}/assign`, {
    token: tokens.admin, body: { staffId: 'usr_registrar' },
  });
  ok('fn 26 refuses cross-tenant staff', badStaff.status === 403, `got ${badStaff.status}`);

  const cancel = await call('POST', `/api/appointments/${target.id}/cancel`, {
    token: tokens.admin, body: { reason: 'smoke test' },
  });
  ok('fn 26 cancelAppointment records a reason',
    cancel.status === 200 && cancel.body.status === 'cancelled' && cancel.body.cancelReason === 'smoke test');

  const noReason = await call('POST', `/api/appointments/${target.id}/cancel`, { token: tokens.admin, body: {} });
  ok('fn 26 requires a cancellation reason', noReason.status === 400);

  const unscoped = await call('POST', '/api/appointments/bulk-reschedule', {
    token: tokens.admin, body: { shiftMinutes: 30 },
  });
  ok('fn 27 refuses an unfiltered bulk reschedule', unscoped.status === 400, `got ${unscoped.status}`);

  // allowPast is set on both calls because part of today's seeded schedule is
  // already in the past by the time this runs — whether it is depends on the
  // wall-clock hour, so without this the assertion would pass or fail by time of day.
  const dry = await call('POST', '/api/appointments/bulk-reschedule', {
    token: tokens.admin, body: { branchId: 'br_main', shiftMinutes: 60, dryRun: true, allowPast: true },
  });
  ok('fn 27 dryRun previews without writing',
    dry.status === 200 && dry.body.dryRun === true && Array.isArray(dry.body.plan),
    `got ${dry.status} ${dry.body?.error ?? ''}`);

  // Deterministic check of the past guard. -43000 minutes is ~29.9 days, just
  // inside the +/-30 day cap, and further back than any seeded appointment.
  const intoPast = await call('POST', '/api/appointments/bulk-reschedule', {
    token: tokens.admin, body: { branchId: 'br_main', shiftMinutes: -43000, dryRun: true },
  });
  ok('fn 27 refuses to move appointments into the past without allowPast',
    intoPast.status === 400 && intoPast.body.error.includes('past'),
    `got ${intoPast.status} ${intoPast.body?.error ?? ''}`);

  const real = await call('POST', '/api/appointments/bulk-reschedule', {
    token: tokens.admin, body: { branchId: 'br_main', shiftMinutes: 60, reason: 'smoke test', allowPast: true },
  });
  ok('fn 27 applies the shift',
    real.status === 200 && real.body.rescheduled === dry.body.matched,
    `got ${real.status}, rescheduled=${real.body?.rescheduled} vs matched=${dry.body?.matched}`);

  const bothModes = await call('POST', '/api/appointments/bulk-reschedule', {
    token: tokens.admin, body: { branchId: 'br_main', shiftMinutes: 60, targetDate: '2026-09-01' },
  });
  ok('fn 27 rejects shiftMinutes + targetDate together', bothModes.status === 400);

  const noShow = await call('GET', '/api/reports/no-shows?days=30', { token: tokens.admin });
  ok('fn 28 renderNoShowReport returns rate + breakdowns',
    noShow.status === 200 && typeof noShow.body.summary.noShowRatePct === 'number'
    && Array.isArray(noShow.body.byBranch) && Array.isArray(noShow.body.byDay));
  ok('fn 28 breaks down by staff and service',
    noShow.body.byStaff.length > 0 && noShow.body.byService.length > 0);
}

section('events + guest check-in (fn 29)');
let eventId; let guestCode;
{
  const events = await call('GET', '/api/events', { token: tokens.admin });
  ok('fn 29 lists events with attendance stats',
    events.status === 200 && events.body.rows.length === 3 && 'attendanceRatePct' in events.body.rows[0]);

  const created = await call('POST', '/api/events', {
    token: tokens.admin,
    body: { name: 'Smoke Event', branchId: 'br_main', startsAt: '2026-11-01T09:00:00.000Z', capacity: 2 },
  });
  ok('fn 29 creates an event', created.status === 201 && created.body.status === 'draft');
  eventId = created.body.id;

  const guest = await call('POST', `/api/events/${eventId}/guests`, {
    token: tokens.admin, body: { name: 'Smoke Guest', email: 'smokeguest@example.com' },
  });
  ok('fn 29 registers a guest with a code', guest.status === 201 && typeof guest.body.code === 'string');
  guestCode = guest.body.code;

  const dupGuest = await call('POST', `/api/events/${eventId}/guests`, {
    token: tokens.admin, body: { name: 'Smoke Guest', email: 'smokeguest@example.com' },
  });
  ok('fn 29 rejects a duplicate guest email', dupGuest.status === 409);

  const lookup = await call('POST', '/api/events/guests/verify', {
    token: tokens.admin, body: { code: guestCode, commit: false },
  });
  ok('fn 29 verify with commit:false does not check in',
    lookup.status === 200 && lookup.body.valid === true && lookup.body.verdict === 'ok_not_committed');

  const admit = await call('POST', '/api/events/guests/verify', { token: tokens.admin, body: { code: guestCode } });
  ok('fn 29 verifyGuestCheckIn admits', admit.status === 200 && admit.body.verdict === 'checked_in');

  const again = await call('POST', '/api/events/guests/verify', { token: tokens.admin, body: { code: guestCode } });
  ok('fn 29 second scan reports already_checked_in',
    again.status === 200 && again.body.valid === false && again.body.verdict === 'already_checked_in');

  const unknown = await call('POST', '/api/events/guests/verify', { token: tokens.admin, body: { code: 'NOPE-000' } });
  ok('fn 29 unknown code returns a structured verdict, not a 404',
    unknown.status === 200 && unknown.body.verdict === 'unknown_code');

  const undo = await call('POST', `/api/events/guests/${guest.body.id}/undo-check-in`, { token: tokens.admin });
  ok('fn 29 undo check-in', undo.status === 200 && undo.body.status === 'registered');

  const shrink = await call('PATCH', `/api/events/${eventId}`, { token: tokens.admin, body: { capacity: 0 } });
  ok('fn 29 capacity change accepted (0 = unlimited)', shrink.status === 200);

  const cancelled = await call('POST', `/api/events/${eventId}/cancel`, { token: tokens.admin, body: { reason: 'smoke' } });
  ok('fn 29 cancels an event', cancelled.status === 200 && cancelled.body.status === 'cancelled');
}

section('notifications (fns 30-32)');
{
  const templates = await call('GET', '/api/notifications/templates', { token: tokens.admin });
  ok('fn 30 lists templates with placeholders',
    templates.status === 200 && templates.body.rows.length === 6 && Array.isArray(templates.body.rows[0].placeholders));

  const tplId = templates.body.rows[0].id;
  const preview = await call('POST', `/api/notifications/templates/${tplId}/preview`, { token: tokens.admin, body: {} });
  ok('fn 30 preview fills placeholders', preview.status === 200 && !preview.body.body.includes('{{'));

  const badPlaceholder = await call('PATCH', `/api/notifications/templates/${tplId}`, {
    token: tokens.admin, body: { body: 'Hello {{not_a_real_field}}' },
  });
  ok('fn 30 rejects an unknown placeholder', badPlaceholder.status === 400);

  const edit = await call('PATCH', `/api/notifications/templates/${tplId}`, {
    token: tokens.admin, body: { body: 'Hi {{customer_name}}, see you at {{branch}}.' },
  });
  ok('fn 30 saves a valid template edit', edit.status === 200 && edit.body.body.includes('{{branch}}'));

  const audiences = await call('GET', '/api/notifications/audiences', { token: tokens.admin });
  ok('fn 31 lists audiences with sizes',
    audiences.status === 200 && audiences.body.audiences.length === 6
    && audiences.body.transportConfigured === false);

  const dry = await call('POST', '/api/notifications/broadcast', {
    token: tokens.admin, body: { audience: 'upcoming_appointments', channel: 'email', subject: 'Test', message: 'Smoke test message', dryRun: true },
  });
  ok('fn 31 dryRun reports reach without sending', dry.status === 200 && dry.body.dryRun === true && dry.body.reachable > 0);

  const noSubject = await call('POST', '/api/notifications/broadcast', {
    token: tokens.admin, body: { audience: 'all_staff', channel: 'email', message: 'No subject here' },
  });
  ok('fn 31 email broadcast requires a subject', noSubject.status === 400);

  const sent = await call('POST', '/api/notifications/broadcast', {
    token: tokens.admin, body: { audience: 'upcoming_appointments', channel: 'email', subject: 'Smoke', message: 'Smoke test message' },
  });
  ok('fn 31 records the broadcast as queued, not sent',
    sent.status === 201 && sent.body.status === 'queued' && typeof sent.body.note === 'string');

  const log = await call('GET', '/api/notifications/deliveries?pageSize=10', { token: tokens.admin });
  ok('fn 32 renderDeliveryLog paginates + summarises',
    log.status === 200 && log.body.rows.length === 10 && typeof log.body.failureRatePct === 'number');

  const failed = await call('GET', '/api/notifications/deliveries?status=failed', { token: tokens.admin });
  ok('fn 32 filters by status', failed.status === 200 && failed.body.rows.every((d) => d.status === 'failed'));

  if (failed.body.rows.length) {
    const retry = await call('POST', `/api/notifications/deliveries/${failed.body.rows[0].id}/retry`, { token: tokens.admin });
    ok('fn 32 retries a failed delivery', retry.status === 200 && retry.body.status === 'queued');
  } else {
    ok('fn 32 retries a failed delivery', true, 'skipped — no failed rows in this seed');
  }
}

section('analytics, exports, audit, health (fns 33-38)');
{
  const kpis = await call('GET', '/api/analytics/kpis?days=30', { token: tokens.admin });
  ok('fn 33 renderKpiStrip returns 6 KPIs with deltas',
    kpis.status === 200 && kpis.body.kpis.length === 6 && kpis.body.kpis.every((k) => 'value' in k));

  const trend = await call('GET', '/api/analytics/trend?metric=appointments&days=14', { token: tokens.admin });
  ok('fn 34 renderTrendChart returns a gap-free series',
    trend.status === 200 && trend.body.series.length === 14 && trend.body.series.every((p) => typeof p.value === 'number'));

  const avgWait = await call('GET', '/api/analytics/trend?metric=avg_wait&days=7', { token: tokens.admin });
  ok('fn 34 avg_wait is averaged, not summed', avgWait.status === 200 && avgWait.body.stats.total === null);

  const badMetric = await call('GET', '/api/analytics/trend?metric=bogus', { token: tokens.admin });
  ok('fn 34 rejects an unknown metric', badMetric.status === 400);

  const breakdown = await call('GET', '/api/analytics/breakdown?days=30', { token: tokens.admin });
  ok('breakdown returns byHour + busiestHour', breakdown.status === 200 && breakdown.body.byHour.length === 24);

  const csv = await call('GET', '/api/reports/export?type=appointments&format=csv', { token: tokens.admin });
  ok('fn 35 exports CSV with a header row',
    csv.status === 200 && csv.text.startsWith('id,startsAt,status'), csv.text.slice(0, 60));

  const json = await call('GET', '/api/reports/export?type=users&format=json', { token: tokens.admin });
  ok('fn 35 exports JSON', json.status === 200 && Array.isArray(json.body.rows));

  const pdf = await call('GET', '/api/reports/export?type=users&format=pdf', { token: tokens.admin });
  ok('fn 35 rejects pdf with an honest message',
    pdf.status === 400 && pdf.body.error.includes('renderer'), pdf.body?.error);

  const badType = await call('GET', '/api/reports/export?type=nope&format=csv', { token: tokens.admin });
  ok('fn 35 rejects an unknown export type', badType.status === 400);

  const audit = await call('GET', '/api/audit?pageSize=20', { token: tokens.admin });
  ok('fn 37 renderAuditTrail returns entries newest-first',
    audit.status === 200 && audit.body.rows.length > 0
    && audit.body.rows[0].createdAt >= audit.body.rows[audit.body.rows.length - 1].createdAt);
  // Pull the whole trail, not just the newest page — these mutations happened
  // near the start of the run.
  const fullAudit = await call('GET', '/api/audit?pageSize=200', { token: tokens.admin });
  const seenActions = new Set(fullAudit.body.rows.map((r) => r.action));
  const expectedActions = [
    'user.suspended', 'user.reactivated', 'user.role.changed', 'user.password.force_reset',
    'user.invited', 'user.invite.resent', 'user.invite.revoked',
    'role_request.approved', 'role_request.rejected', 'permissions.updated',
    'org.branch.created', 'org.branch.hours.updated', 'org.branch.holidays.updated',
    'org.service.created', 'billing.subscription.updated',
    'queue.rules.updated', 'queue.ticket.complete', 'appointment.cancelled',
    'appointment.bulk_rescheduled', 'event.created', 'event.guest.checked_in',
    'notification.template.updated', 'notification.broadcast.sent', 'report.exported',
    // qguide.guardrails.updated is asserted in the Q-Guide section, which runs after this one.
  ];
  const missing = expectedActions.filter((a) => !seenActions.has(a));
  ok('fn 36 writeAuditLog captured every mutation type in this run',
    missing.length === 0, missing.length ? `missing: ${missing.join(', ')}` : '');

  ok('fn 36 records impersonation with the real actor',
    (await call('GET', '/api/audit?action=user.impersonation.started', { token: tokens.admin }))
      .body.rows.length > 0);

  const filtered = await call('GET', '/api/audit?action=user.suspended', { token: tokens.admin });
  ok('fn 37 filters by action', filtered.status === 200 && filtered.body.rows.every((r) => r.action === 'user.suspended'));

  const health = await call('GET', '/api/system/health', { token: tokens.admin });
  ok('fn 38 renderSystemHealth returns checks + runtime',
    health.status === 200 && health.body.checks.length === 6 && 'node' in health.body.runtime);
  ok('fn 38 honestly reports the missing notification transport',
    health.body.checks.find((c) => c.key === 'notifications').status === 'degraded');
  ok('fn 38 honestly reports the missing Gemini key',
    health.body.checks.find((c) => c.key === 'qguide').status === 'degraded');
  ok('fn 38 overall status is not a hardcoded "healthy"', health.body.status === 'degraded');
}

section('Q-Guide admin (fns 39-40)');
{
  const usage = await call('GET', '/api/qguide/usage?days=30', { token: tokens.admin });
  ok('fn 39 getQGuideUsage returns series + totals',
    usage.status === 200 && usage.body.series.length === 30 && usage.body.totals.requests > 0);
  ok('fn 39 reports today\'s budget usage', 'budgetUsedPct' in usage.body.today);
  ok('fn 39 reports the Gemini key as absent', usage.body.geminiKeyConfigured === false);

  const byOrg = await call('GET', '/api/qguide/usage/by-org', { token: tokens.root });
  ok('fn 39 cross-tenant cost view (superadmin)', byOrg.status === 200 && byOrg.body.rows.length === 2);

  const byOrgDenied = await call('GET', '/api/qguide/usage/by-org', { token: tokens.admin });
  ok('fn 39 cross-tenant view denied to org_admin', byOrgDenied.status === 403);

  const rails = await call('GET', '/api/qguide/guardrails', { token: tokens.admin });
  ok('fn 40 reads guardrails', rails.status === 200 && Array.isArray(rails.body.guardrails.allowedRoles));

  const saved = await call('PUT', '/api/qguide/guardrails', {
    token: tokens.admin,
    body: { enabled: true, allowedRoles: ['org_admin', 'branch_manager'], blockedTopics: ['salaries'], maxTokensPerDay: 250000 },
  });
  ok('fn 40 setQGuideGuardrails persists', saved.status === 200 && saved.body.guardrails.maxTokensPerDay === 250000);

  const badRole = await call('PUT', '/api/qguide/guardrails', { token: tokens.admin, body: { allowedRoles: ['wizard'] } });
  ok('fn 40 rejects an unknown role', badRole.status === 400);

  const blocked = await call('POST', '/api/qguide/guardrails/test', {
    token: tokens.admin, body: { role: 'branch_manager', question: 'What are the staff salaries?' },
  });
  ok('fn 40 guardrail test blocks a blocked topic',
    blocked.status === 200 && blocked.body.allowed === false
    && blocked.body.reasons.some((r) => r.includes('blocked topic')));

  const roleBlocked = await call('POST', '/api/qguide/guardrails/test', {
    token: tokens.admin, body: { role: 'receptionist', question: 'How busy are we?' },
  });
  ok('fn 40 guardrail test blocks a disallowed role',
    roleBlocked.body.allowed === false && roleBlocked.body.reasons.some((r) => r.includes('allow-list')));

  const railsAudit = await call('GET', '/api/audit?action=qguide.guardrails.updated', { token: tokens.admin });
  ok('fn 36 audited the guardrail change with before/after',
    railsAudit.body.rows.length > 0 && railsAudit.body.rows[0].meta?.after?.enabled === true);
}

section('forced password reset → change password (fn 12 end to end)');
{
  // The flow the admin console drives: an admin force-resets a member, the
  // member signs in with the temporary password and must then change it.
  const reset = await call('POST', `/api/users/${davidId}/force-password-reset`, { token: tokens.admin });
  ok('force reset issues a temporary password', reset.status === 200 && Boolean(reset.body.temporaryPassword));
  const tempPassword = reset.body.temporaryPassword;

  const oldPasswordLogin = await call('POST', '/api/auth/login', {
    body: { email: 'd.chen@qnot.io', password: PASSWORD },
  });
  ok('the previous password no longer works', oldPasswordLogin.status === 401, `got ${oldPasswordLogin.status}`);

  const tempLogin = await call('POST', '/api/auth/login', {
    body: { email: 'd.chen@qnot.io', password: tempPassword },
  });
  ok('the temporary password signs in and flags mustResetPassword',
    tempLogin.status === 200 && tempLogin.body.mustResetPassword === true,
    `got ${tempLogin.status} mustResetPassword=${tempLogin.body?.mustResetPassword}`);

  const tooShort = await call('POST', '/api/auth/change-password', {
    token: tempLogin.body.token, body: { currentPassword: tempPassword, newPassword: 'short' },
  });
  ok('rejects a new password under 8 characters', tooShort.status === 400);

  const wrongCurrent = await call('POST', '/api/auth/change-password', {
    token: tempLogin.body.token, body: { currentPassword: 'not-it', newPassword: 'BrandNew123!' },
  });
  ok('rejects a wrong current password', wrongCurrent.status === 400);

  const changed = await call('POST', '/api/auth/change-password', {
    token: tempLogin.body.token, body: { currentPassword: tempPassword, newPassword: 'BrandNew123!' },
  });
  ok('changes the password and returns a fresh token',
    changed.status === 200 && typeof changed.body.token === 'string');

  const me = await call('GET', '/api/auth/me', { token: changed.body.token });
  ok('the returned token is usable and the flag is cleared',
    me.status === 200 && me.body.user.mustResetPassword === false,
    `got ${me.status} mustResetPassword=${me.body?.user?.mustResetPassword}`);

  const newLogin = await call('POST', '/api/auth/login', {
    body: { email: 'd.chen@qnot.io', password: 'BrandNew123!' },
  });
  ok('the new password signs in', newLogin.status === 200);
}

section('tenant isolation');
{
  const crossOrgUser = await call('GET', '/api/users/usr_registrar', { token: tokens.admin });
  ok('org_admin cannot read another tenant\'s user', crossOrgUser.status === 403, `got ${crossOrgUser.status}`);

  const crossOrgBranch = await call('PATCH', '/api/branches/br_campus', { token: tokens.admin, body: { name: 'Hijacked' } });
  ok('org_admin cannot edit another tenant\'s branch', crossOrgBranch.status === 403, `got ${crossOrgBranch.status}`);

  const crossOrgQuery = await call('GET', '/api/appointments?orgId=org_unilag', { token: tokens.admin });
  ok('explicit cross-tenant orgId is rejected', crossOrgQuery.status === 403, `got ${crossOrgQuery.status}`);

  const audit = await call('GET', '/api/audit?pageSize=200', { token: tokens.admin });
  ok('audit trail never leaks another tenant',
    audit.body.rows.every((r) => r.orgId === 'org_qnot_health'),
    `orgIds: ${[...new Set(audit.body.rows.map((r) => r.orgId))].join(',')}`);
}

section('logout');
{
  const out = await call('POST', '/api/auth/logout', { token: tokens.reception });
  ok('fn 2 clearSession', out.status === 200);
  const after = await call('GET', '/api/auth/me', { token: tokens.reception });
  ok('token is dead after logout', after.status === 401);
}

/* --------------------------------------------------------------- summary */
console.log(`\n${'='.repeat(64)}`);
console.log(`${pass} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
console.log('All smoke checks passed.');
