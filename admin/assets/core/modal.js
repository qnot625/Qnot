/**
 * Functions 7 + 8 — openModal / closeModal / confirmDestructive
 *
 * Generalises the one-off invite-modal logic in frontend/src/main.js into a
 * reusable dialog: focus is trapped, Escape closes, backdrop click closes, and
 * focus returns to whatever opened it.
 */

const stack = [];

function trapFocus(card, event) {
  const focusable = card.querySelectorAll(
    'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
  );
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * Function 7 — openModal
 * @param {object} config
 * @param {string} config.title
 * @param {string} [config.description]
 * @param {string|Node} config.body        markup or node for the dialog body
 * @param {Array}  [config.actions]        [{ label, variant, onClick, closeAfter }]
 * @param {boolean}[config.wide=false]
 * @param {Function}[config.onClose]
 * @returns {{ close: Function, card: HTMLElement, setBusy: Function, showError: Function }}
 */
export function openModal(config) {
  const { title, description, body, actions = [], wide = false, onClose } = config;
  const previouslyFocused = document.activeElement;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', title);

  const card = document.createElement('div');
  card.className = `modal-card${wide ? ' wide' : ''}`;
  card.innerHTML = `
    <div class="modal-head">
      <div>
        <h3></h3>
        ${description ? '<p></p>' : ''}
      </div>
      <button class="modal-close" aria-label="Close dialog">&times;</button>
    </div>
    <div class="modal-body"></div>
    <div class="modal-error" hidden></div>
    <div class="modal-foot"></div>
  `;
  card.querySelector('h3').textContent = title;
  if (description) card.querySelector('.modal-head p').textContent = description;

  const bodyHost = card.querySelector('.modal-body');
  if (body instanceof Node) bodyHost.appendChild(body);
  else bodyHost.innerHTML = body ?? '';

  const errorHost = card.querySelector('.modal-error');
  const foot = card.querySelector('.modal-foot');

  const close = (reason = 'dismissed') => {
    const index = stack.indexOf(handle);
    if (index === -1) return;
    stack.splice(index, 1);
    document.removeEventListener('keydown', onKeydown, true);
    backdrop.remove();
    if (!stack.length) document.body.style.overflow = '';
    if (previouslyFocused?.focus) previouslyFocused.focus();
    onClose?.(reason);
  };

  const setBusy = (busy) => {
    foot.querySelectorAll('button').forEach((b) => { b.disabled = busy; });
    card.querySelector('.modal-close').disabled = busy;
  };

  const showError = (message) => {
    errorHost.hidden = !message;
    errorHost.className = message ? 'modal-error inline-error' : 'modal-error';
    errorHost.textContent = message || '';
    if (message) errorHost.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const handle = { close, card, setBusy, showError, backdrop };

  for (const action of actions) {
    const button = document.createElement('button');
    button.className = `btn ${action.variant || 'secondary'}`;
    button.textContent = action.label;
    button.addEventListener('click', async () => {
      showError('');
      if (!action.onClick) return close('action');
      setBusy(true);
      try {
        const result = await action.onClick(handle);
        // Returning false from onClick keeps the dialog open (e.g. validation failed).
        if (result !== false && action.closeAfter !== false) close('action');
      } catch (err) {
        showError(err?.message || 'Something went wrong.');
      } finally {
        if (backdrop.isConnected) setBusy(false);
      }
    });
    foot.appendChild(button);
  }

  function onKeydown(event) {
    if (stack[stack.length - 1] !== handle) return;
    if (event.key === 'Escape') { event.preventDefault(); close('escape'); }
    if (event.key === 'Tab') trapFocus(card, event);
  }

  card.querySelector('.modal-close').addEventListener('click', () => close('close-button'));
  backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) close('backdrop'); });

  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  stack.push(handle);
  document.addEventListener('keydown', onKeydown, true);

  // Focus the first real control, not the close button, when there is one.
  const target = card.querySelector('.modal-body input, .modal-body select, .modal-body textarea')
    || foot.querySelector('button')
    || card.querySelector('.modal-close');
  target?.focus();

  return handle;
}

/** Function 7 (pair) — closes the topmost dialog. */
export function closeModal(reason = 'programmatic') {
  stack[stack.length - 1]?.close(reason);
}

/**
 * Function 8 — confirmDestructive(message)
 * Gate for suspend / delete / broadcast / bulk actions.
 *
 * @param {object} config
 * @param {string} config.title
 * @param {string} config.message
 * @param {string} [config.confirmLabel='Confirm']
 * @param {string} [config.confirmWord]   require typing this to enable confirm
 * @param {boolean}[config.requireReason] show a mandatory reason field
 * @returns {Promise<false|{reason?: string}>} false when cancelled
 */
