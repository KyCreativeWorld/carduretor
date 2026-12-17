/**
 * Carduretor sync endpoint (Google Apps Script web app, bound to the sheet).
 *
 * Each person has their own tab, "Cards - <name>", made the first time they sync.
 * The app sends the name the person typed in its sync settings, plus the shared passcode.
 *
 * Tab columns:
 *   id | class | set | front | back | status | updated_at | status_updated_at | deleted | class_folder | set_folder | class_color
 *   status: 0 = wrong, 1 = right, 2 = not tested / reset
 *   class_folder / set_folder: optional folder names ('' = no folder)
 *   class_color: optional accent color of the class, like #aabbcc ('' = none)
 *
 * The app sends *operations* (add / edit / status / delete), never whole copies,
 * and each carries the time it happened on the device. An operation only
 * applies if it is newer than what the sheet already has for that card.
 *
 * SETUP: change TOKEN below to a long random string (this is the passcode people
 * type in the app), then deploy as a web app (Execute as: Me, Who has access: Anyone).
 * Do NOT commit your real token.
 *
 * Cardency (the in-game currency) lives in a second tab per person, "Cardency - <name>":
 *   class | device | earned | spent | updated_at | owned | finish | finish_at | pattern | pattern_at | win | win_at | kill | kill_at
 * One row per class per device. The numbers only go up; the app and the sheet each keep
 * the larger, so devices can earn offline at the same time. A class's balance is the sum
 * of earned - spent over its rows.
 *   owned: cosmetics bought on that device, comma-separated (only ever grows)
 *   finish / finish_at, pattern / pattern_at, win / win_at, kill / kill_at: the color finish,
 *   pattern, win effect and Card Shooter kill effect last chosen there, and when (for each, the
 *   latest choice on any device wins)
 *
 * Upgrading from the single "Cards" tab: rename that tab to "Cards - <your name>"
 * (the name you'll type in the app) so your cards stay yours.
 */

const TOKEN = 'CHANGE-ME';
const API_VERSION = 4; // 2 = folders, 3 = class colors, 4 = Cardency
const TAB_PREFIX = 'Cards - '; // + the person's name
const WALLET_PREFIX = 'Cardency - '; // + the person's name
const COSMETIC_SLOTS = ['finish', 'pattern', 'win', 'kill']; // each has <slot> and <slot>_at columns, in this order after "owned"
const WALLET_HEADERS = ['class', 'device', 'earned', 'spent', 'updated_at', 'owned']
  .concat(...COSMETIC_SLOTS.map(slot => [slot, slot + '_at']));
const WALLET_TEXT_COLUMNS = WALLET_HEADERS.map((h, i) => i + 1).filter(col => col !== 3 && col !== 4);
const WALLET_LIMIT = 1e9;
const MAX_NAME = 30;
const HEADERS = ['id', 'class', 'set', 'front', 'back', 'status', 'updated_at', 'status_updated_at', 'deleted', 'class_folder', 'set_folder', 'class_color'];
const EDITABLE_FIELDS = ['class', 'set', 'front', 'back', 'class_folder', 'set_folder', 'class_color'];
const TEXT_COLUMNS = [1, 7, 8]; // kept as plain text so Sheets never turns timestamps into dates
const MAX_FUTURE_MS = 5 * 60 * 1000; // ignore device clocks more than 5 min ahead

// ====================================================================
// Pure logic (no Apps Script services) -- unit tested in test.js
// ====================================================================

function toIso_(v) {
  if (v instanceof Date) return v.toISOString();
  return v == null ? '' : String(v);
}

function toBool_(v) {
  return v === true || String(v).toLowerCase() === 'true';
}

function toStatus_(v) {
  if (v === '' || v == null) return 2;
  const n = Number(v);
  return n === 0 || n === 1 || n === 2 ? n : 2;
}

function str_(v) {
  return v == null ? '' : String(v);
}

// Only a plain #rrggbb color is accepted; anything else becomes '' (none).
function color_(v) {
  v = str_(v).trim();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '';
}

