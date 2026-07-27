/**
 * Functions 26-27 — reassign, cancel, mark attendance and bulk reschedule.
 *
 * The bulk-reschedule endpoint deliberately refuses an unfiltered run, and it
 * accepts branchId / serviceId / staffId / from / to — there is no `filterDate`
 * parameter, which is why sending one previously failed every time. It answers
 * with `matched` + `plan` on a dry run and `rescheduled` when applied.
 */

import { api, qs } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable, resultCount } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import {
  statusChip, fmtDateTime, fmtRelative, escapeHtml, humanise, fmtNumber, toDateInput,
} from '../core/format.js';

const state = {
  rows: [],
  staff: [],
  branches: [],
  counts: null,
  filters: { search: '', scope: 'upcoming', status: '', branchId: '' },
  page: 1,
  pageSize: 25,
  total: 0,
  totalPages: 1,
  sort: { key: 'startsAt', dir: 'asc' },
  loading: false,
  error: null,
};

let canWrite = false;

export async function initAppointmentsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('appointments');

  canWrite = hasCapability('appointments.write');
  if (!canWrite) document.getElementById('bulk-reschedule-btn')?.classList.add('hidden');
  document.getElementById('bulk-reschedule-btn')?.addEventListener('click', openBulkRescheduleModal);

  bindFilters();

  // Staff and branches feed the reassign and bulk-reschedule pickers.
  await Promise.all([
    api.get('/api/users?status=active&pageSize=200', { toastError: false })
      .then((res) => { state.staff = res.rows || []; }).catch(() => {}),
    api.get('/api/branches', { toastError: false })
      .then((res) => {
        state.branches = (res.rows || []).filter((b) => b.status !== 'archived');
        const sel = document.getElementById('appt-branch');
        if (sel) {
          sel.innerHTML = `<option value="">All branches</option>${
            state.branches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}`;
        }
      }).catch(() => {}),
  ]);

  await load();
}

function bindFilters() {
  const search = document.getElementById('appt-search');
  let debounce;
  search?.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.filters.search = search.value.trim();
      state.page = 1;
      load();
    }, 250);
  });

  for (const [id, key] of [['appt-scope', 'scope'], ['appt-status', 'status'], ['appt-branch', 'branchId']]) {
    document.getElementById(id)?.addEventListener('change', (e) => {
      state.filters[key] = e.target.value;
      state.page = 1;
      load();
    });
  }
}

