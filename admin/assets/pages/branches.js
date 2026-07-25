/**
 * Branches, Hours & Services Page Controller (fns 19-21, 25)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { showToast } from '../core/toast.js';
import { statusChip, fmtMinutes, escapeHtml } from '../core/format.js';

let state = {
  branches: [],
  services: [],
  activeTab: 'branches',
};

export async function initBranchesPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('branches');

  bindEvents();
  loadData();
}

function bindEvents() {
  document.getElementById('add-branch-btn')?.addEventListener('click', openAddBranchModal);
  document.getElementById('add-service-btn')?.addEventListener('click', openAddServiceModal);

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
    const [branchesRes, servicesRes] = await Promise.all([
      api.get('/api/branches'),
      api.get('/api/services'),
    ]);
    state.branches = branchesRes.rows || branchesRes.branches || [];
    state.services = servicesRes.rows || servicesRes.services || [];

    renderCurrentTab();
  } catch (err) {
    showToast('Failed to load branch data: ' + err.message, 'error');
  }
}

function renderCurrentTab() {
  const container = document.getElementById('tab-content');
  if (!container) return;

  if (state.activeTab === 'branches') {
    renderBranchesTable(container);
  } else if (state.activeTab === 'services') {
    renderServicesTable(container);
  }
}

function renderBranchesTable(container) {
  renderTable({
    container,
    columns: [
      { label: 'Branch Name', render: (b) => `<strong>${escapeHtml(b.name)}</strong><br><small class="muted">${escapeHtml(b.city || b.address || '')}</small>` },
      { label: 'Timezone', key: 'timezone' },
      { label: 'Status', render: (b) => statusChip(b.status || 'active', b.status || 'active') },
      { label: 'SLA (Wait)', render: (b) => fmtMinutes(b.slaMinutes ?? b.queueRules?.targetWaitMin ?? 15) },
      {
        label: 'Actions',
        align: 'right',
        render: (b) => `
          <div style="display: flex; gap: 6px; justify-content: flex-end;">
            <button class="btn secondary sm rules-btn" data-id="${b.id}">Queue Rules</button>
            <button class="btn secondary sm hours-btn" data-id="${b.id}">Hours</button>
            <button class="btn danger sm archive-branch-btn" data-id="${b.id}">Archive</button>
          </div>
        `,
      },
    ],
    data: state.branches,
    emptyMessage: 'No branches configured.',
  });

  container.querySelectorAll('.rules-btn').forEach((b) => {
    b.addEventListener('click', () => openQueueRulesModal(b.dataset.id));
  });

  container.querySelectorAll('.hours-btn').forEach((b) => {
    b.addEventListener('click', () => openBusinessHoursModal(b.dataset.id));
  });

  container.querySelectorAll('.archive-branch-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      const ok = await confirmDestructive('Archive this branch? Existing queue records will be preserved.');
      if (!ok) return;
      try {
        await api.del(`/api/branches/${b.dataset.id}`);
        showToast('Branch archived', 'success');
        loadData();
      } catch (err) {
        showToast('Archive failed: ' + err.message, 'error');
      }
    });
  });
}

function renderServicesTable(container) {
  renderTable({
    container,
    columns: [
      { label: 'Service Name', key: 'name' },
      { label: 'Category', key: 'category' },
      { label: 'Duration', render: (s) => fmtMinutes(s.durationMin) },
      { label: 'Status', render: (s) => statusChip(s.status || 'active', s.status || 'active') },
      {
        label: 'Actions',
        align: 'right',
        render: (s) => `
          <div style="display: flex; gap: 6px; justify-content: flex-end;">
            <button class="btn danger sm archive-service-btn" data-id="${s.id}">Archive</button>
          </div>
        `,
      },
    ],
    data: state.services,
    emptyMessage: 'No services registered.',
  });

  container.querySelectorAll('.archive-service-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      const ok = await confirmDestructive('Archive this service?');
      if (!ok) return;
      try {
        await api.del(`/api/services/${b.dataset.id}`);
        showToast('Service archived', 'success');
        loadData();
      } catch (err) {
        showToast('Archive failed: ' + err.message, 'error');
      }
    });
  });
}

function openAddBranchModal() {
  const body = `
    <div class="form-group">
      <label>Branch Name</label>
      <input type="text" id="branch-name" required placeholder="e.g. Central Clinic">
    </div>
    <div class="form-group">
      <label>City / Location</label>
      <input type="text" id="branch-city" placeholder="e.g. London">
    </div>
    <div class="form-group">
      <label>Timezone</label>
      <input type="text" id="branch-tz" value="UTC" placeholder="e.g. Europe/London">
    </div>
  `;

  openModal({
    title: 'Create New Branch',
    body,
    actions: [
      {
        label: 'Create Branch',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const name = document.getElementById('branch-name').value.trim();
          const city = document.getElementById('branch-city').value.trim();
          const timezone = document.getElementById('branch-tz').value.trim();

          if (!name) return showError('Branch name is required.');

          setBusy(true);
          try {
            await api.post('/api/branches', { name, city, timezone });
            showToast('Branch created', 'success');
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

function openAddServiceModal() {
  const body = `
    <div class="form-group">
      <label>Service Name</label>
      <input type="text" id="service-name" required placeholder="e.g. General Consultation">
    </div>
    <div class="form-group">
      <label>Category</label>
      <input type="text" id="service-cat" placeholder="e.g. Medical">
    </div>
    <div class="form-group">
      <label>Duration (Minutes)</label>
      <input type="number" id="service-dur" value="15" min="5" step="5">
    </div>
  `;

  openModal({
    title: 'Create New Service',
    body,
    actions: [
      {
        label: 'Create Service',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const name = document.getElementById('service-name').value.trim();
          const category = document.getElementById('service-cat').value.trim();
          const durationMin = parseInt(document.getElementById('service-dur').value, 10);

          if (!name) return showError('Service name is required.');

          setBusy(true);
          try {
            await api.post('/api/services', { name, category, durationMin });
            showToast('Service created', 'success');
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

function openQueueRulesModal(branchId) {
  const branch = state.branches.find((b) => b.id === branchId);
  const rules = branch?.queueRules || {};

  const body = `
    <div class="form-group">
      <label>Target Wait SLA (Minutes)</label>
      <input type="number" id="target-wait" value="${rules.targetWaitMin || 15}" min="1">
    </div>
    <div class="form-group">
      <label>Queue Alert Threshold (Minutes)</label>
      <input type="number" id="alert-threshold" value="${rules.alertWaitThresholdMin || 25}" min="1">
    </div>
  `;

  openModal({
    title: `Queue SLA Rules — ${escapeHtml(branch?.name || '')}`,
    body,
    actions: [
      {
        label: 'Save Rules',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const targetWaitMin = parseInt(document.getElementById('target-wait').value, 10);
          const alertWaitThresholdMin = parseInt(document.getElementById('alert-threshold').value, 10);

          if (alertWaitThresholdMin < targetWaitMin) {
            return showError('Alert threshold cannot be less than the target SLA wait time.');
          }

          setBusy(true);
          try {
            await api.put(`/api/branches/${branchId}/queue-rules`, { targetWaitMin, alertWaitThresholdMin });
            showToast('Queue rules saved', 'success');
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

function openBusinessHoursModal(branchId) {
  const branch = state.branches.find((b) => b.id === branchId);
  const hours = branch?.businessHours || { open: '08:00', close: '17:00' };

  const body = `
    <div class="form-group">
      <label>Opening Time</label>
      <input type="time" id="hours-open" value="${hours.open || '08:00'}">
    </div>
    <div class="form-group">
      <label>Closing Time</label>
      <input type="time" id="hours-close" value="${hours.close || '17:00'}">
    </div>
  `;

  openModal({
    title: `Business Hours — ${escapeHtml(branch?.name || '')}`,
    body,
    actions: [
      {
        label: 'Save Hours',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const openTime = document.getElementById('hours-open').value;
          const closeTime = document.getElementById('hours-close').value;

          if (closeTime <= openTime) {
            return showError('Closing time must be after opening time.');
          }

          setBusy(true);
          try {
            await api.put(`/api/branches/${branchId}/hours`, { open: openTime, close: closeTime });
            showToast('Business hours saved', 'success');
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

document.addEventListener('DOMContentLoaded', initBranchesPage);
