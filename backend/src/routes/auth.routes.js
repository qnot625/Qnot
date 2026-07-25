import { Router } from 'express';
import { db, persist, nowIso } from '../db.js';
import { wrap, requireFields, unauthorized, badRequest, notFound } from '../http.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import {
  createSession, destroySession, requireAuth,
  cookieHeader, clearCookieHeader, destroyUserSessions,
} from '../auth/session.js';
import { permissionsForRole } from '../auth/roles.js';
import { writeAuditLog } from '../audit.js';
import { ROLES, CAPABILITIES } from '../config.js';

const router = Router();

function publicUser(user) {
  const { passwordHash, passwordSalt, ...rest } = user;
  return rest;
}

/** Shape consumed by the UI's getSession()/setSession() (function 2). */
function sessionPayload(req, user) {
  const data = db();
  const org = data.organizations.find((o) => o.id === user.orgId) || null;
  const impersonatorId = req.auth?.session?.impersonatorId ?? null;
  const impersonator = impersonatorId
    ? data.users.find((u) => u.id === impersonatorId) || null
    : null;
  return {
    user: publicUser(user),
    organization: org ? { id: org.id, name: org.name, status: org.status, plan: org.plan } : null,
    roleLabel: ROLES[user.role] || user.role,
    permissions: permissionsForRole(user.role),
    capabilityLabels: CAPABILITIES,
    impersonating: Boolean(impersonatorId),
    impersonator: impersonator ? { id: impersonator.id, name: impersonator.name } : null,
  };
}

/** POST /api/auth/login */
router.post('/login', wrap(async (req, res) => {
  requireFields(req.body, ['email', 'password']);
  const data = db();
  const email = String(req.body.email).trim().toLowerCase();
  const user = data.users.find((u) => u.email.toLowerCase() === email);

  // Same message either way so the endpoint can't be used to enumerate accounts.
  if (!user || !verifyPassword(req.body.password, user.passwordSalt, user.passwordHash)) {
    throw unauthorized('Email or password is incorrect');
  }
  if (user.status === 'suspended') {
    throw unauthorized('This account is suspended. Contact your administrator.');
  }

  const token = createSession(user.id, { ip: req.ip });
  user.lastLoginAt = nowIso();
  persist();

  req.auth = { token, user, session: { impersonatorId: null } };
  writeAuditLog(req, { action: 'auth.login', targetType: 'user', targetId: user.id });

  res.set('Set-Cookie', cookieHeader(token));
  res.json({ token, ...sessionPayload(req, user), mustResetPassword: Boolean(user.mustResetPassword) });
}));

/** GET /api/auth/me */
router.get('/me', requireAuth, wrap(async (req, res) => {
  res.json(sessionPayload(req, req.auth.user));
}));

/** POST /api/auth/logout */
router.post('/logout', wrap(async (req, res) => {
  if (req.auth) {
    writeAuditLog(req, { action: 'auth.logout', targetType: 'user', targetId: req.auth.user.id });
    destroySession(req.auth.token);
  }
  res.set('Set-Cookie', clearCookieHeader());
  res.json({ ok: true });
}));

/** POST /api/auth/change-password — self-service, also clears a forced reset. */
router.post('/change-password', requireAuth, wrap(async (req, res) => {
  requireFields(req.body, ['currentPassword', 'newPassword']);
  const user = req.auth.user;
  if (!verifyPassword(req.body.currentPassword, user.passwordSalt, user.passwordHash)) {
    throw badRequest('Current password is incorrect');
  }
  if (String(req.body.newPassword).length < 8) {
    throw badRequest('New password must be at least 8 characters');
  }
  Object.assign(user, hashPassword(req.body.newPassword));
  user.mustResetPassword = false;
  user.passwordChangedAt = nowIso();
  persist();
  writeAuditLog(req, { action: 'auth.password.changed', targetType: 'user', targetId: user.id });
  // Every other session for this user dies; the caller's stays alive.
  const current = req.auth.token;
  destroyUserSessions(user.id);
  const token = createSession(user.id, { ip: req.ip });
  res.set('Set-Cookie', cookieHeader(token));
  res.json({ ok: true, token, replaced: current !== token });
}));

/** GET /api/auth/invite/:token — used by the accept-invite screen. */
router.get('/invite/:token', wrap(async (req, res) => {
  const data = db();
  const invite = data.invites.find((i) => i.token === req.params.token);
  if (!invite) throw notFound('That invitation link is not valid');
  if (invite.status !== 'pending') throw badRequest(`This invitation was already ${invite.status}`);
  if (new Date(invite.expiresAt).getTime() < Date.now()) {
    invite.status = 'expired';
    persist();
    throw badRequest('This invitation has expired — ask an admin to resend it');
  }
  const org = data.organizations.find((o) => o.id === invite.orgId);
  res.json({
    name: invite.name, email: invite.email, role: invite.role,
    roleLabel: ROLES[invite.role] || invite.role,
    organization: org ? org.name : null, expiresAt: invite.expiresAt,
  });
}));

/** POST /api/auth/invite/:token/accept — turns an invite into a real user. */
router.post('/invite/:token/accept', wrap(async (req, res) => {
  requireFields(req.body, ['password']);
  if (String(req.body.password).length < 8) throw badRequest('Password must be at least 8 characters');

  const data = db();
  const invite = data.invites.find((i) => i.token === req.params.token);
  if (!invite || invite.status !== 'pending') throw badRequest('That invitation is no longer valid');
  if (new Date(invite.expiresAt).getTime() < Date.now()) {
    invite.status = 'expired';
    persist();
    throw badRequest('This invitation has expired');
  }
  if (data.users.some((u) => u.email.toLowerCase() === invite.email.toLowerCase())) {
    throw badRequest('An account already exists for this email');
  }

  const user = {
    id: `usr_${invite.id.slice(4)}`,
    orgId: invite.orgId, name: req.body.name || invite.name, email: invite.email,
    role: invite.role, branchId: invite.branchId, status: 'active',
    mustResetPassword: false, phone: req.body.phone || null,
    lastLoginAt: nowIso(), createdAt: nowIso(), ...hashPassword(req.body.password),
  };
  data.users.push(user);
  invite.status = 'accepted';
  invite.acceptedAt = nowIso();
  persist();

  const token = createSession(user.id, { ip: req.ip });
  req.auth = { token, user, session: { impersonatorId: null } };
  writeAuditLog(req, { action: 'user.invite.accepted', targetType: 'user', targetId: user.id, orgId: user.orgId });

  res.set('Set-Cookie', cookieHeader(token));
  res.status(201).json({ token, ...sessionPayload(req, user) });
}));

export default router;
export { publicUser, sessionPayload };
