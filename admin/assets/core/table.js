/**
 * Function 5 — renderTable(config)
 *
 * One renderer for every table in the console, so all ten of them get the same
 * sticky header, sorting, pagination and — the part most easily skipped — the
 * same loading, empty and error states.
 *
 * Emits only class names defined in assets/admin.css. Pages must not restyle it.
 */

import { escapeHtml } from './format.js';

/**
 * @param {object} config
 * @param {string|Element} config.container
 * @param {Array} config.columns            [{ key, label, render(row), align, width, sortable }]
 * @param {Array} config.data
 * @param {boolean} [config.loading]
 * @param {Error|string|null} [config.error]
 * @param {string} [config.emptyMessage]
 * @param {string} [config.emptyHint]
 * @param {Function} [config.onRetry]
 * @param {object} [config.pagination]      { page, totalPages, totalItems, onPageChange }
 * @param {object} [config.sort]            { key, dir: 'asc'|'desc', onSortChange(key, dir) }
 * @param {Function} [config.onRowClick]    row => void
 * @param {string} [config.rowKey='id']
 */
export function renderTable(config) {
  const {
    container,
    columns = [],
    data = [],
    loading = false,
    error = null,
    emptyMessage = 'Nothing to show yet.',
    emptyHint = '',
    onRetry = null,
    pagination = null,
    sort = null,
    onRowClick = null,
    rowKey = 'id',
  } = config;

  const target = typeof container === 'string' ? document.querySelector(container) : container;
  if (!target) return;

  const head = () => `<thead><tr>${columns.map((col) => {
    const align = col.align === 'right' ? ' class="right"' : '';
    const width = col.width ? ` style="width:${col.width}"` : '';
    const sortable = col.sortable && sort;
    if (!sortable) return `<th${align}${width}>${escapeHtml(col.label)}</th>`;
    const active = sort.key === col.key;
    const ariaSort = active ? ` aria-sort="${sort.dir === 'desc' ? 'descending' : 'ascending'}"` : '';
    const arrow = active ? (sort.dir === 'desc' ? '↓' : '↑') : '↕';
    return `<th class="sortable${col.align === 'right' ? ' right' : ''}"${width}${ariaSort}
      data-sort-key="${escapeHtml(col.key)}" role="button" tabindex="0"
      >${escapeHtml(col.label)}<span class="sort-arrow" aria-hidden="true">${arrow}</span></th>`;
  }).join('')}</tr></thead>`;

  /* ---------------------------------------------------------- loading */
  if (loading) {
    target.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          ${head()}
          <tbody>
            ${Array.from({ length: 6 }).map(() => `<tr>${columns.map(() => `
              <td><div class="skeleton skeleton-text"></div></td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>`;
    return;
  }

  /* ------------------------------------------------------------ error */
  if (error) {
    const message = typeof error === 'string' ? error : (error.message || 'Something went wrong.');
    target.innerHTML = `
      <div class="state error">
        <div class="state-icon">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
               stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
        </div>
        <h4>Couldn't load this</h4>
        <p></p>
        ${onRetry ? '<button class="btn secondary sm js-retry">Try again</button>' : ''}
      </div>`;
    target.querySelector('.state p').textContent = message;
    if (onRetry) target.querySelector('.js-retry').addEventListener('click', onRetry);
    return;
  }

  /* ------------------------------------------------------------ empty */
  if (!data.length) {
    target.innerHTML = `
      <div class="state">
        <div class="state-icon">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
               stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
        </div>
        <h4></h4>
        ${emptyHint ? '<p></p>' : ''}
      </div>`;
    target.querySelector('.state h4').textContent = emptyMessage;
    if (emptyHint) target.querySelector('.state p').textContent = emptyHint;
    return;
  }

  /* -------------------------------------------------------- populated */
  const body = data.map((row) => {
    const cells = columns.map((col) => {
      const classes = [col.align === 'right' ? 'right' : '', col.cellClass || ''].filter(Boolean).join(' ');
      // col.render returns trusted markup; a bare key is escaped.
      const content = col.render ? col.render(row) : escapeHtml(row[col.key] ?? '—');
      return `<td${classes ? ` class="${classes}"` : ''}>${content}</td>`;
    }).join('');
    const id = row[rowKey] !== undefined ? ` data-row-id="${escapeHtml(row[rowKey])}"` : '';
    return `<tr${id}${onRowClick ? ' style="cursor:pointer"' : ''}>${cells}</tr>`;
  }).join('');

  let pager = '';
  if (pagination) {
    const { page = 1, totalPages = 1, totalItems = data.length } = pagination;
    const from = (page - 1) * (pagination.pageSize || data.length) + 1;
    const to = from + data.length - 1;
    pager = `
      <div class="pager">
        <span>Showing <strong>${from}–${to}</strong> of <strong>${totalItems}</strong></span>
        <div class="row">
          <button class="btn secondary sm js-prev" ${page <= 1 ? 'disabled' : ''}>Previous</button>
          <span class="nowrap">Page ${page} of ${totalPages || 1}</span>
          <button class="btn secondary sm js-next" ${page >= totalPages ? 'disabled' : ''}>Next</button>
        </div>
      </div>`;
  }

  target.innerHTML = `<div class="table-wrap"><table class="data">${head()}<tbody>${body}</tbody></table></div>${pager}`;

  /* ------------------------------------------------------ interactions */
  if (pagination?.onPageChange) {
    target.querySelector('.js-prev')?.addEventListener('click', () => {
      if (pagination.page > 1) pagination.onPageChange(pagination.page - 1);
    });
    target.querySelector('.js-next')?.addEventListener('click', () => {
      if (pagination.page < pagination.totalPages) pagination.onPageChange(pagination.page + 1);
    });
  }

  if (sort?.onSortChange) {
    target.querySelectorAll('th[data-sort-key]').forEach((th) => {
      const activate = () => {
        const key = th.dataset.sortKey;
        // Same column toggles direction; a new column starts ascending.
        const dir = sort.key === key && sort.dir === 'asc' ? 'desc' : 'asc';
        sort.onSortChange(key, dir);
      };
      th.addEventListener('click', activate);
      th.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); }
      });
    });
  }

  if (onRowClick) {
    target.querySelectorAll('tbody tr').forEach((tr) => {
      tr.addEventListener('click', (event) => {
        // Let buttons inside a row win over the row handler.
        if (event.target.closest('button, a, input, select')) return;
        const row = data.find((r) => String(r[rowKey]) === tr.dataset.rowId);
        if (row) onRowClick(row);
      });
    });
  }
}

/**
 * Shared "N of M" caption for toolbars above a table.
 */
export function resultCount(shown, total, noun = 'record') {
  const plural = total === 1 ? noun : `${noun}s`;
  return shown === total
    ? `${total} ${plural}`
    : `${shown} of ${total} ${plural}`;
}
