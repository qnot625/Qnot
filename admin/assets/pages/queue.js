/**
 * Functions 23 + 24 — live queue monitor and ticket overrides.
 *
 * GET /api/queue/live returns one board per branch:
 *   { boards: [{ branchId, branchName, rules, columns: { waiting, called,
 *     serving, completed }, stats, alerts }], totals, generatedAt }
 *
 * Ticket status values are waiting | called | serving | completed | skipped |
 * cancelled — note "serving", not "in_service".
 */

import { api } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { showToast } from '../core/toast.js';
import { openModal, confirmDestructive } from '../core/modal.js';
import { statusChip, fmtRelative, fmtMinutes, escapeHtml, humanise } from '../core/format.js';

const REFRESH_MS = 15000;

let live = null;
let services = [];
let refreshTimer = null;
let canOverride = false;

export async function initQueuePage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('queue');

  canOverride = hasCapability('queue.override');
  // Hide the walk-in action outright rather than letting it 403 on click.
  const walkInBtn = document.getElementById('walkin-ticket-btn');
  if (!canOverride) walkInBtn?.classList.add('hidden');

  document.getElementById('refresh-queue-btn')?.addEventListener('click', () => loadQueue());
  walkInBtn?.addEventListener('click', openWalkInModal);

  const toggle = document.getElementById('auto-refresh-toggle');
  toggle?.addEventListener('change', () => (toggle.checked ? startAutoRefresh() : stopAutoRefresh()));

  // Don't keep polling a tab nobody is looking at.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAutoRefresh();
    else if (toggle?.checked) { loadQueue(); startAutoRefresh(); }
  });

  await loadQueue();
  if (toggle?.checked) startAutoRefresh();
}

function startAutoRefresh() {
  stopAutoRefresh();
  refreshTimer = setInterval(() => loadQueue({ quiet: true }), REFRESH_MS);
}
function stopAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
}

/* ============================================================ function 23 */

async function loadQueue({ quiet = false } = {}) {
  const host = document.getElementById('queue-board-host');
  if (!host) return;

  if (!quiet && !live) {
    host.innerHTML = `<div class="queue-board">${'<div class="queue-col"><div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div></div>'.repeat(4)}</div>`;
  }

  try {
    live = await api.get('/api/queue/live', { toastError: false });
  } catch (err) {
    host.innerHTML = `
      <div class="state error">
        <div class="state-icon">!</div>
        <h4>Couldn't load the queue</h4>
        <p></p>
        <button class="btn secondary sm js-retry">Try again</button>
      </div>`;
    host.querySelector('p').textContent = err.message;
    host.querySelector('.js-retry').addEventListener('click', () => loadQueue());
    return;
  }

  const boards = live.boards || [];
  const t = live.totals || {};
  const subtitle = document.getElementById('queue-subtitle');
  if (subtitle) {
    subtitle.textContent = boards.length
      ? `${t.waiting ?? 0} waiting · ${t.serving ?? 0} being served · ${t.completedToday ?? 0} completed today · updated ${new Date(live.generatedAt).toLocaleTimeString()}`
      : 'No active branches';
  }

  renderAlerts(boards);

  if (!boards.length) {
    host.innerHTML = `
      <div class="state">
        <div class="state-icon">—</div>
        <h4>No branches to monitor</h4>
        <p>Create a branch under Branches &amp; Hours, then tickets will appear here.</p>
      </div>`;
    return;
  }

  host.innerHTML = boards.map((board) => renderBoard(board)).join('');
  bindActions(host);
}

function renderAlerts(boards) {
  const alertHost = document.getElementById('queue-alert-host');
  if (!alertHost) return;
  const alerts = boards.flatMap((b) => (b.alerts || []).map((a) => ({ ...a, branchName: b.branchName })));
  alertHost.hidden = alerts.length === 0;
  alertHost.innerHTML = alerts.map((a) => `
    <div class="${a.level === 'critical' ? 'inline-error' : 'inline-note'}">
      <strong>${escapeHtml(a.branchName)}:</strong>&nbsp;${escapeHtml(a.message)}
    </div>`).join('');
}

const COLUMNS = [
  { key: 'waiting', title: 'Waiting' },
  { key: 'called', title: 'Called' },
  { key: 'serving', title: 'Serving' },
  { key: 'completed', title: 'Completed today' },
];

