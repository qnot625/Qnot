/**
 * Functions 19-21 and 25 — branches, opening hours, the holiday calendar,
 * the service catalogue and per-branch queue rules.
 *
 * Contract details this page previously got wrong, all of which failed silently
 * or with a 400:
 *  - PUT /branches/:id/hours needs a complete 7-day `hours` object, each day
 *    { open, close, closed } — not a single { open, close } pair
 *  - PUT /branches/:id/queue-rules uses slaMinutes / maxWaitAlertMinutes /
 *    capacity / autoSkipAfterMinutes / allowWalkIns / priorityLanes
 *  - POST /services requires branchId
 *  - a service's on/off state is the boolean `active`, not a `status` string
 */

import { api } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { showToast } from '../core/toast.js';
import { statusChip, fmtMinutes, fmtMoney, escapeHtml, fmtNumber } from '../core/format.js';

const DAYS = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'],
  ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday'],
];

const state = { tab: 'branches', branches: [], services: [], loading: false, error: null };
const can = { branches: false, services: false, rules: false };

export async function initBranchesPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('branches');

  can.branches = hasCapability('branches.write');
  can.services = hasCapability('services.write');
  can.rules = hasCapability('queue.rules');

  if (!can.branches) document.getElementById('add-branch-btn')?.classList.add('hidden');
  if (!can.services) document.getElementById('add-service-btn')?.classList.add('hidden');

  document.getElementById('add-branch-btn')?.addEventListener('click', openBranchModal);
  document.getElementById('add-service-btn')?.addEventListener('click', openServiceModal);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      state.tab = btn.dataset.tab;
      render();
    });
  });

  await loadData();
}

async function loadData() {
  state.loading = true;
  state.error = null;
  render();
  try {
    const [branchesRes, servicesRes] = await Promise.all([
      api.get('/api/branches', { toastError: false }),
      api.get('/api/services', { toastError: false }),
    ]);
    state.branches = branchesRes.rows || [];
    state.services = servicesRes.rows || [];
  } catch (err) {
    state.error = err;
  } finally {
    state.loading = false;
    render();
  }
}

const render = () => (state.tab === 'branches' ? renderBranches() : renderServices());
const findBranch = (id) => state.branches.find((b) => b.id === id);
const findService = (id) => state.services.find((s) => s.id === id);

/* ============================================= branches (fns 19, 20, 25) */

/** "Mon–Fri 08:00–17:00" style summary of the week, collapsing equal runs. */
function summariseHours(hours) {
  if (!hours) return '—';
  const parts = [];
  let runStart = null;
  let runValue = null;

  const valueOf = (day) => {
    const h = hours[day];
    if (!h || h.closed) return 'Closed';
    return `${h.open}–${h.close}`;
  };

  DAYS.forEach(([key], index) => {
    const value = valueOf(key);
    if (value !== runValue) {
      if (runValue !== null) parts.push([runStart, index - 1, runValue]);
      runStart = index;
      runValue = value;
    }
  });
  parts.push([runStart, DAYS.length - 1, runValue]);

  return parts
    .filter(([, , value]) => value !== 'Closed')
    .map(([from, to, value]) => {
      const label = from === to
        ? DAYS[from][1].slice(0, 3)
        : `${DAYS[from][1].slice(0, 3)}–${DAYS[to][1].slice(0, 3)}`;
      return `${label} ${value}`;
    })
    .join(', ') || 'Closed all week';
}

