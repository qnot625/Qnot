import { Router } from 'express';
import { db, persist, id, nowIso, matchesSearch, paginate, byId } from '../db.js';
import { wrap, requireFields, badRequest, notFound, conflict, forbidden } from '../http.js';
import { hashPassword, randomToken } from '../auth/passwords.js';
import {
  requireAuth, createSession, cookieHeader, destroyUserSessions, destroySession,
} from '../auth/session.js';
import {
  requireCapability, scopeOrgId, assertSameOrg, assertCanAssignRole,
  isSuperadmin, effectivePermissions, setPermission, resetPermissions,
} from '../auth/roles.js';
import { writeAuditLog } from '../audit.js';
import { ROLES, ROLE_KEYS, CAPABILITIES, CAPABILITY_KEYS, config } from '../config.js';
import { publicUser, sessionPayload } from './auth.routes.js';

const router = Router();
router.use(requireAuth);

/** Attaches branch/org labels the UI table needs, without a second round trip. */
function decorate(user) {
  const data = db();
  const branch = user.branchId ? byId(data.branches, user.branchId) : null;
  const org = byId(data.organizations, user.orgId);
  return {
    ...publicUser(user),
    roleLabel: ROLES[user.role] || user.role,
    branchName: branch ? branch.name : 'All Branches',
    orgName: org ? org.name : null,
  };
}

/* ============================================================ function 9
   listUsers(filters) — GET /api/users
   ?search= &role= &branchId= &status= &orgId= &page= &pageSize= &sort=
   ========================================================================= */
router.get('/users', requireCapability('users.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.users.filter((u) => (isSuperadmin(req.auth.user) && req.query.orgId === 'all' ? true : u.orgId === orgId));

  if (req.query.role) rows = rows.filter((u) => u.role === req.query.role);
  if (req.query.branchId) {
    rows = req.query.branchId === 'none'
      ? rows.filter((u) => !u.branchId)
      : rows.filter((u) => u.branchId === req.query.branchId);
  }
  if (req.query.status) rows = rows.filter((u) => u.status === req.query.status);
  if (req.query.search) rows = rows.filter((u) => matchesSearch(u, req.query.search, ['name', 'email', 'role']));

  const dir = req.query.dir === 'desc' ? -1 : 1;
  const sort = req.query.sort || 'name';
  rows.sort((a, b) => String(a[sort] ?? '').localeCompare(String(b[sort] ?? '')) * dir);

  const page = paginate(rows, req.query);
  res.json({
    ...page,
    rows: page.rows.map(decorate),
    facets: {
      roles: ROLE_KEYS.map((k) => ({ value: k, label: ROLES[k] })),
      statuses: ['active', 'suspended', 'invited'],
    },
  });
}));

router.get('/users/:id', requireCapability('users.read'), wrap(async (req, res) => {
  const user = assertSameOrg(req, byId(db().users, req.params.id), 'user');
  res.json(decorate(user));
}));

/** Create a user directly (no invite email) — POST /api/users */
router.post('/users', requireCapability('users.write'), wrap(async (req, res) => {
  requireFields(req.body, ['name', 'email', 'role', 'password']);
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  assertCanAssignRole(req.auth.user, req.body.role);

  const email = String(req.body.email).trim().toLowerCase();
  if (data.users.some((u) => u.email.toLowerCase() === email)) {
    throw conflict('A user with that email already exists');
  }
  if (String(req.body.password).length < 8) throw badRequest('Password must be at least 8 characters');

  const user = {
    id: id('usr'), orgId, name: req.body.name.trim(), email,
    role: req.body.role, branchId: req.body.branchId || null,
    phone: req.body.phone || null, status: 'active',
    mustResetPassword: Boolean(req.body.mustResetPassword),
    lastLoginAt: null, createdAt: nowIso(), ...hashPassword(req.body.password),
  };
  data.users.push(user);
  persist();
  writeAuditLog(req, { action: 'user.created', targetType: 'user', targetId: user.id, orgId, meta: { role: user.role } });
  res.status(201).json(decorate(user));
}));

