/**
 * Notifications Controller (fns 30-32)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal } from '../core/modal.js';
import { statusChip, fmtDateTime, escapeHtml } from '../core/format.js';

let state = {
  templates: [],
  deliveries: [],
  activeTab: 'templates',
};

export async function initNotificationsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('notifications');

  bindEvents();
  loadData();
}

function bindEvents() {
  document.getElementById('broadcast-btn')?.addEventListener('click', openBroadcastModal);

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
    const [templatesRes, deliveriesRes] = await Promise.all([
      api.get('/api/notifications/templates'),
      api.get('/api/notifications/deliveries'),
    ]);

    state.templates = templatesRes.templates || [];
    state.deliveries = deliveriesRes.deliveries || [];

    renderCurrentTab();
  } catch (err) {
    showToast('Failed to load notifications data: ' + err.message, 'error');
  }
}

function renderCurrentTab() {
  const container = document.getElementById('tab-content');
  if (!container) return;

  if (state.activeTab === 'templates') {
    renderTemplatesTable(container);
  } else if (state.activeTab === 'deliveries') {
    renderDeliveriesTable(container);
  }
}

function renderTemplatesTable(container) {
  renderTable({
    container,
    columns: [
      { label: 'Template Key', key: 'key' },
      { label: 'Channel', render: (t) => statusChip(t.channel, t.channel) },
      { label: 'Subject / Body', render: (t) => `<strong>${escapeHtml(t.subject || '')}</strong><br><small class="muted">${escapeHtml(t.body || '')}</small>` },
      { label: 'Placeholders', render: (t) => (t.placeholders || []).map((p) => `<code style="font-size: 0.75rem;">{${p}}</code>`).join(' ') },
      {
        label: 'Actions',
        align: 'right',
        render: (t) => `
          <div style="display: flex; gap: 6px; justify-content: flex-end;">
            <button class="btn secondary sm preview-tpl-btn" data-key="${t.key}">Preview</button>
          </div>
        `,
      },
    ],
    data: state.templates,
    emptyMessage: 'No notification templates configured.',
  });

  container.querySelectorAll('.preview-tpl-btn').forEach((b) => {
    b.addEventListener('click', () => openPreviewModal(b.dataset.key));
  });
}

function renderDeliveriesTable(container) {
  renderTable({
    container,
    columns: [
      { label: 'Recipient', key: 'recipient' },
      { label: 'Channel', render: (d) => statusChip(d.channel, d.channel) },
      { label: 'Status', render: (d) => statusChip(d.status, d.status) },
      { label: 'Note / Info', key: 'note' },
      { label: 'Timestamp', render: (d) => fmtDateTime(d.createdAt) },
      {
        label: 'Actions',
        align: 'right',
        render: (d) => d.status === 'failed' ? `
          <button class="btn secondary sm retry-delivery-btn" data-id="${d.id}">Retry</button>
        ` : '—',
      },
    ],
    data: state.deliveries,
    emptyMessage: 'No delivery logs recorded.',
  });

  container.querySelectorAll('.retry-delivery-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await api.post(`/api/notifications/deliveries/${b.dataset.id}/retry`);
        showToast('Delivery retry queued', 'success');
        loadData();
      } catch (err) {
        showToast('Retry failed: ' + err.message, 'error');
      }
    });
  });
}

function openPreviewModal(key) {
  const tpl = state.templates.find((t) => t.key === key);
  if (!tpl) return;

  const sampleVars = {};
  (tpl.placeholders || []).forEach((p) => { sampleVars[p] = `[${p.toUpperCase()}]`; });

  openModal({
    title: `Template Preview — ${key}`,
    body: `
      <div style="background: var(--card); padding: 16px; border-radius: var(--r-sm);">
        ${tpl.subject ? `<div style="font-weight: 700; margin-bottom: 8px;">Subject: ${escapeHtml(tpl.subject)}</div>` : ''}
        <div>${escapeHtml(tpl.body)}</div>
      </div>
    `,
    actions: [{ label: 'Close', variant: 'secondary', onClick: ({ close }) => close() }],
  });
}

function openBroadcastModal() {
  const body = `
    <div class="form-group">
      <label>Target Audience</label>
      <select id="broadcast-audience" class="control">
        <option value="all_customers">All Registered Customers</option>
        <option value="today_appointments">Today's Appointment Guests</option>
        <option value="active_queue">Active Queue Waiting Guests</option>
      </select>
    </div>
    <div class="form-group">
      <label>Channel</label>
      <select id="broadcast-channel" class="control">
        <option value="email">Email</option>
        <option value="sms">SMS</option>
      </select>
    </div>
    <div class="form-group">
      <label>Subject</label>
      <input type="text" id="broadcast-subject" placeholder="Important announcement">
    </div>
    <div class="form-group">
      <label>Message Body</label>
      <textarea id="broadcast-body" rows="4" style="width:100%; border-radius: var(--r-input); padding: 8px;" placeholder="Message contents..."></textarea>
    </div>
    <div id="broadcast-preview-result" style="margin-top: 10px;" hidden></div>
  `;

  openModal({
    title: 'Send Notification Broadcast',
    body,
    actions: [
      {
        label: 'Estimate Reach (Dry Run)',
        variant: 'secondary',
        onClick: async ({ showError }) => {
          const audience = document.getElementById('broadcast-audience').value;
          const channel = document.getElementById('broadcast-channel').value;
          const subject = document.getElementById('broadcast-subject').value.trim();
          const bodyText = document.getElementById('broadcast-body').value.trim();

          try {
            const res = await api.post('/api/notifications/broadcast', { audience, channel, subject, body: bodyText, dryRun: true });
            const host = document.getElementById('broadcast-preview-result');
            host.hidden = false;
            host.innerHTML = `<div class="panel">Estimated Recipients: <strong>${res.estimatedAudienceSize || 0}</strong> users</div>`;
          } catch (err) {
            showError(err.message);
          }
        },
      },
      {
        label: 'Send Broadcast',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const audience = document.getElementById('broadcast-audience').value;
          const channel = document.getElementById('broadcast-channel').value;
          const subject = document.getElementById('broadcast-subject').value.trim();
          const bodyText = document.getElementById('broadcast-body').value.trim();

          if (channel === 'email' && !subject) return showError('Subject is required for email broadcasts.');
          if (!bodyText) return showError('Message body is required.');

          setBusy(true);
          try {
            const res = await api.post('/api/notifications/broadcast', { audience, channel, subject, body: bodyText, dryRun: false });
            showToast(`Broadcast queued (${res.note || 'Queued'})`, 'info');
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

document.addEventListener('DOMContentLoaded', initNotificationsPage);
