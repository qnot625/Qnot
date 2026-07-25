/**
 * Functions 9-15 — members, roles, suspension, password reset, impersonation,
 * invitations and role-request approvals.
 *
 * All three collections arrive as `rows` (not `users` / `invites` / `requests`),
 * and filtering + pagination happen server-side so the table is not limited to
 * whatever fitted in the first page.
 */

import { api, qs, setToken } from '../core/api.js';
import { initSession, getCurrentUser, hasCapability, setSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable, resultCount } from '../core/table.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { showToast } from '../core/toast.js';
import {
  escapeHtml, statusChip, roleBadge, userCell, fmtRelative, fmtDateTime,
} from '../core/format.js';

const state = {
  tab: 'users',
  users: [], invites: [], requests: [],
  roles: [],
  branches: [],
  page: 1,
  pageSize: 25,
  total: 0,
  totalPages: 1,
  sort: { key: 'name', dir: 'asc' },
  filters: { search: '', role: '', status: '' },
  loading: false,
  error: null,
};

const can = {
  write: false, suspend: false, reset: false, impersonate: false, invite: false, approve: false,
};

export async function initUsersPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('users');

  can.write = hasCapability('users.write');
  can.suspend = hasCapability('users.suspend');
  can.reset = hasCapability('users.reset_password');
  can.impersonate = hasCapability('users.impersonate');
  can.invite = hasCapability('users.invite');
  can.approve = hasCapability('roles.approve');

  if (!can.invite) document.getElementById('invite-user-btn')?.classList.add('hidden');
  document.getElementById('invite-user-btn')?.addEventListener('click', openInviteModal);

  bindTabs();
  bindFilters();

  // Branch list feeds the invite and edit forms; a failure must not block the page.
  api.get('/api/branches', { toastError: false })
    .then((res) => { state.branches = (res.rows || []).filter((b) => b.status !== 'archived'); })
    .catch(() => { state.branches = []; });

  await Promise.all([loadUsers(), loadInvites(), loadRequests()]);
}

function bindTabs() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      state.tab = btn.dataset.tab;
      // Search/role filters only make sense against the members list.
      document.getElementById('user-filters').classList.toggle('hidden', state.tab !== 'users');
      render();
    });
  });
}

function bindFilters() {
  const search = document.getElementById('user-search');
  let debounce;
  search?.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.filters.search = search.value.trim();
      state.page = 1;
      loadUsers();
    }, 250);
  });

  document.getElementById('role-filter')?.addEventListener('change', (e) => {
    state.filters.role = e.target.value;
    state.page = 1;
    loadUsers();
  });
  document.getElementById('status-filter')?.addEventListener('change', (e) => {
    state.filters.status = e.target.value;
    state.page = 1;
    loadUsers();
  });
}

/* --------------------------------------------------------------- loading */

async function loadUsers() {
  state.loading = true;
  state.error = null;
  if (state.tab === 'users') render();

  try {
    const res = await api.get(`/api/users${qs({
      ...state.filters,
      page: state.page,
      pageSize: state.pageSize,
      sort: state.sort.key,
      dir: state.sort.dir,
    })}`, { toastError: false });

    state.users = res.rows || [];
    state.total = res.total ?? state.users.length;
    state.totalPages = res.totalPages ?? 1;
    state.page = res.page ?? state.page;

    // Build the role filter from the server's own facet list, once.
    const roleSelect = document.getElementById('role-filter');
    if (roleSelect && !roleSelect.options.length) {
      state.roles = res.facets?.roles || [];
      roleSelect.innerHTML = `<option value="">All roles</option>${
        state.roles.map((r) => `<option value="${escapeHtml(r.value)}">${escapeHtml(r.label)}</option>`).join('')}`;
    }
  } catch (err) {
    state.error = err;
  } finally {
    state.loading = false;
    if (state.tab === 'users') render();
  }
}

async function loadInvites() {
  try {
    const res = await api.get('/api/invites', { toastError: false });
    state.invites = res.rows || [];
  } catch {
    state.invites = [];
  }
  const pending = state.invites.filter((i) => i.status === 'pending').length;
  const badge = document.getElementById('pending-invites-badge');
  if (badge) { badge.textContent = pending; badge.hidden = pending === 0; }
  if (state.tab === 'invites') render();
}

