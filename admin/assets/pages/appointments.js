/**
 * Appointments Controller (fns 26-27)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { statusChip, fmtDateTime, escapeHtml } from '../core/format.js';

let appointments = [];

export async function initAppointmentsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('appointments');

  loadAppointments();

  document.getElementById('bulk-reschedule-btn')?.addEventListener('click', openBulkRescheduleModal);
}

async function loadAppointments() {
  const container = document.getElementById('appointments-table-host');
  if (!container) return;

  try {
    const res = await api.get('/api/appointments');
    appointments = res.rows || res.appointments || [];

    renderTable({
      container,
      columns: [
        { label: 'Customer', render: (a) => `<strong>${escapeHtml(a.customerName || 'Guest')}</strong><br><small class="muted">${escapeHtml(a.customerEmail || '')}</small>` },
        { label: 'Service', key: 'serviceName' },
        { label: 'Assigned Staff', key: 'staffName' },
        { label: 'Scheduled Time', render: (a) => fmtDateTime(a.startsAt || a.scheduledAt) },
        { label: 'Status', render: (a) => statusChip(a.status, a.status) },
        {
          label: 'Actions',
          align: 'right',
          render: (a) => ['booked', 'scheduled'].includes(a.status) ? `
            <div style="display: flex; gap: 6px; justify-content: flex-end;">
              <button class="btn secondary sm reassign-btn" data-id="${a.id}">Reassign</button>
              <button class="btn danger sm cancel-app-btn" data-id="${a.id}">Cancel</button>
            </div>
          ` : '—',
        },
      ],
      data: appointments,
      emptyMessage: 'No upcoming appointments.',
    });

    container.querySelectorAll('.reassign-btn').forEach((b) => {
      b.addEventListener('click', () => openReassignModal(b.dataset.id));
    });

    container.querySelectorAll('.cancel-app-btn').forEach((b) => {
      b.addEventListener('click', () => handleCancelAppointment(b.dataset.id));
    });

  } catch (err) {
    showToast('Failed to load appointments: ' + err.message, 'error');
  }
}

function openReassignModal(appointmentId) {
  const body = `
    <div class="form-group">
      <label>Select Staff Member</label>
      <input type="text" id="reassign-staff-id" class="control" placeholder="Staff User ID">
    </div>
  `;

  openModal({
    title: 'Reassign Appointment Staff',
    body,
    actions: [
      {
        label: 'Reassign',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const staffId = document.getElementById('reassign-staff-id').value.trim();
          if (!staffId) return showError('Staff ID is required.');

          setBusy(true);
          try {
            await api.patch(`/api/appointments/${appointmentId}/assign`, { staffId });
            showToast('Staff reassigned', 'success');
            close();
            loadAppointments();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

async function handleCancelAppointment(appointmentId) {
  const body = `
    <div class="form-group">
      <label>Cancellation Reason</label>
      <input type="text" id="cancel-reason" required placeholder="e.g. Doctor unavailable">
    </div>
  `;

  openModal({
    title: 'Cancel Appointment',
    body,
    actions: [
      {
        label: 'Confirm Cancellation',
        variant: 'danger',
        onClick: async ({ setBusy, showError, close }) => {
          const reason = document.getElementById('cancel-reason').value.trim();
          if (!reason) return showError('Reason is required for cancellations.');

          setBusy(true);
          try {
            await api.post(`/api/appointments/${appointmentId}/cancel`, { reason });
            showToast('Appointment cancelled', 'success');
            close();
            loadAppointments();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

function openBulkRescheduleModal() {
  const body = `
    <div class="form-group">
      <label>Filter Date</label>
      <input type="date" id="bulk-date" required>
    </div>
    <div class="form-group">
      <label>Shift Minutes (+ or -)</label>
      <input type="number" id="bulk-shift" value="60" step="15">
    </div>
    <div id="dry-run-preview" style="margin-top: 12px; font-size: 0.88rem;" hidden></div>
  `;

  openModal({
    title: 'Bulk Reschedule Appointments',
    body,
    actions: [
      {
        label: 'Preview Dry Run',
        variant: 'secondary',
        onClick: async ({ showError }) => {
          const filterDate = document.getElementById('bulk-date').value;
          const shiftMinutes = parseInt(document.getElementById('bulk-shift').value, 10);
          if (!filterDate) return showError('Please select a date.');

          try {
            const res = await api.post('/api/appointments/bulk-reschedule', { filterDate, shiftMinutes, dryRun: true });
            const previewEl = document.getElementById('dry-run-preview');
            previewEl.hidden = false;
            previewEl.innerHTML = `<strong>Dry Run Result:</strong> ${res.affectedCount || 0} appointments will be shifted.`;
          } catch (err) {
            showError(err.message);
          }
        },
      },
      {
        label: 'Apply Shift',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const filterDate = document.getElementById('bulk-date').value;
          const shiftMinutes = parseInt(document.getElementById('bulk-shift').value, 10);
          if (!filterDate) return showError('Please select a date.');

          setBusy(true);
          try {
            const res = await api.post('/api/appointments/bulk-reschedule', { filterDate, shiftMinutes, dryRun: false });
            showToast(`Rescheduled ${res.affectedCount || 0} appointments`, 'success');
            close();
            loadAppointments();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

document.addEventListener('DOMContentLoaded', initAppointmentsPage);
