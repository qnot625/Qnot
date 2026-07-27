/**
 * Function 22 — subscription and invoices.
 *
 * GET /api/billing returns { organization, subscription, plans, invoices, totals }.
 * The subscription fields are plan, planLabel, priceCents, seats, seatsUsed,
 * seatsRemaining, maxSeats, maxBranches, renewsAt, overSeatLimit — note
 * `seatsUsed` (not activeUsers) and that `seats` is what the org bought while
 * `maxSeats` is the plan's ceiling.
 *
 * PATCH /api/billing/subscription takes `seats`; sending `maxSeats` is ignored,
 * which is why seat changes previously appeared to succeed and did nothing.
 */

import { api } from '../core/api.js';
import { initSession, hasCapability } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal } from '../core/modal.js';
import { fmtMoney, fmtDate, statusChip, escapeHtml, fmtNumber } from '../core/format.js';

let billing = null;

export async function initBillingPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('billing');

  if (!hasCapability('billing.write')) {
    document.getElementById('change-plan-btn')?.classList.add('hidden');
  }
  document.getElementById('change-plan-btn')?.addEventListener('click', openChangePlanModal);

  await load();
}

async function load() {
  const kpis = document.getElementById('billing-kpis');
  kpis.innerHTML = '<div class="kpi-card"><div class="skeleton skeleton-row"></div></div>'.repeat(4);

  try {
    billing = await api.get('/api/billing', { toastError: false });
  } catch (err) {
    kpis.innerHTML = '';
    const state = document.createElement('div');
    state.className = 'state error';
    state.innerHTML = '<div class="state-icon">!</div><h4>Couldn\'t load billing</h4><p></p><button class="btn secondary sm js-retry">Try again</button>';
    state.querySelector('p').textContent = err.message;
    state.querySelector('.js-retry').addEventListener('click', load);
    kpis.appendChild(state);
    return;
  }

  const sub = billing.subscription || {};
  const org = billing.organization || {};
  const totals = billing.totals || {};

  document.getElementById('billing-org').textContent = org.name
    ? `${org.name} · ${sub.planLabel || sub.plan}`
    : (sub.planLabel || sub.plan || '');

  // Seat overage is a real state the API reports; surface it rather than hiding it.
  const alert = document.getElementById('billing-alert');
  if (sub.overSeatLimit) {
    alert.hidden = false;
    alert.className = 'inline-error mb-4';
    alert.textContent = `You have ${sub.seatsUsed} active users but only ${sub.seats} seats. Add seats or suspend users to get back within your licence.`;
  } else {
    alert.hidden = true;
  }

  kpis.innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">Current plan</span>
      <span class="kpi-value">${escapeHtml(sub.planLabel || sub.plan || '—')}</span>
      <span class="kpi-foot">${escapeHtml(fmtMoney(sub.priceCents, 'USD'))} per month</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Seats used</span>
      <span class="kpi-value">${fmtNumber(sub.seatsUsed)}<span class="unit">/ ${fmtNumber(sub.seats)}</span></span>
      <span class="kpi-foot">${fmtNumber(sub.seatsRemaining)} available · plan allows ${fmtNumber(sub.maxSeats)}</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Organization status</span>
      <span class="kpi-value" style="font-size:1.2rem">${statusChip(org.status)}</span>
      <span class="kpi-foot">Plan allows ${fmtNumber(sub.maxBranches)} branch(es)</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Outstanding</span>
      <span class="kpi-value">${escapeHtml(fmtMoney(totals.openCents, 'USD'))}</span>
      <span class="kpi-foot">
        ${escapeHtml(fmtMoney(totals.paidCents, 'USD'))} paid to date
        ${sub.renewsAt ? ` · renews ${escapeHtml(fmtDate(sub.renewsAt))}` : ''}
      </span>
    </div>`;

  renderTable({
    container: document.getElementById('invoices-table'),
    data: billing.invoices || [],
    emptyMessage: 'No invoices yet',
    emptyHint: 'Invoices appear here at the end of each billing period.',
    columns: [
      { key: 'number', label: 'Invoice', render: (i) => `<span class="code">${escapeHtml(i.number)}</span>` },
      // The date field is issuedAt, not `date`.
      { key: 'issuedAt', label: 'Issued', render: (i) => escapeHtml(fmtDate(i.issuedAt)) },
      {
        key: 'periodStart', label: 'Period',
        render: (i) => `<span class="fine-print">${escapeHtml(fmtDate(i.periodStart))} – ${escapeHtml(fmtDate(i.periodEnd))}</span>`,
      },
      { key: 'amountCents', label: 'Amount', align: 'right', render: (i) => escapeHtml(fmtMoney(i.amountCents, i.currency)) },
      { key: 'status', label: 'Status', render: (i) => statusChip(i.status) },
      {
        key: 'paidAt', label: 'Paid',
        render: (i) => (i.paidAt ? escapeHtml(fmtDate(i.paidAt)) : '<span class="muted">—</span>'),
      },
    ],
  });
}

function openChangePlanModal() {
  const sub = billing?.subscription || {};
  const plans = billing?.plans || [];

  const wrap = document.createElement('div');
  wrap.className = 'form-grid';
  wrap.innerHTML = `
    <div class="field">
      <label for="plan-select">Plan</label>
      <select class="select" id="plan-select">
        ${plans.map((p) => `<option value="${escapeHtml(p.key)}"${p.key === sub.plan ? ' selected' : ''}>
          ${escapeHtml(p.label)} — ${escapeHtml(fmtMoney(p.priceCents, 'USD'))}/mo, up to ${p.maxSeats} seats and ${p.maxBranches} branch(es)
        </option>`).join('')}
      </select>
      <span class="hint" id="plan-hint"></span>
    </div>
    <div class="field">
      <label for="seats-input">Seats</label>
      <input class="input" type="number" id="seats-input" value="${sub.seats ?? 10}" min="1">
      <span class="hint">
        ${fmtNumber(sub.seatsUsed)} in use. You cannot drop below that, or above the plan's ceiling.
      </span>
    </div>`;

  const hint = wrap.querySelector('#plan-hint');
  const syncHint = () => {
    const chosen = plans.find((p) => p.key === wrap.querySelector('#plan-select').value);
    hint.textContent = chosen
      ? `Caps at ${chosen.maxSeats} seats and ${chosen.maxBranches} branch(es).`
      : '';
  };
  wrap.querySelector('#plan-select').addEventListener('change', syncHint);
  syncHint();

  openModal({
    title: 'Change plan or seats',
    body: wrap,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: 'Save',
        variant: 'primary',
        onClick: async () => {
          const seats = Number(wrap.querySelector('#seats-input').value);
          if (!Number.isInteger(seats) || seats < 1) throw new Error('Seats must be a whole number of at least 1.');
          // The field is `seats`.
          const res = await api.patch('/api/billing/subscription', {
            plan: wrap.querySelector('#plan-select').value,
            seats,
          }, { toastError: false });
          showToast(`Now on ${res.planLabel} with ${res.seats} seat(s)`, 'success');
          await load();
        },
      },
    ],
  });
}

document.addEventListener('DOMContentLoaded', initBillingPage);