async function load() {
  state.loading = true;
  state.error = null;
  render();

  try {
    const res = await api.get(`/api/appointments${qs({
      ...state.filters,
      page: state.page,
      pageSize: state.pageSize,
      dir: state.sort.dir,
    })}`, { toastError: false });

    state.rows = res.rows || [];
    state.total = res.total ?? 0;
    state.totalPages = res.totalPages ?? 1;
    state.page = res.page ?? 1;
    state.counts = res.counts || null;

    const statusSel = document.getElementById('appt-status');
    if (statusSel && !statusSel.options.length) {
      statusSel.innerHTML = `<option value="">All statuses</option>${
        (res.facets?.statuses || []).map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(humanise(s))}</option>`).join('')}`;
    }
    renderCounts();
  } catch (err) {
    state.error = err;
  } finally {
    state.loading = false;
    render();
  }
}

function renderCounts() {
  const host = document.getElementById('status-counts');
  if (!host || !state.counts) return;
  const order = ['booked', 'checked_in', 'completed', 'no_show', 'cancelled'];
  host.innerHTML = order.map((key) => `
    <div><strong>${fmtNumber(state.counts[key] ?? 0)}</strong><small>${escapeHtml(humanise(key))}</small></div>
  `).join('');
}

const findRow = (id) => state.rows.find((r) => r.id === id);
/** Reassignment is limited to staff at the same branch, matching the server rule. */
const staffFor = (branchId) => state.staff.filter((u) => !u.branchId || u.branchId === branchId);

function render() {
  const container = document.getElementById('appointments-table-host');
  const countEl = document.getElementById('appt-count');
  if (countEl) countEl.textContent = state.loading ? '' : resultCount(state.rows.length, state.total, 'appointment');

  const isOpen = (a) => ['booked', 'checked_in'].includes(a.status);

  renderTable({
    container,
    loading: state.loading,
    error: state.error,
    onRetry: load,
    data: state.rows,
    emptyMessage: Object.values(state.filters).some(Boolean) ? 'No appointments match those filters' : 'No appointments',
    emptyHint: Object.values(state.filters).some(Boolean)
      ? 'Try widening the period or clearing the filters.'
      : 'Appointments booked by customers appear here.',
    sort: {
      ...state.sort,
      onSortChange: (key, dir) => { state.sort = { key, dir }; load(); },
    },
    pagination: {
      page: state.page,
      pageSize: state.pageSize,
      totalPages: state.totalPages,
      totalItems: state.total,
      onPageChange: (page) => { state.page = page; load(); },
    },
    columns: [
      {
        key: 'customerName', label: 'Customer',
        render: (a) => `<strong>${escapeHtml(a.customerName || 'Guest')}</strong>
          <div class="fine-print">${escapeHtml(a.customerEmail || 'No email')}</div>`,
      },
      {
        key: 'serviceName', label: 'Service',
        render: (a) => `${escapeHtml(a.serviceName || '—')}
          <div class="fine-print">${escapeHtml(a.branchName || '')}</div>`,
      },
      { key: 'staffName', label: 'Staff', render: (a) => escapeHtml(a.staffName || 'Unassigned') },
      {
        key: 'startsAt', label: 'Scheduled', sortable: true,
        render: (a) => `${fmtDateTime(a.startsAt)}
          <div class="fine-print">${escapeHtml(fmtRelative(a.startsAt))}</div>`,
      },
      {
        key: 'status', label: 'Status',
        render: (a) => `${statusChip(a.status)}${
          a.cancelReason ? `<div class="fine-print">${escapeHtml(a.cancelReason)}</div>` : ''}`,
      },
      {
        key: 'actions', label: 'Actions', align: 'right',
        render: (a) => {
          if (!canWrite) return '—';
          if (isOpen(a)) {
            return `<div class="btn-group">
              <button type="button" class="action-btn js-reassign" data-id="${escapeHtml(a.id)}">Reassign</button>
              <button type="button" class="action-btn js-attend" data-id="${escapeHtml(a.id)}">Attendance</button>
              <button type="button" class="action-btn danger js-cancel" data-id="${escapeHtml(a.id)}">Cancel</button>
            </div>`;
          }
          return '<span class="fine-print">Settled</span>';
        },
      },
    ],
  });

  const on = (sel, fn) => container.querySelectorAll(sel).forEach((b) =>
    b.addEventListener('click', () => fn(findRow(b.dataset.id))));
  on('.js-reassign', openReassignModal);
  on('.js-cancel', cancelAppointment);
  on('.js-attend', openAttendanceModal);
}

/* ============================================================ function 26 */

function openReassignModal(appt) {
  if (!appt) return;
  const eligible = staffFor(appt.branchId);

  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = eligible.length
    ? `<div class="field">
         <label for="re-staff">Assign to</label>
         <select class="select" id="re-staff">
           ${eligible.map((u) => `<option value="${escapeHtml(u.id)}"${u.id === appt.staffId ? ' selected' : ''}>
             ${escapeHtml(u.name)} — ${escapeHtml(u.roleLabel || u.role)}</option>`).join('')}
         </select>
         <span class="hint">Only active staff at ${escapeHtml(appt.branchName || 'this branch')} are listed.</span>
       </div>
       <label class="switch">
         <input type="checkbox" id="re-force">
         <span class="track"></span>
         <span>Allow double-booking at this time</span>
       </label>`
    : '<div class="inline-note">No active staff are assigned to this branch. Add or reassign staff first.</div>';

  openModal({
    title: `Reassign — ${appt.customerName}`,
    description: `${fmtDateTime(appt.startsAt)} · ${appt.serviceName || ''}`,
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      ...(eligible.length ? [{
        label: 'Reassign',
        variant: 'primary',
        onClick: async () => {
          const res = await api.patch(`/api/appointments/${appt.id}/assign`, {
            staffId: wrap.querySelector('#re-staff').value,
            force: wrap.querySelector('#re-force').checked,
          }, { toastError: false });
          showToast(`Assigned to ${res.staffName}${res.clashOverridden ? ' (double-booked)' : ''}`, 'success');
          await load();
        },
      }] : []),
    ],
  });
}

async function cancelAppointment(appt) {
  if (!appt) return;
  const confirmed = await confirmDestructive({
    title: `Cancel ${appt.customerName}'s appointment?`,
    message: `${fmtDateTime(appt.startsAt)} · ${appt.serviceName || ''}. The reason is stored on the appointment and in the audit trail.`,
    confirmLabel: 'Cancel appointment',
    requireReason: true,
    reasonLabel: 'Reason for cancelling',
  });
  if (!confirmed) return;
  try {
    await api.post(`/api/appointments/${appt.id}/cancel`, { reason: confirmed.reason }, { toastError: false });
    showToast('Appointment cancelled', 'success');
    await load();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/** Attendance outcomes feed the no-show report on the Reports page. */
function openAttendanceModal(appt) {
  if (!appt) return;
  const options = [
    ['checked_in', 'Checked in', 'The customer has arrived.'],
    ['completed', 'Completed', 'The appointment happened and is finished.'],
    ['no_show', 'No-show', 'The customer did not arrive. Counts towards the no-show rate.'],
  ];

  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = options.map(([value, label, hint]) => `
    <label class="list-item clickable" style="cursor:pointer">
      <span>
        <strong>${label}</strong>
        <div class="fine-print">${hint}</div>
      </span>
      <input type="radio" name="attendance" value="${value}" ${appt.status === value ? 'checked' : ''}>
    </label>`).join('');

  openModal({
    title: `Attendance — ${appt.customerName}`,
    description: fmtDateTime(appt.startsAt),
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Save',
        variant: 'primary',
        onClick: async () => {
          const chosen = wrap.querySelector('input[name="attendance"]:checked');
          if (!chosen) throw new Error('Pick an outcome.');
          const res = await api.patch(`/api/appointments/${appt.id}/status`,
            { status: chosen.value }, { toastError: false });
          showToast(`Marked as ${humanise(res.status)}`, 'success');
          await load();
        },
      },
    ],
  });
}

