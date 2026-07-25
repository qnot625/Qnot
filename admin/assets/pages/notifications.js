/**
 * Functions 30-32 — notification templates, broadcasts and the delivery log.
 *
 * Shape notes that previously tripped this page up:
 *  - templates and deliveries both arrive under `rows`
 *  - a broadcast's text field is `message`, not `body`
 *  - valid audience keys come from GET /api/notifications/audiences; they are
 *    all_customers, upcoming_appointments, waiting_now, branch_staff, all_staff
 *    and event_guests
 *  - a dry run answers with matched / reachable / unreachable / sample
 *
 * No mail or SMS provider is configured, so the API records deliveries as
 * "queued" and never claims to have sent anything. The page repeats that
 * honestly rather than showing a success message that isn't true.
 */

import { api, qs } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable, resultCount } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { statusChip, fmtDateTime, fmtRelative, escapeHtml, humanise, fmtNumber } from '../core/format.js';

const state = {
  tab: 'templates',
  templates: [],
  broadcasts: [],
  deliveries: [],
  channels: [],
  knownPlaceholders: [],
  deliveryFilters: { search: '', channel: '', status: '' },
  deliveryPage: 1,
  deliveryTotal: 0,
  deliveryTotalPages: 1,
  deliverySummary: null,
  transportConfigured: false,
  loading: false,
  error: null,
};

const can = { templates: false, broadcast: false, log: false };

export async function initNotificationsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('notifications');

  can.templates = hasCapability('notifications.templates');
  can.broadcast = hasCapability('notifications.broadcast');
  can.log = hasCapability('notifications.log');

  if (!can.templates) document.getElementById('new-template-btn')?.classList.add('hidden');
  if (!can.broadcast) document.getElementById('broadcast-btn')?.classList.add('hidden');

  document.getElementById('new-template-btn')?.addEventListener('click', () => openTemplateModal(null));
  document.getElementById('broadcast-btn')?.addEventListener('click', openBroadcastModal);

  bindTabs();
  bindDeliveryFilters();

  await loadTemplates();
  if (can.log) await Promise.all([loadBroadcasts(), loadDeliveries()]);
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
      document.getElementById('delivery-filters').classList.toggle('hidden', state.tab !== 'deliveries');
      render();
    });
  });
}

function bindDeliveryFilters() {
  const search = document.getElementById('delivery-search');
  let debounce;
  search?.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.deliveryFilters.search = search.value.trim();
      state.deliveryPage = 1;
      loadDeliveries();
    }, 250);
  });
  document.getElementById('delivery-channel')?.addEventListener('change', (e) => {
    state.deliveryFilters.channel = e.target.value;
    state.deliveryPage = 1;
    loadDeliveries();
  });
  document.getElementById('delivery-status')?.addEventListener('change', (e) => {
    state.deliveryFilters.status = e.target.value;
    state.deliveryPage = 1;
    loadDeliveries();
  });
}

function showTransportNote() {
  const note = document.getElementById('transport-note');
  if (!note || state.transportConfigured) return;
  note.hidden = false;
  note.className = 'inline-note';
  note.textContent = 'No email or SMS provider is configured. Broadcasts are recorded and queued, but nothing is actually transmitted.';
}

/* --------------------------------------------------------------- loading */

async function loadTemplates() {
  state.loading = true;
  state.error = null;
  if (state.tab === 'templates') render();
  try {
    const res = await api.get('/api/notifications/templates', { toastError: false });
    state.templates = res.rows || [];
    state.channels = res.channels || [];
    state.knownPlaceholders = res.knownPlaceholders || [];
  } catch (err) {
    state.error = err;
  } finally {
    state.loading = false;
    if (state.tab === 'templates') render();
  }
}

async function loadBroadcasts() {
  try {
    const res = await api.get('/api/notifications/broadcasts', { toastError: false });
    state.broadcasts = res.rows || [];
  } catch {
    state.broadcasts = [];
  }
  if (state.tab === 'broadcasts') render();
}

