/**
 * Organizations Page Controller (fns 17-18 ★ Superadmin only)
 */

import { api } from '../core/api.js';
import { initSession, getCurrentUser } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { statusChip, fmtNumber, fmtDateTime, escapeHtml } from '../core/format.js';

let orgs = [];

export async function initOrgsPage() {
  const user = await initSession();
  if (!user || user.role !== 'superadmin') {
    location.replace('/index.html');
    return;
  }
  renderAppShell('organizations');

  loadOrgs();
}

async function loadOrgs() {
  const container = document.getElementById('orgs-table-container');
  if (!container) return;

  try {
    const res = await api.get('/api/organizations');
    // The endpoint returns the page under `rows`; there is no `organizations`.
    orgs = res.rows || [];

    const summaryHost = document.getElementById('orgs-summary-strip');
    if (summaryHost && res.summary) {
      summaryHost.innerHTML = `
        <div class="panel"><strong>Total Orgs:</strong> ${res.summary.total}</div>
        <div class="panel"><strong>Active:</strong> ${res.summary.active}</div>
        <div class="panel"><strong>Suspended:</strong> ${res.summary.suspended}</div>
      `;
    }

    const currentUser = getCurrentUser();

    renderTable({
      container,
      columns: [
        { label: 'Organization', render: (o) => `<strong>${escapeHtml(o.name)}</strong><br><small class="muted">ID: ${escapeHtml(o.id)}</small>` },
        { label: 'Plan', key: 'plan' },
        { label: 'Status', render: (o) => statusChip(o.status, o.status) },
        { label: 'Branches', render: (o) => fmtNumber(o.branchCount ?? o.branches?.length) },
        { label: 'Users', render: (o) => fmtNumber(o.userCount ?? o.users?.length) },
        { label: 'Created', render: (o) => fmtDateTime(o.createdAt) },
        {
          label: 'Actions',
          align: 'right',
          render: (o) => {
            if (o.id === currentUser.orgId) {
              return `<span class="muted caption">(Your Org)</span>`;
            }
            return `
              <div style="display: flex; gap: 6px; justify-content: flex-end;">
                ${o.status === 'active'
                  ? `<button class="btn danger sm suspend-org-btn" data-id="${o.id}">Suspend</button>`
                  : `<button class="btn success sm activate-org-btn" data-id="${o.id}">Activate</button>`
                }
              </div>
            `;
          },
        },
      ],
      data: orgs,
      emptyMessage: 'No organizations found.',
    });

    container.querySelectorAll('.suspend-org-btn').forEach((b) => {
      b.addEventListener('click', () => setOrgStatus(b.dataset.id, 'suspended'));
    });
    container.querySelectorAll('.activate-org-btn').forEach((b) => {
      b.addEventListener('click', () => setOrgStatus(b.dataset.id, 'active'));
    });

  } catch (err) {
    showToast('Failed to load organizations: ' + err.message, 'error');
  }
}

async function setOrgStatus(orgId, status) {
  try {
    await api.patch(`/api/organizations/${orgId}/status`, { status });
    showToast(`Organization status set to ${status}`, 'success');
    loadOrgs();
  } catch (err) {
    showToast('Failed to update org status: ' + err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', initOrgsPage);