function renderBoard(board) {
  const s = board.stats || {};
  const capacity = s.capacity
    ? `<span class="status-chip ${s.capacityUsedPct >= 100 ? 'bad' : s.capacityUsedPct >= 80 ? 'warn' : 'ok'}">${s.waitingCount}/${s.capacity} capacity</span>`
    : '';

  return `
    <section class="panel mb-4">
      <div class="panel-head">
        <div>
          <h3 class="mb-0">${escapeHtml(board.branchName)}</h3>
          <small class="muted">
            Avg wait ${fmtMinutes(s.avgWaitMinutes)} · longest ${fmtMinutes(s.longestWaitMinutes)}
            ${board.rules?.slaMinutes ? ` · SLA ${board.rules.slaMinutes}m` : ''}
          </small>
        </div>
        <div class="row">
          ${capacity}
          ${canOverride ? `<button class="btn primary sm js-call-next" data-branch="${escapeHtml(board.branchId)}">Call next</button>` : ''}
        </div>
      </div>

      <div class="queue-board">
        ${COLUMNS.map((col) => {
          const items = board.columns?.[col.key] || [];
          return `
            <div class="queue-col">
              <div class="queue-col-head">
                <span>${col.title}</span>
                <span class="count">${items.length}</span>
              </div>
              <div class="queue-col-body">
                ${items.length
                  ? items.map((ticket) => renderTicket(ticket)).join('')
                  : '<p class="fine-print" style="text-align:center">—</p>'}
              </div>
            </div>`;
        }).join('')}
      </div>
    </section>`;
}

/** Which override actions are legal from each status, mirroring the server. */
const ACTIONS_FOR = {
  waiting: [
    { action: 'call', label: 'Call', variant: 'primary' },
    { action: 'prioritise', label: 'Priority', variant: 'secondary' },
    { action: 'cancel', label: 'Cancel', variant: 'ghost', destructive: true },
  ],
  called: [
    { action: 'serve', label: 'Serve', variant: 'primary' },
    { action: 'recall', label: 'Recall', variant: 'secondary' },
    { action: 'skip', label: 'Skip', variant: 'ghost', destructive: true },
  ],
  serving: [
    { action: 'complete', label: 'Complete', variant: 'primary' },
    { action: 'transfer', label: 'Transfer', variant: 'secondary' },
  ],
  completed: [{ action: 'requeue', label: 'Requeue', variant: 'ghost' }],
  skipped: [{ action: 'requeue', label: 'Requeue', variant: 'secondary' }],
  cancelled: [{ action: 'requeue', label: 'Requeue', variant: 'secondary' }],
};

function renderTicket(ticket) {
  const priority = ticket.priority === 'priority';
  const actions = canOverride ? (ACTIONS_FOR[ticket.status] || []) : [];

  const waited = ticket.status === 'serving' && ticket.servingMinutes !== null
    ? `serving ${fmtMinutes(ticket.servingMinutes)}`
    : `waiting ${fmtMinutes(ticket.waitingMinutes)}`;

  return `
    <article class="ticket${priority ? ' priority' : ''}" data-id="${escapeHtml(ticket.id)}">
      <div class="ticket-top">
        <span class="ticket-code">${escapeHtml(ticket.code)}</span>
        ${statusChip(ticket.status)}
      </div>
      <div>${escapeHtml(ticket.customerName || 'Walk-in')}</div>
      <div class="ticket-meta">
        ${escapeHtml(ticket.serviceName || 'General')}
        ${ticket.counter ? ` · ${escapeHtml(ticket.counter)}` : ''}
      </div>
      <div class="ticket-meta">${escapeHtml(waited)} · joined ${fmtRelative(ticket.joinedAt)}</div>
      ${priority ? '<div class="ticket-meta"><strong class="warning-ink">Priority</strong></div>' : ''}
      ${actions.length ? `<div class="ticket-actions">${actions.map((a) => `
        <button class="btn ${a.variant} sm js-override" data-action="${a.action}"
                ${a.destructive ? 'data-destructive="1"' : ''}>${a.label}</button>`).join('')}</div>` : ''}
    </article>`;
}

/* ============================================================ function 24 */

function bindActions(host) {
  host.querySelectorAll('.js-call-next').forEach((btn) => {
    btn.addEventListener('click', () => callNext(btn.dataset.branch, btn));
  });

  host.querySelectorAll('.js-override').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ticketEl = btn.closest('.ticket');
      const ticketId = ticketEl?.dataset.id;
      const action = btn.dataset.action;
      const code = ticketEl?.querySelector('.ticket-code')?.textContent || 'ticket';

      if (action === 'transfer') return openTransferModal(ticketId, code);

      let body = { action };
      if (btn.dataset.destructive) {
        const confirmed = await confirmDestructive({
          title: `${humanise(action)} ${code}?`,
          message: action === 'cancel'
            ? `${code} will be removed from the queue. This is recorded in the audit trail.`
            : `${code} will be skipped and can be requeued afterwards.`,
          confirmLabel: humanise(action),
          requireReason: true,
          reasonLabel: 'Reason',
        });
        if (!confirmed) return;
        body.reason = confirmed.reason;
      }

      btn.disabled = true;
      try {
        const updated = await api.post(`/api/queue/tickets/${ticketId}/override`, body, { toastError: false });
        showToast(`${updated.code} → ${humanise(updated.status)}`, 'success');
        await loadQueue({ quiet: true });
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });
}

