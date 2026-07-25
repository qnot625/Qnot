/**
 * Function 6 — showToast(message, type)
 *
 * Replaces the prototype's `simulateAction()` pattern. Announces through an
 * aria-live region so screen readers hear the result of an action.
 */

let region = null;

function ensureRegion() {
  if (region && document.body.contains(region)) return region;
  region = document.createElement('div');
  region.className = 'toast-region';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  document.body.appendChild(region);
  return region;
}

const ICONS = {
  success: '<polyline points="20 6 9 17 4 12"></polyline>',
  error: '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>',
  warn: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line>',
  info: '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line>',
};

/**
 * @param {string} message
 * @param {'info'|'success'|'error'|'warn'} [type='info']
 * @param {number} [durationMs] errors linger longer; 0 keeps it until dismissed
 */
export function showToast(message, type = 'info', durationMs) {
  const host = ensureRegion();
  const ms = durationMs ?? (type === 'error' ? 6000 : 3200);

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
         stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex:none;margin-top:1px">
      ${ICONS[type] || ICONS.info}
    </svg>
    <span class="toast-text"></span>
    <button class="toast-close" aria-label="Dismiss">&times;</button>
  `;
  toast.querySelector('.toast-text').textContent = message;

  const dismiss = () => {
    if (!toast.isConnected || toast.classList.contains('leaving')) return;
    toast.classList.add('leaving');
    setTimeout(() => toast.remove(), 200);
  };
  toast.querySelector('.toast-close').addEventListener('click', dismiss);
  host.appendChild(toast);
  if (ms > 0) setTimeout(dismiss, ms);
  return dismiss;
}
