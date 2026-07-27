/**
 * Functions 39 and 40 — Q-Guide usage/cost and guardrails.
 *
 * Contract points this page previously inverted or invented:
 *  - the key flag is `geminiKeyConfigured`, not `keyPresent`
 *  - usage lives under `totals` and `today` ({ requests, tokens, tokenBudget,
 *    budgetUsedPct, overBudget }); there is no todayCostCents or budgetCapCents,
 *    so those were being displayed as fabricated zeros against a made-up cap
 *  - guardrails use **allowedRoles** (an allow-list). The old code read and wrote
 *    `disallowedRoles`, which is the opposite meaning, and `topicsBlocked`
 *    instead of `blockedTopics` — so saving changed nothing
 *  - the test endpoint takes `question`, not `topic`, and answers with a
 *    `reasons` array
 *
 * This page governs and reports on the assistant. It never calls Gemini itself.
 */

import { api, qs } from '../core/api.js';
import { initSession, getCurrentUser, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { statusChip, fmtMoney, fmtNumber, escapeHtml } from '../core/format.js';

let rangeDays = 30;
let guardrails = null;
let roles = [];
let canWrite = false;

export async function initQGuidePage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('qguide');

  canWrite = hasCapability('qguide.write');
  if (!canWrite) document.getElementById('save-guardrails-btn')?.classList.add('hidden');

  document.getElementById('qg-range')?.addEventListener('change', (e) => {
    rangeDays = Number(e.target.value) || 30;
    loadUsage();
  });
  document.getElementById('save-guardrails-btn')?.addEventListener('click', saveGuardrails);
  document.getElementById('test-guardrail-btn')?.addEventListener('click', runTest);

  await Promise.all([loadUsage(), loadGuardrails()]);

  // The server gates this on the orgs.read capability, so mirror that rather
  // than checking for the superadmin role.
  if (hasCapability('orgs.read')) loadByOrg();
}

function showKeyNote(configured) {
  const note = document.getElementById('qg-key-note');
  if (!note) return;
  note.hidden = false;
  note.className = configured ? 'inline-note ok mb-4' : 'inline-note mb-4';
  note.textContent = configured
    ? 'GEMINI_API_KEY is configured — Q-Guide can answer questions.'
    : 'GEMINI_API_KEY is not set, so Q-Guide cannot answer anything right now. Usage below is historical, and the guardrails you set here will apply once a key is configured.';
}

/* ============================================================ function 39 */