async function loadDeliveries() {
  try {
    const res = await api.get(`/api/notifications/deliveries${qs({
      ...state.deliveryFilters, page: state.deliveryPage, pageSize: 25,
    })}`, { toastError: false });

    state.deliveries = res.rows || [];
    state.deliveryTotal = res.total ?? 0;
    state.deliveryTotalPages = res.totalPages ?? 1;
    state.deliveryPage = res.page ?? 1;
    state.deliverySummary = res.summary || null;
    state.transportConfigured = Boolean(res.transportConfigured);
    showTransportNote();

    // Populate the filter selects from the server's facets, once.
    const channelSel = document.getElementById('delivery-channel');
    if (channelSel && !channelSel.options.length) {
      channelSel.innerHTML = `<option value="">All channels</option>${
        (res.facets?.channels || []).map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(humanise(c))}</option>`).join('')}`;
    }
    const statusSel = document.getElementById('delivery-status');
    if (statusSel && !statusSel.options.length) {
      statusSel.innerHTML = `<option value="">All statuses</option>${
        (res.facets?.statuses || []).map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(humanise(s))}</option>`).join('')}`;
    }

    const summaryEl = document.getElementById('delivery-summary');
    if (summaryEl && res.summary) {
      summaryEl.textContent = `${fmtNumber(res.summary.total)} total · ${fmtNumber(res.summary.delivered)} delivered · ${fmtNumber(res.summary.failed + res.summary.bounced)} failed (${res.failureRatePct}%)`;
    }
  } catch {
    state.deliveries = [];
  }
  if (state.tab === 'deliveries') render();
}

function render() {
  if (state.tab === 'templates') renderTemplates();
  else if (state.tab === 'broadcasts') renderBroadcasts();
  else renderDeliveries();
}

/* ============================================== templates (function 30) */

function renderTemplates() {
  const container = document.getElementById('tab-content');
  renderTable({
    container,
    loading: state.loading,
    error: state.error,
    onRetry: loadTemplates,
    data: state.templates,
    emptyMessage: 'No templates yet',
    emptyHint: 'Create a template to control the wording of automated messages.',
    columns: [
      {
        key: 'name', label: 'Template',
        render: (t) => `<strong>${escapeHtml(t.name)}</strong>
          <div class="fine-print"><span class="code">${escapeHtml(t.key)}</span></div>`,
      },
      { key: 'channel', label: 'Channel', render: (t) => statusChip(t.channel, humanise(t.channel)) },
      {
        key: 'body', label: 'Content',
        render: (t) => `${t.subject ? `<strong>${escapeHtml(t.subject)}</strong><br>` : ''}
          <small class="muted">${escapeHtml(String(t.body).slice(0, 90))}${String(t.body).length > 90 ? '…' : ''}</small>`,
      },
      {
        key: 'placeholders', label: 'Placeholders',
        render: (t) => ((t.placeholders || []).length
          ? t.placeholders.map((p) => `<span class="code">${escapeHtml(p)}</span>`).join(' ')
          : '<span class="muted">None</span>'),
      },
      {
        key: 'enabled', label: 'Enabled',
        render: (t) => (t.enabled ? statusChip('active', 'On') : statusChip('suspended', 'Off')),
      },
      {
        key: 'actions', label: 'Actions', align: 'right',
        render: (t) => `<div class="btn-group">
          <button type="button" class="action-btn js-preview" data-id="${escapeHtml(t.id)}">Preview</button>
          ${can.templates ? `
            <button type="button" class="action-btn js-edit" data-id="${escapeHtml(t.id)}">Edit</button>
            <button type="button" class="action-btn danger js-delete" data-id="${escapeHtml(t.id)}">Delete</button>` : ''}
        </div>`,
      },
    ],
  });

  const find = (id) => state.templates.find((t) => t.id === id);
  container.querySelectorAll('.js-preview').forEach((b) =>
    b.addEventListener('click', () => openPreviewModal(find(b.dataset.id))));
  container.querySelectorAll('.js-edit').forEach((b) =>
    b.addEventListener('click', () => openTemplateModal(find(b.dataset.id))));
  container.querySelectorAll('.js-delete').forEach((b) =>
    b.addEventListener('click', () => deleteTemplate(find(b.dataset.id))));
}

/** Renders server-side against sample values, so what you see is what sends. */
async function openPreviewModal(template) {
  if (!template) return;
  let preview;
  try {
    preview = await api.post(`/api/notifications/templates/${template.id}/preview`, {}, { toastError: false });
  } catch (err) {
    return showToast(err.message, 'error');
  }

  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = `
    <div class="row">
      ${statusChip(preview.channel, humanise(preview.channel))}
      ${preview.unresolved?.length
        ? `<span class="status-chip warn">${preview.unresolved.length} unresolved placeholder(s)</span>` : ''}
    </div>
    ${preview.subject ? '<div class="field"><label>Subject</label><pre class="code" id="pv-subject"></pre></div>' : ''}
    <div class="field"><label>Body</label><pre class="code" id="pv-body"></pre></div>
    <p class="fine-print">Rendered with sample data. Placeholders resolve from the real appointment or ticket when sent.</p>`;
  if (preview.subject) wrap.querySelector('#pv-subject').textContent = preview.subject;
  wrap.querySelector('#pv-body').textContent = preview.body;

  openModal({
    title: `Preview — ${template.name}`,
    body: wrap,
    actions: [{ label: 'Close', variant: 'secondary' }],
  });
}

