/**
 * Overview / Dashboard Page Controller
 */

import { api } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import { fmtNumber, fmtPercent, fmtMinutes, humanise, statusChip, escapeHtml } from '../core/format.js';

export async function initIndexPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('index');

  loadKpiStrip();
  loadTrendChart('tickets');
  loadSystemHealth();

  document.getElementById('trend-metric-select')?.addEventListener('change', (e) => {
    loadTrendChart(e.target.value);
  });
}

async function loadKpiStrip() {
  const host = document.getElementById('kpi-strip');
  if (!host) return;

  try {
    const res = await api.get('/api/analytics/kpis');
    const { kpis = {} } = res;

    const cards = [
      { key: 'active_tickets', label: 'Active Tickets', val: fmtNumber(kpis.active_tickets?.value), delta: kpis.active_tickets?.delta },
      { key: 'completed_today', label: 'Completed Today', val: fmtNumber(kpis.completed_today?.value), delta: kpis.completed_today?.delta },
      { key: 'avg_wait_min', label: 'Avg Wait Time', val: fmtMinutes(kpis.avg_wait_min?.value), delta: kpis.avg_wait_min?.delta },
      { key: 'no_show_rate', label: 'No-Show Rate', val: fmtPercent(kpis.no_show_rate?.value), delta: kpis.no_show_rate?.delta },
      { key: 'satisfaction', label: 'CSAT Rating', val: kpis.satisfaction?.value ? `${kpis.satisfaction.value}/5` : '—', delta: kpis.satisfaction?.delta },
      { key: 'active_staff', label: 'Staff On Duty', val: fmtNumber(kpis.active_staff?.value), delta: kpis.active_staff?.delta },
    ];

    host.innerHTML = cards.map((c) => `
      <div class="panel kpi-card">
        <div class="muted caption">${escapeHtml(c.label)}</div>
        <div style="font-size: 1.6rem; font-weight: 700; margin: 4px 0;">${c.val}</div>
        ${c.delta !== undefined && c.delta !== null ? `
          <div style="font-size: 0.78rem; color: ${c.delta >= 0 ? 'var(--success)' : 'var(--danger)'};">
            ${c.delta >= 0 ? '▲ +' : '▼ '}${c.delta}% vs last week
          </div>
        ` : ''}
      </div>
    `).join('');
  } catch (err) {
    host.innerHTML = `<div class="panel inline-error">Failed to load KPIs: ${escapeHtml(err.message)}</div>`;
  }
}

async function loadTrendChart(metric) {
  const host = document.getElementById('trend-chart-container');
  if (!host) return;

  try {
    const res = await api.get(`/api/analytics/trend?metric=${encodeURIComponent(metric)}`);
    const series = res.series || [];

    if (series.length === 0) {
      host.innerHTML = '<div class="muted">No data available for this trend period.</div>';
      return;
    }

    const maxVal = Math.max(...series.map((s) => s.value), 1);

    // Simple, responsive SVG trend line / bar chart
    const svgWidth = 600;
    const svgHeight = 180;
    const barWidth = Math.max(12, Math.floor(svgWidth / series.length) - 8);

    const barsHtml = series.map((pt, i) => {
      const h = Math.round((pt.value / maxVal) * (svgHeight - 40));
      const x = i * (svgWidth / series.length) + 10;
      const y = svgHeight - 25 - h;
      return `
        <rect x="${x}" y="${y}" width="${barWidth}" height="${h}" rx="4" fill="var(--purple)" opacity="0.85">
          <title>${pt.label || pt.date}: ${pt.value}</title>
        </rect>
        <text x="${x + barWidth / 2}" y="${svgHeight - 8}" font-size="10" text-anchor="middle" fill="var(--muted)">
          ${escapeHtml(String(pt.label || pt.date).slice(-5))}
        </text>
      `;
    }).join('');

    host.innerHTML = `
      <svg viewBox="0 0 ${svgWidth} ${svgHeight}" style="width: 100%; height: auto;">
        ${barsHtml}
      </svg>
    `;
  } catch (err) {
    host.innerHTML = `<div class="inline-error">Failed to render trend chart: ${escapeHtml(err.message)}</div>`;
  }
}

async function loadSystemHealth() {
  const host = document.getElementById('system-health-panel');
  if (!host) return;

  try {
    const res = await api.get('/api/system/health');
    const { status, checks = [], version, uptimeSec } = res;

    const checksHtml = checks.map((chk) => `
      <div style="display: flex; align-items: center; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--border);">
        <div>
          <strong>${escapeHtml(chk.name)}</strong>
          ${chk.details ? `<div class="caption muted">${escapeHtml(chk.details)}</div>` : ''}
        </div>
        ${statusChip(chk.status, chk.status)}
      </div>
    `).join('');

    host.innerHTML = `
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
        <h3>System Health & Operations</h3>
        <div>Overall Status: ${statusChip(status, status)}</div>
      </div>
      <div style="display: grid; gap: 4px;">
        ${checksHtml}
      </div>
      <div class="caption muted" style="margin-top: 12px;">
        Version: ${escapeHtml(version || '1.0.0')} &bull; Uptime: ${Math.floor((uptimeSec || 0) / 60)} minutes
      </div>
    `;
  } catch (err) {
    host.innerHTML = `<div class="panel inline-error">Failed to fetch health check: ${escapeHtml(err.message)}</div>`;
  }
}

document.addEventListener('DOMContentLoaded', initIndexPage);
