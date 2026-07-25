/**
 * Functions 2 & 3 — session.js
 *
 * Session state, client-side permission checks, and auth routing.
 */

import { api, getToken, setToken } from './api.js';

let currentUser = null;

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
    currentUser = {
      ...data.user,
      capabilities: data.permissions || data.user?.capabilities || {},
    };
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

export function setSession(user, token) {
  currentUser = user;
  if (token) setToken(token);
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
