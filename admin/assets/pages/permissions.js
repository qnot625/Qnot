/**
 * Permissions Matrix Page Controller (fn 16)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { showToast } from '../core/toast.js';
import { confirmDestructive } from '../core/modal.js';
import { escapeHtml } from '../core/format.js';

let matrixState = null;

export async function initPermissionsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('permissions');

  loadMatrix();

  document.getElementById('reset-matrix-btn')?.addEventListener('click', async () => {
    const ok = await confirmDestructive('Reset permission matrix to default initial permissions?');
    if (!ok) return;
    try {
      await api.post('/api/permissions/reset');
      showToast('Permission matrix reset to defaults', 'success');
      loadMatrix();
    } catch (err) {
      showToast('Reset failed: ' + err.message, 'error');
    }
  });

  document.getElementById('save-matrix-btn')?.addEventListener('click', async () => {
    try {
      await api.patch('/api/permissions', { overrides: matrixState.overrides });
      showToast('Permission matrix saved successfully', 'success');
      loadMatrix();
    } catch (err) {
      showToast('Save failed: ' + err.message, 'error');
    }
  });
}

async function loadMatrix() {
  const host = document.getElementById('matrix-container');
  if (!host) return;

  try {
    matrixState = await api.get('/api/permissions');
    const { roles = [], capabilities = [], matrix = {} } = matrixState;

    if (!matrixState.overrides) matrixState.overrides = {};

    const headerCols = roles.map((r) => `<th style="text-align: center;">${escapeHtml(r)}</th>`).join('');

    const rowsHtml = capabilities.map((cap) => {
      const capCells = roles.map((role) => {
        const isSuperadmin = role === 'superadmin';
        const isGranted = matrix[role]?.[cap] ?? false;

        return `
          <td style="text-align: center;">
            <input type="checkbox" 
                   class="matrix-checkbox" 
                   data-role="${role}" 
                   data-cap="${cap}" 
                   ${isGranted ? 'checked' : ''} 
                   ${isSuperadmin ? 'disabled title="Superadmin permissions cannot be revoked"' : ''}>
          </td>
        `;
      }).join('');

      return `
        <tr>
          <td><strong>${escapeHtml(cap)}</strong></td>
          ${capCells}
        </tr>
      `;
    }).join('');

    host.innerHTML = `
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Capability</th>
              ${headerCols}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;

    host.querySelectorAll('.matrix-checkbox').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const role = e.target.dataset.role;
        const cap = e.target.dataset.cap;
        const val = e.target.checked;

        if (!matrixState.overrides[role]) matrixState.overrides[role] = {};
        matrixState.overrides[role][cap] = val;
      });
    });

  } catch (err) {
    host.innerHTML = `<div class="panel inline-error">Failed to load permission matrix: ${escapeHtml(err.message)}</div>`;
  }
}

document.addEventListener('DOMContentLoaded', initPermissionsPage);
