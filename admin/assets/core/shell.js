/**
 * Function 1 — renderAppShell(activePageId)
 *
 * Renders the topbar, sidebar with role/capability-filtered navigation,
 * and impersonation warning banner matching admin.css.
 */

import { getCurrentUser, clearSession, hasCapability, stopImpersonating } from './session.js';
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
      { id: 'permissions', label: 'Permissions', href: 'permissions.html', icon: '🛡️', capability: 'permissions.read' },
      { id: 'organizations', label: 'Organizations', href: 'organizations.html', icon: '🏢', capability: 'orgs.read', superadminOnly: true },
      { id: 'branches', label: 'Branches & Hours', href: 'branches.html', icon: '📍', capability: 'branches.read' },
      { id: 'billing', label: 'Billing & Plan', href: 'billing.html', icon: '💳', capability: 'billing.read' },
    ],
  },
  {
    label: 'Intelligence & Audit',
    items: [
      { id: 'notifications', label: 'Notifications', href: 'notifications.html', icon: '🔔', capability: 'notifications.read' },
      { id: 'reports', label: 'Reports & Export', href: 'reports.html', icon: '📈', capability: 'reports.read' },
      { id: 'audit', label: 'Audit Trail', href: 'audit.html', icon: '📜', capability: 'audit.read' },
      { id: 'qguide', label: 'Q-Guide AI', href: 'qguide.html', icon: '🤖', capability: 'qguide.read' },
    ],
  },
];

export function renderAppShell(activePageId) {
  const user = getCurrentUser();
  if (!user) return;

  const body = document.body;

  const impersonationBannerHtml = user.impersonatorId ? `
    <div class="impersonation-banner" style="margin-bottom: 16px;">
      <span>⚠️ You are currently impersonating <strong>${escapeHtml(user.name)}</strong> (${escapeHtml(user.email)})</span>
      <button id="stop-impersonating-btn" class="btn sm warning">Stop Impersonating</button>
    </div>
  ` : '';

  let navHtml = '';
  for (const group of NAV_GROUPS) {
    const visibleItems = group.items.filter((item) => {
      if (item.superadminOnly && user.role !== 'superadmin') return false;
      if (item.capability && !hasCapability(item.capability)) return false;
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

  // Preserve existing main content
  const pageContainer = document.getElementById('page-container');
  const innerContent = pageContainer ? pageContainer.innerHTML : body.innerHTML;

  body.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-icon">Q</div>
          <div class="brand-name">Q-NOT Console</div>
        </div>
        <nav class="sidebar-nav">
          ${navHtml}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user">
            ${avatar(user.name, { small: true })}
            <div class="sidebar-user-info">
              <strong>${escapeHtml(user.name)}</strong>
              <small>${escapeHtml(user.orgName || user.orgId || 'Platform')}</small>
            </div>
          </div>
          <div style="display: flex; gap: 8px; align-items: center; justify-content: space-between;">
            ${roleBadge(user.role)}
            <button id="logout-btn" class="btn secondary sm" title="Sign out">Logout</button>
          </div>
        </div>
      </aside>

      <main class="content-area">
        ${impersonationBannerHtml}
        <div id="page-container">
          ${innerContent}
        </div>
      </main>
    </div>
  `;

  document.getElementById('logout-btn')?.addEventListener('click', clearSession);
  document.getElementById('stop-impersonating-btn')?.addEventListener('click', async () => {
    try {
      await stopImpersonating();
      showToast('Restored original session', 'success');
      setTimeout(() => location.replace('/index.html'), 500);
    } catch (err) {
      showToast('Failed to stop impersonation: ' + err.message, 'error');
    }
  });
}