async function callNext(branchId, btn) {
  btn.disabled = true;
  btn.textContent = 'Calling…';
  try {
    const ticket = await api.post(`/api/queue/${branchId}/call-next`, {}, { toastError: false });
    showToast(`Called ${ticket.code} — ${ticket.customerName}`, 'success');
    await loadQueue({ quiet: true });
  } catch (err) {
    // 409 simply means the queue is empty; that is information, not a failure.
    showToast(err.message, err.status === 409 ? 'info' : 'error');
    btn.disabled = false;
    btn.textContent = 'Call next';
  }
}

function openTransferModal(ticketId, code) {
  const branches = (live.boards || []).map((b) => b);
  const wrap = document.createElement('div');
  wrap.className = 'stack';
  wrap.innerHTML = `
    <div class="field">
      <label for="transfer-branch">Move to branch</label>
      <select class="select" id="transfer-branch">
        ${branches.map((b) => `<option value="${escapeHtml(b.branchId)}">${escapeHtml(b.branchName)}</option>`).join('')}
      </select>
      <span class="hint">The ticket re-joins the waiting column at the new branch.</span>
    </div>`;

  openModal({
    title: `Transfer ${code}`,
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Transfer',
        variant: 'primary',
        onClick: async () => {
          const targetBranchId = wrap.querySelector('#transfer-branch').value;
          const updated = await api.post(`/api/queue/tickets/${ticketId}/override`,
            { action: 'transfer', targetBranchId }, { toastError: false });
          showToast(`${updated.code} moved to ${updated.branchName}`, 'success');
          await loadQueue({ quiet: true });
        },
      },
    ],
  });
}

/** Walk-in tickets need a branch and a service — both are required server-side. */
async function openWalkInModal() {
  if (!services.length) {
    try {
      const res = await api.get('/api/services?active=true', { toastError: false });
      services = res.rows || [];
    } catch {
      services = [];
    }
  }

  const branches = (live?.boards || []);
  if (!branches.length) return showToast('No branches available', 'warn');

  const wrap = document.createElement('div');
  wrap.className = 'stack';
  const renderServiceOptions = (branchId) => services
    .filter((s) => s.branchId === branchId)
    .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} · ${s.durationMin}m</option>`)
    .join('') || '<option value="">No active services at this branch</option>';

  wrap.innerHTML = `
    <div class="field">
      <label for="wi-branch">Branch</label>
      <select class="select" id="wi-branch">
        ${branches.map((b) => `<option value="${escapeHtml(b.branchId)}">${escapeHtml(b.branchName)}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="wi-service">Service</label>
      <select class="select" id="wi-service">${renderServiceOptions(branches[0].branchId)}</select>
    </div>
    <div class="field">
      <label for="wi-name">Customer name</label>
      <input class="input" type="text" id="wi-name" placeholder="e.g. Rahman Ali" autocomplete="off">
    </div>
    <label class="switch">
      <input type="checkbox" id="wi-priority">
      <span class="track"></span>
      <span>Priority lane</span>
    </label>`;

  // Keep the service list consistent with the chosen branch.
  wrap.querySelector('#wi-branch').addEventListener('change', (event) => {
    wrap.querySelector('#wi-service').innerHTML = renderServiceOptions(event.target.value);
  });

  openModal({
    title: 'Add a walk-in',
    description: 'Issues a ticket at the end of the waiting queue.',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Issue ticket',
        variant: 'primary',
        onClick: async () => {
          const customerName = wrap.querySelector('#wi-name').value.trim();
          const serviceId = wrap.querySelector('#wi-service').value;
          if (!customerName) throw new Error('Customer name is required.');
          if (!serviceId) throw new Error('Pick a service with an active entry at this branch.');

          const ticket = await api.post('/api/queue/tickets', {
            branchId: wrap.querySelector('#wi-branch').value,
            serviceId,
            customerName,
            priority: wrap.querySelector('#wi-priority').checked ? 'priority' : 'standard',
          }, { toastError: false });

          showToast(`Issued ${ticket.code} for ${ticket.customerName}`, 'success');
          await loadQueue({ quiet: true });
        },
      },
    ],
  });
}

document.addEventListener('DOMContentLoaded', initQueuePage);