function renderBranches() {
  const container = document.getElementById('tab-content');
  renderTable({
    container,
    loading: state.loading,
    error: state.error,
    onRetry: loadData,
    data: state.branches,
    emptyMessage: 'No branches yet',
    emptyHint: 'Add a branch to start scheduling appointments and running queues.',
    columns: [
      {
        key: 'name', label: 'Branch',
        render: (b) => `<strong>${escapeHtml(b.name)}</strong>
          <div class="fine-print">${escapeHtml(b.address || 'No address')} · ${escapeHtml(b.timezone || '')}</div>`,
      },
      {
        key: 'hours', label: 'Opening hours',
        render: (b) => `<span class="fine-print">${escapeHtml(summariseHours(b.hours))}</span>
          ${(b.holidays || []).length ? `<div class="fine-print">${b.holidays.length} holiday(s) set</div>` : ''}`,
      },
      {
        key: 'queueRules', label: 'Queue rules',
        // Read the real values; there is no top-level slaMinutes on a branch.
        render: (b) => {
          const r = b.queueRules || {};
          return `<span class="fine-print">
            SLA ${fmtMinutes(r.slaMinutes)} · alert ${fmtMinutes(r.maxWaitAlertMinutes)}
            <br>capacity ${r.capacity ?? '—'} · walk-ins ${r.allowWalkIns === false ? 'off' : 'on'}
          </span>`;
        },
      },
      {
        key: 'staffCount', label: 'Usage',
        render: (b) => `<span class="fine-print">
          ${fmtNumber(b.staffCount)} staff · ${fmtNumber(b.serviceCount)} services
          <br>${fmtNumber(b.waitingCount)} waiting now</span>`,
      },
      { key: 'status', label: 'Status', render: (b) => statusChip(b.status) },
      {
        key: 'actions', label: 'Actions', align: 'right',
        render: (b) => `<div class="btn-group">
          ${can.branches ? `
            <button type="button" class="action-btn js-hours" data-id="${escapeHtml(b.id)}">Hours</button>
            <button type="button" class="action-btn js-holidays" data-id="${escapeHtml(b.id)}">Holidays</button>` : ''}
          ${can.rules ? `<button type="button" class="action-btn js-rules" data-id="${escapeHtml(b.id)}">Queue rules</button>` : ''}
          ${can.branches ? `<button type="button" class="action-btn js-edit" data-id="${escapeHtml(b.id)}">Edit</button>` : ''}
          ${can.branches && b.status !== 'archived'
            ? `<button type="button" class="action-btn danger js-archive" data-id="${escapeHtml(b.id)}">Archive</button>` : ''}
        </div>`,
      },
    ],
  });

  const on = (sel, fn) => container.querySelectorAll(sel).forEach((b) =>
    b.addEventListener('click', () => fn(findBranch(b.dataset.id))));
  on('.js-hours', openHoursModal);
  on('.js-holidays', openHolidaysModal);
  on('.js-rules', openQueueRulesModal);
  on('.js-edit', openBranchModal);
  on('.js-archive', archiveBranch);
}