async function loadUsage() {
  const host = document.getElementById('qguide-usage-panel');
  host.innerHTML = '<div class="kpi-card"><div class="skeleton skeleton-row"></div></div>'.repeat(4);

  let res;
  try {
    res = await api.get(`/api/qguide/usage${qs({ days: rangeDays })}`, { toastError: false });
  } catch (err) {
    host.innerHTML = '';
    const state = document.createElement('div');
    state.className = 'state error';
    state.innerHTML = '<div class="state-icon">!</div><h4>Couldn\'t load usage</h4><p></p><button class="btn secondary sm js-retry">Try again</button>';
    state.querySelector('p').textContent = err.message;
    state.querySelector('.js-retry').addEventListener('click', loadUsage);
    host.appendChild(state);
    return;
  }

  showKeyNote(res.geminiKeyConfigured);

  const t = res.totals || {};
  const today = res.today || {};

  host.innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">Requests</span>
      <span class="kpi-value">${fmtNumber(t.requests)}</span>
      <span class="kpi-foot">${fmtNumber(t.avgRequestsPerDay)} per day on average</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Tokens</span>
      <span class="kpi-value">${fmtNumber(t.tokens)}</span>
      <span class="kpi-foot">${fmtNumber(t.avgTokensPerRequest)} per request</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Cost</span>
      <span class="kpi-value">${escapeHtml(fmtMoney(t.costCents, 'USD'))}</span>
      <span class="kpi-foot">over the last ${res.rangeDays} days</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Today's budget</span>
      <span class="kpi-value">${today.budgetUsedPct === null || today.budgetUsedPct === undefined ? '—' : `${today.budgetUsedPct}%`}</span>
      <span class="kpi-foot">
        ${fmtNumber(today.tokens)} of ${fmtNumber(today.tokenBudget)} tokens
        ${today.overBudget ? '<strong class="danger-ink">· over budget</strong>' : ''}
      </span>
    </div>`;

  renderUsageChart(res.series || []);
}

/** Simple inline SVG bars; keeps the page dependency-free. */
function renderUsageChart(series) {
  const host = document.getElementById('qg-usage-chart');
  if (!series.length) {
    host.innerHTML = '<div class="state"><h4>No usage recorded in this period</h4></div>';
    return;
  }

  const W = 640;
  const H = 170;
  const padL = 40;
  const padB = 24;
  const max = Math.max(...series.map((p) => p.requests), 1);
  const plotW = W - padL - 8;
  const plotH = H - padB - 8;
  const slot = plotW / series.length;
  const barW = Math.max(3, Math.min(24, slot - 3));
  const step = Math.ceil(series.length / 10);

  const grid = [0, 0.5, 1].map((frac) => {
    const y = 8 + plotH - frac * plotH;
    return `<line class="grid-line" x1="${padL}" y1="${y}" x2="${W}" y2="${y}"></line>
      <text class="axis-label" x="${padL - 6}" y="${y + 3}" text-anchor="end">${Math.round(max * frac)}</text>`;
  }).join('');

  const bars = series.map((p, i) => {
    const h = Math.round((p.requests / max) * plotH);
    const x = padL + i * slot + (slot - barW) / 2;
    return `<rect class="bar" x="${x}" y="${8 + plotH - h}" width="${barW}" height="${Math.max(h, 1)}">
        <title>${escapeHtml(`${p.date}: ${p.requests} requests, ${p.tokens} tokens`)}</title>
      </rect>
      ${i % step === 0 ? `<text class="axis-label" x="${x + barW / 2}" y="${H - 6}" text-anchor="middle">${escapeHtml(p.date.slice(5))}</text>` : ''}`;
  }).join('');

  host.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img"
    aria-label="Daily Q-Guide requests over ${series.length} days">${grid}${bars}</svg>`;
}

async function loadByOrg() {
  const panel = document.getElementById('qg-by-org-panel');
  let res;
  try {
    res = await api.get('/api/qguide/usage/by-org', { toastError: false });
  } catch {
    return; // not permitted, or nothing to show
  }
  panel.classList.remove('hidden');

  renderTable({
    container: document.getElementById('qg-by-org'),
    data: res.rows || [],
    emptyMessage: 'No cross-tenant usage recorded',
    columns: [
      { key: 'orgName', label: 'Organization', render: (r) => `<strong>${escapeHtml(r.orgName)}</strong>` },
      { key: 'requests', label: 'Requests', align: 'right', render: (r) => fmtNumber(r.requests) },
      { key: 'tokens', label: 'Tokens', align: 'right', render: (r) => fmtNumber(r.tokens) },
      { key: 'costCents', label: 'Cost', align: 'right', render: (r) => escapeHtml(fmtMoney(r.costCents, 'USD')) },
    ],
  });
}

/* ============================================================ function 40 */