async function loadRequests() {
  try {
    const res = await api.get('/api/role-requests', { toastError: false });
    state.requests = res.rows || [];
    const badge = document.getElementById('pending-requests-badge');
    const pending = res.pendingCount ?? state.requests.filter((r) => r.status === 'pending').length;
    if (badge) { badge.textContent = pending; badge.hidden = pending === 0; }
  } catch {
    state.requests = [];
  }
  if (state.tab === 'requests') render();
}

function render() {
  if (state.tab === 'users') renderUsers();
  else if (state.tab === 'invites') renderInvites();
  else renderRequests();
}

/* ============================================== members (fns 9-12, 15) */

function renderUsers() {
  const container = document.getElementById('tab-content');
  const me = getCurrentUser();
  const countEl = document.getElementById('user-count');
  if (countEl) countEl.textContent = state.loading ? '' : resultCount(state.users.length, state.total, 'member');

  renderTable({
    container,
    loading: state.loading,
    error: state.error,
    onRetry: loadUsers,
    data: state.users,
    emptyMessage: Object.values(state.filters).some(Boolean) ? 'No members match those filters' : 'No members yet',
    emptyHint: Object.values(state.filters).some(Boolean)
      ? 'Try clearing the search or filters.'
      : 'Invite your first team member to get started.',
    sort: {
      ...state.sort,
      onSortChange: (key, dir) => { state.sort = { key, dir }; loadUsers(); },
    },
    pagination: {
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      totalItems: state.total,
      onPageChange: (page) => { state.page = page; loadUsers(); },
    },
    columns: [
      {
        key: 'name', label: 'Member', sortable: true,
        render: (u) => `${userCell(u.name, u.email)}${
          u.mustResetPassword ? '<div class="fine-print warning-ink">Must change password</div>' : ''}`,
      },
      { key: 'role', label: 'Role', sortable: true, render: (u) => roleBadge(u.role, u.roleLabel) },
      { key: 'branchName', label: 'Branch', render: (u) => escapeHtml(u.branchName || 'All branches') },
      { key: 'status', label: 'Status', render: (u) => statusChip(u.status) },
      {
        key: 'lastLoginAt', label: 'Last seen', sortable: true,
        render: (u) => (u.lastLoginAt
          ? `<span title="${escapeHtml(fmtDateTime(u.lastLoginAt))}">${escapeHtml(fmtRelative(u.lastLoginAt))}</span>`
          : '<span class="muted">Never</span>'),
      },
      {
        key: 'actions', label: 'Actions', align: 'right',
        render: (u) => (u.id === me.id
          ? '<span class="fine-print">This is you</span>'
          : `<div class="btn-group">
              ${can.write ? `<button type="button" class="action-btn js-role" data-id="${escapeHtml(u.id)}">Role</button>` : ''}
              ${can.reset ? `<button type="button" class="action-btn js-reset" data-id="${escapeHtml(u.id)}">Reset password</button>` : ''}
              ${can.impersonate && u.role !== 'superadmin' && u.status === 'active'
                ? `<button type="button" class="action-btn js-impersonate" data-id="${escapeHtml(u.id)}">View as</button>` : ''}
              ${can.suspend ? (u.status === 'suspended'
                ? `<button type="button" class="action-btn js-reactivate" data-id="${escapeHtml(u.id)}">Reactivate</button>`
                : `<button type="button" class="action-btn danger js-suspend" data-id="${escapeHtml(u.id)}">Suspend</button>`) : ''}
            </div>`),
      },
    ],
  });

  const on = (sel, fn) => container.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b.dataset.id)));
  on('.js-role', openRoleModal);
  on('.js-suspend', suspendUser);
  on('.js-reactivate', reactivateUser);
  on('.js-reset', forcePasswordReset);
  on('.js-impersonate', impersonate);
}

const findUser = (id) => state.users.find((u) => u.id === id);

