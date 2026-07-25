/**
 * Functions 2 & 3 — session.js
 *
 * Session state, client-side permission checks, and auth routing.
 */

import { api, getToken, setToken } from './api.js';

let currentUser = null;

/**
 * Flattens the server's session payload into the shape the UI reads.
 *
 * The API returns { user, organization, permissions, roleLabel, impersonating,
 * impersonator } as siblings — spreading only `user` silently loses the org
 * name and the impersonation flag, which is how the impersonation banner and
 * the sidebar org label ended up blank.
 */
function normalise(payload) {
  if (!payload?.user) return null;
  return {
    ...payload.user,
    capabilities: payload.permissions || {},
    capabilityLabels: payload.capabilityLabels || {},
    roleLabel: payload.roleLabel || payload.user.role,
    orgName: payload.organization?.name || null,
    orgStatus: payload.organization?.status || null,
    orgPlan: payload.organization?.plan || null,
    impersonating: Boolean(payload.impersonating),
    impersonator: payload.impersonator || null,
  };
}

export async function initSession() {
  const token = getToken();
  if (!token) {
    if (!location.pathname.endsWith('/login.html') && !location.pathname.endsWith('/accept-invite.html')) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.replace(`/login.html?next=${next}`);
    }
    return null;
  }

  try {
    const data = await api.get('/api/auth/me', { toastError: false });
    currentUser = normalise(data);
    return currentUser;
  } catch (err) {
    setToken(null);
    currentUser = null;
    if (!location.pathname.endsWith('/login.html') && !location.pathname.endsWith('/accept-invite.html')) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.replace(`/login.html?next=${next}&expired=1`);
    }
    return null;
  }
}

export function getCurrentUser() {
  return currentUser;
}

/**
 * Accepts either a full session payload (login / impersonate / accept-invite
 * responses) or a bare user object, so callers can pass the response straight
 * through without knowing the shape.
 */
export function setSession(payloadOrUser, token) {
  currentUser = payloadOrUser?.user
    ? normalise(payloadOrUser)
    : (payloadOrUser ? { ...payloadOrUser, capabilities: payloadOrUser.capabilities || {} } : null);
  if (token) setToken(token);
  return currentUser;
}

export async function clearSession() {
  try {
    await api.post('/api/auth/logout', {}, { toastError: false });
  } catch {
    /* ignore logout error */
  }
  setToken(null);
  currentUser = null;
  location.replace('/login.html');
}

export function hasCapability(capability) {
  if (!currentUser) return false;
  if (currentUser.role === 'superadmin') return true;
  return Boolean(currentUser.capabilities?.[capability]);
}

export function requireRole(allowedRoles) {
  if (!currentUser) return false;
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  if (!roles.includes(currentUser.role) && currentUser.role !== 'superadmin') {
    return false;
  }
  return true;
}

export function stopImpersonating() {
  return api.post('/api/impersonation/stop');
}