/** Edit name/email/branch/phone — PATCH /api/users/:id */
router.patch('/users/:id', requireCapability('users.write'), wrap(async (req, res) => {
  const data = db();
  const user = assertSameOrg(req, byId(data.users, req.params.id), 'user');
  if (req.body.email) {
    const email = String(req.body.email).trim().toLowerCase();
    if (data.users.some((u) => u.id !== user.id && u.email.toLowerCase() === email)) {
      throw conflict('Another user already has that email');
    }
    user.email = email;
  }
  if (req.body.name !== undefined) user.name = String(req.body.name).trim();
  if (req.body.phone !== undefined) user.phone = req.body.phone || null;
  if (req.body.branchId !== undefined) {
    if (req.body.branchId) assertSameOrg(req, byId(data.branches, req.body.branchId), 'branch');
    user.branchId = req.body.branchId || null;
  }
  user.updatedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'user.updated', targetType: 'user', targetId: user.id, orgId: user.orgId });
  res.json(decorate(user));
}));

/* =========================================================== function 10
   updateUserRole(userId, role) — PATCH /api/users/:id/role
   ========================================================================= */
router.patch('/users/:id/role', requireCapability('users.write'), wrap(async (req, res) => {
  requireFields(req.body, ['role']);
  const data = db();
  const user = assertSameOrg(req, byId(data.users, req.params.id), 'user');
  assertCanAssignRole(req.auth.user, req.body.role);

  if (user.id === req.auth.user.id && req.body.role !== user.role) {
    throw badRequest('You cannot change your own role — ask another admin.');
  }
  // Don't allow removing the last admin who can still administer the org.
  if (['org_admin', 'superadmin'].includes(user.role) && !['org_admin', 'superadmin'].includes(req.body.role)) {
    const remaining = data.users.filter((u) => u.orgId === user.orgId && u.id !== user.id
      && ['org_admin', 'superadmin'].includes(u.role) && u.status === 'active');
    if (!remaining.length) throw badRequest('This is the last active admin for the organization.');
  }

  const from = user.role;
  if (from === req.body.role) return res.json(decorate(user));

  user.role = req.body.role;
  if (req.body.branchId !== undefined) user.branchId = req.body.branchId || null;
  user.updatedAt = nowIso();
  persist();
  // A role change alters permissions, so force a fresh sign-in.
  const killed = destroyUserSessions(user.id);
  writeAuditLog(req, {
    action: 'user.role.changed', targetType: 'user', targetId: user.id, orgId: user.orgId,
    meta: { from, to: user.role, sessionsRevoked: killed },
  });
  res.json({ ...decorate(user), sessionsRevoked: killed });
}));

/* =========================================================== function 11
   suspendUser / reactivateUser
   ========================================================================= */
router.post('/users/:id/suspend', requireCapability('users.suspend'), wrap(async (req, res) => {
  const data = db();
  const user = assertSameOrg(req, byId(data.users, req.params.id), 'user');
  if (user.id === req.auth.user.id) throw badRequest('You cannot suspend your own account');
  if (user.status === 'suspended') throw conflict('That user is already suspended');

  const activeAdmins = data.users.filter((u) => u.orgId === user.orgId && u.id !== user.id
    && ['org_admin', 'superadmin'].includes(u.role) && u.status === 'active');
  if (['org_admin', 'superadmin'].includes(user.role) && !activeAdmins.length) {
    throw badRequest('This is the last active admin for the organization.');
  }

  user.status = 'suspended';
  user.suspendedAt = nowIso();
  user.suspendReason = req.body?.reason || null;
  persist();
  const killed = destroyUserSessions(user.id);
  writeAuditLog(req, {
    action: 'user.suspended', targetType: 'user', targetId: user.id, orgId: user.orgId,
    meta: { reason: user.suspendReason, sessionsRevoked: killed },
  });
  res.json({ ...decorate(user), sessionsRevoked: killed });
}));

