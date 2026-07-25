/**
 * Function 16 — the editable role × capability matrix.
 *
 * GET /api/permissions returns:
 *   roles:        [{ key, label }]
 *   capabilities: [{ key, label, group }]
 *   matrix:       { <roleKey>: { <capabilityKey>: boolean } }
 *   overrides:    { <roleKey>: { <capabilityKey>: boolean } }   // stored deltas
 *   editable:     boolean
 *
 * Note both roles and capabilities are objects, not strings — reading them as
 * strings is what previously rendered "[object Object]" column headers.
 *
 * Saving uses PATCH /api/permissions with { changes: [{ role, capability,
 * allowed }] }; the endpoint has no concept of an `overrides` blob.
 */

import { api } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { showToast } from '../core/toast.js';
import { confirmDestructive } from '../core/modal.js';
import { escapeHtml, humanise } from '../core/format.js';

let state = null;
/** Unsaved edits, keyed `role|capability` → boolean. */
let pending = new Map();
let canEdit = false;

export async function initPermissionsPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('permissions');

  canEdit = hasCapability('permissions.write');

  document.getElementById('save-matrix-btn')?.addEventListener('click', saveChanges);
  document.getElementById('reset-matrix-btn')?.addEventListener('click', resetToDefaults);

  if (!canEdit) {
    document.getElementById('save-matrix-btn')?.classList.add('hidden');
    document.getElementById('reset-matrix-btn')?.classList.add('hidden');
  }

  await loadMatrix();
}

async function loadMatrix() {
  const host = document.getElementById('matrix-container');
  if (!host) return;
  host.innerHTML = '<div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div>';

  try {
    state = await api.get('/api/permissions', { toastError: false });
  } catch (err) {
    host.innerHTML = `
      <div class="state error">
        <div class="state-icon">!</div>
        <h4>Couldn't load the matrix</h4>
        <p></p>
        <button class="btn secondary sm js-retry">Try again</button>
      </div>`;
    host.querySelector('p').textContent = err.message;
    host.querySelector('.js-retry').addEventListener('click', loadMatrix);
    return;
  }

  pending = new Map();
  renderNote();
  renderMatrix();
  updateSaveButton();
}

function renderNote() {
  const note = document.getElementById('matrix-note');
  if (!note) return;
  const overrideCount = Object.values(state.overrides || {})
    .reduce((sum, caps) => sum + Object.keys(caps).length, 0);

  if (!canEdit) {
    note.className = 'inline-note info';
    note.textContent = 'You have read-only access to this matrix. Editing requires the permissions.write capability.';
    return;
  }
  if (overrideCount) {
    note.className = 'inline-note';
    note.textContent = `${overrideCount} permission(s) differ from the shipped defaults. Amber-outlined cells are the ones that were changed.`;
    return;
  }
  note.className = '';
  note.textContent = '';
}

function renderMatrix() {
  const host = document.getElementById('matrix-container');
  const roles = state.roles || [];
  const capabilities = state.capabilities || [];

  // Group capabilities by their prefix so 31 rows stay navigable.
  const groups = new Map();
  for (const cap of capabilities) {
    const key = cap.group || 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(cap);
  }

  const head = `<thead><tr>
      <th>Capability</th>
      ${roles.map((role) => `<th>${escapeHtml(role.label)}</th>`).join('')}
    </tr></thead>`;

  const body = [...groups].map(([groupName, caps]) => `
    <tr><th class="cap-group" colspan="${roles.length + 1}">${escapeHtml(humanise(groupName))}</th></tr>
    ${caps.map((cap) => `
      <tr>
        <th>
          ${escapeHtml(cap.label)}
          <div class="fine-print"><span class="code">${escapeHtml(cap.key)}</span></div>
        </th>
        ${roles.map((role) => renderCell(role, cap)).join('')}
      </tr>`).join('')}`).join('');

  host.innerHTML = `<div class="matrix-wrap"><table class="matrix">${head}<tbody>${body}</tbody></table></div>`;

  host.querySelectorAll('.matrix-checkbox').forEach((box) => {
    box.addEventListener('change', () => {
      const { role, cap } = box.dataset;
      const original = Boolean(state.matrix?.[role]?.[cap]);
      const key = `${role}|${cap}`;
      // Toggling back to the original value cancels the edit rather than
      // queuing a no-op change.
      if (box.checked === original) pending.delete(key);
      else pending.set(key, box.checked);
      box.closest('td').classList.toggle('is-dirty', pending.has(key));
      updateSaveButton();
    });
  });
}

function renderCell(role, cap) {
  const granted = Boolean(state.matrix?.[role.key]?.[cap.key]);
  const isOverridden = state.overrides?.[role.key]?.[cap.key] !== undefined;
  // Superadmin capabilities cannot be revoked server-side, so don't offer it.
  const locked = !canEdit || role.key === 'superadmin';

  return `<td${isOverridden ? ' data-overridden="true"' : ''}>
    <input type="checkbox" class="matrix-checkbox"
           data-role="${escapeHtml(role.key)}" data-cap="${escapeHtml(cap.key)}"
           ${granted ? 'checked' : ''} ${locked ? 'disabled' : ''}
           aria-label="${escapeHtml(`${role.label}: ${cap.label}`)}"
           title="${escapeHtml(role.key === 'superadmin'
             ? 'Superadmin capabilities cannot be revoked'
             : `${role.label} — ${cap.label}`)}">
  </td>`;
}

function updateSaveButton() {
  const btn = document.getElementById('save-matrix-btn');
  if (!btn) return;
  btn.disabled = pending.size === 0;
  btn.textContent = pending.size ? `Save ${pending.size} change${pending.size === 1 ? '' : 's'}` : 'Save changes';
}

async function saveChanges() {
  if (!pending.size) return;
  const changes = [...pending].map(([key, allowed]) => {
    const [role, capability] = key.split('|');
    return { role, capability, allowed };
  });

  const btn = document.getElementById('save-matrix-btn');
  btn.disabled = true;
  btn.textContent = 'Saving…';
  try {
    await api.patch('/api/permissions', { changes }, { toastError: false });
    showToast(`Saved ${changes.length} permission change(s)`, 'success');
    await loadMatrix();
  } catch (err) {
    showToast(err.message, 'error');
    updateSaveButton();
  }
}

async function resetToDefaults() {
  const confirmed = await confirmDestructive({
    title: 'Reset every role to defaults?',
    message: 'All stored permission overrides will be discarded and every role returns to its shipped capability set. Affected users will need to sign in again.',
    confirmLabel: 'Reset matrix',
    confirmWord: 'RESET',
  });
  if (!confirmed) return;

  try {
    await api.post('/api/permissions/reset', {}, { toastError: false });
    showToast('Matrix reset to defaults', 'success');
    await loadMatrix();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', initPermissionsPage);