export function confirmDestructive(config) {
  const {
    title, message, confirmLabel = 'Confirm', confirmWord, requireReason = false,
    reasonLabel = 'Reason', reasonHint = 'Recorded in the audit trail.',
  } = config;

  return new Promise((resolve) => {
    let settled = false;
    const wrap = document.createElement('div');
    wrap.className = 'stack';
    wrap.innerHTML = `
      <div class="inline-note"></div>
      ${requireReason ? `
        <div class="field">
          <label for="cd-reason">${reasonLabel}</label>
          <input class="input" id="cd-reason" autocomplete="off" />
          <span class="hint">${reasonHint}</span>
        </div>` : ''}
      ${confirmWord ? `
        <div class="field">
          <label for="cd-word">Type <span class="code">${confirmWord}</span> to confirm</label>
          <input class="input" id="cd-word" autocomplete="off" spellcheck="false" />
        </div>` : ''}
    `;
    wrap.querySelector('.inline-note').textContent = message;

    const handle = openModal({
      title,
      body: wrap,
      actions: [
        { label: 'Cancel', variant: 'secondary' },
        {
          label: confirmLabel,
          variant: 'danger',
          onClick: () => {
            const reason = wrap.querySelector('#cd-reason')?.value.trim();
            if (requireReason && !reason) {
              throw new Error(`${reasonLabel} is required.`);
            }
            if (confirmWord) {
              const typed = wrap.querySelector('#cd-word')?.value.trim();
              if (typed !== confirmWord) throw new Error(`Type "${confirmWord}" exactly to confirm.`);
            }
            settled = true;
            resolve(requireReason ? { reason } : {});
          },
        },
      ],
      onClose: () => { if (!settled) resolve(false); },
    });

    // Enter should submit from either text field.
    handle.card.querySelectorAll('input').forEach((input) => {
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          handle.card.querySelector('.modal-foot .btn.danger')?.click();
        }
      });
    });
  });
}

/** Convenience wrapper for a plain form dialog that returns its field values. */
export function openFormModal({ title, description, fields, submitLabel = 'Save', onSubmit, wide }) {
  const form = document.createElement('form');
  form.className = 'form-grid';
  form.noValidate = true;
  form.innerHTML = fields.map((f) => renderField(f)).join('');

  const handle = openModal({
    title,
    description,
    body: form,
    wide,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      {
        label: submitLabel,
        variant: 'primary',
        onClick: async () => {
          const values = {};
          for (const field of fields) {
            const el = form.querySelector(`[name="${field.name}"]`);
            values[field.name] = field.type === 'checkbox' ? el.checked : el.value.trim();
            if (field.required && !values[field.name]) {
              el.setAttribute('aria-invalid', 'true');
              el.focus();
              throw new Error(`${field.label} is required.`);
            }
            el.removeAttribute('aria-invalid');
          }
          return onSubmit(values, handle);
        },
      },
    ],
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    handle.card.querySelector('.modal-foot .btn.primary')?.click();
  });
  return handle;
}

function renderField(f) {
  const id = `fld-${f.name}`;
  const label = `<label for="${id}">${f.label}${f.required ? '' : ' <span class="muted">(optional)</span>'}</label>`;
  const hint = f.hint ? `<span class="hint">${f.hint}</span>` : '';

  if (f.type === 'select') {
    const options = (f.options || [])
      .map((o) => `<option value="${escapeAttr(o.value)}"${o.value === f.value ? ' selected' : ''}>${escapeHtml(o.label)}</option>`)
      .join('');
    return `<div class="field">${label}<select class="select" id="${id}" name="${f.name}">${options}</select>${hint}</div>`;
  }
  if (f.type === 'textarea') {
    return `<div class="field">${label}<textarea class="textarea" id="${id}" name="${f.name}" placeholder="${escapeAttr(f.placeholder || '')}">${escapeHtml(f.value || '')}</textarea>${hint}</div>`;
  }
  if (f.type === 'checkbox') {
    return `<label class="switch"><input type="checkbox" name="${f.name}"${f.value ? ' checked' : ''}/><span class="track"></span><span>${f.label}</span></label>${hint}`;
  }
  return `<div class="field">${label}<input class="input" id="${id}" name="${f.name}" type="${f.type || 'text'}"
    value="${escapeAttr(f.value ?? '')}" placeholder="${escapeAttr(f.placeholder || '')}"
    ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''} />${hint}</div>`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}