/** Function 10 — change a member's role (and optionally their branch). */
function openRoleModal(userId) {
  const target = findUser(userId);
  if (!target) return;

  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="inline-note info">
      Changing a role revokes ${escapeHtml(target.name)}'s active sessions — they will need to sign in again.
    </div>
    <div class="field">
      <label for="new-role">Role</label>
      <select class="select" id="new-role">
        ${state.roles.map((r) => `<option value="${escapeHtml(r.value)}"${r.value === target.role ? ' selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
      </select>
      <span class="hint">You cannot assign a role above your own.</span>
    </div>
    <div class="field">
      <label for="new-branch">Branch</label>
      <select class="select" id="new-branch">
        <option value="">All branches</option>
        ${state.branches.map((b) => `<option value="${escapeHtml(b.id)}"${b.id === target.branchId ? ' selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
      </select>
    </div>`;

  openModal({
    title: `Change role — ${target.name}`,
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Save role',
        variant: 'primary',
        onClick: async () => {
          const role = wrap.querySelector('#new-role').value;
          const branchId = wrap.querySelector('#new-branch').value || null;
          const res = await api.patch(`/api/users/${userId}/role`, { role, branchId }, { toastError: false });
          showToast(`${res.name} is now ${res.roleLabel}${res.sessionsRevoked ? ` · ${res.sessionsRevoked} session(s) revoked` : ''}`, 'success');
          await loadUsers();
        },
      },
    ],
  });
}

/** Function 11 — suspend / reactivate. */
async function suspendUser(userId) {
  const target = findUser(userId);
  if (!target) return;
  const confirmed = await confirmDestructive({
    title: `Suspend ${target.name}?`,
    message: 'They are signed out immediately and cannot sign in again until reactivated.',
    confirmLabel: 'Suspend',
    requireReason: true,
    reasonLabel: 'Reason for suspension',
  });
  if (!confirmed) return;
  try {
    const res = await api.post(`/api/users/${userId}/suspend`, { reason: confirmed.reason }, { toastError: false });
    showToast(`${res.name} suspended · ${res.sessionsRevoked} session(s) ended`, 'success');
    await loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function reactivateUser(userId) {
  try {
    const res = await api.post(`/api/users/${userId}/reactivate`, {}, { toastError: false });
    showToast(`${res.name} reactivated`, 'success');
    await loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/** Function 12 — force a password reset and hand over the temporary password. */
async function forcePasswordReset(userId) {
  const target = findUser(userId);
  const confirmed = await confirmDestructive({
    title: `Reset ${target?.name}'s password?`,
    message: 'Their current password stops working and all their sessions end. You will be shown a temporary password to pass on.',
    confirmLabel: 'Reset password',
  });
  if (!confirmed) return;

  let res;
  try {
    res = await api.post(`/api/users/${userId}/force-password-reset`, {}, { toastError: false });
  } catch (err) {
    return showToast(err.message, 'error');
  }

  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = `
    <div class="inline-note">
      No email provider is configured, so this password is shown here once and is not sent anywhere.
      Copy it now and share it through a secure channel.
    </div>
    <pre class="code" id="temp-pw"></pre>
    <p class="fine-print">
      ${escapeHtml(target?.name || 'The user')} will be prompted to choose a new password at next sign-in.
    </p>`;
  wrap.querySelector('#temp-pw').textContent = res.temporaryPassword;

  openModal({
    title: 'Temporary password issued',
    body: wrap,
    actions: [
      {
        label: 'Copy',
        variant: 'secondary',
        closeAfter: false,
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(res.temporaryPassword);
            showToast('Copied to clipboard', 'success');
          } catch {
            showToast('Copy failed — select the text manually', 'warn');
          }
          return false;
        },
      },
      { label: 'Done', variant: 'primary' },
    ],
  });
  await loadUsers();
}

