/**
 * Overview page — functions 33 (KPI strip + breakdown), 34 (trend chart)
 * and 38 (system health).
 *
 * Every number here comes from the API. Nothing is defaulted to a plausible
 * looking constant: if a value is missing it renders as "—", because a
 * fabricated metric on a dashboard is worse than an obviously absent one.
 */

import { api, qs } from '../core/api.js';
import { initSession } from '../core/session.js';
import { renderAppShell } from '../core/shell.js';
import {
  fmtNumber, fmtPercent, fmtMinutes, escapeHtml, delta as fmtDelta,
} from '../core/format.js';

let rangeDays = 30;
let currentMetric = 'appointments';

export async function initIndexPage() {
  const user = await initSession();
  if (!user) return;
  renderAppShell('index');

  const rangeSelect = document.getElementById('range-select');
  rangeSelect?.addEventListener('change', () => {
    rangeDays = Number(rangeSelect.value) || 30;
    loadKpiStrip();
    loadTrend();
    loadBreakdown();
  });

  document.getElementById('trend-metric-select')?.addEventListener('change', (event) => {
    currentMetric = event.target.value;
    loadTrend();
  });

  // Independent panels, so one failure doesn't blank the page.
  loadKpiStrip();
  loadTrend();
  loadBreakdown();
  loadSystemHealth();
}

const skeletonCards = (n) => Array.from({ length: n })
  .map(() => '<div class="kpi-card"><div class="skeleton skeleton-text" style="width:60%"></div><div class="skeleton skeleton-row" style="margin:10px 0 0;width:40%"></div></div>')
  .join('');

const panelError = (message, onRetry) => {
  const wrap = document.createElement('div');
  wrap.className = 'state error';
  wrap.innerHTML = `
    <div class="state-icon">!</div>
    <h4>Couldn't load this</h4>
    <p></p>
    <button class="btn secondary sm js-retry">Try again</button>`;
  wrap.querySelector('p').textContent = message;
  wrap.querySelector('.js-retry').addEventListener('click', onRetry);
  return wrap;
};

/* ============================================================ function 33 */

/** Formats a KPI according to the `format` the server declares for it. */
function formatKpi(kpi) {
  if (kpi.value === null || kpi.value === undefined) return '—';
  switch (kpi.format) {
    case 'percent': return fmtPercent(kpi.value);
    case 'minutes': return fmtMinutes(kpi.value);
    default: return fmtNumber(kpi.value);
  }
}

async function loadKpiStrip() {
  const host = document.getElementById('kpi-strip');
  if (!host) return;
  host.innerHTML = skeletonCards(6);

  let res;
  try {
    res = await api.get(`/api/analytics/kpis${qs({ days: rangeDays })}`, { toastError: false });
  } catch (err) {
    host.innerHTML = '';
    host.appendChild(panelError(err.message, loadKpiStrip));
    return;
  }

  host.innerHTML = (res.kpis || []).map((kpi) => `
    <div class="kpi-card">
      <span class="kpi-label">${escapeHtml(kpi.label)}</span>
      <span class="kpi-value">${formatKpi(kpi)}</span>
      <span class="kpi-foot">
        ${fmtDelta(kpi.deltaPct, kpi.goodDirection || 'up')}
        <span>${escapeHtml(kpi.hint || '')}</span>
      </span>
    </div>`).join('');
}

async function loadBreakdown() {
  const hoursHost = document.getElementById('breakdown-hours');
  const servicesHost = document.getElementById('breakdown-services');
  if (!hoursHost || !servicesHost) return;

  hoursHost.innerHTML = '<div class="skeleton skeleton-row"></div>';
  servicesHost.innerHTML = '<div class="skeleton skeleton-row"></div>';

  let res;
  try {
    res = await api.get(`/api/analytics/breakdown${qs({ days: rangeDays })}`, { toastError: false });
  } catch (err) {
    hoursHost.innerHTML = '';
    hoursHost.appendChild(panelError(err.message, loadBreakdown));
    servicesHost.innerHTML = '';
    return;
  }

  // Only show trading hours — a 24-row list of mostly zeros reads as noise.
  const hours = (res.byHour || []).filter((h) => h.hour >= 6 && h.hour <= 21);
  const peak = Math.max(...hours.map((h) => h.count), 1);
  hoursHost.innerHTML = hours.some((h) => h.count)
    ? `<div class="bar-rows">${hours.map((h) => `
        <div class="bar-row">
          <span class="mono">${String(h.hour).padStart(2, '0')}:00</span>
          <span class="track"><span class="fill" style="width:${Math.round((h.count / peak) * 100)}%"></span></span>
          <span class="val">${h.count}</span>
        </div>`).join('')}</div>
       ${res.busiestHour ? `<p class="fine-print mt-3">Peak demand at <strong>${escapeHtml(res.busiestHour)}</strong>.</p>` : ''}`
    : '<div class="state"><h4>No appointments in this period</h4></div>';

  const services = res.byService || [];
  const topCount = Math.max(...services.map((s) => s.count), 1);
  servicesHost.innerHTML = services.length
    ? `<div class="bar-rows">${services.slice(0, 8).map((s) => `
        <div class="bar-row">
          <span>${escapeHtml(s.label)}</span>
          <span class="track"><span class="fill" style="width:${Math.round((s.count / topCount) * 100)}%"></span></span>
          <span class="val">${s.count}</span>
        </div>`).join('')}</div>`
    : '<div class="state"><h4>No service data yet</h4></div>';
}

