// Sync with the Google Sheet through the Apps Script web app.
// Each sync: send queued operations, receive the sheet's full card list, merge it in.
// Works offline: nothing is lost if a sync fails, operations stay queued.
// The URL and token are stored on this device only (localStorage), never in the repo.

const Sync = (() => {
  const KEY = 'carduretor_sync';
  const TIMEOUT_MS = 30000;
  const DEBOUNCE_MS = 2000;
  let running = false;
  let again = false;
  let timer = null;
  let oldScript = false;

  // ---- tiny UI ----
  const bar = document.getElementById('sync');
  const statusEl = document.getElementById('sync-status');
  const syncBtn = h('button', { type: 'button', onclick: () => sync() }, 'Sync now');
  const setupBtn = h('button', { type: 'button', onclick: () => configure() }, 'Sync settings');
  bar.append(syncBtn, setupBtn);

  // The status is one fixed line (see styles.css); a long message is cut off with "…".
  // Tapping it shows the whole message.
  statusEl.addEventListener('click', () => {
    if (statusEl.scrollWidth > statusEl.clientWidth) notify(statusEl.textContent, 'Sync status');
  });

  async function showStatus(msg) {
    const n = await DB.pendingCount();
    const text = msg + (n ? ` (${n} change${n === 1 ? '' : 's'} waiting)` : '');
    statusEl.textContent = text;
    statusEl.title = text;
  }

  // ---- settings ----
  function config() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
    catch { return {}; }
  }

  async function configure() {
    const c = config();
    const url = h('input', {
      type: 'text', className: 'dialog-input', value: c.url || '',
      placeholder: 'https://script.google.com/macros/s/…/exec',
      autocapitalize: 'off', autocomplete: 'off', spellcheck: false,
    });
    const token = h('input', { type: 'password', className: 'dialog-input', value: c.token || '', placeholder: 'Token', autocomplete: 'off' });
    const saved = await openModal({
      title: 'Sync settings',
      message: 'Paste your Apps Script web app URL (it ends in /exec) and your token. They are saved on this device only.',
      content: [h('label', { className: 'field-label' }, 'Web app URL'), url, h('label', { className: 'field-label' }, 'Token'), token],
      focus: url,
      buttons: [
        { label: 'Cancel', value: null, secondary: true },
        { label: 'Save', primary: true, value: () => ({ url: url.value.trim(), token: token.value.trim() }) },
      ],
    });
    if (!saved) return;
    localStorage.setItem(KEY, JSON.stringify(saved));
    sync();
  }

  // ---- network ----
  async function post(url, body) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      // text/plain (the default for a string body) avoids a CORS preflight, which Apps Script can't answer.
      const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: ctrl.signal });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      let data;
      try { data = await res.json(); }
      catch { throw new Error('Unexpected response. Is the web app deployed with access set to "Anyone"?'); }
      if (!data.ok) throw new Error(data.error || 'Server error');
      return data;
    } finally {
      clearTimeout(t);
    }
  }

  function describe(e) {
    if (e instanceof TypeError || e.name === 'AbortError') return 'Offline or unreachable';
    return 'Sync failed: ' + e.message;
  }

  // Re-draw the screen after a sync, unless that would wipe text being typed.
  function refreshView() {
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) return;
    render();
  }

  // ---- sync ----
  async function sync() {
    const { url, token } = config();
    if (!url || !token) { await showStatus('Sync not set up'); return; }
    if (!navigator.onLine) { await showStatus('Offline'); return; }
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        await showStatus('Syncing…');
        const ops = await DB.pendingOps();
        const data = await post(url, { token, ops });
        await DB.applySync(ops.map(o => o.seq), data.cards);
        oldScript = !(data.version >= 3);
      } while (again);
      await showStatus('Synced ' + new Date().toLocaleTimeString() +
        (oldScript ? ' (update the Apps Script to sync folders and colors)' : ''));
      refreshView();
    } catch (e) {
      await showStatus(describe(e));
    } finally {
      running = false;
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(sync, DEBOUNCE_MS);
  }

  // Sync soon after any local change, when the connection returns, when the app comes back to the screen, and on open.
  DB.onChange = () => { showStatus('Saved on this device'); schedule(); };
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  sync();

  return { sync, configure };
})();
