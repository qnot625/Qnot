/**
 * Function 4 — apiRequest(method, path, body)
 *
 * The single door to the API. Everything goes through here so auth, error
 * shape, and the 401 redirect are handled in exactly one place.
 */

import { showToast } from './toast.js';

const TOKEN_KEY = 'qnot_admin_token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token) {
  try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
}

/** Thrown for any non-2xx response, carrying the server's message verbatim. */
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

/**
 * @param {string} method
 * @param {string} path        e.g. '/api/users?role=org_admin'
 * @param {object} [body]
 * @param {object} [opts]
 * @param {boolean} [opts.toastError=true]  surface failures as a toast
 * @param {boolean} [opts.raw=false]        resolve with the Response (for file downloads)
 */
export async function apiRequest(method, path, body, opts = {}) {
  const { toastError = true, raw = false } = opts;
  const token = getToken();

  let res;
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch (networkErr) {
    const err = new ApiError(0, 'Cannot reach the server. Is the backend running on port 4000?');
    if (toastError) showToast(err.message, 'error');
    throw err;
  }

  // Session gone or expired: bounce to login, preserving where we were.
  if (res.status === 401 && !path.startsWith('/api/auth/login')) {
    setToken(null);
    if (!location.pathname.endsWith('/login.html')) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.replace(`/login.html?next=${next}&expired=1`);
    }
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }

  if (raw) {
    if (!res.ok) {
      const err = new ApiError(res.status, `Download failed (${res.status})`);
      if (toastError) showToast(err.message, 'error');
      throw err;
    }
    return res;
  }

  const text = await res.text();
  let payload = null;
  if (text) {
    try { payload = JSON.parse(text); } catch { payload = { error: text.slice(0, 300) }; }
  }

  if (!res.ok) {
    const message = payload?.error || `Request failed (${res.status})`;
    const err = new ApiError(res.status, message, payload?.details);
    if (toastError) showToast(message, 'error');
    throw err;
  }
  return payload;
}

export const api = {
  get: (path, opts) => apiRequest('GET', path, undefined, opts),
  post: (path, body, opts) => apiRequest('POST', path, body ?? {}, opts),
  patch: (path, body, opts) => apiRequest('PATCH', path, body ?? {}, opts),
  put: (path, body, opts) => apiRequest('PUT', path, body ?? {}, opts),
  del: (path, opts) => apiRequest('DELETE', path, undefined, opts),
};

/** Builds `?a=1&b=2`, dropping empty values so filters can be passed loosely. */
export function qs(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === 'all') continue;
    search.set(key, String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

/**
 * Triggers a browser download from an authenticated endpoint. A plain link
 * can't carry the bearer token, so fetch it and hand the blob to an <a>.
 */
export async function downloadFile(path, fallbackName = 'download') {
  const res = await apiRequest('GET', path, undefined, { raw: true });
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = match ? match[1] : fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
