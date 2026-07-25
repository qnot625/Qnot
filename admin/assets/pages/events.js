/**
 * Function 29 — event management and guest check-in.
 *
 * Field names follow the API exactly: events are in `rows` (not `events`), the
 * date is `startsAt` (not `eventDate`), the event title is `name` (not `title`),
 * and /verify answers with a `verdict` plus nested `guest` and `event` objects.
 */

import { api, qs } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable, resultCount } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { statusChip, fmtDateTime, escapeHtml, fmtNumber } from '../core/format.js';

let events = [];
let branches = [];
let filters = { search: '', status: '' };
let canWrite = false;

export async function initEventsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('events');

  canWrite = hasCapability('events.write');
  if (!canWrite) {
    document.getElementById('create-event-btn')?.classList.add('hidden');
    document.getElementById('verify-guest-btn')?.classList.add('hidden');
  }

  document.getElementById('create-event-btn')?.addEventListener('click', () => openEventModal(null));
  document.getElementById('verify-guest-btn')?.addEventListener('click', () => openScannerModal());

  const search = document.getElementById('event-search');
  let debounce;
  search?.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { filters.search = search.value.trim(); loadEvents(); }, 250);
  });
  document.getElementById('event-status-filter')?.addEventListener('change', (e) => {
    filters.status = e.target.value;
    loadEvents();
  });

  // Branch list is needed by the create form; failure there must not block the page.
  api.get('/api/branches', { toastError: false })
    .then((res) => { branches = (res.rows || []).filter((b) => b.status !== 'archived'); })
    .catch(() => { branches = []; });

  await loadEvents();
}

async function loadEvents() {
  const container = document.getElementById('events-table-host');
  if (!container) return;

  renderTable({ container, columns: COLUMNS, data: [], loading: true });

  let res;
  try {
    res = await api.get(`/api/events${qs(filters)}`, { toastError: false });
  } catch (err) {
    renderTable({ container, columns: COLUMNS, data: [], error: err, onRetry: loadEvents });
    return;
  }

  events = res.rows || [];
  document.getElementById('event-count').textContent = resultCount(events.length, res.total ?? events.length, 'event');

  renderTable({
    container,
    columns: COLUMNS,
    data: events,
    emptyMessage: filters.search || filters.status ? 'No events match those filters' : 'No events yet',
    emptyHint: filters.search || filters.status
      ? 'Try clearing the search or status filter.'
      : 'Create an event to start taking registrations and checking guests in.',
    onRowClick: (row) => openEventDetail(row.id),
  });

  bindRowActions(container);
}

const COLUMNS = [
  {
    key: 'name',
    label: 'Event',
    render: (e) => `<strong>${escapeHtml(e.name)}</strong>
      <div class="fine-print">${escapeHtml(e.branchName || '')}</div>`,
  },
  { key: 'startsAt', label: 'Starts', render: (e) => fmtDateTime(e.startsAt) },
  {
    key: 'registeredCount',
    label: 'Registered',
    render: (e) => `${fmtNumber(e.registeredCount)}${e.capacity ? ` / ${fmtNumber(e.capacity)}` : ''}
      ${e.capacityUsedPct !== null && e.capacity
        ? `<div class="fine-print">${e.capacityUsedPct}% of capacity</div>` : ''}`,
  },
  {
    key: 'checkedInCount',
    label: 'Checked in',
    render: (e) => `${fmtNumber(e.checkedInCount)}
      <div class="fine-print">${e.attendanceRatePct}% attendance</div>`,
  },
  { key: 'status', label: 'Status', render: (e) => statusChip(e.status) },
  {
    key: 'actions',
    label: 'Actions',
    align: 'right',
    render: (e) => `<div class="btn-group">
      <button type="button" class="action-btn js-guests" data-id="${escapeHtml(e.id)}">Guests</button>
      ${canWrite ? `<button type="button" class="action-btn js-edit" data-id="${escapeHtml(e.id)}">Edit</button>` : ''}
      ${canWrite && e.status !== 'cancelled'
        ? `<button type="button" class="action-btn danger js-cancel" data-id="${escapeHtml(e.id)}">Cancel</button>` : ''}
    </div>`,
  },
];

function bindRowActions(container) {
  container.querySelectorAll('.js-guests').forEach((b) =>
    b.addEventListener('click', () => openEventDetail(b.dataset.id)));
  container.querySelectorAll('.js-edit').forEach((b) =>
    b.addEventListener('click', () => openEventModal(events.find((e) => e.id === b.dataset.id))));
  container.querySelectorAll('.js-cancel').forEach((b) =>
    b.addEventListener('click', () => cancelEvent(events.find((e) => e.id === b.dataset.id))));
}

/* --------------------------------------------------- create / edit an event */