function openBranchModal(existing) {
  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="field">
      <label for="br-name">Branch name</label>
      <input class="input" type="text" id="br-name" value="${escapeHtml(existing?.name || '')}"
             placeholder="e.g. Central Clinic">
    </div>
    <div class="field">
      <label for="br-address">Address</label>
      <input class="input" type="text" id="br-address" value="${escapeHtml(existing?.address || '')}"
             placeholder="e.g. 12 Awolowo Rd, Ikoyi, Lagos">
    </div>
    <div class="field">
      <label for="br-tz">Timezone</label>
      <input class="input" type="text" id="br-tz" value="${escapeHtml(existing?.timezone || 'Africa/Lagos')}"
             placeholder="e.g. Africa/Lagos">
      <span class="hint">IANA timezone name.</span>
    </div>`;

  openModal({
    title: existing ? `Edit ${existing.name}` : 'Add a branch',
    description: existing ? null : 'New branches open with a default weekday schedule you can adjust afterwards.',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: existing ? 'Save changes' : 'Create branch',
        variant: 'primary',
        onClick: async () => {
          const name = wrap.querySelector('#br-name').value.trim();
          if (!name) throw new Error('Branch name is required.');
          const payload = {
            name,
            address: wrap.querySelector('#br-address').value.trim() || null,
            timezone: wrap.querySelector('#br-tz').value.trim() || 'Africa/Lagos',
          };
          if (existing) {
            await api.patch(`/api/branches/${existing.id}`, payload, { toastError: false });
            showToast(`Updated ${name}`, 'success');
          } else {
            await api.post('/api/branches', payload, { toastError: false });
            showToast(`Created ${name}`, 'success');
          }
          await loadData();
        },
      },
    ],
  });
}

async function archiveBranch(branch) {
  if (!branch) return;
  const confirmed = await confirmDestructive({
    title: `Archive ${branch.name}?`,
    message: 'The branch stops accepting new bookings. Existing appointments and queue history are kept, so it is not deleted. Any open tickets must be cleared first.',
    confirmLabel: 'Archive branch',
  });
  if (!confirmed) return;
  try {
    await api.del(`/api/branches/${branch.id}`, { toastError: false });
    showToast(`${branch.name} archived`, 'success');
    await loadData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/** Function 20a — the full weekly schedule. */
function openHoursModal(branch) {
  if (!branch) return;
  const hours = branch.hours || {};

  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = `
    <p class="lede">Set opening times for each day. Closed days are excluded from booking and queueing.</p>
    ${DAYS.map(([key, label]) => {
      const day = hours[key] || { open: '09:00', close: '17:00', closed: key === 'sun' };
      return `
        <div class="row" data-day="${key}">
          <strong style="min-width:96px">${label}</strong>
          <label class="switch">
            <input type="checkbox" class="js-open-toggle" ${day.closed ? '' : 'checked'}>
            <span class="track"></span>
            <span class="fine-print js-open-label">${day.closed ? 'Closed' : 'Open'}</span>
          </label>
          <input class="input sm w-auto js-open" type="time" value="${escapeHtml(day.open || '09:00')}" ${day.closed ? 'disabled' : ''}>
          <span class="muted">to</span>
          <input class="input sm w-auto js-close" type="time" value="${escapeHtml(day.close || '17:00')}" ${day.closed ? 'disabled' : ''}>
        </div>`;
    }).join('')}
    <div class="row mt-3">
      <button type="button" class="btn secondary sm" id="js-copy-mon">Copy Monday to all weekdays</button>
    </div>`;

  // Toggling a day enables or disables its two time inputs.
  wrap.querySelectorAll('[data-day]').forEach((row) => {
    const toggle = row.querySelector('.js-open-toggle');
    toggle.addEventListener('change', () => {
      const closed = !toggle.checked;
      row.querySelector('.js-open').disabled = closed;
      row.querySelector('.js-close').disabled = closed;
      row.querySelector('.js-open-label').textContent = closed ? 'Closed' : 'Open';
    });
  });

  wrap.querySelector('#js-copy-mon').addEventListener('click', () => {
    const mon = wrap.querySelector('[data-day="mon"]');
    const open = mon.querySelector('.js-open').value;
    const close = mon.querySelector('.js-close').value;
    ['tue', 'wed', 'thu', 'fri'].forEach((key) => {
      const row = wrap.querySelector(`[data-day="${key}"]`);
      row.querySelector('.js-open').value = open;
      row.querySelector('.js-close').value = close;
      row.querySelector('.js-open-toggle').checked = true;
      row.querySelector('.js-open').disabled = false;
      row.querySelector('.js-close').disabled = false;
      row.querySelector('.js-open-label').textContent = 'Open';
    });
  });

  openModal({
    title: `Opening hours — ${branch.name}`,
    body: wrap,
    wide: true,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Save hours',
        variant: 'primary',
        onClick: async () => {
          // The endpoint requires all seven days present.
          const payload = {};
          for (const [key, label] of DAYS) {
            const row = wrap.querySelector(`[data-day="${key}"]`);
            const closed = !row.querySelector('.js-open-toggle').checked;
            const open = row.querySelector('.js-open').value;
            const close = row.querySelector('.js-close').value;
            if (!closed && open >= close) {
              throw new Error(`${label}: opening time must be before closing time.`);
            }
            payload[key] = { open, close, closed };
          }
          await api.put(`/api/branches/${branch.id}/hours`, { hours: payload }, { toastError: false });
          showToast('Opening hours saved', 'success');
          await loadData();
        },
      },
    ],
  });
}

/** Function 20b — the holiday calendar. Nothing called this endpoint before. */
function openHolidaysModal(branch) {
  if (!branch) return;
  let holidays = [...(branch.holidays || [])];

  const wrap = document.createElement('div');
  wrap.className = 'stack';

  const renderList = () => {
    const list = wrap.querySelector('#holiday-list');
    list.innerHTML = holidays.length
      ? holidays.map((h, i) => `
          <div class="list-item">
            <div>
              <strong>${escapeHtml(h.date)}</strong>
              <div class="fine-print">${escapeHtml(h.label || 'Closed')}</div>
            </div>
            <button type="button" class="action-btn danger js-remove" data-index="${i}">Remove</button>
          </div>`).join('')
      : '<div class="state"><h4>No holidays set</h4><p>The branch follows its weekly hours all year.</p></div>';

    list.querySelectorAll('.js-remove').forEach((b) => b.addEventListener('click', () => {
      holidays.splice(Number(b.dataset.index), 1);
      renderList();
    }));
  };

  wrap.innerHTML = `
    <p class="lede">Dates the branch is closed regardless of its weekly hours.</p>
    <div class="row">
      <input class="input sm w-auto" type="date" id="holiday-date">
      <input class="input sm grow" type="text" id="holiday-label" placeholder="Reason, e.g. Independence Day">
      <button type="button" class="btn secondary sm" id="add-holiday">Add</button>
    </div>
    <div id="holiday-list" class="list-stack scroll-y"></div>`;

  renderList();

  wrap.querySelector('#add-holiday').addEventListener('click', () => {
    const date = wrap.querySelector('#holiday-date').value;
    const label = wrap.querySelector('#holiday-label').value.trim();
    if (!date) return showToast('Pick a date first', 'warn');
    if (holidays.some((h) => h.date === date)) return showToast('That date is already in the list', 'warn');
    holidays.push({ date, label: label || 'Closed' });
    holidays.sort((a, b) => a.date.localeCompare(b.date));
    wrap.querySelector('#holiday-date').value = '';
    wrap.querySelector('#holiday-label').value = '';
    renderList();
  });

  openModal({
    title: `Holidays — ${branch.name}`,
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Save calendar',
        variant: 'primary',
        onClick: async () => {
          await api.put(`/api/branches/${branch.id}/holidays`, { holidays }, { toastError: false });
          showToast(`${holidays.length} holiday(s) saved`, 'success');
          await loadData();
        },
      },
    ],
  });
}

/** Function 25 — queue rules. Field names must match the endpoint exactly. */
function openQueueRulesModal(branch) {
  if (!branch) return;
  const r = branch.queueRules || {};

  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="field">
      <label for="qr-capacity">Queue capacity</label>
      <input class="input" type="number" id="qr-capacity" min="1" max="1000" value="${r.capacity ?? 50}">
      <span class="hint">Maximum people waiting before the queue refuses new tickets.</span>
    </div>
    <div class="field">
      <label for="qr-sla">Wait-time SLA (minutes)</label>
      <input class="input" type="number" id="qr-sla" min="1" max="480" value="${r.slaMinutes ?? 15}">
      <span class="hint">Target time from joining to being served.</span>
    </div>
    <div class="field">
      <label for="qr-alert">Alert threshold (minutes)</label>
      <input class="input" type="number" id="qr-alert" min="1" max="480" value="${r.maxWaitAlertMinutes ?? 25}">
      <span class="hint">Must be at or above the SLA, otherwise every queue alerts immediately.</span>
    </div>
    <div class="field">
      <label for="qr-autoskip">Auto-skip after (minutes)</label>
      <input class="input" type="number" id="qr-autoskip" min="1" max="120" value="${r.autoSkipAfterMinutes ?? 5}">
      <span class="hint">How long a called customer has to appear before they can be skipped.</span>
    </div>
    <div class="field">
      <label for="qr-lanes">Priority lanes</label>
      <input class="input" type="text" id="qr-lanes" value="${escapeHtml((r.priorityLanes || []).join(', '))}"
             placeholder="accessibility, senior, staff-referral">
      <span class="hint">Comma-separated. Tickets in a priority lane are called first.</span>
    </div>
    <label class="switch">
      <input type="checkbox" id="qr-walkins" ${r.allowWalkIns === false ? '' : 'checked'}>
      <span class="track"></span>
      <span>Allow walk-ins</span>
    </label>`;

  openModal({
    title: `Queue rules — ${branch.name}`,
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Save rules',
        variant: 'primary',
        onClick: async () => {
          const slaMinutes = Number(wrap.querySelector('#qr-sla').value);
          const maxWaitAlertMinutes = Number(wrap.querySelector('#qr-alert').value);
          if (maxWaitAlertMinutes < slaMinutes) {
            throw new Error('The alert threshold cannot be below the SLA.');
          }
          await api.put(`/api/branches/${branch.id}/queue-rules`, {
            capacity: Number(wrap.querySelector('#qr-capacity').value),
            slaMinutes,
            maxWaitAlertMinutes,
            autoSkipAfterMinutes: Number(wrap.querySelector('#qr-autoskip').value),
            allowWalkIns: wrap.querySelector('#qr-walkins').checked,
            priorityLanes: wrap.querySelector('#qr-lanes').value
              .split(',').map((s) => s.trim()).filter(Boolean),
          }, { toastError: false });
          showToast('Queue rules saved', 'success');
          await loadData();
        },
      },
    ],
  });
}

