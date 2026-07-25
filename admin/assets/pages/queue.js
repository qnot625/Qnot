/**
 * Live Queue Monitor & Controls Controller (fns 23-24)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { showToast } from '../core/toast.js';
import { openModal } from '../core/modal.js';
import { statusChip, fmtRelative, escapeHtml } from '../core/format.js';

let liveQueueData = null;

export async function initQueuePage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('queue');

  loadQueue();

  document.getElementById('refresh-queue-btn')?.addEventListener('click', loadQueue);
  document.getElementById('call-next-btn')?.addEventListener('click', handleCallNext);
  document.getElementById('walkin-ticket-btn')?.addEventListener('click', openWalkinModal);
}

async function loadQueue() {
  const host = document.getElementById('queue-board-host');
  if (!host) return;

  try {
    liveQueueData = await api.get('/api/queue/live');
    const { board = {}, alertMessage = null } = liveQueueData;

    const alertBox = document.getElementById('queue-alert-box');
    if (alertBox) {
      alertBox.hidden = !alertMessage;
      if (alertMessage) alertBox.textContent = `🚨 Alert: ${alertMessage}`;
    }

    const columns = [
      { id: 'waiting', title: 'Waiting', items: board.waiting || [] },
      { id: 'called', title: 'Called', items: board.called || [] },
      { id: 'in_service', title: 'In Service', items: board.inService || [] },
      { id: 'completed', title: 'Completed', items: board.completed || [] },
    ];

    host.innerHTML = `
      <div class="queue-kanban">
        ${columns.map((col) => `
          <div class="kanban-col">
            <div class="kanban-col-head">
              <strong>${escapeHtml(col.title)}</strong>
              <span class="chip-count">${col.items.length}</span>
            </div>
            <div class="kanban-cards">
              ${col.items.map((t) => renderTicketCard(t)).join('') || '<div class="muted caption" style="padding: 12px; text-align: center;">Empty</div>'}
            </div>
          </div>
        `).join('')}
      </div>
    `;

    bindCardActions(host);

  } catch (err) {
    host.innerHTML = `<div class="panel inline-error">Failed to load live queue: ${escapeHtml(err.message)}</div>`;
  }
}

function renderTicketCard(t) {
  const isPriority = t.priority;
  return `
    <div class="ticket-card ${isPriority ? 'priority' : ''}" data-id="${t.id}">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
        <strong style="font-size: 1.1rem;">#${escapeHtml(t.number || t.ticketNumber || t.id.slice(0, 5))}</strong>
        ${statusChip(t.status, t.status)}
      </div>
      <div style="font-weight: 500;">${escapeHtml(t.customerName || t.name || 'Walk-in Guest')}</div>
      <div class="caption muted">${escapeHtml(t.serviceName || 'General')} &bull; ${fmtRelative(t.joinedAt)}</div>
      ${isPriority ? '<div style="font-size: 0.72rem; color: var(--purple); font-weight: 600; margin-top: 4px;">★ Priority Customer</div>' : ''}
      
      <div class="ticket-actions" style="margin-top: 10px; display: flex; gap: 4px; flex-wrap: wrap;">
        ${t.status === 'waiting' ? `
          <button class="btn primary sm override-btn" data-action="call">Call</button>
          <button class="btn secondary sm override-btn" data-action="prioritise">${isPriority ? 'Normal' : 'Prioritise'}</button>
        ` : ''}
        ${t.status === 'called' ? `
          <button class="btn success sm override-btn" data-action="serve">Serve</button>
          <button class="btn secondary sm override-btn" data-action="requeue">Requeue</button>
        ` : ''}
        ${t.status === 'in_service' ? `
          <button class="btn primary sm override-btn" data-action="complete">Complete</button>
        ` : ''}
        ${['waiting', 'called'].includes(t.status) ? `
          <button class="btn danger sm override-btn" data-action="cancel">Cancel</button>
        ` : ''}
      </div>
    </div>
  `;
}

function bindCardActions(host) {
  host.querySelectorAll('.override-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const card = e.target.closest('.ticket-card');
      const ticketId = card.dataset.id;
      const action = btn.dataset.action;

      try {
        await api.post(`/api/queue/tickets/${ticketId}/override`, { action });
        showToast(`Ticket action '${action}' succeeded`, 'success');
        loadQueue();
      } catch (err) {
        showToast(`Action failed: ${err.message}`, 'error');
      }
    });
  });
}

async function handleCallNext() {
  const branchId = liveQueueData?.branchId || liveQueueData?.branches?.[0]?.id;
  try {
    const res = await api.post(`/api/queue/${branchId || 'default'}/call-next`);
    if (res.ticket) {
      showToast(`Called ticket #${res.ticket.number || res.ticket.id} (${res.ticket.customerName})`, 'success');
    } else {
      showToast('No waiting tickets in queue', 'info');
    }
    loadQueue();
  } catch (err) {
    showToast('Call next failed: ' + err.message, 'error');
  }
}

function openWalkinModal() {
  const body = `
    <div class="form-group">
      <label>Customer Name</label>
      <input type="text" id="walkin-name" required placeholder="Guest Name">
    </div>
    <div class="form-group">
      <label>Phone Number / Contact</label>
      <input type="text" id="walkin-phone" placeholder="+1 555-0199">
    </div>
  `;

  openModal({
    title: 'Create Walk-in Ticket',
    body,
    actions: [
      {
        label: 'Issue Ticket',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const customerName = document.getElementById('walkin-name').value.trim();
          const phone = document.getElementById('walkin-phone').value.trim();

          if (!customerName) return showError('Customer name is required.');

          setBusy(true);
          try {
            const res = await api.post('/api/queue/tickets', { customerName, phone });
            showToast(`Issued Ticket #${res.ticket?.number || 'Success'}`, 'success');
            close();
            loadQueue();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

document.addEventListener('DOMContentLoaded', initQueuePage);