/** Function 15 — impersonate. The returned token must replace the current one. */
async function impersonate(userId) {
  const target = findUser(userId);
  const confirmed = await confirmDestructive({
    title: `View the console as ${target?.name}?`,
    message: 'You will see exactly what they see. Everything you do is recorded against your own account, and a banner stays visible until you stop.',
    confirmLabel: 'Start',
  });
  if (!confirmed) return;

  try {
    const res = await api.post(`/api/users/${userId}/impersonate`, {}, { toastError: false });
    // Without storing the new token the next request would still be your own
    // session, and nothing would appear to happen.
    setToken(res.token);
    setSession(res, res.token);
    location.replace('/index.html');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* ==================================================== invitations (fn 14) */

function renderInvites() {
  const container = document.getElementById('tab-content');
  renderTable({
    container,
    data: state.invites,
    emptyMessage: 'No invitations yet',
    emptyHint: 'Invite a member and their pending invitation will appear here.',
    columns: [
      {
        key: 'name', label: 'Invitee',
        render: (i) => `<strong>${escapeHtml(i.name)}</strong><div class="fine-print">${escapeHtml(i.email)}</div>`,
      },
      { key: 'role', label: 'Role', render: (i) => roleBadge(i.role, i.roleLabel) },
      { key: 'branchName', label: 'Branch', render: (i) => escapeHtml(i.branchName || 'All branches') },
      { key: 'status', label: 'Status', render: (i) => statusChip(i.status) },
      {
        key: 'expiresAt', label: 'Expires',
        render: (i) => (i.status === 'pending' ? escapeHtml(fmtRelative(i.expiresAt)) : '—'),
      },
      {
        key: 'actions', label: 'Actions', align: 'right',
        render: (i) => (can.invite && i.status !== 'accepted'
          ? `<div class="btn-group">
              ${i.acceptUrl ? `<button type="button" class="action-btn js-copy-link" data-url="${escapeHtml(i.acceptUrl)}">Copy link</button>` : ''}
              <button type="button" class="action-btn js-resend" data-id="${escapeHtml(i.id)}">Resend</button>
              ${i.status !== 'revoked' ? `<button type="button" class="action-btn danger js-revoke" data-id="${escapeHtml(i.id)}">Revoke</button>` : ''}
            </div>`
          : '—'),
      },
    ],
  });

  container.querySelectorAll('.js-copy-link').forEach((b) => b.addEventListener('click', async () => {
    const url = new URL(b.dataset.url, location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Invitation link copied', 'success');
    } catch {
      showToast(url, 'info', 10000);
    }
  }));

  container.querySelectorAll('.js-resend').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api.post(`/api/invites/${b.dataset.id}/resend`, {}, { toastError: false });
      showToast('Invitation reissued — the previous link no longer works', 'success');
      await loadInvites();
    } catch (err) { showToast(err.message, 'error'); }
  }));

  container.querySelectorAll('.js-revoke').forEach((b) => b.addEventListener('click', async () => {
    const confirmed = await confirmDestructive({
      title: 'Revoke this invitation?',
      message: 'The link stops working immediately. You can always invite them again later.',
      confirmLabel: 'Revoke',
    });
    if (!confirmed) return;
    try {
      await api.post(`/api/invites/${b.dataset.id}/revoke`, {}, { toastError: false });
      showToast('Invitation revoked', 'success');
      await loadInvites();
    } catch (err) { showToast(err.message, 'error'); }
  }));
}

/** The API requires name, email and role — omitting name is a 400. */
function openInviteModal() {
  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="field">
      <label for="inv-name">Full name</label>
      <input class="input" type="text" id="inv-name" placeholder="e.g. Rachel Adams">
    </div>
    <div class="field">
      <label for="inv-email">Work email</label>
      <input class="input" type="email" id="inv-email" placeholder="rachel@organization.com">
    </div>
    <div class="field">
      <label for="inv-role">Role</label>
      <select class="select" id="inv-role">
        ${state.roles.filter((r) => r.value !== 'superadmin')
          .map((r) => `<option value="${escapeHtml(r.value)}"${r.value === 'service_staff' ? ' selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="inv-branch">Branch</label>
      <select class="select" id="inv-branch">
        <option value="">All branches</option>
        ${state.branches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
      </select>
    </div>
    <div class="inline-note">
      No email provider is configured, so nothing is sent. You will get a link to pass on yourself.
    </div>`;

  openModal({
    title: 'Invite a member',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Create invitation',
        variant: 'primary',
        onClick: async () => {
          const name = wrap.querySelector('#inv-name').value.trim();
          const email = wrap.querySelector('#inv-email').value.trim();
          if (!name) throw new Error('Full name is required.');
          if (!email) throw new Error('Work email is required.');

          const invite = await api.post('/api/invites', {
            name,
            email,
            role: wrap.querySelector('#inv-role').value,
            branchId: wrap.querySelector('#inv-branch').value || null,
          }, { toastError: false });

          await loadInvites();
          showInviteLink(invite);
        },
      },
    ],
  });
}

