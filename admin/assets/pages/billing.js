/**
 * Billing & Subscriptions Page Controller (fn 22)
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { renderTable } from '../core/table.js';
import { showToast } from '../core/toast.js';
import { openModal } from '../core/modal.js';
import { fmtMoney, fmtDateTime, statusChip, escapeHtml } from '../core/format.js';

let billingData = null;

export async function initBillingPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('billing');

  loadBilling();

  document.getElementById('change-plan-btn')?.addEventListener('click', openChangePlanModal);
}

async function loadBilling() {
  const host = document.getElementById('billing-content');
  if (!host) return;

  try {
    billingData = await api.get('/api/billing');
    const { subscription = {}, invoices = [] } = billingData;

    document.getElementById('plan-name').textContent = subscription.planName || subscription.plan || 'Free Tier';
    document.getElementById('plan-status').innerHTML = statusChip(subscription.status || 'active', subscription.status || 'active');
    document.getElementById('active-seats').textContent = `${subscription.activeUsers || 0} / ${subscription.maxSeats || 10} Seats`;
    document.getElementById('branch-count').textContent = `${subscription.activeBranches || 0} / ${subscription.maxBranches || 2} Branches`;

    const invoicesContainer = document.getElementById('invoices-table');
    if (invoicesContainer) {
      renderTable({
        container: invoicesContainer,
        columns: [
          { label: 'Invoice #', key: 'number' },
          { label: 'Date', render: (inv) => fmtDateTime(inv.date) },
          { label: 'Amount', render: (inv) => fmtMoney(inv.amountCents, inv.currency) },
          { label: 'Status', render: (inv) => statusChip(inv.status, inv.status) },
        ],
        data: invoices,
        emptyMessage: 'No past invoices available.',
      });
    }
  } catch (err) {
    showToast('Failed to load billing details: ' + err.message, 'error');
  }
}

function openChangePlanModal() {
  const sub = billingData?.subscription || {};

  const body = `
    <div class="form-group">
      <label>Select Plan</label>
      <select id="plan-select" class="control">
        <option value="starter" ${sub.plan === 'starter' ? 'selected' : ''}>Starter (Up to 10 seats, 2 branches)</option>
        <option value="growth" ${sub.plan === 'growth' ? 'selected' : ''}>Growth (Up to 50 seats, 10 branches)</option>
        <option value="enterprise" ${sub.plan === 'enterprise' ? 'selected' : ''}>Enterprise (Unlimited seats & branches)</option>
      </select>
    </div>
    <div class="form-group">
      <label>Allocated Seats</label>
      <input type="number" id="seats-input" value="${sub.maxSeats || 10}" min="${sub.activeUsers || 1}">
    </div>
  `;

  openModal({
    title: 'Manage Subscription Plan',
    body,
    actions: [
      {
        label: 'Update Plan',
        variant: 'primary',
        onClick: async ({ setBusy, showError, close }) => {
          const plan = document.getElementById('plan-select').value;
          const seats = parseInt(document.getElementById('seats-input').value, 10);

          setBusy(true);
          try {
            await api.patch('/api/billing/subscription', { plan, maxSeats: seats });
            showToast('Subscription plan updated', 'success');
            close();
            loadBilling();
          } catch (err) {
            showError(err.message);
            setBusy(false);
          }
        },
      },
    ],
  });
}

document.addEventListener('DOMContentLoaded', initBillingPage);