function openTemplateModal(existing) {
  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="field">
      <label for="tpl-name">Name</label>
      <input class="input" type="text" id="tpl-name" value="${escapeHtml(existing?.name || '')}"
             placeholder="e.g. Appointment reminder">
    </div>
    ${existing ? '' : `
    <div class="field">
      <label for="tpl-key">Key</label>
      <input class="input" type="text" id="tpl-key" placeholder="appointment_reminder">
      <span class="hint">Lowercase identifier used by the system to pick this template. Cannot be changed later.</span>
    </div>`}
    <div class="field">
      <label for="tpl-channel">Channel</label>
      <select class="select" id="tpl-channel">
        ${state.channels.map((c) => `<option value="${escapeHtml(c)}"${existing?.channel === c ? ' selected' : ''}>${escapeHtml(humanise(c))}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="tpl-subject">Subject</label>
      <input class="input" type="text" id="tpl-subject" value="${escapeHtml(existing?.subject || '')}"
             placeholder="Leave blank for SMS and WhatsApp">
    </div>
    <div class="field">
      <label for="tpl-body">Body</label>
      <textarea class="textarea" id="tpl-body" rows="6">${escapeHtml(existing?.body || '')}</textarea>
      <span class="hint">
        Available placeholders: ${state.knownPlaceholders.map((p) => `<span class="code">{{${escapeHtml(p)}}}</span>`).join(' ')}
      </span>
    </div>
    <label class="switch">
      <input type="checkbox" id="tpl-enabled" ${existing?.enabled !== false ? 'checked' : ''}>
      <span class="track"></span>
      <span>Enabled</span>
    </label>`;

  openModal({
    title: existing ? `Edit ${existing.name}` : 'New template',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: existing ? 'Save changes' : 'Create template',
        variant: 'primary',
        onClick: async () => {
          const name = wrap.querySelector('#tpl-name').value.trim();
          const body = wrap.querySelector('#tpl-body').value.trim();
          if (!name) throw new Error('Name is required.');
          if (!body) throw new Error('Body is required.');

          const payload = {
            name,
            channel: wrap.querySelector('#tpl-channel').value,
            subject: wrap.querySelector('#tpl-subject').value.trim() || null,
            body,
            enabled: wrap.querySelector('#tpl-enabled').checked,
          };

          if (existing) {
            await api.patch(`/api/notifications/templates/${existing.id}`, payload, { toastError: false });
            showToast(`Updated ${name}`, 'success');
          } else {
            const key = wrap.querySelector('#tpl-key').value.trim();
            if (!key) throw new Error('Key is required.');
            await api.post('/api/notifications/templates', { ...payload, key }, { toastError: false });
            showToast(`Created ${name}`, 'success');
          }
          await loadTemplates();
        },
      },
    ],
  });
}

