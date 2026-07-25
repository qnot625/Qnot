/**
 * Function 1 — renderAppShell(activePageId)
 *
 * Renders the topbar, sidebar with role/capability-filtered navigation,
 * and impersonation warning banner matching admin.css.
 */

import { getCurrentUser, clearSession, hasCapability, stopImpersonating, setSession } from './session.js';
import { escapeHtml, roleBadge, avatar } from './format.js';
import { showToast } from './toast.js';

const NAV_GROUPS = [
  {
    label: 'Main',
    items: [
      { id: 'index', label: 'Overview', href: 'index.html', icon: '📊' },
      { id: 'queue', label: 'Live Queue', href: 'queue.html', icon: '🚦', capability: 'queue.read' },
      { id: 'appointments', label: 'Appointments', href: 'appointments.html', icon: '📅', capability: 'appointments.read' },
      { id: 'events', label: 'Events & Check-in', href: 'events.html', icon: '🎟️', capability: 'events.read' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { id: 'users', label: 'Users & Access', href: 'users.html', icon: '👥', capability: 'users.read' },
      // The matrix is only worth opening if you can change it, so gate on the
      // write capability — there is no `permissions.read` in the server's list.
      { id: 'permissions', label: 'Permissions', href: 'permissions.html', icon: '🛡️', capability: 'permissions.write' },
      { id: 'organizations', label: 'Organizations', href: 'organizations.html', icon: '🏢', capability: 'orgs.read', superadminOnly: true },
      { id: 'branches', label: 'Branches & Hours', href: 'branches.html', icon: '📍', capability: 'branches.read' },
      { id: 'billing', label: 'Billing & Plan', href: 'billing.html', icon: '💳', capability: 'billing.read' },
    ],
  },
  {
    label: 'Intelligence & Audit',
    items: [
      // Notifications spans three capabilities; any one of them makes the page useful.
      { id: 'notifications', label: 'Notifications', href: 'notifications.html', icon: '🔔', anyCapability: ['notifications.templates', 'notifications.broadcast', 'notifications.log'] },
      { id: 'reports', label: 'Reports & Export', href: 'reports.html', icon: '📈', anyCapability: ['reports.export', 'analytics.read'] },
      { id: 'audit', label: 'Audit Trail', href: 'audit.html', icon: '📜', capability: 'audit.read' },
      { id: 'qguide', label: 'Q-Guide AI', href: 'qguide.html', icon: '🤖', capability: 'qguide.read' },
    ],
  },
];

export function renderAppShell(activePageId) {
  const user = getCurrentUser();
  if (!user) return;

  const body = document.body;

  const impersonationBannerHtml = user.impersonating ? `
    <div class="impersonation-banner">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2"
           stroke-linecap="round" stroke-linejoin="round" style="flex:none">
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
        <line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line>
      </svg>
      <span>Viewing as <strong>${escapeHtml(user.name)}</strong> (${escapeHtml(user.email)})${
        user.impersonator ? ` — signed in as ${escapeHtml(user.impersonator.name)}` : ''
      }. Actions you take are recorded against your own account.</span>
      <button id="stop-impersonating-btn" class="btn warning sm">Stop</button>
    </div>
  ` : '';

  let navHtml = '';
  for (const group of NAV_GROUPS) {
    const visibleItems = group.items.filter((item) => {
      if (item.superadminOnly && user.role !== 'superadmin') return false;
      if (item.capability && !hasCapability(item.capability)) return false;
      if (item.anyCapability && !item.anyCapability.some((cap) => hasCapability(cap))) return false;
      return true;
    });

    if (visibleItems.length === 0) continue;

    navHtml += `<div class="sidebar-group-label">${escapeHtml(group.label)}</div>`;
    for (const item of visibleItems) {
      const activeClass = item.id === activePageId ? 'class="active"' : '';
      navHtml += `
        <a href="${item.href}" ${activeClass}>
          <span>${item.icon}</span>
          <span>${escapeHtml(item.label)}</span>
        </a>
      `;
    }
  }

  // Move the existing #page-container node rather than re-serialising its HTML.
  // Re-inserting innerHTML would rebuild those elements, silently dropping any
  // listeners or element references a page had already attached.
  const pageContainer = document.getElementById('page-container');
  const preserved = pageContainer || (() => {
    const wrap = document.createElement('div');
    wrap.id = 'page-container';
    while (body.firstChild) wrap.appendChild(body.firstChild);
    return wrap;
  })();
  preserved.remove();

  body.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <span class="brand-icon">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
                 stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>
            </svg>
          </span>
          <span class="brand-name">Q-NOT</span>
        </div>
        <nav class="sidebar-nav" aria-label="Admin sections">
          ${navHtml}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user">
            ${avatar(user.name, { small: true })}
            <div class="sidebar-user-info">
              <strong>${escapeHtml(user.name)}</strong>
              <small>${escapeHtml(user.orgName || (user.role === 'superadmin' ? 'All organizations' : 'Platform'))}</small>
            </div>
          </div>
          <div class="row between">
            ${roleBadge(user.role, user.roleLabel)}
            <div class="btn-group">
              <a class="btn secondary sm" href="change-password.html" title="Change your password">Password</a>
              <button type="button" id="logout-btn" class="btn secondary sm" title="Sign out">Sign out</button>
            </div>
          </div>
        </div>
      </aside>

      <main class="content-area" id="main-content">
        ${impersonationBannerHtml}
      </main>
    </div>
  `;

  document.getElementById('main-content').appendChild(preserved);

  document.getElementById('logout-btn')?.addEventListener('click', clearSession);

  const stopBtn = document.getElementById('stop-impersonating-btn');
  stopBtn?.addEventListener('click', async () => {
    stopBtn.disabled = true;
    stopBtn.textContent = 'Restoring…';
    try {
      const restored = await stopImpersonating();
      // The server issues a fresh token for the original account; without
      // storing it the next request would still be the impersonated session.
      setSession(restored, restored.token);
      showToast(`Back to ${restored.user.name}`, 'success');
      setTimeout(() => location.replace('/index.html'), 400);
    } catch (err) {
      showToast(`Couldn't stop impersonating: ${err.message}`, 'error');
      stopBtn.disabled = false;
      stopBtn.textContent = 'Stop';
    }
  });
}
