/**
 * Users & Access Page Controller (fns 9-15)
 */

import { api, qs } from '../core/api.js';
import { initSession, getCurrentUser } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { showToast } from '../core/toast.js';
import { escapeHtml, statusChip, roleBadge, avatar, userCell, fmtDateTime } from '../core/format.js';

let state = {
  users: [],
  invites: [],
  roleRequests: [],
  search: '',
  roleFilter: 'all',
  activeTab: 'users',
};

export async function initUsersPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('users');

  bindEvents();
  loadData();
}

function bindEvents() {
  document.getElementById('user-search')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderCurrentTab();
  });

  document.getElementById('role-filter')?.addEventListener('change', (e) => {
    state.roleFilter = e.target.value;
    renderCurrentTab();
  });

  document.getElementById('invite-user-btn')?.addEventListener('click', openInviteModal);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      e.target.classList.add('active');
      state.activeTab = e.target.dataset.tab;
      renderCurrentTab();
    });
  });
}

async function loadData() {
  try {
    const [usersRes, invitesRes, requestsRes] = await Promise.all([
      api.get('/api/users'),
      api.get('/api/invites'),
      api.get('/api/role-requests'),
    ]);
    state.users = usersRes.users || [];
    state.invites = invitesRes.invites || [];
    state.roleRequests = requestsRes.requests || [];

    updateBadges();
    renderCurrentTab();
  } catch (err) {
    showToast('Failed to load user data: ' + err.message, 'error');
  }
}

function updateBadges() {
  const reqBadge = document.getElementById('pending-requests-badge');
  if (reqBadge) {
    const pendingCount = state.roleRequests.filter((r) => r.status === 'pending').length;
    reqBadge.textContent = pendingCount;
    reqBadge.hidden = pendingCount === 0;
  }
}

function renderCurrentTab() {
  const container = document.getElementById('tab-content');
  if (!container) return;

  if (state.activeTab === 'users') {
    renderUsersTable(container);
  } else if (state.activeTab === 'invites') {
    renderInvitesTable(container);
  } else if (state.activeTab === 'requests') {
    renderRequestsTable(container);
  }
}

function renderUsersTable(container) {
  const currentUser = getCurrentUser();
  let filtered = state.users.filter((u) => {
    const matchesSearch = !state.search || u.name?.toLowerCase().includes(state.search.toLowerCase()) || u.email?.toLowerCase().includes(state.search.toLowerCase());
    const matchesRole = state.roleFilter === 'all' || u.role === state.roleFilter;
    return matchesSearch && matchesRole;
  });

  renderTable({
    container,
    columns: [
      {
        label: 'User',
        render: (u) => userCell(u.name, u.email),
      },
      {
        label: 'Role',
        render: (u) => roleBadge(u.role),
      },
      {
        label: 'Status',
        render: (u) => statusChip(u.status || 'active', u.status || 'active'),
      },
      {
        label: 'Created',
        render: (u) => fmtDateTime(u.createdAt),
      },
      {
        label: 'Actions',
        align: 'right',
        render: (u) => {
          if (u.id === currentUser.id) {
            return `<span class="muted caption">(You)</span>`;
          }
          return `
            <div style="display: flex; gap: 6px; justify-content: flex-end;">
              <button class="btn secondary sm edit-role-btn" data-id="${u.id}">Role</button>
              ${u.status === 'suspended'
                ? `<button class="btn success sm reactivate-btn" data-id="${u.id}">Reactivate</button>`
                : `<button class="btn danger sm suspend-btn" data-id="${u.id}">Suspend</button>`
              }
              <button class="btn secondary sm reset-pw-btn" data-id="${u.id}" title="Reset Password">PW</button>
              ${currentUser.role === 'superadmin' && u.role !== 'superadmin' ? `
                <button class="btn warning sm impersonate-btn" data-id="${u.id}">Impersonate</button>
              ` : ''}
            </div>
          `;
        },
      },
    ],
    data: filtered,
    emptyMessage: 'No matching users found.',
  });

  // Attach action listeners
  container.querySelectorAll('.edit-role-btn').forEach((btn) => {
    btn.addEventListener('click', () => openChangeRoleModal(btn.dataset.id));
  });

  container.querySelectorAll('.suspend-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleSuspendUser(btn.dataset.id));
  });

  container.querySelectorAll('.reactivate-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleReactivateUser(btn.dataset.id));
  });

  container.querySelectorAll('.reset-pw-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleForcePasswordReset(btn.dataset.id));
  });

  container.querySelectorAll('.impersonate-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleImpersonateUser(btn.dataset.id));
  });
}

function renderInvitesTable(container) {
  renderTable({
    container,
    columns: [
      { label: 'Email', key: 'email' },
      { label: 'Role', render: (i) => roleBadge(i.role) },
      { label: 'Status', render: (i) => statusChip(i.status, i.status) },
      { label: 'Sent', render: (i) => fmtDateTime(i.createdAt) },
      {
        label: 'Actions',
        align: 'right',
        render: (i) => i.status === 'pending' ? `
          <div style="display: flex; gap: 6px; justify-content: flex-end;">
            <button class="btn secondary sm resend-invite-btn" data-id="${i.id}">Resend</button>
            <button class="btn danger sm revoke-invite-btn" data-id="${i.id}">Revoke</button>
          </div>
        ` : '—',
      },
    ],
    data: state.invites,
    emptyMessage: 'No invitations issued yet.',
  });

  container.querySelectorAll('.resend-invite-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        const res = await api.post(`/api/invites/${b.dataset.id}/resend`);
        showToast('Invite re-sent. Accept URL: ' + (res.acceptUrl || 'Sent'), 'success');
        loadData();
      } catch (err) {
        showToast('Resend failed: ' + err.message, 'error');
      }
    });
  });

  container.querySelectorAll('.revoke-invite-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      const ok = await confirmDestructive('Revoke this invitation link?');
      if (!ok) return;
      try {
        await api.post(`/api/invites/${b.dataset.id}/revoke`);
        showToast('Invite revoked', 'success');
        loadData();
      } catch (err) {
        showToast('Revoke failed: ' + err.message, 'error');
      }
    });
  });
}