/* ============================================================ function 34 */

async function loadTrend() {
  const host = document.getElementById('trend-chart-container');
  if (!host) return;
  host.innerHTML = '<div class="skeleton" style="height:190px"></div>';

  let res;
  try {
    res = await api.get(`/api/analytics/trend${qs({ metric: currentMetric, days: rangeDays })}`, { toastError: false });
  } catch (err) {
    host.innerHTML = '';
    host.appendChild(panelError(err.message, loadTrend));
    return;
  }

  // Populate the metric picker from the server's own list, so an option can
  // never drift out of the set the API accepts.
  const select = document.getElementById('trend-metric-select');
  if (select && !select.options.length && res.metrics) {
    select.innerHTML = res.metrics
      .map((m) => `<option value="${escapeHtml(m.key)}"${m.key === currentMetric ? ' selected' : ''}>${escapeHtml(m.label)}</option>`)
      .join('');
  }

  const series = res.series || [];
  if (!series.length) {
    host.innerHTML = '<div class="state"><h4>No data in this period</h4></div>';
    return;
  }
  host.innerHTML = renderBarChart(series, res);
}

/** Inline SVG bar chart — avoids pulling in a charting dependency. */
function renderBarChart(series, meta) {
  const W = 640;
  const H = 200;
  const padL = 34;
  const padB = 26;
  const padT = 10;
  const max = Math.max(...series.map((p) => p.value), 1);
  const plotW = W - padL - 8;
  const plotH = H - padB - padT;
  const slot = plotW / series.length;
  const barW = Math.max(3, Math.min(26, slot - 3));

  // Label every nth bar so the axis never turns into a smear.
  const step = Math.ceil(series.length / 10);

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const y = padT + plotH - frac * plotH;
    return `<line class="grid-line" x1="${padL}" y1="${y}" x2="${W}" y2="${y}"></line>
            <text class="axis-label" x="${padL - 6}" y="${y + 3}" text-anchor="end">${Math.round(max * frac)}</text>`;
  }).join('');

  const bars = series.map((point, i) => {
    const h = Math.round((point.value / max) * plotH);
    const x = padL + i * slot + (slot - barW) / 2;
    const y = padT + plotH - h;
    const label = `${point.date}: ${point.value}`;
    return `<rect class="bar" x="${x}" y="${y}" width="${barW}" height="${Math.max(h, 1)}"><title>${escapeHtml(label)}</title></rect>
      ${i % step === 0 ? `<text class="axis-label" x="${x + barW / 2}" y="${H - 8}" text-anchor="middle">${escapeHtml(point.date.slice(5))}</text>` : ''}`;
  }).join('');

  const stats = meta.stats || {};
  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img"
         aria-label="${escapeHtml(meta.metricLabel || 'Trend')} over ${meta.rangeDays} days">
      ${gridLines}${bars}
    </svg>
    <div class="chart-legend mt-3">
      <span><strong>${escapeHtml(meta.metricLabel || '')}</strong></span>
      ${stats.total !== null && stats.total !== undefined ? `<span>Total ${fmtNumber(stats.total)}</span>` : ''}
      <span>Peak ${fmtNumber(stats.max)}</span>
      <span>Average ${fmtNumber(stats.avg)}</span>
    </div>`;
}

/* ============================================================ function 38 */

async function loadSystemHealth() {
  const host = document.getElementById('system-health-panel');
  if (!host) return;
  host.innerHTML = '<div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div>';

  let res;
  try {
    res = await api.get('/api/system/health', { toastError: false });
  } catch (err) {
    host.innerHTML = '';
    host.appendChild(panelError(err.message, loadSystemHealth));
    return;
  }

  const runtime = res.runtime || {};
  const counts = res.counts || {};
  const uptimeMins = Math.floor((runtime.uptimeSeconds || 0) / 60);

  host.innerHTML = `
    <div class="panel-head">
      <h3 class="mb-0">System health</h3>
      <span class="status-chip ${escapeHtml(res.status || 'ok')}">
        <span class="dot"></span>${escapeHtml(res.label || res.status || 'Unknown')}
      </span>
    </div>

    <div>
      ${(res.checks || []).map((check) => `
        <div class="health-row">
          <span class="health-dot ${escapeHtml(check.status)}"></span>
          <div class="health-row-body">
            <strong>${escapeHtml(check.label)}</strong>
            <small>${escapeHtml(check.detail || '')}</small>
          </div>
        </div>`).join('')}
    </div>

    <dl class="kv mt-4">
      <dt>Node</dt><dd class="mono">${escapeHtml(runtime.node || '—')}</dd>
      <dt>Uptime</dt><dd class="mono">${uptimeMins ? `${uptimeMins} min` : '<1 min'}</dd>
      <dt>Memory</dt><dd class="mono">${runtime.rssMb ? `${runtime.rssMb} MB` : '—'}</dd>
      <dt>Active sessions</dt><dd class="mono">${fmtNumber(counts.activeSessions)}</dd>
      <dt>Audit entries</dt><dd class="mono">${fmtNumber(counts.auditEntries)}</dd>
    </dl>`;
}

document.addEventListener('DOMContentLoaded', initIndexPage);
