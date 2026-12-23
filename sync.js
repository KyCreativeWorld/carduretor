// Sync with the Google Sheet through the Apps Script web app.
// Each sync: send queued operations, receive the sheet's full card list, merge it in.
// Works offline: nothing is lost if a sync fails, operations stay queued.
// Everyone links to the same sheet with the same passcode; each person's cards live in
// their own tab, picked by the name they type. The passcode (token) and name are stored
// on this device only (localStorage), never in the repo.

// The Apps Script web app the app links to. Not a secret: without the passcode it does nothing.
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbzB_Wtnd_ya9KUimyGrjwg9iAVwSVikyAuUsZfsFt6xkMHqtXZBsq__kO_tcIn4bHc75w/exec';

const Sync = (() => {
  const KEY = 'carduretor_sync';
  const TIMEOUT_MS = 30000;
  const DEBOUNCE_MS = 2000;
  let running = false;
  let again = false;
  let timer = null;
  let oldScript = ''; // what an older Apps Script can't sync yet ('' = up to date)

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
    const ready = isReady(config());
    const choice = await openModal({
      title: 'Sync',
      message: statusEl.textContent || 'Not synced yet',
      buttons: [
        { label: 'Close', value: null, secondary: true },
        ready
          ? { label: 'Sync now', primary: true, value: 'sync' }
          : { label: 'Link to the sheet', primary: true, value: 'setup' },
      ],
    });
    if (choice === 'sync') sync();
    if (choice === 'setup') configure();
  }

  // ---- settings ----
  // Saved settings: {url, token, name, skipped}. url falls back to the built-in SHEET_URL.
  function config() {
    let c;
    try { c = JSON.parse(localStorage.getItem(KEY)) || {}; }
    catch { c = {}; }
    return { ...c, url: c.url || SHEET_URL };
  }

  function save(c) {
    const { url, ...rest } = c;
    localStorage.setItem(KEY, JSON.stringify(url && url !== SHEET_URL ? c : rest));
  }

  const isReady = c => !!(c.url && c.token && c.name);
  const sameName = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

  // Name + passcode (and the web app URL, tucked away when it's built in).
  // first: shown on its own when the app opens unlinked; "Not now" stops it asking again.
  async function configure(first = false) {
    const c = config();
    const input = (props) => h('input', { className: 'dialog-input', autocomplete: 'off', ...props });
    const name = input({ type: 'text', value: c.name || '', placeholder: 'Your name', autocapitalize: 'words', maxLength: 30 });
    const token = input({ type: 'password', value: c.token || '', placeholder: 'Passcode' });
    const url = input({
      type: 'text', value: c.url === SHEET_URL ? '' : c.url, placeholder: SHEET_URL || 'https://script.google.com/macros/s/…/exec',
      autocapitalize: 'off', spellcheck: false,
    });
    const error = h('p', { className: 'sync-error', role: 'alert' });
    const urlField = [h('label', { className: 'field-label' }, 'Web app URL'), url];
    const content = [
      h('label', { className: 'field-label' }, 'Name'), name,
      h('label', { className: 'field-label' }, 'Passcode'), token,
      SHEET_URL ? h('details', { className: 'sync-advanced' }, h('summary', {}, 'Advanced'), ...urlField) : urlField,
      error,
    ].flat();
    const saved = await openModal({
      title: first ? 'Link to the Google Sheet' : 'Sync settings',
      message: 'Enter your name and the passcode to back up your cards and sync them across your devices. '
        + 'Each person\'s cards are kept separately under their name. Both are saved on this device only.',
      content,
      focus: c.name ? token : name,
      buttons: [
        { label: first ? 'Not now' : 'Cancel', value: null, secondary: true },
        {
          label: first ? 'Link' : 'Save', primary: true, value: () => {
            const v = { name: name.value.trim().replace(/\s+/g, ' '), token: token.value.trim(), url: url.value.trim() || SHEET_URL };
            const missing = !v.name ? name : !v.token ? token : !v.url ? url : null;
            if (!missing) return v;
            error.textContent = `Enter ${missing === name ? 'your name' : missing === token ? 'the passcode' : 'the web app URL'}.`;
            if (missing === url && SHEET_URL) url.closest('details').open = true;
            missing.focus();
          },
        },
      ],
    });
    if (!saved) {
      if (first) save({ ...c, skipped: true });
      return;
    }
    // A different person on this device: their cards replace the ones here.
    if (c.name && !sameName(c.name, saved.name) && (await DB.all()).length) {
      const n = await DB.pendingCount();
      const ok = await confirmDialog({
        title: `Switch to ${saved.name}?`,
        message: `This device will show ${saved.name}'s cards from the sheet instead of ${c.name}'s.`
          + (n ? ` ${plural(n, 'change', 'changes')} not synced yet will be lost.` : ''),
        confirmText: 'Switch', danger: true,
      });
      if (!ok) return;
      await DB.clearAll();
      Cardency.reset();
      refreshView();
    }
    save(saved);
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

  // Re-draw the screen after a sync, unless that would wipe text being typed, or a game is
  // being played (its cards were fixed when it started, and redrawing pulls the game out of the
  // page and back: Card Shooter would lose the mouse).
  function refreshView() {
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) return;
    if (state.view === 'game' && game && !game.results) return;
    render();
  }

  // ---- sync ----
  async function sync() {
    const { url, token, name } = config();
    if (!url || !token || !name) { await showStatus('Not linked to the Google Sheet. Tap the gear to link.', true); return; }
    if (!navigator.onLine) { await showStatus('Offline', true); return; }
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        await showStatus('Syncing…');
        const ops = await DB.pendingOps();
        const data = await post(url, { token, name, ops, wallet: Cardency.rows() });
        await DB.applySync(ops.map(o => o.seq), data.cards);
        Cardency.applyServer(data.wallet);
        oldScript = !(data.version >= 3) ? 'folders, colors and Cardency' : !(data.version >= 4) ? 'Cardency' : '';
      } while (again);
      running = false;
      await showStatus('Synced ' + new Date().toLocaleTimeString() +
        (oldScript ? ` (update the Apps Script to sync ${oldScript})` : ''));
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
  Cardency.onChange = schedule; // (studying also changes cards; a game's win bonus may not)
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  sync();
  // Opened without a link: ask once (the gear asks again any time).
  const c0 = config();
  if (!isReady(c0) && c0.url && !c0.skipped) configure(true);

  return { sync, configure };
})();
