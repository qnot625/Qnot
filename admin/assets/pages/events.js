/**
 * Events & Guest Check-in Scanner Controller (fn 29)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal } from '../core/modal.js';
import { statusChip, fmtDateTime, escapeHtml } from '../core/format.js';

let events = [];

export async function initEventsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('events');

  loadEvents();

  document.getElementById('create-event-btn')?.addEventListener('click', openCreateEventModal);
  document.getElementById('verify-guest-btn')?.addEventListener('click', openScannerModal);
}

async function loadEvents() {
  const container = document.getElementById('events-table-host');
  if (!container) return;

  try {
    const res = await api.get('/api/events');
    events = res.events || [];

    renderTable({
      container,
      columns: [
        { label: 'Event Name', render: (e) => `<strong>${escapeHtml(e.title || e.name)}</strong>` },
        { label: 'Date & Time', render: (e) => fmtDateTime(e.eventDate || e.createdAt) },
        { label: 'Registered', render: (e) => `${e.registeredCount || 0} guests` },
        { label: 'Checked In', render: (e) => `${e.checkedInCount || 0} guests` },
        { label: 'Status', render: (e) => statusChip(e.status || 'upcoming', e.status || 'upcoming') },
        {
          label: 'Actions',
          align: 'right',
          render: (e) => `
            <button class="btn secondary sm scan-event-btn" data-id="${e.id}">Check-in Scanner</button>
          `,
        },
      ],
      data: events,
      emptyMessage: 'No events found.',
    });

    container.querySelectorAll('.scan-event-btn').forEach((b) => {
      b.addEventListener('click', () => openScannerModal(b.dataset.id));
    });

  } catch (err) {
    showToast('Failed to load events: ' + err.message, 'error');
  }
}

function openCreateEventModal() {
  const body = `
    <div class="form-group">
      <label>Event Title</label>
      <input type="text" id="event-title" required placeholder="e.g. Health & Wellness Expo">
    </div>
    <div class="form-group">
      <label>Date & Time</label>
      <input type="datetime-local" id="event-date" required>
    </div>
    <div class="form-group">
      <label>Capacity (0 = unlimited)</label>
      <input type="number" id="event-capacity" value="100" min="0">
    </div>
  `;

  openModal({
    title: 'Create New Event',
    body,
    actions: [
      {
        label: 'Create Event',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const title = document.getElementById('event-title').value.trim();
          const eventDate = document.getElementById('event-date').value;
          const capacity = parseInt(document.getElementById('event-capacity').value, 10);

          if (!title || !eventDate) return showError('Title and date are required.');

          setBusy(true);
          try {
            await api.post('/api/events', { title, eventDate, capacity });
            showToast('Event created', 'success');
            close();
            loadEvents();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

function openScannerModal(eventId = null) {
  const body = `
    <div style="text-align: center; margin-bottom: 16px;">
      <div style="font-size: 2rem; margin-bottom: 8px;">📷 🎟️</div>
      <p class="muted">Scan or enter guest ticket verification code:</p>
    </div>
    <div class="form-group">
      <label>Ticket / Guest Code</label>
      <input type="text" id="guest-code-input" placeholder="e.g. TKT-98214" style="font-size: 1.1rem; text-align: center; text-transform: uppercase;">
    </div>
    <div id="scan-verdict-box" style="margin-top: 12px; padding: 12px; border-radius: var(--r-sm);" hidden></div>
  `;

  openModal({
    title: 'Guest Check-in Scanner',
    body,
    actions: [
      {
        label: 'Verify Code Only',
        variant: 'secondary',
        onClick: async ({ showError }) => {
          const code = document.getElementById('guest-code-input').value.trim();
          if (!code) return showError('Please enter a ticket code.');

          try {
            const res = await api.post('/api/events/guests/verify', { code, commit: false });
            showScanVerdict(res);
          } catch (err) {
            showError(err.message);
          }
        },
      },
      {
        label: 'Admit & Check In',
        variant: 'primary',
        onClick: async ({ showError }) => {
          const code = document.getElementById('guest-code-input').value.trim();
          if (!code) return showError('Please enter a ticket code.');

          try {
            const res = await api.post('/api/events/guests/verify', { code, commit: true });
            showScanVerdict(res);
            if (res.valid) {
              showToast(`Admitted: ${res.guestName || code}`, 'success');
              loadEvents();
            }
          } catch (err) {
            showError(err.message);
          }
        },
      },
    ],
  });
}

function showScanVerdict(res) {
  const box = document.getElementById('scan-verdict-box');
  if (!box) return;

  box.hidden = false;
  if (res.valid) {
    box.style.background = 'var(--success-soft)';
    box.style.color = 'var(--success-ink)';
    box.innerHTML = `<strong>✅ ADMIT GUEST</strong><br>Guest: ${escapeHtml(res.guestName || 'Valid Ticket')}<br>Event: ${escapeHtml(res.eventTitle || '')}`;
  } else if (res.reason === 'already_checked_in') {
    box.style.background = 'var(--warning-soft)';
    box.style.color = 'var(--warning-ink)';
    box.innerHTML = `<strong>⚠️ ALREADY CHECKED IN</strong><br>Guest was already admitted at ${res.checkedInAt || 'earlier time'}.`;
  } else {
    box.style.background = 'var(--danger-soft)';
    box.style.color = 'var(--danger-ink)';
    box.innerHTML = `<strong>❌ INVALID TICKET CODE</strong><br>${escapeHtml(res.message || 'Ticket code not found or event expired.')}`;
  }
}

document.addEventListener('DOMContentLoaded', initEventsPage);
