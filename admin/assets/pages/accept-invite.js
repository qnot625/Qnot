/**
 * Accept-invite page — consumes the `acceptUrl` produced by function 14.
 *
 * Two endpoints, both under /api/auth so they work without a session:
 *   GET  /api/auth/invite/:token          verify + describe the invitation
 *   POST /api/auth/invite/:token/accept   create the account and sign in
 */

import { api, setToken } from '../core/api.js';
import { setSession } from '../core/session.js';
import { showToast } from '../core/toast.js';
import { escapeHtml } from '../core/format.js';

const el = (id) => document.getElementById(id);

function fail(message, { fatal = true } = {}) {
  const box = el('accept-error');
  box.textContent = message;
  box.hidden = false;
  el('invite-intro').textContent = fatal
    ? 'This invitation cannot be used.'
    : 'Please correct the problem below.';
  if (fatal) {
    el('accept-form').hidden = true;
    el('invite-summary').hidden = true;
  }
}

export async function initAcceptInvitePage() {
  const form = el('accept-form');
  const submitBtn = el('submit-btn');
  const token = new URLSearchParams(location.search).get('token');

  if (!token) {
    fail('This link is missing its invitation token. Ask your administrator to resend the invite.');
    return;
  }

  /* ---------------------------------------------- verify the invitation */
  let invite;
  try {
    invite = await api.get(`/api/auth/invite/${encodeURIComponent(token)}`, { toastError: false });
  } catch (err) {
    fail(err.message || 'That invitation is not valid.');
    return;
  }

  el('invite-intro').textContent = invite.organization
    ? `You have been invited to join ${invite.organization}.`
    : 'You have been invited to join Q-NOT.';

  el('invite-summary').innerHTML = `
    <div class="list-item"><span class="muted">Email</span><strong>${escapeHtml(invite.email)}</strong></div>
    <div class="list-item"><span class="muted">Role</span><strong>${escapeHtml(invite.roleLabel || invite.role)}</strong></div>
    ${invite.organization ? `<div class="list-item"><span class="muted">Organization</span><strong>${escapeHtml(invite.organization)}</strong></div>` : ''}
  `;
  el('invite-summary').hidden = false;

  // Prefill the name the admin typed on the invite; the joiner can correct it.
  if (invite.name) el('name').value = invite.name;
  form.hidden = false;
  el('name').focus();

  /* -------------------------------------------------- create the account */
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    el('accept-error').hidden = true;

    const name = el('name').value.trim();
    const password = el('password').value;
    const confirm = el('password2').value;

    if (password.length < 8) return fail('Password must be at least 8 characters.', { fatal: false });
    if (password !== confirm) return fail('The two passwords do not match.', { fatal: false });

    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating your account…';
    try {
      const res = await api.post(
        `/api/auth/invite/${encodeURIComponent(token)}/accept`,
        { name, password },
        { toastError: false },
      );
      setToken(res.token);
      setSession(res, res.token);
      showToast(`Welcome to Q-NOT, ${res.user.name}`, 'success');
      setTimeout(() => location.replace('/index.html'), 500);
    } catch (err) {
      fail(err.message || 'Could not complete your registration.', { fatal: false });
      submitBtn.disabled = false;
      submitBtn.textContent = 'Create my account';
    }
  });
}

document.addEventListener('DOMContentLoaded', initAcceptInvitePage);