function renderRequestsTable(container) {
  renderTable({
    container,
    columns: [
      { label: 'User ID / Email', key: 'userEmail' },
      { label: 'Requested Role', render: (r) => roleBadge(r.requestedRole) },
      { label: 'Reason', key: 'reason' },
      { label: 'Status', render: (r) => statusChip(r.status, r.status) },
      {
        label: 'Actions',
        align: me => 'right',
        render: (r) => r.status === 'pending' ? `
          <div style="display: flex; gap: 6px; justify-content: flex-end;">
            <button class="btn success sm approve-req-btn" data-id="${r.id}">Approve</button>
            <button class="btn danger sm reject-req-btn" data-id="${r.id}">Reject</button>
          </div>
        ` : '—',
      },
    ],
    data: state.roleRequests,
    emptyMessage: 'No pending role change requests.',
  });

  container.querySelectorAll('.approve-req-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await api.post(`/api/role-requests/${b.dataset.id}/approve`);
        showToast('Role request approved', 'success');
        loadData();
      } catch (err) {
        showToast('Approve failed: ' + err.message, 'error');
      }
    });
  });

  container.querySelectorAll('.reject-req-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await api.post(`/api/role-requests/${b.dataset.id}/reject`);
        showToast('Role request rejected', 'success');
        loadData();
      } catch (err) {
        showToast('Reject failed: ' + err.message, 'error');
      }
    });
  });
}

function openInviteModal() {
  const body = `
    <form id="modal-invite-form">
      <div class="form-group">
        <label>Email Address</label>
        <input type="email" id="invite-email" required placeholder="colleague@organization.com">
      </div>
      <div class="form-group">
        <label>Assign Role</label>
        <select id="invite-role" class="control">
          <option value="receptionist">Receptionist</option>
          <option value="branch_manager">Branch Manager</option>
          <option value="org_admin">Organization Admin</option>
        </select>
      </div>
    </form>
  `;

  openModal({
    title: 'Invite User',
    body,
    actions: [
      {
        label: 'Send Invite',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const email = document.getElementById('invite-email').value.trim();
          const role = document.getElementById('invite-role').value;
          if (!email) return showError('Please provide an email address.');

          setBusy(true);
          try {
            const res = await api.post('/api/invites', { email, role });
            showToast('Invite link generated: ' + (res.acceptUrl || 'Sent'), 'success');
            close();
            loadData();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

function openChangeRoleModal(userId) {
  const targetUser = state.users.find((u) => u.id === userId);
  if (!targetUser) return;

  const body = `
    <div class="form-group">
      <label>User</label>
      <input type="text" value="${escapeHtml(targetUser.name)} (${escapeHtml(targetUser.email)})" disabled>
    </div>
    <div class="form-group">
      <label>New Role</label>
      <select id="new-role-select" class="control">
        <option value="receptionist" ${targetUser.role === 'receptionist' ? 'selected' : ''}>Receptionist</option>
        <option value="branch_manager" ${targetUser.role === 'branch_manager' ? 'selected' : ''}>Branch Manager</option>
        <option value="org_admin" ${targetUser.role === 'org_admin' ? 'selected' : ''}>Org Admin</option>
        <option value="superadmin" ${targetUser.role === 'superadmin' ? 'selected' : ''}>Superadmin</option>
      </select>
    </div>
  `;

  openModal({
    title: 'Update User Role',
    body,
    actions: [
      {
        label: 'Save Role',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const role = document.getElementById('new-role-select').value;
          setBusy(true);
          try {
            await api.patch(`/api/users/${userId}/role`, { role });
            showToast('Role updated successfully', 'success');
            close();
            loadData();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

async function handleSuspendUser(userId) {
  const ok = await confirmDestructive('Suspend this user account? They will be logged out immediately.');
  if (!ok) return;
  try {
    await api.post(`/api/users/${userId}/suspend`);
    showToast('User suspended', 'success');
    loadData();
  } catch (err) {
    showToast('Failed to suspend user: ' + err.message, 'error');
  }
}

async function handleReactivateUser(userId) {
  try {
    await api.post(`/api/users/${userId}/reactivate`);
    showToast('User reactivated', 'success');
    loadData();
  } catch (err) {
    showToast('Failed to reactivate user: ' + err.message, 'error');
  }
}

async function handleForcePasswordReset(userId) {
  try {
    const res = await api.post(`/api/users/${userId}/force-password-reset`);
    openModal({
      title: 'Temporary Password Issued',
      body: `
        <p>The password has been reset. Share this temporary password securely with the user:</p>
        <div style="background: var(--card); padding: 12px; font-family: monospace; font-size: 1.2rem; text-align: center; border-radius: var(--r-sm); margin: 12px 0;">
          ${escapeHtml(res.temporaryPassword)}
        </div>
      `,
      actions: [{ label: 'Done', variant: 'primary', onClick: ({ close }) => close() }],
    });
  } catch (err) {
    showToast('Reset failed: ' + err.message, 'error');
  }
}

async function handleImpersonateUser(userId) {
  try {
    const res = await api.post(`/api/users/${userId}/impersonate`);
    showToast('Impersonating user...', 'success');
    setTimeout(() => location.replace('/index.html'), 400);
  } catch (err) {
    showToast('Impersonation failed: ' + err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', initUsersPage);