/** <input type="datetime-local"> needs local time without the timezone suffix. */
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function openEventModal(existing) {
  if (!branches.length && !existing) {
    return showToast('Create a branch first — an event has to belong to one.', 'warn');
  }

  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="field">
      <label for="ev-name">Event name</label>
      <input class="input" type="text" id="ev-name" value="${escapeHtml(existing?.name || '')}"
             placeholder="e.g. Community Health Open Day">
    </div>
    ${existing ? '' : `
    <div class="field">
      <label for="ev-branch">Branch</label>
      <select class="select" id="ev-branch">
        ${branches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
      </select>
    </div>`}
    <div class="field">
      <label for="ev-starts">Starts</label>
      <input class="input" type="datetime-local" id="ev-starts" value="${toLocalInput(existing?.startsAt)}">
    </div>
    <div class="field">
      <label for="ev-ends">Ends</label>
      <input class="input" type="datetime-local" id="ev-ends" value="${toLocalInput(existing?.endsAt)}">
      <span class="hint">Optional, but must be after the start.</span>
    </div>
    <div class="field">
      <label for="ev-capacity">Capacity</label>
      <input class="input" type="number" id="ev-capacity" min="0" value="${existing?.capacity ?? 100}">
      <span class="hint">0 means unlimited. Cannot be set below the number already registered.</span>
    </div>
    <div class="field">
      <label for="ev-status">Status</label>
      <select class="select" id="ev-status">
        ${['draft', 'published', 'completed'].map((s) =>
          `<option value="${s}"${(existing?.status || 'draft') === s ? ' selected' : ''}>${s[0].toUpperCase()}${s.slice(1)}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="ev-desc">Description</label>
      <textarea class="textarea" id="ev-desc" placeholder="What is this event for?">${escapeHtml(existing?.description || '')}</textarea>
    </div>`;

  openModal({
    title: existing ? `Edit ${existing.name}` : 'Create event',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: existing ? 'Save changes' : 'Create event',
        variant: 'primary',
        onClick: async () => {
          const name = wrap.querySelector('#ev-name').value.trim();
          const startsAtLocal = wrap.querySelector('#ev-starts').value;
          const endsAtLocal = wrap.querySelector('#ev-ends').value;
          if (!name) throw new Error('Event name is required.');
          if (!startsAtLocal) throw new Error('A start date and time is required.');

          const payload = {
            name,
            description: wrap.querySelector('#ev-desc').value.trim() || null,
            startsAt: new Date(startsAtLocal).toISOString(),
            endsAt: endsAtLocal ? new Date(endsAtLocal).toISOString() : null,
            capacity: Number(wrap.querySelector('#ev-capacity').value) || null,
            status: wrap.querySelector('#ev-status').value,
          };

          if (existing) {
            await api.patch(`/api/events/${existing.id}`, payload, { toastError: false });
            showToast(`Updated ${name}`, 'success');
          } else {
            payload.branchId = wrap.querySelector('#ev-branch').value;
            await api.post('/api/events', payload, { toastError: false });
            showToast(`Created ${name}`, 'success');
          }
          await loadEvents();
        },
      },
    ],
  });
}