// A usable ISO timestamp from a device, else "now". Far-future values are clamped to now.
function cleanTs_(ts, nowIso) {
  ts = str_(ts);
  if (!/^\d{4}-\d\d-\d\dT/.test(ts) || isNaN(Date.parse(ts))) return nowIso;
  const maxIso = new Date(Date.parse(nowIso) + MAX_FUTURE_MS).toISOString();
  return ts > maxIso ? nowIso : ts;
}

// A person's name as typed in the app, made safe for a tab name: letters, numbers,
// spaces and . _ ' - only, extra spaces squeezed out, at most MAX_NAME long. '' = no name.
function personName_(v) {
  return str_(v).replace(/[^\p{L}\p{N} ._'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();
}

function tabName_(name) {
  return TAB_PREFIX + name;
}

function isBlankRow_(r) {
  return [0, 1, 2, 3, 4].every(i => str_(r[i]).trim() === '');
}

function rowToCard_(r) {
  return {
    id: str_(r[0]),
    class: str_(r[1]),
    set: str_(r[2]),
    front: str_(r[3]),
    back: str_(r[4]),
    status: toStatus_(r[5]),
    updated_at: toIso_(r[6]),
    status_updated_at: toIso_(r[7]),
    deleted: toBool_(r[8]),
    class_folder: str_(r[9]),
    set_folder: str_(r[10]),
    class_color: color_(r[11]),
  };
}

function cardToRow_(c) {
  return [c.id, c.class, c.set, c.front, c.back, c.status, c.updated_at, c.status_updated_at, c.deleted, c.class_folder, c.set_folder, c.class_color];
}

function rowsDiffer_(a, b) {
  for (let i = 0; i < b.length; i++) if (str_(a[i]) !== str_(b[i])) return true;
  return false;
}

// Rows typed or pasted straight into the sheet get an id and default fields.
function fillDefaults_(c, nowIso, newId) {
  if (!c.id) c.id = newId();
  if (!c.updated_at) c.updated_at = nowIso;
  if (!c.status_updated_at) c.status_updated_at = nowIso;
}

// Sheet values -> cards. Each card remembers its sheet row and whether it needs writing back.
function cardsFromRows_(values, firstRow, nowIso, newId) {
  const cards = [];
  values.forEach((r, i) => {
    if (isBlankRow_(r)) return;
    const c = rowToCard_(r);
    fillDefaults_(c, nowIso, newId);
    c._row = firstRow + i;
    c._dirty = rowsDiffer_(r, cardToRow_(c));
    cards.push(c);
  });
  return cards;
}

// Apply a batch of device operations. Safe to replay: an op that already took effect is a no-op.
function applyOps_(cards, ops, nowIso, newId) {
  const byId = {};
  cards.forEach(c => { byId[c.id] = c; });

  (ops || []).forEach(op => {
    if (!op || typeof op !== 'object') return;
    const ts = cleanTs_(op.ts, nowIso);
    const c = byId[op.id];

    if (op.type === 'add') {
      const n = op.card;
      if (!n || !n.id || byId[n.id]) return;
      const card = {
        id: str_(n.id),
        class: str_(n.class),
        set: str_(n.set),
        front: str_(n.front),
        back: str_(n.back),
        status: toStatus_(n.status),
        updated_at: cleanTs_(n.updated_at, nowIso),
        status_updated_at: cleanTs_(n.status_updated_at, nowIso),
        deleted: toBool_(n.deleted),
        class_folder: str_(n.class_folder),
        set_folder: str_(n.set_folder),
        class_color: color_(n.class_color),
        _row: null,
        _dirty: true,
      };
      cards.push(card);
      byId[card.id] = card;
    } else if (op.type === 'edit') {
      if (!c || c.deleted || !(ts > c.updated_at)) return;
      EDITABLE_FIELDS.forEach(k => {
        if (op.fields && k in op.fields) c[k] = k === 'class_color' ? color_(op.fields[k]) : str_(op.fields[k]);
      });
      c.updated_at = ts;
      c._dirty = true;
    } else if (op.type === 'status') {
      if (!c || c.deleted || !(ts > c.status_updated_at)) return;
      c.status = toStatus_(op.status);
      c.status_updated_at = ts;
      c._dirty = true;
    } else if (op.type === 'delete') {
      if (!c || c.deleted || !(ts > c.updated_at)) return;
      c.deleted = true;
      c.updated_at = ts;
      c._dirty = true;
    }
  });
  return cards;
}

// A row edited by hand in the sheet: stamp the time so stale devices can't overwrite it.
function touchRow_(row, textEdited, statusEdited, nowIso, newId) {
  if (isBlankRow_(row)) return row;
  const c = rowToCard_(row);
  if (textEdited) c.updated_at = nowIso;
  if (statusEdited) c.status_updated_at = nowIso;
  fillDefaults_(c, nowIso, newId);
  return cardToRow_(c);
}

function publicCard_(c) {
  return {
    id: c.id, class: c.class, set: c.set, front: c.front, back: c.back,
    status: c.status, updated_at: c.updated_at, status_updated_at: c.status_updated_at,
    deleted: c.deleted, class_folder: c.class_folder, set_folder: c.set_folder, class_color: c.class_color,
  };
}

// Group changed rows into contiguous blocks, so a big batch (such as moving a whole
// class into a folder) is a few writes instead of hundreds. If the changes are too
// scattered, write one block spanning them, filling the gaps with the values just read.
function dirtyBlocks_(cards, values, firstRow) {
  const dirty = cards.filter(c => c._dirty && c._row).sort((a, b) => a._row - b._row);
  const blocks = [];
  dirty.forEach(c => {
    const last = blocks[blocks.length - 1];
    if (last && c._row === last.start + last.rows.length) last.rows.push(cardToRow_(c));
    else blocks.push({ start: c._row, rows: [cardToRow_(c)] });
  });
  if (blocks.length <= 10) return blocks;
  const byRow = {};
  dirty.forEach(c => { byRow[c._row] = cardToRow_(c); });
  const start = dirty[0]._row;
  const end = dirty[dirty.length - 1]._row;
  const rows = [];
  for (let r = start; r <= end; r++) rows.push(byRow[r] || values[r - firstRow]);
  return [{ start, rows }];
}

// ---- Cardency ----

function walletCount_(v) {
  const n = Math.floor(Number(v));
  return isFinite(n) && n > 0 ? Math.min(n, WALLET_LIMIT) : 0;
}

// Cosmetic ids: short lowercase words. A list arrives as an array or "a,b".
function cosmeticId_(v) {
  v = str_(v).trim();
  return /^[a-z][a-z0-9-]{0,23}$/.test(v) ? v : '';
}

function cosmeticList_(v) {
  const list = (Array.isArray(v) ? v : str_(v).split(',')).map(cosmeticId_).filter(Boolean);
  return list.filter((x, i) => list.indexOf(x) === i).sort().slice(0, 50);
}

function walletKey_(cls, device) {
  return JSON.stringify([cls, device]);
}

// Sheet rows -> wallet rows, each remembering its sheet row.
function walletFromRows_(values, firstRow) {
  const rows = [];
  values.forEach((r, i) => {
    const device = str_(r[1]).trim();
    if (!device) return;
    const row = {
      class: str_(r[0]), device, earned: walletCount_(r[2]), spent: walletCount_(r[3]), updated_at: toIso_(r[4]),
      owned: cosmeticList_(r[5]), _row: firstRow + i, _dirty: false,
    };
    COSMETIC_SLOTS.forEach((slot, k) => { row[slot] = cosmeticId_(r[6 + k * 2]); row[slot + '_at'] = toIso_(r[7 + k * 2]); });
    rows.push(row);
  });
  return rows;
}

// Merge a device's rows in: each number becomes the larger of the two, owned cosmetics are
// combined, and in each slot (finish, pattern, win) the newer choice wins. Bad rows are skipped.
function mergeWallet_(rows, incoming, nowIso) {
  const byKey = {};
  rows.forEach(r => { byKey[walletKey_(r.class, r.device)] = r; });
  (Array.isArray(incoming) ? incoming : []).forEach(n => {
    if (!n || typeof n !== 'object') return;
    const cls = str_(n.class).slice(0, 200);
    const device = str_(n.device).trim().slice(0, 64);
    if (!device) return;
    const earned = walletCount_(n.earned);
    const spent = walletCount_(n.spent);
    const owned = cosmeticList_(n.owned);
    const choice = {}; // slot -> {id, at} for the slots the device has chosen in
    COSMETIC_SLOTS.forEach(slot => {
      const at = str_(n[slot + '_at']) ? cleanTs_(n[slot + '_at'], nowIso) : '';
      if (at) choice[slot] = { id: cosmeticId_(n[slot]), at };
    });
    const have = byKey[walletKey_(cls, device)];
    if (!have) {
      if (!earned && !spent && !owned.length && !Object.keys(choice).length) return;
      const row = { class: cls, device, earned, spent, updated_at: nowIso, owned, _row: null, _dirty: true };
      COSMETIC_SLOTS.forEach(slot => { row[slot] = choice[slot] ? choice[slot].id : ''; row[slot + '_at'] = choice[slot] ? choice[slot].at : ''; });
      rows.push(row);
      byKey[walletKey_(cls, device)] = row;
      return;
    }
    const allOwned = cosmeticList_(have.owned.concat(owned));
    const newer = COSMETIC_SLOTS.filter(slot => choice[slot] && choice[slot].at > (have[slot + '_at'] || ''));
    if (earned > have.earned || spent > have.spent || allOwned.length > have.owned.length || newer.length) {
      have.earned = Math.max(have.earned, earned);
      have.spent = Math.max(have.spent, spent);
      have.owned = allOwned;
      newer.forEach(slot => { have[slot] = choice[slot].id; have[slot + '_at'] = choice[slot].at; });
      have.updated_at = nowIso;
      have._dirty = true;
    }
  });
  return rows;
}

function walletToRow_(r) {
  return [r.class, r.device, r.earned, r.spent, r.updated_at, (r.owned || []).join(',')]
    .concat(...COSMETIC_SLOTS.map(slot => [r[slot] || '', r[slot + '_at'] || '']));
}

function publicWallet_(r) {
  const out = { class: r.class, device: r.device, earned: r.earned, spent: r.spent, owned: r.owned || [] };
  COSMETIC_SLOTS.forEach(slot => { out[slot] = r[slot] || ''; out[slot + '_at'] = r[slot + '_at'] || ''; });
  return out;
}

// ====================================================================
// Apps Script glue
// ====================================================================

// The person's tab (names match whatever the capitals: "Sam" and "sam" are the same person).
function getSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const want = tabName_(name).toLowerCase();
  let sh = ss.getSheets().find(t => t.getName().toLowerCase() === want);
  if (!sh) sh = ss.insertSheet(tabName_(name));
  const header = sh.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  if (header.some(v => v === '')) {
    // New sheet, or an older one missing the newer columns: fill in only the blank headers.
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS.map((h, i) => header[i] || h)]);
    sh.setFrozenRows(1);
    if (header[0] === '') {
      TEXT_COLUMNS.forEach(col => sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@'));
    }
  }
  return sh;
}