function showInviteLink(invite) {
  const url = new URL(invite.acceptUrl, location.origin).href;
  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = `
    <p class="lede">Send this link to ${escapeHtml(invite.name)}. It expires in 7 days.</p>
    <pre class="code" id="invite-url"></pre>`;
  wrap.querySelector('#invite-url').textContent = url;

  openModal({
    title: 'Invitation created',
    body: wrap,
    actions: [
      {
        label: 'Copy link',
        variant: 'secondary',
        closeAfter: false,
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(url);
            showToast('Link copied', 'success');
          } catch {
            showToast('Copy failed — select the text manually', 'warn');
          }
          return false;
        },
      },
      { label: 'Done', variant: 'primary' },
    ],
  });
}

/* ================================================= role requests (fn 13) */

function renderRequests() {
  const container = document.getElementById('tab-content');
  renderTable({
    container,
    data: state.requests,
    emptyMessage: 'No role requests',
    emptyHint: 'When a member asks for a different role it will appear here for approval.',
    columns: [
      {
        key: 'userName', label: 'Member',
        render: (r) => userCell(r.userName, r.userEmail),
      },
      {
        key: 'requestedRole', label: 'Requested change',
        render: (r) => `${roleBadge(r.currentRole, r.currentRoleLabel)}
          <span class="muted">→</span> ${roleBadge(r.requestedRole, r.requestedRoleLabel)}`,
      },
      { key: 'reason', label: 'Reason', render: (r) => escapeHtml(r.reason || '—') },
      { key: 'status', label: 'Status', render: (r) => statusChip(r.status) },
      { key: 'createdAt', label: 'Raised', render: (r) => escapeHtml(fmtRelative(r.createdAt)) },
      {
        key: 'actions', label: 'Actions', align: 'right',
        render: (r) => (can.approve && r.status === 'pending'
          ? `<div class="btn-group">
              <button type="button" class="action-btn js-approve" data-id="${escapeHtml(r.id)}">Approve</button>
              <button type="button" class="action-btn danger js-reject" data-id="${escapeHtml(r.id)}">Reject</button>
            </div>`
          : `<span class="fine-print">${r.decisionNote ? escapeHtml(r.decisionNote) : '—'}</span>`),
      },
    ],
  });

  container.querySelectorAll('.js-approve').forEach((b) => b.addEventListener('click', async () => {
    const req = state.requests.find((r) => r.id === b.dataset.id);
    const confirmed = await confirmDestructive({
      title: `Approve ${req?.userName}'s request?`,
      message: `They become ${req?.requestedRoleLabel} immediately and their current sessions are revoked.`,
      confirmLabel: 'Approve',
    });
    if (!confirmed) return;
    try {
      const res = await api.post(`/api/role-requests/${b.dataset.id}/approve`, {}, { toastError: false });
      showToast(`${res.user.name} is now ${res.user.roleLabel}`, 'success');
      await Promise.all([loadRequests(), loadUsers()]);
    } catch (err) { showToast(err.message, 'error'); }
  }));

  container.querySelectorAll('.js-reject').forEach((b) => b.addEventListener('click', async () => {
    const confirmed = await confirmDestructive({
      title: 'Reject this role request?',
      message: 'The member keeps their current role. Your note is saved with the decision.',
      confirmLabel: 'Reject',
      requireReason: true,
      reasonLabel: 'Note',
      reasonHint: 'Shown in the request history and the audit trail.',
    });
    if (!confirmed) return;
    try {
      await api.post(`/api/role-requests/${b.dataset.id}/reject`, { note: confirmed.reason }, { toastError: false });
      showToast('Request rejected', 'success');
      await loadRequests();
    } catch (err) { showToast(err.message, 'error'); }
  }));
}

document.addEventListener('DOMContentLoaded', initUsersPage);
