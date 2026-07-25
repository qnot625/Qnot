/**
 * Function 5 — renderTable(config)
 *
 * Generic table renderer supporting loading, empty, error, and populated states,
 * column rendering, and pagination.
 */

import { escapeHtml } from './format.js';

export function renderTable(config) {
  const {
    container,
    columns = [],
    data = [],
    loading = false,
    error = null,
    emptyMessage = 'No records found.',
    onRetry = null,
    pagination = null, // { page, totalPages, totalItems, onPageChange }
  } = config;

  const target = typeof container === 'string' ? document.querySelector(container) : container;
  if (!target) return;

  if (loading) {
    target.innerHTML = `
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              ${columns.map((col) => `<th class="${col.align || 'left'}">${escapeHtml(col.label)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${Array.from({ length: 5 }).map(() => `
              <tr class="skeleton-row">
                ${columns.map(() => `<td><div class="skeleton-pill"></div></td>`).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    return;
  }

  if (error) {
    target.innerHTML = `
      <div class="table-error-state">
        <div class="error-icon">⚠️</div>
        <p class="error-title">Failed to load data</p>
        <p class="error-message">${escapeHtml(typeof error === 'string' ? error : error.message || 'An error occurred.')}</p>
        ${onRetry ? `<button class="btn secondary sm retry-btn">Retry</button>` : ''}
      </div>
    `;
    if (onRetry) {
      target.querySelector('.retry-btn')?.addEventListener('click', onRetry);
    }
    return;
  }

  if (!data || data.length === 0) {
    target.innerHTML = `
      <div class="table-empty-state">
        <div class="empty-icon">📂</div>
        <p class="empty-message">${escapeHtml(emptyMessage)}</p>
      </div>
    `;
    return;
  }

  const headerHtml = columns.map((col) => `
    <th class="${col.align || 'left'}" ${col.width ? `style="width:${col.width}"` : ''}>
      ${escapeHtml(col.label)}
    </th>
  `).join('');

  const bodyHtml = data.map((row, rowIndex) => `
    <tr>
      ${columns.map((col) => {
        const align = col.align || 'left';
        let content = '';
        if (col.render) {
          content = col.render(row, rowIndex);
        } else if (col.key) {
          content = escapeHtml(row[col.key] ?? '—');
        }
        return `<td class="${align}">${content}</td>`;
      }).join('')}
    </tr>
  `).join('');

  let paginationHtml = '';
  if (pagination) {
    const { page = 1, totalPages = 1, totalItems = data.length } = pagination;
    paginationHtml = `
      <div class="table-pagination">
        <span class="pagination-info">Showing ${data.length} of ${totalItems} items</span>
        <div class="pagination-actions">
          <button class="btn secondary sm prev-page-btn" ${page <= 1 ? 'disabled' : ''}>Previous</button>
          <span class="page-num">Page ${page} of ${totalPages || 1}</span>
          <button class="btn secondary sm next-page-btn" ${page >= totalPages ? 'disabled' : ''}>Next</button>
        </div>
      </div>
    `;
  }

  target.innerHTML = `
    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>${headerHtml}</tr>
        </thead>
        <tbody>
          ${bodyHtml}
        </tbody>
      </table>
      ${paginationHtml}
    </div>
  `;

  if (pagination && pagination.onPageChange) {
    target.querySelector('.prev-page-btn')?.addEventListener('click', () => {
      if (pagination.page > 1) pagination.onPageChange(pagination.page - 1);
    });
    target.querySelector('.next-page-btn')?.addEventListener('click', () => {
      if (pagination.page < pagination.totalPages) pagination.onPageChange(pagination.page + 1);
    });
  }
}
