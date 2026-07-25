/**
 * Q-Guide AI Admin Controller (fns 39-40)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { showToast } from '../core/toast.js';
import { statusChip, fmtMoney, fmtNumber, escapeHtml } from '../core/format.js';

let guardrailsState = null;

export async function initQGuidePage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('qguide');

  loadQGuideUsage();
  loadGuardrails();

  document.getElementById('test-guardrail-btn')?.addEventListener('click', handleTestGuardrail);
  document.getElementById('save-guardrails-btn')?.addEventListener('click', handleSaveGuardrails);
}

async function loadQGuideUsage() {
  const host = document.getElementById('qguide-usage-panel');
  if (!host) return;

  try {
    const res = await api.get('/api/qguide/usage');
    const { keyPresent = false, todayCostCents = 0, budgetCapCents = 5000, queryCount = 0 } = res;

    host.innerHTML = `
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px;">
        <div class="panel">
          <small class="muted">Gemini API Key</small>
          <div style="margin-top: 6px;">
            ${keyPresent ? statusChip('active', 'Configured') : statusChip('degraded', 'Missing (Simulated Mode)')}
          </div>
        </div>

        <div class="panel">
          <small class="muted">Today's Queries</small>
          <div style="font-size: 1.6rem; font-weight: 700; margin-top: 4px;">${fmtNumber(queryCount)}</div>
        </div>

        <div class="panel">
          <small class="muted">Today's Estimated Cost</small>
          <div style="font-size: 1.6rem; font-weight: 700; margin-top: 4px;">
            ${fmtMoney(todayCostCents)} <small class="muted">/ ${fmtMoney(budgetCapCents)} cap</small>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    host.innerHTML = `<div class="panel inline-error">Failed to load Q-Guide usage: ${escapeHtml(err.message)}</div>`;
  }
}

async function loadGuardrails() {
  const host = document.getElementById('guardrails-editor');
  if (!host) return;

  try {
    guardrailsState = await api.get('/api/qguide/guardrails');
    const { topicsBlocked = [], disallowedRoles = [] } = guardrailsState;

    document.getElementById('blocked-topics-input').value = topicsBlocked.join(', ');
    document.getElementById('disallowed-roles-input').value = disallowedRoles.join(', ');
  } catch (err) {
    showToast('Failed to load guardrails: ' + err.message, 'error');
  }
}

async function handleSaveGuardrails() {
  const topicsStr = document.getElementById('blocked-topics-input').value;
  const rolesStr = document.getElementById('disallowed-roles-input').value;

  const topicsBlocked = topicsStr.split(',').map((s) => s.trim()).filter(Boolean);
  const disallowedRoles = rolesStr.split(',').map((s) => s.trim()).filter(Boolean);

  try {
    await api.put('/api/qguide/guardrails', { topicsBlocked, disallowedRoles });
    showToast('Guardrails updated and audited', 'success');
    loadGuardrails();
  } catch (err) {
    showToast('Save guardrails failed: ' + err.message, 'error');
  }
}

async function handleTestGuardrail() {
  const topic = document.getElementById('test-topic-input').value.trim();
  const role = document.getElementById('test-role-select').value;
  const resultBox = document.getElementById('test-result-box');

  if (!topic) return showToast('Please enter a test topic / prompt', 'warning');

  try {
    const res = await api.post('/api/qguide/guardrails/test', { topic, role });
    resultBox.hidden = false;

    if (res.allowed) {
      resultBox.style.background = 'var(--success-soft)';
      resultBox.style.color = 'var(--success-ink)';
      resultBox.innerHTML = `<strong>✅ PASS</strong>: Prompt is permitted by current guardrail rules.`;
    } else {
      resultBox.style.background = 'var(--danger-soft)';
      resultBox.style.color = 'var(--danger-ink)';
      resultBox.innerHTML = `<strong>❌ BLOCKED</strong>: ${escapeHtml(res.reason || 'Blocked by guardrail rule.')}`;
    }
  } catch (err) {
    showToast('Guardrail test error: ' + err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', initQGuidePage);
