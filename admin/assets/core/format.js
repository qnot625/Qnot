/**
 * Shared formatting helpers. Exists so no page invents its own date or money
 * formatting — inconsistent formatting is the fastest way to make an admin
 * console feel unfinished.
 */

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const DATE_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const TIME_FMT = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const DATETIME_FMT = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export const fmtDate = (iso) => (iso ? DATE_FMT.format(new Date(iso)) : '—');
export const fmtTime = (iso) => (iso ? TIME_FMT.format(new Date(iso)) : '—');
export const fmtDateTime = (iso) => (iso ? DATETIME_FMT.format(new Date(iso)) : '—');

/** "3 mins ago" / "in 2 hours" — the unit an ops console actually reads in. */
export function fmtRelative(iso) {
  if (!iso) return '—';
  const diffMs = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const units = [
    ['year', 31536000000], ['month', 2592000000], ['day', 86400000],
    ['hour', 3600000], ['minute', 60000], ['second', 1000],
  ];
  for (const [unit, ms] of units) {
    if (abs >= ms || unit === 'second') {
      const value = Math.round(diffMs / ms);
      return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(value, unit);
    }
  }
  return '—';
}

export function fmtMinutes(minutes) {
  if (minutes === null || minutes === undefined) return '—';
  const n = Math.round(Number(minutes));
  if (n < 60) return `${n}m`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function fmtMoney(cents, currency = 'USD') {
  if (cents === null || cents === undefined) return '—';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency, maximumFractionDigits: 0,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export const fmtNumber = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat().format(n));
export const fmtPercent = (n) => (n === null || n === undefined ? '—' : `${n}%`);

/** Turns a snake_case status into "Snake case" for display. */
export const humanise = (value) => String(value ?? '')
  .replace(/_/g, ' ')
  .replace(/^./, (c) => c.toUpperCase());

export function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || '?';
}

/** Deterministic avatar colour so the same person is always the same colour. */
const AVATAR_COLOURS = ['#6c3ce9', '#2563eb', '#d97706', '#059669', '#db2777', '#4b5563', '#0891b2', '#7c3aed'];
export function avatarColour(seed) {
  let hash = 0;
  for (const char of String(seed || '')) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return AVATAR_COLOURS[hash % AVATAR_COLOURS.length];
}

export function statusChip(status, label) {
  const key = String(status ?? '').toLowerCase();
  return `<span class="status-chip ${escapeHtml(key)}">${escapeHtml(label ?? humanise(status))}</span>`;
}

export function roleBadge(role, label) {
  return `<span class="role-badge ${escapeHtml(role)}">${escapeHtml(label ?? humanise(role))}</span>`;
}

export function avatar(name, { small = false } = {}) {
  return `<span class="avatar${small ? ' sm' : ''}" style="background:${avatarColour(name)}" aria-hidden="true">${escapeHtml(initials(name))}</span>`;
}

export function userCell(name, sub) {
  return `<div class="cell-user">${avatar(name, { small: true })}
    <div class="cell-user-info"><strong>${escapeHtml(name ?? '—')}</strong>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</div>
  </div>`;
}

/** ISO date for <input type="date">. */
export const toDateInput = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');

export function delta(pct, goodDirection = 'up') {
  if (pct === null || pct === undefined) return '';
  if (pct === 0) return '<span class="delta flat">no change</span>';
  const rising = pct > 0;
  const good = goodDirection === 'up' ? rising : !rising;
  const arrow = rising ? '▲' : '▼';
  return `<span class="delta ${good ? 'up' : 'down'}">${arrow} ${Math.abs(pct)}%</span>`;
}