// The person's Cardency tab; made only once there is something to put in it.
function getWalletSheet_(name, create) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const want = (WALLET_PREFIX + name).toLowerCase();
  let sh = ss.getSheets().find(t => t.getName().toLowerCase() === want);
  if (!sh && !create) return null;
  if (!sh) {
    sh = ss.insertSheet(WALLET_PREFIX + name);
    sh.setFrozenRows(1);
  }
  const header = sh.getRange(1, 1, 1, WALLET_HEADERS.length).getValues()[0];
  if (header.some(v => v === '')) { // new, or from before cosmetics: fill in the missing headers
    sh.getRange(1, 1, 1, WALLET_HEADERS.length).setValues([WALLET_HEADERS]);
    WALLET_TEXT_COLUMNS.forEach(col => sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@'));
  }
  return sh;
}

function syncWallet_(incoming, name, now) {
  const hasAny = (Array.isArray(incoming) ? incoming : []).some(n => n && (walletCount_(n.earned) || walletCount_(n.spent) || cosmeticList_(n.owned).length || COSMETIC_SLOTS.some(slot => str_(n[slot + '_at']))));
  const sh = getWalletSheet_(name, hasAny);
  if (!sh) return [];
  const last = sh.getLastRow();
  const values = last >= 2 ? sh.getRange(2, 1, last - 1, WALLET_HEADERS.length).getValues() : [];
  const rows = mergeWallet_(walletFromRows_(values, 2), incoming, now);
  rows.filter(r => r._dirty && r._row).forEach(r => {
    sh.getRange(r._row, 1, 1, WALLET_HEADERS.length).setValues([walletToRow_(r)]);
  });
  const added = rows.filter(r => r._dirty && !r._row);
  if (added.length) {
    const start = Math.max(sh.getLastRow(), 1) + 1;
    WALLET_TEXT_COLUMNS.forEach(col => sh.getRange(start, col, added.length, 1).setNumberFormat('@'));
    sh.getRange(start, 1, added.length, WALLET_HEADERS.length).setValues(added.map(walletToRow_));
  }
  return rows.map(publicWallet_);
}