async function deleteTemplate(template) {
  if (!template) return;
  const confirmed = await confirmDestructive({
    title: `Delete ${template.name}?`,
    message: `Any automation using the key "${template.key}" will stop sending. Consider disabling it instead.`,
    confirmLabel: 'Delete template',
  });
  if (!confirmed) return;
  try {
    await api.del(`/api/notifications/templates/${template.id}`, { toastError: false });
    showToast('Template deleted', 'success');
    await loadTemplates();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* ============================================= broadcasts (function 31) */

function renderBroadcasts() {
  const container = document.getElementById('tab-content');
  renderTable({
    container,
    data: state.broadcasts,
    emptyMessage: 'No broadcasts sent',
    emptyHint: 'Use "Send broadcast" to message an audience.',
    columns: [
      { key: 'sentAt', label: 'Sent', render: (b) => `${fmtDateTime(b.sentAt)}<div class="fine-print">${escapeHtml(fmtRelative(b.sentAt))}</div>` },
      { key: 'audience', label: 'Audience', render: (b) => escapeHtml(humanise(b.audience)) },
      { key: 'channel', label: 'Channel', render: (b) => statusChip(b.channel, humanise(b.channel)) },
      {
        key: 'message', label: 'Message',
        render: (b) => `${b.subject ? `<strong>${escapeHtml(b.subject)}</strong><br>` : ''}
          <small class="muted">${escapeHtml(String(b.message).slice(0, 80))}${String(b.message).length > 80 ? '…' : ''}</small>`,
      },
      {
        key: 'recipientCount', label: 'Recipients',
        render: (b) => `${fmtNumber(b.recipientCount)}
          <div class="fine-print">${fmtNumber(b.deliveredCount)} delivered · ${fmtNumber(b.failedCount)} failed</div>`,
      },
      { key: 'sentByName', label: 'Sent by', render: (b) => escapeHtml(b.sentByName || '—') },
      { key: 'status', label: 'Status', render: (b) => statusChip(b.status) },
    ],
  });
}

function openBroadcastModal() {
  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = '<div class="skeleton skeleton-row"></div>';

  const handle = openModal({
    title: 'Send a broadcast',
    description: 'Message a whole audience at once.',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Check reach',
        variant: 'secondary',
        closeAfter: false,
        onClick: async () => { await submitBroadcast(wrap, handle, true); return false; },
      },
      {
        label: 'Send',
        variant: 'primary',
        onClick: async () => submitBroadcast(wrap, handle, false),
      },
    ],
  });

  // Audience sizes come from the server, so the picker shows real reach.
  api.get('/api/notifications/audiences', { toastError: false })
    .then((res) => {
      state.transportConfigured = Boolean(res.transportConfigured);
      showTransportNote();
      wrap.innerHTML = `
        <div class="field">
          <label for="bc-audience">Audience</label>
          <select class="select" id="bc-audience">
            ${(res.audiences || []).map((a) => `<option value="${escapeHtml(a.key)}"
                data-requires-branch="${a.requiresBranch}" data-requires-event="${a.requiresEvent}">
                ${escapeHtml(humanise(a.key))}${a.size !== null ? ` — ${a.size} recipient(s)` : ''}
              </option>`).join('')}
          </select>
          <span class="hint" id="bc-audience-hint"></span>
        </div>
        <div class="field hidden" id="bc-branch-field">
          <label for="bc-branch">Branch</label>
          <select class="select" id="bc-branch"></select>
        </div>
        <div class="field">
          <label for="bc-channel">Channel</label>
          <select class="select" id="bc-channel">
            ${(res.channels || []).map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(humanise(c))}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="bc-subject">Subject</label>
          <input class="input" type="text" id="bc-subject" placeholder="Required for email">
        </div>
        <div class="field">
          <label for="bc-message">Message</label>
          <textarea class="textarea" id="bc-message" rows="4" placeholder="What do you need to tell them?"></textarea>
        </div>
        <div id="bc-reach" hidden></div>
        ${res.transportConfigured ? '' : `
        <div class="inline-note">
          Nothing will actually be transmitted — no provider is configured. The broadcast and
          its recipients are recorded so the delivery log reflects what would have been sent.
        </div>`}`;

      const audienceSel = wrap.querySelector('#bc-audience');
      const hint = wrap.querySelector('#bc-audience-hint');
      const branchField = wrap.querySelector('#bc-branch-field');

      const syncAudience = () => {
        const chosen = (res.audiences || []).find((a) => a.key === audienceSel.value);
        hint.textContent = chosen?.description || '';
        branchField.classList.toggle('hidden', !chosen?.requiresBranch);
      };
      audienceSel.addEventListener('change', syncAudience);
      syncAudience();

      // Branch list only matters for the branch_staff audience.
      api.get('/api/branches', { toastError: false }).then((br) => {
        wrap.querySelector('#bc-branch').innerHTML = (br.rows || [])
          .filter((b) => b.status !== 'archived')
          .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('');
      }).catch(() => {});
    })
    .catch((err) => { wrap.innerHTML = ''; handle.showError(err.message); });
}