/* ================================================== services (fn 21) */

function renderServices() {
  const container = document.getElementById('tab-content');
  renderTable({
    container,
    loading: state.loading,
    error: state.error,
    onRetry: loadData,
    data: state.services,
    emptyMessage: 'No services yet',
    emptyHint: 'Add a service so customers have something to book or queue for.',
    columns: [
      { key: 'name', label: 'Service', render: (s) => `<strong>${escapeHtml(s.name)}</strong>` },
      { key: 'branchName', label: 'Branch', render: (s) => escapeHtml(s.branchName || '—') },
      { key: 'durationMin', label: 'Duration', render: (s) => fmtMinutes(s.durationMin) },
      {
        key: 'priceCents', label: 'Price',
        render: (s) => (s.priceCents ? escapeHtml(fmtMoney(s.priceCents, s.currency)) : '<span class="muted">Free</span>'),
      },
      { key: 'bookingCount', label: 'Bookings', render: (s) => fmtNumber(s.bookingCount) },
      // A service is on or off via the boolean `active`; there is no status string.
      { key: 'active', label: 'Active', render: (s) => (s.active ? statusChip('active', 'On') : statusChip('suspended', 'Off')) },
      {
        key: 'actions', label: 'Actions', align: 'right',
        render: (s) => (can.services
          ? `<div class="btn-group">
              <button type="button" class="action-btn js-edit-svc" data-id="${escapeHtml(s.id)}">Edit</button>
              <button type="button" class="action-btn js-toggle-svc" data-id="${escapeHtml(s.id)}">${s.active ? 'Deactivate' : 'Activate'}</button>
              <button type="button" class="action-btn danger js-del-svc" data-id="${escapeHtml(s.id)}">Delete</button>
            </div>`
          : '—'),
      },
    ],
  });

  const on = (sel, fn) => container.querySelectorAll(sel).forEach((b) =>
    b.addEventListener('click', () => fn(findService(b.dataset.id))));
  on('.js-edit-svc', openServiceModal);
  on('.js-toggle-svc', toggleService);
  on('.js-del-svc', deleteService);
}

