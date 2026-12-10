// Pop-up dialogs. These replace the browser's built-in prompt / confirm / alert.
// Everything returns a Promise. Uses h() from app.js (called later, so load order is fine).

const NEW_FOLDER = '__new__';

// Show a dialog. Resolves with the value of the button that was pressed, or null if the
// dialog is dismissed (Escape, clicking outside, or a button whose value is null).
//   buttons: [{label, value, primary, secondary, danger}]  value may be a function, run on click;
//            if it returns undefined the dialog stays open (used for validation).
//   focus:   element to focus first (defaults to the primary button)
function openModal({ title, message, content = [], buttons, className = '', focus = null }) {
  return new Promise(resolve => {
    const previous = document.activeElement;
    const overlay = h('div', { className: 'overlay' });
    let primaryButton = null;

    const close = value => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (previous && previous.focus) previous.focus();
      resolve(value);
    };
    const onKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(null);
      } else if (e.key === 'Enter' && primaryButton && e.target.tagName === 'INPUT' && e.target.type !== 'color') {
        e.preventDefault();
        primaryButton.click();
      }
    };

    const buttonEls = buttons.map(b => {
      const el = h('button', {
        className: [b.secondary ? 'secondary' : b.primary ? 'primary' : '', b.danger ? 'danger' : ''].join(' ').trim(),
        onclick: () => {
          const value = typeof b.value === 'function' ? b.value() : b.value;
          if (value !== undefined) close(value);
        },
      }, b.label);
      if (b.primary) primaryButton = el;
      return el;
    });

    overlay.append(h('div', { className: `dialog ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
      title ? h('h3', { className: 'dialog-title' }, title) : null,
      message ? h('p', { className: 'dialog-message' }, message) : null,
      content,
      h('div', { className: 'dialog-buttons' }, buttonEls),
    ));
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    (focus || primaryButton || buttonEls[0]).focus();
    if (focus && focus.select) focus.select();
  });
}

// A text box dialog. Resolves with the trimmed text, or null if cancelled.
function askText({ title, message, value = '', placeholder = '', confirmText = 'OK' }) {
  const input = h('input', { type: 'text', className: 'dialog-input', value, placeholder });
  return openModal({
    title, message, content: [input], focus: input,
    buttons: [
      { label: 'Cancel', value: null, secondary: true },
      { label: confirmText, primary: true, value: () => input.value.trim() },
    ],
  });
}

// Yes/no. Resolves true or false. danger: the confirm button is red (for deleting).
async function confirmDialog({ title, message, confirmText = 'OK', danger = false }) {
  const result = await openModal({
    title, message,
    buttons: [
      { label: 'Cancel', value: false, secondary: true },
      { label: confirmText, primary: true, danger, value: true },
    ],
  });
  return result === true;
}

// A message with an OK button.
function notify(message, title = '') {
  return openModal({ title, message, buttons: [{ label: 'OK', primary: true, value: true }] });
}

// An optional color: a color picker plus a Clear button and a label.
// onChange(color) is called with '#rrggbb', or '' when cleared. Returns the element.
function colorField({ label, value = '', emptyText = 'None', onChange }) {
  let current = value;
  const picker = h('input', { type: 'color', value: current || '#FFFAFA', 'aria-label': label });
  const text = h('span', { className: 'hint' }, current || emptyText);
  const clear = h('button', { className: 'small', style: current ? '' : 'display:none' }, 'Clear');
  const set = color => {
    current = color;
    text.textContent = color || emptyText;
    clear.style.display = color ? '' : 'none';
    onChange(color);
  };
  picker.addEventListener('change', () => set(picker.value));
  clear.addEventListener('click', () => set(''));
  return h('div', { className: 'setting' }, h('label', {}, label), picker, text, clear);
}

// New class: a name and an optional accent color. Resolves {name, color} or null.
function askNewClass() {
  const name = h('input', { type: 'text', className: 'dialog-input', placeholder: 'Class name' });
  let color = '';
  return openModal({
    title: 'New class',
    content: [name, colorField({ label: 'Accent color (optional)', onChange: c => { color = c; } })],
    focus: name,
    buttons: [
      { label: 'Cancel', value: null, secondary: true },
      { label: 'Create', primary: true, value: () => (name.value.trim() ? { name: name.value.trim(), color } : undefined) },
    ],
  });
}

// Pick a folder from the existing ones, or make a new one (type a name or a path like
// Spring/Biology). Resolves a path ('' = no folder / top level), or null if cancelled.
function pickFolder({ title, message, current = '', paths, topLabel = 'No folder', confirmText = 'Move' }) {
  const select = h('select', { className: 'dialog-select' },
    h('option', { value: '' }, topLabel),
    paths.map(p => h('option', { value: p }, p.split('/').join(' › '))),
    h('option', { value: NEW_FOLDER }, '+ New folder…'),
  );
  select.value = current === '' || paths.includes(current) ? current : '';
  const input = h('input', { type: 'text', className: 'dialog-input', placeholder: 'New folder name (or a path like Spring/Biology)', style: 'display:none' });
  select.addEventListener('change', () => {
    input.style.display = select.value === NEW_FOLDER ? '' : 'none';
    if (select.value === NEW_FOLDER) input.focus();
  });
  return openModal({
    title, message, content: [select, input], focus: select,
    buttons: [
      { label: 'Cancel', value: null, secondary: true },
      {
        label: confirmText,
        primary: true,
        value: () => {
          if (select.value !== NEW_FOLDER) return select.value;
          const path = input.value.split('/').map(s => s.trim()).filter(Boolean).join('/');
          return path || undefined;
        },
      },
    ],
  });
}

// The "⋯" menu for a row: a list of actions, plus an optional accent color control.
// actions: [[label, fn, {danger}], ...]. The chosen action runs after the menu closes.
async function openRowMenu({ title, color = null, actions }) {
  const chosen = await openModal({
    title,
    className: 'menu',
    content: color ? [colorField({ label: 'Accent color', value: color.value, emptyText: 'Not set', onChange: color.onChange })] : [],
    buttons: [
      ...actions.map(([label, fn, opts = {}]) => ({ label, danger: !!opts.danger, value: () => fn })),
      { label: 'Close', value: null, secondary: true },
    ],
  });
  if (typeof chosen === 'function') chosen();
}