router.post('/users/:id/reactivate', requireCapability('users.suspend'), wrap(async (req, res) => {
  const user = assertSameOrg(req, byId(db().users, req.params.id), 'user');
  if (user.status !== 'suspended') throw conflict('That user is not suspended');
  user.status = 'active';
  user.suspendedAt = null;
  user.suspendReason = null;
  user.updatedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'user.reactivated', targetType: 'user', targetId: user.id, orgId: user.orgId });
  res.json(decorate(user));
}));

/* =========================================================== function 12
   forcePasswordReset(userId)
   ========================================================================= */
router.post('/users/:id/force-password-reset', requireCapability('users.reset_password'), wrap(async (req, res) => {
  const data = db();
  const user = assertSameOrg(req, byId(data.users, req.params.id), 'user');

  const temporaryPassword = `Qnot-${randomToken(6)}`;
  Object.assign(user, hashPassword(temporaryPassword));
  user.mustResetPassword = true;
  user.passwordResetAt = nowIso();
  persist();
  const killed = destroyUserSessions(user.id);
  writeAuditLog(req, {
    action: 'user.password.force_reset', targetType: 'user', targetId: user.id, orgId: user.orgId,
    meta: { sessionsRevoked: killed },
  });
  // No mail transport wired up yet, so the temp password is returned once for
  // the admin to hand over. Replace with an emailed reset link when SMTP exists.
  res.json({
    ok: true, user: decorate(user), temporaryPassword, sessionsRevoked: killed,
    delivery: 'returned_inline_no_mail_transport_configured',
  });
}));

/* =========================================================== function 15
   impersonateUser(userId) + stop
   ========================================================================= */
router.post('/users/:id/impersonate', requireCapability('users.impersonate'), wrap(async (req, res) => {
  const data = db();
  const target = assertSameOrg(req, byId(data.users, req.params.id), 'user');
  if (target.id === req.auth.user.id) throw badRequest('You are already signed in as yourself');
  if (target.status === 'suspended') throw badRequest('Cannot impersonate a suspended user');
  if (req.auth.session.impersonatorId) throw badRequest('Already impersonating — stop the current session first');
  if (target.role === 'superadmin') throw forbidden('Superadmin accounts cannot be impersonated');

  const token = createSession(target.id, { impersonatorId: req.auth.user.id, ip: req.ip });
  writeAuditLog(req, {
    action: 'user.impersonation.started', targetType: 'user', targetId: target.id, orgId: target.orgId,
    meta: { by: req.auth.user.email },
  });
  res.set('Set-Cookie', cookieHeader(token));
  req.auth = { token, user: target, session: { impersonatorId: req.auth.user.id } };
  res.json({ token, ...sessionPayload(req, target) });
}));

router.post('/impersonation/stop', wrap(async (req, res) => {
  const impersonatorId = req.auth.session.impersonatorId;
  if (!impersonatorId) throw badRequest('Not currently impersonating');
  const data = db();
  const original = byId(data.users, impersonatorId);
  if (!original) throw notFound('Original account no longer exists');

  writeAuditLog(req, {
    action: 'user.impersonation.stopped', targetType: 'user', targetId: req.auth.user.id, orgId: req.auth.user.orgId,
  });
  destroySession(req.auth.token);
  const token = createSession(original.id, { ip: req.ip });
  res.set('Set-Cookie', cookieHeader(token));
  req.auth = { token, user: original, session: { impersonatorId: null } };
  res.json({ token, ...sessionPayload(req, original) });
}));

/* =========================================================== function 14
   resendInvite / revokeInvite (+ list & create)
   ========================================================================= */
router.get('/invites', requireCapability('users.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.invites.filter((i) => i.orgId === orgId);
  if (req.query.status) rows = rows.filter((i) => i.status === req.query.status);

  // Lazily flip anything past its expiry so the list never lies.
  let changed = false;
  for (const invite of rows) {
    if (invite.status === 'pending' && new Date(invite.expiresAt).getTime() < Date.now()) {
      invite.status = 'expired';
      changed = true;
    }
  }
  if (changed) persist();

  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({
    rows: rows.map((i) => ({
      ...i,
      token: undefined,
      acceptUrl: i.status === 'pending' ? `/accept-invite.html?token=${i.token}` : null,
      roleLabel: ROLES[i.role] || i.role,
      branchName: i.branchId ? (byId(data.branches, i.branchId)?.name ?? null) : 'All Branches',
    })),
    total: rows.length,
  });
}));

