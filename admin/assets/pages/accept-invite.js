/**
 * Accept Invite Page Controller
 */

import { api, setToken } from '../core/api.js';
import { setSession } from '../core/session.js';
import { showToast } from '../core/toast.js';

export function initAcceptInvitePage() {
  const form = document.getElementById('accept-form');
  const errorEl = document.getElementById('accept-error');
  const submitBtn = document.getElementById('submit-btn');

  const params = new URLSearchParams(location.search);
  const token = params.get('token');

  if (!token) {
    errorEl.textContent = 'Invalid or missing invitation token.';
    errorEl.hidden = false;
    submitBtn.disabled = true;
    return;
  }

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Setting up account...';

    const name = document.getElementById('name').value.trim();
    const password = document.getElementById('password').value;

    try {
      const res = await api.post('/api/auth/accept-invite', { token, name, password }, { toastError: false });
      setToken(res.token);
      setSession(res.user, res.token);
      showToast('Account setup complete! Welcome to Q-NOT.', 'success');
      setTimeout(() => location.replace('/index.html'), 500);
    } catch (err) {
      errorEl.textContent = err.message || 'Failed to accept invitation';
      errorEl.hidden = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Complete Registration';
    }
  });
}

document.addEventListener('DOMContentLoaded', initAcceptInvitePage);