async function cancelEvent(event) {
  if (!event) return;
  const confirmed = await confirmDestructive({
    title: `Cancel ${event.name}?`,
    message: `${event.registeredCount} registered guest(s) will no longer be admitted. Recorded in the audit trail.`,
    confirmLabel: 'Cancel event',
    requireReason: true,
    reasonLabel: 'Reason for cancelling',
  });
  if (!confirmed) return;
  try {
    await api.post(`/api/events/${event.id}/cancel`, { reason: confirmed.reason }, { toastError: false });
    showToast(`${event.name} cancelled`, 'success');
    await loadEvents();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* --------------------------------------------------------- guest list panel */

async function openEventDetail(eventId) {
  let detail;
  try {
    detail = await api.get(`/api/events/${eventId}`, { toastError: false });
  } catch (err) {
    return showToast(err.message, 'error');
  }

  const wrap = document.createElement('div');
  wrap.className = 'stack';
  const renderGuests = () => {
    const guests = detail.guests || [];
    return guests.length
      ? `<div class="list-stack">${guests.map((g) => `
          <div class="list-item">
            <div>
              <strong>${escapeHtml(g.name)}</strong>
              <div class="fine-print">${escapeHtml(g.email || 'No email')} · <span class="code">${escapeHtml(g.code)}</span></div>
            </div>
            <div class="row">
              ${statusChip(g.status)}
              ${canWrite && g.status === 'checked_in'
                ? `<button type="button" class="action-btn danger js-undo" data-id="${escapeHtml(g.id)}">Undo</button>` : ''}
            </div>
          </div>`).join('')}</div>`
      : '<div class="state"><h4>No guests registered</h4><p>Add one below, or share the event so guests can register.</p></div>';
  };

  wrap.innerHTML = `
    <div class="summary-strip">
      <div><strong>${fmtNumber(detail.registeredCount)}</strong><small>Registered</small></div>
      <div><strong>${fmtNumber(detail.checkedInCount)}</strong><small>Checked in</small></div>
      <div><strong>${detail.attendanceRatePct}%</strong><small>Attendance</small></div>
      <div><strong>${detail.seatsLeft === null ? '∞' : fmtNumber(detail.seatsLeft)}</strong><small>Seats left</small></div>
    </div>
    ${canWrite ? `
    <div class="row">
      <input class="input sm grow" type="text" id="guest-name" placeholder="Guest name">
      <input class="input sm grow" type="email" id="guest-email" placeholder="Email (optional)">
      <button type="button" class="btn secondary sm" id="add-guest-btn">Register</button>
    </div>` : ''}
    <div id="guest-list" class="scroll-y">${renderGuests()}</div>`;

  const handle = openModal({
    title: detail.name,
    description: `${fmtDateTime(detail.startsAt)} · ${detail.branchName || ''}`,
    body: wrap,
    wide: true,
    actions: [{ label: 'Close', variant: 'secondary' }],
  });

  const refresh = async () => {
    detail = await api.get(`/api/events/${eventId}`, { toastError: false });
    wrap.querySelector('#guest-list').innerHTML = renderGuests();
    bindUndo();
    await loadEvents();
  };

  function bindUndo() {
    wrap.querySelectorAll('.js-undo').forEach((b) => b.addEventListener('click', async () => {
      try {
        await api.post(`/api/events/guests/${b.dataset.id}/undo-check-in`, {}, { toastError: false });
        showToast('Check-in undone', 'success');
        await refresh();
      } catch (err) { showToast(err.message, 'error'); }
    }));
  }
  bindUndo();

  wrap.querySelector('#add-guest-btn')?.addEventListener('click', async () => {
    const name = wrap.querySelector('#guest-name').value.trim();
    const email = wrap.querySelector('#guest-email').value.trim();
    if (!name) return handle.showError('Guest name is required.');
    try {
      const guest = await api.post(`/api/events/${eventId}/guests`, { name, email: email || null }, { toastError: false });
      showToast(`${guest.name} registered — code ${guest.code}`, 'success');
      wrap.querySelector('#guest-name').value = '';
      wrap.querySelector('#guest-email').value = '';
      handle.showError('');
      await refresh();
    } catch (err) {
      handle.showError(err.message);
    }
  });
}

/* ------------------------------------------------------ check-in scanner */

const VERDICTS = {
  checked_in: { tone: 'ok', title: 'Admitted' },
  ok_not_committed: { tone: 'info', title: 'Valid pass' },
  already_checked_in: { tone: 'warn', title: 'Already checked in' },
  unknown_code: { tone: 'bad', title: 'Unrecognised code' },
  wrong_organization: { tone: 'bad', title: 'Wrong organization' },
  event_cancelled: { tone: 'bad', title: 'Event cancelled' },
};

function openScannerModal() {
  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = `
    <div class="field">
      <label for="guest-code-input">Guest code</label>
      <input class="input" type="text" id="guest-code-input" autocomplete="off" spellcheck="false"
             placeholder="e.g. OPEN-7F2">
      <span class="hint">Type or scan the code from the guest's pass, then press Enter to admit.</span>
    </div>
    <div id="scan-verdict" hidden></div>`;

  const verify = async (commit) => {
    const code = wrap.querySelector('#guest-code-input').value.trim();
    if (!code) throw new Error('Enter a guest code.');
    const res = await api.post('/api/events/guests/verify', { code, commit }, { toastError: false });
    showVerdict(wrap, res);
    if (res.verdict === 'checked_in') {
      showToast(`Admitted ${res.guest.name}`, 'success');
      wrap.querySelector('#guest-code-input').value = '';
      wrap.querySelector('#guest-code-input').focus();
      await loadEvents();
    }
    // Keep the dialog open so the gate can scan the next guest.
    return false;
  };

  const handle = openModal({
    title: 'Guest check-in',
    description: 'Look a pass up without admitting, or admit straight away.',
    body: wrap,
    actions: [
      { label: 'Close', variant: 'secondary' },
      { label: 'Look up', variant: 'secondary', onClick: () => verify(false), closeAfter: false },
      { label: 'Admit', variant: 'primary', onClick: () => verify(true), closeAfter: false },
    ],
  });

  wrap.querySelector('#guest-code-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handle.card.querySelector('.modal-foot .btn.primary')?.click();
    }
  });
}

function showVerdict(wrap, res) {
  const box = wrap.querySelector('#scan-verdict');
  const meta = VERDICTS[res.verdict] || { tone: res.valid ? 'ok' : 'bad', title: res.verdict || 'Result' };
  const toneClass = meta.tone === 'ok' ? 'inline-note ok'
    : meta.tone === 'bad' ? 'inline-error'
      : meta.tone === 'info' ? 'inline-note info' : 'inline-note';

  box.hidden = false;
  box.className = toneClass;
  box.innerHTML = `
    <div>
      <strong>${escapeHtml(meta.title)}</strong>
      <div>${escapeHtml(res.message || '')}</div>
      ${res.guest ? `<div class="fine-print mt-2">
        ${escapeHtml(res.guest.name)}${res.event ? ` · ${escapeHtml(res.event.name)}` : ''}
      </div>` : ''}
    </div>`;
}

document.addEventListener('DOMContentLoaded', initEventsPage);
