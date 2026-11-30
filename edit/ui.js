// Small pieces of the Editor's own interface: making elements, fields, sheets (a dialog that rises from the bottom on a
// phone and sits in the middle on a laptop) for questions, and short messages. Adapted from the Editor of an earlier
// site.

/** An element: `h('button', { class: 'x', onclick }, 'Text', child)`. Attributes set to false or null are left out. */
export function h(tag, attributes = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'value' || name === 'checked') el[name] = value;
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/**
 * Opens a sheet titled `title` holding `body` (elements), with `actions` ([{ label, kind, onclick }]) along its
 * foot; a sheet with none has Done. Resolves when it closes. `close()` on the returned object closes it.
 */
export function sheet(title, body, { actions, wide = false, onclose } = {}) {
  let closed;
  const done = new Promise((resolve) => (closed = resolve));
  const dialog = h(
    'dialog',
    { class: `sheet${wide ? ' sheet--wide' : ''}`, 'aria-labelledby': 'sheet-title' },
    h(
      'header',
      { class: 'sheet__head' },
      h('h2', { id: 'sheet-title', class: 'sheet__title' }, title),
      h('button', { class: 'sheet__close', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '×'),
    ),
    h('div', { class: 'sheet__body' }, body),
    h(
      'footer',
      { class: 'sheet__foot' },
      (actions ?? [{ label: 'Done', kind: 'primary', onclick: () => close() }]).map(
        ({ label, kind = '', onclick, disabled }) =>
          h('button', { type: 'button', class: `button ${kind ? `button--${kind}` : ''}`, onclick, disabled }, label),
      ),
    ),
  );
  function close() {
    if (!dialog.open) return;
    dialog.close();
  }
  dialog.addEventListener('close', () => {
    dialog.remove();
    onclose?.();
    closed();
  });
  // a tap on the dim ground around the sheet closes it
  dialog.addEventListener('click', (event) => event.target === dialog && close());
  document.body.append(dialog);
  dialog.showModal();
  // straight into the first field with a keyboard at hand; on a phone the keyboard waits for a tap
  if (matchMedia('(pointer: fine)').matches)
    dialog.querySelector('.sheet__body input:not([type=file]), .sheet__body textarea')?.focus();
  else dialog.querySelector('.sheet__close').focus();
  return { dialog, close, done };
}

/** A button that reads as a link, and a button (`kind`: primary, quiet, danger). */
export const link = (text, onclick) => h('button', { type: 'button', class: 'link', onclick }, text);
export const button = (text, onclick, kind = '') =>
  h('button', { type: 'button', class: `button ${kind ? `button--${kind}` : ''}`, onclick }, text);

/**
 * Calls `fn` once typing has paused; `flush()` calls it at once with what is waiting, `now(...)` with new arguments.
 * A newer call replaces what is waiting, as fits a whole value (a title, the bio).
 */
export function debounce(fn, ms = 350, merge = (waiting, args) => args) {
  let timer = null;
  let waiting = null;
  const call = (...args) => {
    clearTimeout(timer);
    waiting = waiting ? merge(waiting, args) : args;
    timer = setTimeout(call.flush, ms);
  };
  call.flush = () => {
    clearTimeout(timer);
    timer = null;
    if (waiting) fn(...waiting);
    waiting = null;
  };
  call.now = (...args) => {
    waiting = waiting ? merge(waiting, args) : args;
    call.flush();
  };
  return call;
}

/**
 * `debounce` for a sheet whose fields each send a patch ({ phone }, then { links }): what is waiting is merged with
 * each newer patch, so a field typed straight after another does not lose the first one's change.
 */
export const debouncePatch = (fn) => debounce(fn, 350, ([waiting], [patch]) => [{ ...waiting, ...patch }]);

/** Asks the person editing to confirm something; resolves to whether they did. */
export function confirm(title, text, { yes = 'Yes', danger = false } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    const s = sheet(title, h('p', { class: 'sheet__text' }, text), {
      actions: [
        { label: 'Cancel', onclick: () => s.close() },
        { label: yes, kind: danger ? 'danger' : 'primary', onclick: () => ((answer = true), s.close()) },
      ],
      onclose: () => resolve(answer),
    });
  });
}

/** A labelled field: a text input or, with `rows`, a text area. `oninput(value)` hears each change. */
export function field(label, value, { rows, hint, placeholder, type = 'text', oninput, autocomplete = 'off' } = {}) {
  const id = `field-${Math.random().toString(36).slice(2)}`;
  const control = rows
    ? h('textarea', { id, rows, placeholder, value: value ?? '', oninput: (e) => oninput?.(e.target.value) })
    : h('input', { id, type, placeholder, value: value ?? '', autocomplete, oninput: (e) => oninput?.(e.target.value) });
  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'field__label', for: id }, label),
    control,
    hint && h('p', { class: 'field__hint' }, hint),
  );
}

/** A short message that shows for a few seconds at the top of the screen. */
export function toast(text, { error = false } = {}) {
  const el = h('div', { class: `toast${error ? ' toast--error' : ''}`, role: error ? 'alert' : 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.classList.add('is-leaving'), error ? 6000 : 2500);
  setTimeout(() => el.remove(), error ? 6600 : 3100);
}

/** How long ago a moment was, in words. */
export function ago(iso) {
  const seconds = (Date.now() - Date.parse(iso)) / 1000;
  if (!(seconds >= 0) || seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
