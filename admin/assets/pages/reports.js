/**
 * Reports & Data Export Controller (fns 28, 35)
 */

import { api, downloadFile } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { fmtPercent, fmtNumber, escapeHtml } from '../core/format.js';

export async function initReportsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('reports');

  loadNoShowReport();

  document.getElementById('export-trigger-btn')?.addEventListener('click', handleExport);
}

async function loadNoShowReport() {
  const host = document.getElementById('noshow-report-host');
  if (!host) return;

  try {
    const res = await api.get('/api/reports/no-shows');
    const summary = res.summary || {};
    const overallRate = summary.noShowRatePct ?? res.overallRate ?? 0;
    const totalAppointments = summary.totalAppointments ?? res.totalAppointments ?? 0;
    const noShows = summary.totalNoShows ?? res.noShows ?? 0;
    const breakdownByService = res.byService || res.breakdownByService || [];

    document.getElementById('noshow-rate').textContent = fmtPercent(overallRate);
    document.getElementById('total-no-shows').textContent = `${noShows} of ${totalAppointments} bookings`;

    renderTable({
      container: host,
      columns: [
        { label: 'Service Name', key: 'serviceName' },
        { label: 'Total Bookings', render: (s) => fmtNumber(s.total) },
        { label: 'No-Shows', render: (s) => fmtNumber(s.noShows) },
        { label: 'No-Show Rate', render: (s) => fmtPercent(s.rate) },
      ],
      data: breakdownByService,
      emptyMessage: 'No service breakdown data.',
    });
  } catch (err) {
    showToast('Failed to load no-show report: ' + err.message, 'error');
  }
}

async function handleExport() {
  const type = document.getElementById('export-type-select').value;
  const format = document.getElementById('export-format-select').value;

  if (format === 'pdf') {
    showToast('PDF rendering is currently not installed. Please choose CSV or JSON.', 'error');
    return;
  }

  try {
    showToast(`Generating ${type} report (${format.toUpperCase()})...`, 'info');
    await downloadFile(`/api/reports/export?type=${type}&format=${format}`, `${type}_export.${format}`);
    showToast('Download started', 'success');
  } catch (err) {
    showToast('Export failed: ' + err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', initReportsPage);