async function submitBroadcast(wrap, handle, dryRun) {
  const audience = wrap.querySelector('#bc-audience')?.value;
  const channel = wrap.querySelector('#bc-channel')?.value;
  const subject = wrap.querySelector('#bc-subject')?.value.trim();
  const message = wrap.querySelector('#bc-message')?.value.trim();
  const branchField = wrap.querySelector('#bc-branch-field');

  if (!audience) throw new Error('Pick an audience.');
  if (!message || message.length < 4) throw new Error('Write a message of at least 4 characters.');
  if (channel === 'email' && !subject) throw new Error('Email broadcasts need a subject.');

  const payload = {
    audience,
    channel,
    subject: subject || null,
    // The API field is `message`; sending `body` is a 400.
    message,
    dryRun,
  };
  if (branchField && !branchField.classList.contains('hidden')) {
    payload.branchId = wrap.querySelector('#bc-branch').value;
  }

  const res = await api.post('/api/notifications/broadcast', payload, { toastError: false });

  if (dryRun) {
    const reach = wrap.querySelector('#bc-reach');
    reach.hidden = false;
    reach.className = res.reachable ? 'inline-note ok' : 'inline-note';
    reach.innerHTML = `<div>
      <strong>${fmtNumber(res.reachable)} of ${fmtNumber(res.matched)} would receive this.</strong>
      ${res.unreachable ? `<div class="fine-print">${fmtNumber(res.unreachable)} have no ${escapeHtml(channel)} address on record.</div>` : ''}
      ${res.sample?.length ? `<div class="fine-print mt-2">For example: ${res.sample.slice(0, 3).map((s) => escapeHtml(s.to)).join(', ')}</div>` : ''}
    </div>`;
    return;
  }

  showToast(
    state.transportConfigured
      ? `Broadcast sent to ${res.recipientCount} recipient(s)`
      : `Broadcast queued for ${res.recipientCount} recipient(s) — nothing was transmitted`,
    state.transportConfigured ? 'success' : 'warn',
    6000,
  );
  await Promise.all([loadBroadcasts(), loadDeliveries()]);
}

/* =========================================== delivery log (function 32) */

function renderDeliveries() {
  const container = document.getElementById('tab-content');
  renderTable({
    container,
    data: state.deliveries,
    emptyMessage: Object.values(state.deliveryFilters).some(Boolean)
      ? 'No deliveries match those filters' : 'No deliveries recorded',
    emptyHint: Object.values(state.deliveryFilters).some(Boolean)
      ? 'Try clearing the filters.'
      : 'Deliveries appear here once a broadcast or automated message is queued.',
    pagination: {
      page: state.deliveryPage,
      pageSize: 25,
      totalPages: state.deliveryTotalPages,
      totalItems: state.deliveryTotal,
      onPageChange: (page) => { state.deliveryPage = page; loadDeliveries(); },
    },
    columns: [
      {
        key: 'recipientName', label: 'Recipient',
        render: (d) => `<strong>${escapeHtml(d.recipientName || '—')}</strong>
          <div class="fine-print">${escapeHtml(d.to || '')}</div>`,
      },
      { key: 'channel', label: 'Channel', render: (d) => statusChip(d.channel, humanise(d.channel)) },
      {
        key: 'templateKey', label: 'Source',
        render: (d) => (d.templateKey
          ? `<span class="code">${escapeHtml(d.templateKey)}</span>`
          : (d.broadcastId ? '<span class="muted">Broadcast</span>' : '<span class="muted">—</span>')),
      },
      { key: 'status', label: 'Status', render: (d) => statusChip(d.status) },
      {
        key: 'error', label: 'Detail',
        render: (d) => (d.error
          ? `<span class="danger-ink fine-print">${escapeHtml(d.error)}</span>`
          : `<span class="fine-print">${d.retryCount ? `Retried ${d.retryCount}×` : '—'}</span>`),
      },
      { key: 'createdAt', label: 'When', render: (d) => escapeHtml(fmtRelative(d.createdAt)) },
      {
        key: 'actions', label: 'Actions', align: 'right',
        // The API allows retrying both failed and bounced.
        render: (d) => (can.broadcast && ['failed', 'bounced'].includes(d.status)
          ? `<button type="button" class="action-btn js-retry" data-id="${escapeHtml(d.id)}">Retry</button>`
          : '—'),
      },
    ],
  });

  container.querySelectorAll('.js-retry').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await api.post(`/api/notifications/deliveries/${b.dataset.id}/retry`, {}, { toastError: false });
      showToast(state.transportConfigured ? 'Delivery retried' : 'Delivery requeued — no provider configured', 'success');
      await loadDeliveries();
    } catch (err) {
      showToast(err.message, 'error');
      b.disabled = false;
    }
  }));
}

document.addEventListener('DOMContentLoaded', initNotificationsPage);
