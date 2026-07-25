/**
 * Audit Trail Controller (fn 37)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal } from '../core/modal.js';
import { fmtDateTime, escapeHtml } from '../core/format.js';

let auditEntries = [];

export async function initAuditPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('audit');

  loadAuditLog();

  document.getElementById('action-filter')?.addEventListener('change', (e) => {
    loadAuditLog(e.target.value);
  });
}

async function loadAuditLog(actionFilter = '') {
  const container = document.getElementById('audit-table-host');
  if (!container) return;

  try {
    const url = actionFilter && actionFilter !== 'all' ? `/api/audit?action=${encodeURIComponent(actionFilter)}` : '/api/audit';
    const res = await api.get(url);
    // The endpoint returns the page under `rows`; there is no `entries`.
    auditEntries = res.rows || [];

    renderTable({
      container,
      columns: [
        { label: 'Timestamp', render: (a) => fmtDateTime(a.createdAt) },
        { label: 'Action', render: (a) => `<code style="font-weight: 700; color: var(--purple);">${escapeHtml(a.action)}</code>` },
        // The API supplies actorName and impersonatorName; there are no email fields here.
        { label: 'Actor', render: (a) => `<strong>${escapeHtml(a.actorName || 'system')}</strong>${a.actorRole ? `<div class="fine-print">${escapeHtml(a.actorRole)}</div>` : ''}${a.impersonatorName ? `<div class="fine-print warning-ink">via ${escapeHtml(a.impersonatorName)}</div>` : ''}` },
        { label: 'Target', render: (a) => `${escapeHtml(a.targetType || '')} ${escapeHtml(a.targetId || '')}` },
        {
          label: 'Details',
          align: 'right',
          render: (a) => `
            <button class="btn secondary sm view-diff-btn" data-id="${a.id}">View Diff</button>
          `,
        },
      ],
      data: auditEntries,
      emptyMessage: 'No audit records found.',
    });

    container.querySelectorAll('.view-diff-btn').forEach((b) => {
      b.addEventListener('click', () => openDiffModal(b.dataset.id));
    });

  } catch (err) {
    showToast('Failed to load audit trail: ' + err.message, 'error');
  }
}

function openDiffModal(id) {
  const entry = auditEntries.find((e) => e.id === id);
  if (!entry) return;

  openModal({
    title: `Audit Entry — ${entry.action}`,
    wide: true,
    body: `
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
        <div>
          <h4>Before State</h4>
          <pre style="background: var(--card); padding: 12px; border-radius: var(--r-sm); overflow-x: auto; max-height: 250px;">${escapeHtml(JSON.stringify(entry.before || null, null, 2))}</pre>
        </div>
        <div>
          <h4>After State</h4>
          <pre style="background: var(--card); padding: 12px; border-radius: var(--r-sm); overflow-x: auto; max-height: 250px;">${escapeHtml(JSON.stringify(entry.after || null, null, 2))}</pre>
        </div>
      </div>
    `,
    actions: [{ label: 'Close', variant: 'secondary', onClick: ({ close }) => close() }],
  });
}

document.addEventListener('DOMContentLoaded', initAuditPage);