function sync_(ops, name, wallet) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = getSheet_(name);
    const now = new Date().toISOString();
    const last = sh.getLastRow();
    const values = last >= 2 ? sh.getRange(2, 1, last - 1, HEADERS.length).getValues() : [];
    const cards = cardsFromRows_(values, 2, now, Utilities.getUuid);
    applyOps_(cards, ops, now, Utilities.getUuid);

    // Write back only the rows that changed, so unrelated manual edits are left alone.
    dirtyBlocks_(cards, values, 2).forEach(b => {
      sh.getRange(b.start, 1, b.rows.length, HEADERS.length).setValues(b.rows);
    });
    const added = cards.filter(c => c._dirty && !c._row);
    if (added.length) {
      const start = Math.max(sh.getLastRow(), 1) + 1;
      TEXT_COLUMNS.forEach(col => sh.getRange(start, col, added.length, 1).setNumberFormat('@'));
      sh.getRange(start, 1, added.length, HEADERS.length).setValues(added.map(cardToRow_));
    }
    const walletRows = syncWallet_(wallet, name, now);
    return { ok: true, version: API_VERSION, server_time: now, cards: cards.map(publicCard_), wallet: walletRows };
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(token, name, ops, wallet) {
  if (TOKEN === 'CHANGE-ME') return json_({ ok: false, error: 'Set TOKEN in the script first.' });
  if (token !== TOKEN) return json_({ ok: false, error: 'Wrong passcode.' });
  name = personName_(name);
  if (!name) return json_({ ok: false, error: 'Add your name in the sync settings (update the app if there is no name box).' });
  try {
    return json_(sync_(ops, name, wallet));
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

// Read-only check: open <web app URL>?token=YOUR_TOKEN&name=YOUR_NAME in a browser.
function doGet(e) {
  const p = (e && e.parameter) || {};
  return handle_(p.token, p.name, []);
}

// The app posts text/plain JSON ({token, name, ops, wallet}) so the browser sends no CORS preflight.
function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Bad request.' });
  }
  return handle_(body.token, body.name, Array.isArray(body.ops) ? body.ops : [], Array.isArray(body.wallet) ? body.wallet : []);
}

// Simple trigger: runs automatically on manual edits in the sheet.
function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (!sh.getName().startsWith(TAB_PREFIX)) return;
  const r0 = Math.max(e.range.getRow(), 2);
  const r1 = e.range.getLastRow();
  if (r1 < r0) return;
  const c0 = e.range.getColumn();
  const c1 = e.range.getLastColumn();
  const textEdited = (c0 <= 5 && c1 >= 2) || (c0 <= 12 && c1 >= 9); // text, deleted, folder or color columns
  const statusEdited = c0 <= 6 && c1 >= 6;
  const rng = sh.getRange(r0, 1, r1 - r0 + 1, HEADERS.length);
  const now = new Date().toISOString();
  const out = rng.getValues().map(r => touchRow_(r, textEdited, statusEdited, now, Utilities.getUuid));
  rng.setValues(out);
}
