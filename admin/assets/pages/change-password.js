/**
 * Function 12, user-facing half — POST /api/auth/change-password.
 *
 * Without this screen a member whose password an admin force-reset could sign in
 * but never clear `mustResetPassword`, which is a dead end for that account.
 *
 * The endpoint revokes every other session for the user and returns a fresh
 * token for this one, so the new token has to be stored or the next request
 * would 401.
 */

import { api, setToken } from '../core/api.js';
import { initSession, getCurrentUser } from '../core/session.js';
import { showToast } from '../core/toast.js';

const el = (id) => document.getElementById(id);

export async function initChangePasswordPage() {
  // Redirects to login itself if there is no valid session.
  const user = await initSession();
  if (!user) return;

  const forced = Boolean(user.mustResetPassword)
    || new URLSearchParams(location.search).has('forced');

  if (forced) {
    el('cp-forced').hidden = false;
    el('cp-intro').textContent = 'You must choose a new password before continuing.';
    // Don't offer an escape hatch that leads straight back here.
    el('cp-skip').hidden = true;
  }

  el('cp-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    el('cp-error').hidden = true;

    const currentPassword = el('current-password').value;
    const newPassword = el('new-password').value;
    const confirm = el('confirm-password').value;

    const fail = (message) => {
      el('cp-error').textContent = message;
      el('cp-error').hidden = false;
    };

    if (newPassword.length < 8) return fail('Your new password must be at least 8 characters.');
    if (newPassword !== confirm) return fail('The two new passwords do not match.');
    if (newPassword === currentPassword) return fail('Your new password must be different from the current one.');

    const submit = el('cp-submit');
    submit.disabled = true;
    submit.textContent = 'Changing…';
    try {
      const res = await api.post('/api/auth/change-password',
        { currentPassword, newPassword }, { toastError: false });
      // Every other session was revoked; keep this one alive with the new token.
      if (res.token) setToken(res.token);
      showToast('Password changed. Other sessions have been signed out.', 'success');
      setTimeout(() => location.replace('/index.html'), 600);
    } catch (err) {
      fail(err.message || 'Could not change your password.');
      submit.disabled = false;
      submit.textContent = 'Change password';
    }
  });
}

document.addEventListener('DOMContentLoaded', initChangePasswordPage);
