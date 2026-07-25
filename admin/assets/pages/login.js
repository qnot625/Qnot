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
    showToast('Your session has expired. Please sign in again.', 'warning');
  }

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
      setSession(res.user, res.token);
      showToast(`Welcome back, ${res.user.name}`, 'success');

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