async function loadGuardrails() {
  const host = document.getElementById('guardrails-editor');
  host.innerHTML = '<div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div>';

  let res;
  try {
    res = await api.get('/api/qguide/guardrails', { toastError: false });
  } catch (err) {
    host.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'inline-error';
    box.textContent = err.message;
    host.appendChild(box);
    return;
  }

  guardrails = res.guardrails || {};
  roles = res.roles || [];

  const roleSelect = document.getElementById('test-role-select');
  if (roleSelect) {
    roleSelect.innerHTML = roles
      .map((r) => `<option value="${escapeHtml(r.key)}"${r.key === getCurrentUser()?.role ? ' selected' : ''}>${escapeHtml(r.label)}</option>`)
      .join('');
  }

  host.innerHTML = `
    ${res.isDefault ? '<div class="inline-note mb-4">No guardrails have been saved yet — these are the shipped defaults.</div>' : ''}
    <div class="stack">
      <label class="switch">
        <input type="checkbox" id="gr-enabled" ${guardrails.enabled ? 'checked' : ''} ${canWrite ? '' : 'disabled'}>
        <span class="track"></span>
        <span>Q-Guide enabled for this organization</span>
      </label>

      <div class="field">
        <label>Roles allowed to use Q-Guide</label>
        <div class="stack" id="gr-roles">
          ${roles.map((r) => `
            <label class="list-item clickable">
              <span>${escapeHtml(r.label)}</span>
              <input type="checkbox" class="js-gr-role" value="${escapeHtml(r.key)}"
                     ${(guardrails.allowedRoles || []).includes(r.key) ? 'checked' : ''} ${canWrite ? '' : 'disabled'}>
            </label>`).join('')}
        </div>
        <span class="hint">This is an allow-list: unchecked roles cannot use the assistant.</span>
      </div>

      <div class="field">
        <label for="gr-topics">Blocked topics</label>
        <input class="input" type="text" id="gr-topics"
               value="${escapeHtml((guardrails.blockedTopics || []).join(', '))}"
               placeholder="patient diagnosis, staff salaries" ${canWrite ? '' : 'disabled'}>
        <span class="hint">Comma-separated. A question containing any of these is refused.</span>
      </div>

      <div class="field">
        <label for="gr-tokens">Daily token budget</label>
        <input class="input" type="number" id="gr-tokens" min="0" max="50000000"
               value="${guardrails.maxTokensPerDay ?? 200000}" ${canWrite ? '' : 'disabled'}>
      </div>

      <div class="field">
        <label for="gr-requests">Requests per user per day</label>
        <input class="input" type="number" id="gr-requests" min="0" max="10000"
               value="${guardrails.maxRequestsPerUserPerDay ?? 40}" ${canWrite ? '' : 'disabled'}>
      </div>

      <label class="switch">
        <input type="checkbox" id="gr-revenue" ${guardrails.exposeRevenue ? 'checked' : ''} ${canWrite ? '' : 'disabled'}>
        <span class="track"></span>
        <span>May discuss revenue figures</span>
      </label>

      <label class="switch">
        <input type="checkbox" id="gr-pii" ${guardrails.exposeCustomerPII ? 'checked' : ''} ${canWrite ? '' : 'disabled'}>
        <span class="track"></span>
        <span>May reveal customer personal data</span>
      </label>

      <div class="field">
        <label for="gr-note">System note</label>
        <textarea class="textarea" id="gr-note" rows="3" maxlength="2000"
                  placeholder="Standing instruction prepended to every conversation" ${canWrite ? '' : 'disabled'}>${escapeHtml(guardrails.systemNote || '')}</textarea>
      </div>
    </div>`;
}

async function saveGuardrails() {
  const btn = document.getElementById('save-guardrails-btn');
  btn.disabled = true;
  btn.textContent = 'Saving…';
  try {
    // Field names must be allowedRoles / blockedTopics.
    await api.put('/api/qguide/guardrails', {
      enabled: document.getElementById('gr-enabled').checked,
      allowedRoles: [...document.querySelectorAll('.js-gr-role:checked')].map((c) => c.value),
      blockedTopics: document.getElementById('gr-topics').value
        .split(',').map((s) => s.trim()).filter(Boolean),
      maxTokensPerDay: Number(document.getElementById('gr-tokens').value),
      maxRequestsPerUserPerDay: Number(document.getElementById('gr-requests').value),
      exposeRevenue: document.getElementById('gr-revenue').checked,
      exposeCustomerPII: document.getElementById('gr-pii').checked,
      systemNote: document.getElementById('gr-note').value,
    }, { toastError: false });
    showToast('Guardrails saved', 'success');
    await loadGuardrails();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save';
  }
}

async function runTest() {
  const question = document.getElementById('test-topic-input').value.trim();
  const role = document.getElementById('test-role-select').value;
  const box = document.getElementById('test-result-box');

  if (!question) return showToast('Enter a question to test', 'warn');

  try {
    // The endpoint's field is `question`.
    const res = await api.post('/api/qguide/guardrails/test', { question, role }, { toastError: false });
    box.hidden = false;
    box.className = res.allowed ? 'inline-note ok' : 'inline-error';
    box.innerHTML = res.allowed
      ? '<div><strong>Allowed</strong><div>Current guardrails permit this question.</div></div>'
      : `<div><strong>Blocked</strong><ul style="margin:6px 0 0;padding-left:18px">${
          (res.reasons || []).map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul></div>`;
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', initQGuidePage);
