import crypto from 'node:crypto';
import { config } from '../config.js';
import { db, persist, id, nowIso } from '../db.js';
import { unauthorized } from '../http.js';

/**
 * Functions 2 + 3 (server half): session create / read / destroy, and the
 * role + capability guards every mutating route sits behind.
 */

// Ephemeral unless ADMIN_SECRET is set, so a restart invalidates old tokens.
const SECRET = config.secret || crypto.randomBytes(32).toString('hex');

function sign(sessionId) {
  return crypto.createHmac('sha256', SECRET).update(sessionId).digest('base64url');
}

function pack(sessionId) {
  return `${sessionId}.${sign(sessionId)}`;
}

function unpack(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const idx = token.lastIndexOf('.');
  const sessionId = token.slice(0, idx);
  const mac = token.slice(idx + 1);
  const expected = sign(sessionId);
  // Compare as buffers of equal length to keep timingSafeEqual happy.
  if (mac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  return sessionId;
}

/** setSession — mints a signed token bound to a stored session row. */
export function createSession(userId, { impersonatorId = null, ip = null } = {}) {
  const data = db();
  const sessionId = id('sess');
  data.sessions.push({
    id: sessionId,
    userId,
    impersonatorId,
    ip,
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + config.sessionTtlMs).toISOString(),
  });
  persist();
  return pack(sessionId);
}

/** getSession — verifies signature, expiry, and that the user is still active. */
export function readSession(token) {
  const sessionId = unpack(token);
  if (!sessionId) return null;
  const data = db();
  const row = data.sessions.find((s) => s.id === sessionId);
  if (!row) return null;
  if (new Date(row.expiresAt).getTime() < Date.now()) {
    destroySessionById(sessionId);
    return null;
  }
  const user = data.users.find((u) => u.id === row.userId);
  if (!user || user.status === 'suspended') return null;
  return { session: row, user };
}

/** clearSession */
export function destroySession(token) {
  const sessionId = unpack(token);
  if (!sessionId) return false;
  return destroySessionById(sessionId);
}

function destroySessionById(sessionId) {
  const data = db();
  const before = data.sessions.length;
  data.sessions = data.sessions.filter((s) => s.id !== sessionId);
  if (data.sessions.length !== before) {
    persist();
    return true;
  }
  return false;
}

/** Kills every session for a user — used by suspend and forced password reset. */
export function destroyUserSessions(userId) {
  const data = db();
  const before = data.sessions.length;
  data.sessions = data.sessions.filter((s) => s.userId !== userId);
  if (data.sessions.length !== before) persist();
  return before - data.sessions.length;
}

function tokenFromRequest(req) {
  const header = req.get('authorization');
  if (header && header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  const cookie = req.headers.cookie;
  if (cookie) {
    for (const part of cookie.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === 'qnot_admin') return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

/** Populates req.auth when a valid session is present. Never rejects. */
export function attachSession(req, _res, next) {
  const token = tokenFromRequest(req);
  const found = token ? readSession(token) : null;
  req.auth = found ? { token, ...found } : null;
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.auth) return next(unauthorized());
  next();
}

export const SESSION_COOKIE = 'qnot_admin';

export function cookieHeader(token) {
  const maxAge = Math.floor(config.sessionTtlMs / 1000);
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearCookieHeader() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