function openServiceModal(existing) {
  const active = state.branches.filter((b) => b.status !== 'archived');
  if (!active.length) return showToast('Add a branch first — a service belongs to one.', 'warn');

  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="field">
      <label for="sv-name">Service name</label>
      <input class="input" type="text" id="sv-name" value="${escapeHtml(existing?.name || '')}"
             placeholder="e.g. General Consultation">
    </div>
    ${existing ? '' : `
    <div class="field">
      <label for="sv-branch">Branch</label>
      <select class="select" id="sv-branch">
        ${active.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
      </select>
      <span class="hint">Required — services are scoped to a branch.</span>
    </div>`}
    <div class="field">
      <label for="sv-duration">Duration (minutes)</label>
      <input class="input" type="number" id="sv-duration" min="1" max="480" value="${existing?.durationMin ?? 15}">
    </div>
    <div class="field">
      <label for="sv-price">Price</label>
      <input class="input" type="number" id="sv-price" min="0" step="0.01"
             value="${existing ? (existing.priceCents / 100).toFixed(2) : '0.00'}">
      <span class="hint">0 for a free service.</span>
    </div>
    <div class="field">
      <label for="sv-currency">Currency</label>
      <input class="input" type="text" id="sv-currency" value="${escapeHtml(existing?.currency || 'NGN')}" maxlength="3">
    </div>
    <label class="switch">
      <input type="checkbox" id="sv-active" ${existing?.active !== false ? 'checked' : ''}>
      <span class="track"></span>
      <span>Available for booking</span>
    </label>`;

  openModal({
    title: existing ? `Edit ${existing.name}` : 'Add a service',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: existing ? 'Save changes' : 'Create service',
        variant: 'primary',
        onClick: async () => {
          const name = wrap.querySelector('#sv-name').value.trim();
          if (!name) throw new Error('Service name is required.');
          const payload = {
            name,
            durationMin: Number(wrap.querySelector('#sv-duration').value),
            priceCents: Math.round(Number(wrap.querySelector('#sv-price').value || 0) * 100),
            currency: wrap.querySelector('#sv-currency').value.trim().toUpperCase() || 'NGN',
            active: wrap.querySelector('#sv-active').checked,
          };
          if (existing) {
            await api.patch(`/api/services/${existing.id}`, payload, { toastError: false });
            showToast(`Updated ${name}`, 'success');
          } else {
            // branchId is required by the endpoint.
            payload.branchId = wrap.querySelector('#sv-branch').value;
            await api.post('/api/services', payload, { toastError: false });
            showToast(`Created ${name}`, 'success');
          }
          await loadData();
        },
      },
    ],
  });
}

async function toggleService(service) {
  if (!service) return;
  try {
    await api.patch(`/api/services/${service.id}`, { active: !service.active }, { toastError: false });
    showToast(`${service.name} ${service.active ? 'deactivated' : 'activated'}`, 'success');
    await loadData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteService(service) {
  if (!service) return;
  const confirmed = await confirmDestructive({
    title: `Delete ${service.name}?`,
    message: 'This removes the service permanently. If it has upcoming bookings the server will refuse — deactivate it instead so history stays intact.',
    confirmLabel: 'Delete service',
  });
  if (!confirmed) return;
  try {
    await api.del(`/api/services/${service.id}`, { toastError: false });
    showToast('Service deleted', 'success');
    await loadData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', initBranchesPage);