router.post('/invites', requireCapability('users.invite'), wrap(async (req, res) => {
  requireFields(req.body, ['name', 'email', 'role']);
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  assertCanAssignRole(req.auth.user, req.body.role);

  const email = String(req.body.email).trim().toLowerCase();
  if (data.users.some((u) => u.email.toLowerCase() === email)) {
    throw conflict('That email already belongs to an active user');
  }
  if (data.invites.some((i) => i.email.toLowerCase() === email && i.status === 'pending')) {
    throw conflict('There is already a pending invitation for that email');
  }
  if (req.body.branchId) assertSameOrg(req, byId(data.branches, req.body.branchId), 'branch');

  const invite = {
    id: id('inv'), orgId, name: req.body.name.trim(), email,
    role: req.body.role, branchId: req.body.branchId || null, status: 'pending',
    token: randomToken(), invitedBy: req.auth.user.id,
    createdAt: nowIso(), expiresAt: new Date(Date.now() + config.inviteTtlMs).toISOString(),
  };
  data.invites.push(invite);
  persist();
  writeAuditLog(req, { action: 'user.invited', targetType: 'invite', targetId: invite.id, orgId, meta: { email, role: invite.role } });
  res.status(201).json({ ...invite, token: undefined, acceptUrl: `/accept-invite.html?token=${invite.token}` });
}));

router.post('/invites/:id/resend', requireCapability('users.invite'), wrap(async (req, res) => {
  const invite = assertSameOrg(req, byId(db().invites, req.params.id), 'invite');
  if (invite.status === 'accepted') throw conflict('That invitation was already accepted');
  // Rotate the token so any older link stops working.
  invite.token = randomToken();
  invite.status = 'pending';
  invite.expiresAt = new Date(Date.now() + config.inviteTtlMs).toISOString();
  invite.resentAt = nowIso();
  invite.resendCount = (invite.resendCount || 0) + 1;
  persist();
  writeAuditLog(req, { action: 'user.invite.resent', targetType: 'invite', targetId: invite.id, orgId: invite.orgId });
  res.json({ ...invite, token: undefined, acceptUrl: `/accept-invite.html?token=${invite.token}` });
}));

router.post('/invites/:id/revoke', requireCapability('users.invite'), wrap(async (req, res) => {
  const invite = assertSameOrg(req, byId(db().invites, req.params.id), 'invite');
  if (invite.status === 'accepted') throw conflict('That invitation was already accepted — suspend the user instead');
  invite.status = 'revoked';
  invite.token = randomToken(); // dead-links the old URL
  invite.revokedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'user.invite.revoked', targetType: 'invite', targetId: invite.id, orgId: invite.orgId });
  res.json({ ...invite, token: undefined });
}));

/* =========================================================== function 13
   approvePendingRole / rejectPendingRole
   ========================================================================= */
router.get('/role-requests', requireCapability('users.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  let rows = data.roleRequests.filter((r) => r.orgId === orgId);
  if (req.query.status) rows = rows.filter((r) => r.status === req.query.status);
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({
    rows: rows.map((r) => {
      const user = byId(data.users, r.userId);
      return {
        ...r,
        userName: user?.name ?? 'Deleted user',
        userEmail: user?.email ?? null,
        currentRoleLabel: ROLES[r.currentRole] || r.currentRole,
        requestedRoleLabel: ROLES[r.requestedRole] || r.requestedRole,
      };
    }),
    total: rows.length,
    pendingCount: rows.filter((r) => r.status === 'pending').length,
  });
}));