/* ============================================================ function 27 */

function openBulkRescheduleModal() {
  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="inline-note">
      A bulk reschedule must be narrowed by at least one filter — the endpoint
      refuses to move every appointment at once.
    </div>
    <div class="field">
      <label for="bulk-branch">Branch</label>
      <select class="select" id="bulk-branch">
        <option value="">Any branch</option>
        ${state.branches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="bulk-from">From date</label>
      <input class="input" type="date" id="bulk-from" value="${toDateInput(new Date().toISOString())}">
    </div>
    <div class="field">
      <label for="bulk-to">To date</label>
      <input class="input" type="date" id="bulk-to">
      <span class="hint">Leave blank for no upper bound.</span>
    </div>
    <div class="field">
      <label for="bulk-mode">Change</label>
      <select class="select" id="bulk-mode">
        <option value="shift" selected>Shift by minutes</option>
        <option value="date">Move to a specific date</option>
      </select>
    </div>
    <div class="field" id="bulk-shift-field">
      <label for="bulk-shift">Shift by (minutes)</label>
      <input class="input" type="number" id="bulk-shift" value="60" step="15" min="-43200" max="43200">
      <span class="hint">Negative values move appointments earlier. Maximum ±30 days.</span>
    </div>
    <div class="field hidden" id="bulk-date-field">
      <label for="bulk-target">Target date</label>
      <input class="input" type="date" id="bulk-target">
      <span class="hint">Keeps each appointment's time of day, moves the calendar date.</span>
    </div>
    <div class="field">
      <label for="bulk-reason">Reason</label>
      <input class="input" type="text" id="bulk-reason" placeholder="e.g. Branch closure for maintenance">
    </div>
    <label class="switch">
      <input type="checkbox" id="bulk-allow-past">
      <span class="track"></span>
      <span>Allow appointments to land in the past</span>
    </label>
    <div id="bulk-preview" hidden></div>`;

  // Only one of shiftMinutes / targetDate may be sent.
  wrap.querySelector('#bulk-mode').addEventListener('change', (e) => {
    const byDate = e.target.value === 'date';
    wrap.querySelector('#bulk-shift-field').classList.toggle('hidden', byDate);
    wrap.querySelector('#bulk-date-field').classList.toggle('hidden', !byDate);
  });

  const buildPayload = (dryRun) => {
    const branchId = wrap.querySelector('#bulk-branch').value;
    const fromDate = wrap.querySelector('#bulk-from').value;
    const toDate = wrap.querySelector('#bulk-to').value;
    if (!branchId && !fromDate && !toDate) {
      throw new Error('Choose a branch or a date range first.');
    }

    const payload = {
      dryRun,
      reason: wrap.querySelector('#bulk-reason').value.trim() || null,
      allowPast: wrap.querySelector('#bulk-allow-past').checked,
    };
    if (branchId) payload.branchId = branchId;
    // The API filters on ISO instants named from/to.
    if (fromDate) payload.from = new Date(`${fromDate}T00:00:00`).toISOString();
    if (toDate) payload.to = new Date(`${toDate}T23:59:59`).toISOString();

    if (wrap.querySelector('#bulk-mode').value === 'date') {
      const target = wrap.querySelector('#bulk-target').value;
      if (!target) throw new Error('Pick a target date.');
      payload.targetDate = target;
    } else {
      const shift = Number(wrap.querySelector('#bulk-shift').value);
      if (!Number.isFinite(shift) || shift === 0) throw new Error('Enter a non-zero number of minutes.');
      payload.shiftMinutes = shift;
    }
    return payload;
  };

  openModal({
    title: 'Bulk reschedule',
    body: wrap,
    wide: true,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Preview',
        variant: 'secondary',
        closeAfter: false,
        onClick: async () => {
          const res = await api.post('/api/appointments/bulk-reschedule', buildPayload(true), { toastError: false });
          const host = wrap.querySelector('#bulk-preview');
          host.hidden = false;
          host.className = res.matched ? 'inline-note info' : 'inline-note';
          host.innerHTML = `<div>
            <strong>${fmtNumber(res.matched)} appointment(s) would move.</strong>
            ${res.wouldLandInPast ? `<div class="fine-print">${fmtNumber(res.wouldLandInPast)} would land in the past — tick the option above to allow it.</div>` : ''}
            ${res.plan?.length ? `<div class="fine-print mt-2">${res.plan.slice(0, 4).map((p) =>
              `${escapeHtml(p.customerName)}: ${fmtDateTime(p.from)} → ${fmtDateTime(p.to)}`).join('<br>')}${
              res.plan.length > 4 ? `<br>…and ${res.plan.length - 4} more` : ''}</div>` : ''}
          </div>`;
          return false;
        },
      },
      {
        label: 'Apply',
        variant: 'primary',
        onClick: async () => {
          const payload = buildPayload(false);
          const preview = await api.post('/api/appointments/bulk-reschedule', { ...payload, dryRun: true }, { toastError: false });
          if (!preview.matched) throw new Error('Nothing matches those filters.');

          const confirmed = await confirmDestructive({
            title: `Reschedule ${preview.matched} appointment(s)?`,
            message: 'Customers are not notified automatically — no messaging provider is configured. Every change is recorded in the audit trail.',
            confirmLabel: `Reschedule ${preview.matched}`,
          });
          if (!confirmed) return false;

          const res = await api.post('/api/appointments/bulk-reschedule', payload, { toastError: false });
          showToast(`Rescheduled ${res.rescheduled} appointment(s)`, 'success');
          await load();
          return true;
        },
      },
    ],
  });
}

document.addEventListener('DOMContentLoaded', initAppointmentsPage);
