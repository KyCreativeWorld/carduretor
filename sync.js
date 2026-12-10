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
  // Two icon buttons in the top bar. The sync icon spins while syncing and shows a dot
  // when changes are waiting to be sent (a red dot when the last sync failed). Tapping it
  // shows the status with a "Sync now" button. The gear opens the settings.
  const bar = document.getElementById('sync');
  const statusEl = document.getElementById('sync-status'); // hidden; read out by screen readers
  const syncBtn = h('button', { type: 'button', className: 'icon-btn sync-btn', onclick: () => showDetails() },
    icon('sync'), h('span', { className: 'dot', 'aria-hidden': 'true' }));
  const setupBtn = h('button', { type: 'button', className: 'icon-btn', title: 'Sync settings', 'aria-label': 'Sync settings', onclick: () => configure() },
    icon('gear'));
  bar.append(syncBtn, setupBtn);

  let problem = false; // the last attempt failed / isn't possible

  async function showStatus(msg, isProblem = false) {
    problem = isProblem;
    const n = await DB.pendingCount();
    const text = msg + (n ? ` (${n} change${n === 1 ? '' : 's'} waiting)` : '');
    statusEl.textContent = text;
    syncBtn.title = text;
    syncBtn.setAttribute('aria-label', `Sync: ${text}`);
    syncBtn.classList.toggle('spinning', running);
    syncBtn.classList.toggle('pending', n > 0 && !problem);
    syncBtn.classList.toggle('problem', problem);
  }

  // Tapping the sync icon: the full status, and a button to sync right away.
  async function showDetails() {
    const { url, token } = config();
    const ready = url && token;
    const choice = await openModal({
      title: 'Sync',
      message: statusEl.textContent || 'Not synced yet',
      buttons: [
        { label: 'Close', value: null, secondary: true },
        ready
          ? { label: 'Sync now', primary: true, value: 'sync' }
          : { label: 'Set up sync', primary: true, value: 'setup' },
      ],
    });
    if (choice === 'sync') sync();
    if (choice === 'setup') configure();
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
    if (!url || !token) { await showStatus('Sync not set up. Tap the gear to add your Google Sheet.', true); return; }
    if (!navigator.onLine) { await showStatus('Offline', true); return; }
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
      running = false;
      await showStatus('Synced ' + new Date().toLocaleTimeString() +
        (oldScript ? ' (update the Apps Script to sync folders and colors)' : ''));
      refreshView();
    } catch (e) {
      running = false;
      await showStatus(describe(e), true);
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