router.post('/role-requests', requireAuth, wrap(async (req, res) => {
  requireFields(req.body, ['requestedRole']);
  const data = db();
  const user = req.auth.user;
  if (data.roleRequests.some((r) => r.userId === user.id && r.status === 'pending')) {
    throw conflict('You already have a pending role request');
  }
  const request = {
    id: id('rrq'), orgId: user.orgId, userId: user.id, currentRole: user.role,
    requestedRole: req.body.requestedRole, reason: req.body.reason || null,
    status: 'pending', createdAt: nowIso(), decidedAt: null, decidedBy: null,
  };
  data.roleRequests.push(request);
  persist();
  writeAuditLog(req, { action: 'role_request.created', targetType: 'role_request', targetId: request.id });
  res.status(201).json(request);
}));

router.post('/role-requests/:id/approve', requireCapability('roles.approve'), wrap(async (req, res) => {
  const data = db();
  const request = assertSameOrg(req, byId(data.roleRequests, req.params.id), 'role request');
  if (request.status !== 'pending') throw conflict(`That request was already ${request.status}`);

  const user = byId(data.users, request.userId);
  if (!user) throw notFound('The requesting user no longer exists');
  assertCanAssignRole(req.auth.user, request.requestedRole);

  const from = user.role;
  user.role = request.requestedRole;
  user.updatedAt = nowIso();
  request.status = 'approved';
  request.decidedAt = nowIso();
  request.decidedBy = req.auth.user.id;
  request.decisionNote = req.body?.note || null;
  persist();
  const killed = destroyUserSessions(user.id);
  writeAuditLog(req, {
    action: 'role_request.approved', targetType: 'role_request', targetId: request.id, orgId: request.orgId,
    meta: { userId: user.id, from, to: user.role, sessionsRevoked: killed },
  });
  res.json({ request, user: decorate(user) });
}));

router.post('/role-requests/:id/reject', requireCapability('roles.approve'), wrap(async (req, res) => {
  const request = assertSameOrg(req, byId(db().roleRequests, req.params.id), 'role request');
  if (request.status !== 'pending') throw conflict(`That request was already ${request.status}`);
  request.status = 'rejected';
  request.decidedAt = nowIso();
  request.decidedBy = req.auth.user.id;
  request.decisionNote = req.body?.note || null;
  persist();
  writeAuditLog(req, {
    action: 'role_request.rejected', targetType: 'role_request', targetId: request.id, orgId: request.orgId,
    meta: { note: request.decisionNote },
  });
  res.json(request);
}));

/* =========================================================== function 16
   renderPermissionMatrix — read/write the role x capability grid
   ========================================================================= */
router.get('/permissions', requireCapability('users.read'), wrap(async (req, res) => {
  res.json({
    roles: ROLE_KEYS.map((k) => ({ key: k, label: ROLES[k] })),
    capabilities: CAPABILITY_KEYS.map((k) => ({
      key: k, label: CAPABILITIES[k], group: k.split('.')[0],
    })),
    matrix: effectivePermissions(),
    overrides: db().permissionOverrides || {},
    editable: Boolean(effectivePermissions()[req.auth.user.role]['permissions.write']),
  });
}));

router.patch('/permissions', requireCapability('permissions.write'), wrap(async (req, res) => {
  const changes = Array.isArray(req.body?.changes)
    ? req.body.changes
    : [{ role: req.body?.role, capability: req.body?.capability, allowed: req.body?.allowed }];
  if (!changes.length) throw badRequest('No changes supplied');

  const applied = [];
  for (const change of changes) {
    requireFields(change, ['role', 'capability']);
    setPermission(change.role, change.capability, change.allowed);
    applied.push(change);
  }
  writeAuditLog(req, { action: 'permissions.updated', targetType: 'permission_matrix', targetId: 'matrix', meta: { applied } });
  res.json({ matrix: effectivePermissions(), applied });
}));

router.post('/permissions/reset', requireCapability('permissions.write'), wrap(async (req, res) => {
  const matrix = resetPermissions(req.body?.role || null);
  writeAuditLog(req, { action: 'permissions.reset', targetType: 'permission_matrix', targetId: req.body?.role || 'all' });
  res.json({ matrix });
}));

export default router;
export { decorate as decorateUser };
