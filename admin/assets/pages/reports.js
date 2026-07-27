/**
 * Functions 28 and 35 — the no-show report and dataset exports.
 *
 * The report's breakdown rows are { key, label, settled, noShows, ratePct } —
 * not { serviceName, total, rate } — and the summary field is `noShows`, not
 * `totalNoShows`.
 *
 * Export types come from GET /api/reports/types rather than being hardcoded;
 * two of the previously hardcoded values ("tickets", "notifications") were not
 * valid type keys and returned a 400.
 */

import { api, qs, downloadFile } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { fmtPercent, fmtNumber, escapeHtml, humanise } from '../core/format.js';

let rangeDays = 30;
let exportTypes = [];

export async function initReportsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('reports');

  document.getElementById('report-range')?.addEventListener('change', (e) => {
    rangeDays = Number(e.target.value) || 30;
    loadNoShowReport();
  });

  if (hasCapability('reports.export')) {
    document.getElementById('export-trigger-btn')?.addEventListener('click', handleExport);
    await loadExportOptions();
  } else {
    document.querySelector('#export-type-select')?.closest('.panel')?.classList.add('hidden');
  }

  await loadNoShowReport();
}

/* ============================================================ function 35 */

async function loadExportOptions() {
  let res;
  try {
    res = await api.get('/api/reports/types', { toastError: false });
  } catch {
    return;
  }
  exportTypes = res.types || [];

  const typeSel = document.getElementById('export-type-select');
  typeSel.innerHTML = exportTypes
    .map((t) => `<option value="${escapeHtml(t.key)}">${escapeHtml(humanise(t.key))}</option>`).join('');

  // Only the formats the server actually produces. PDF is deliberately absent:
  // no renderer is installed, and the endpoint rejects it.
  document.getElementById('export-format-select').innerHTML = (res.formats || [])
    .map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f.toUpperCase())}</option>`).join('');

  const showColumns = () => {
    const chosen = exportTypes.find((t) => t.key === typeSel.value);
    document.getElementById('export-columns').textContent = chosen
      ? `Columns: ${chosen.columns.join(', ')}`
      : '';
  };
  typeSel.addEventListener('change', showColumns);
  showColumns();
}

async function handleExport() {
  const type = document.getElementById('export-type-select').value;
  const format = document.getElementById('export-format-select').value;
  const btn = document.getElementById('export-trigger-btn');
  if (!type) return;

  btn.disabled = true;
  btn.textContent = 'Preparing…';
  try {
    await downloadFile(`/api/reports/export${qs({ type, format })}`, `qnot-${type}.${format}`);
    showToast(`${humanise(type)} exported`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Export';
  }
}

/* ============================================================ function 28 */

async function loadNoShowReport() {
  const kpis = document.getElementById('noshow-kpis');
  kpis.innerHTML = '<div class="kpi-card"><div class="skeleton skeleton-row"></div></div>'.repeat(4);

  let res;
  try {
    res = await api.get(`/api/reports/no-shows${qs({ days: rangeDays })}`, { toastError: false });
  } catch (err) {
    kpis.innerHTML = '';
    const state = document.createElement('div');
    state.className = 'state error';
    state.innerHTML = '<div class="state-icon">!</div><h4>Couldn\'t load the report</h4><p></p><button class="btn secondary sm js-retry">Try again</button>';
    state.querySelector('p').textContent = err.message;
    state.querySelector('.js-retry').addEventListener('click', loadNoShowReport);
    kpis.appendChild(state);
    return;
  }

  const s = res.summary || {};
  kpis.innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">No-show rate</span>
      <span class="kpi-value">${escapeHtml(fmtPercent(s.noShowRatePct))}</span>
      <span class="kpi-foot">of ${fmtNumber(s.settled)} settled appointments</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">No-shows</span>
      <span class="kpi-value">${fmtNumber(s.noShows)}</span>
      <span class="kpi-foot">in the last ${res.rangeDays} days</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Completed</span>
      <span class="kpi-value">${fmtNumber(s.completed)}</span>
      <span class="kpi-foot">${fmtNumber(s.cancelled)} cancelled</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Total booked</span>
      <span class="kpi-value">${fmtNumber(s.totalAppointments)}</span>
      <span class="kpi-foot">includes still-upcoming</span>
    </div>`;

  renderBreakdown('noshow-by-service', res.byService, 'service');
  renderBreakdown('noshow-by-branch', res.byBranch, 'branch');
  renderBreakdown('noshow-by-staff', res.byStaff, 'staff member');
  renderRepeatOffenders(res.repeatOffenders || []);
}

/** Shared renderer for the three breakdowns, all of the same row shape. */
function renderBreakdown(hostId, rows = [], noun) {
  renderTable({
    container: document.getElementById(hostId),
    data: rows,
    emptyMessage: `No settled appointments per ${noun} yet`,
    columns: [
      { key: 'label', label: humanise(noun), render: (r) => `<strong>${escapeHtml(r.label)}</strong>` },
      { key: 'settled', label: 'Settled', align: 'right', render: (r) => fmtNumber(r.settled) },
      { key: 'noShows', label: 'No-shows', align: 'right', render: (r) => fmtNumber(r.noShows) },
      {
        key: 'ratePct', label: 'Rate', align: 'right',
        // Tint the rate so an outlier is visible at a glance.
        render: (r) => `<span class="${r.ratePct >= 25 ? 'danger-ink' : r.ratePct >= 15 ? 'warning-ink' : ''}">
          <strong>${escapeHtml(fmtPercent(r.ratePct))}</strong></span>`,
      },
    ],
  });
}

function renderRepeatOffenders(rows) {
  renderTable({
    container: document.getElementById('noshow-repeat'),
    data: rows,
    emptyMessage: 'No repeat no-shows',
    emptyHint: 'Customers who miss more than one appointment in this period appear here.',
    columns: [
      {
        key: 'customer', label: 'Customer',
        render: (r) => `<strong>${escapeHtml(r.customer)}</strong>
          <div class="fine-print">${escapeHtml(r.email || 'No email')}</div>`,
      },
      {
        key: 'count', label: 'Missed', align: 'right',
        render: (r) => `<strong class="danger-ink">${fmtNumber(r.count)}</strong>`,
      },
    ],
  });
}

document.addEventListener('DOMContentLoaded', initReportsPage);
