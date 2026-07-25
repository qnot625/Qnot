/**
 * Login Page Controller
 */

import { api, setToken } from '../core/api.js';
import { setSession } from '../core/session.js';
import { showToast } from '../core/toast.js';

export function initLoginPage() {
  const form = document.getElementById('login-form');
  const errorEl = document.getElementById('login-error');
  const submitBtn = document.getElementById('submit-btn');

  const params = new URLSearchParams(location.search);
  if (params.has('expired')) {
    showToast('Your session has expired. Please sign in again.', 'warn');
  }

  // Demo-account shortcuts fill the form so reviewers can switch roles quickly.
  document.querySelectorAll('.demo-creds button[data-email]').forEach((button) => {
    button.addEventListener('click', () => {
      document.getElementById('email').value = button.dataset.email;
      document.getElementById('password').value = 'Admin123!';
      document.getElementById('password').focus();
    });
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    try {
      const res = await api.post('/api/auth/login', { email, password }, { toastError: false });
      setToken(res.token);
      // Pass the whole payload: it carries organization, permissions and
      // impersonation state alongside `user`.
      setSession(res, res.token);
      showToast(`Welcome back, ${res.user.name}`, 'success');

      // A force-reset account must clear mustResetPassword before anything else,
      // otherwise it is stuck with a temporary password it cannot change.
      if (res.mustResetPassword) {
        showToast('Your password was reset by an administrator — choose a new one.', 'warn', 8000);
        setTimeout(() => location.replace('/change-password.html?forced=1'), 400);
        return;
      }
      const next = params.get('next') || '/index.html';
      setTimeout(() => location.replace(next), 400);
    } catch (err) {
      errorEl.textContent = err.message || 'Login failed';
      errorEl.hidden = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In';
    }
  });
}

document.addEventListener('DOMContentLoaded', initLoginPage);
