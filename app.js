// Flashcard app UI.
// Classes and sets are derived from the cards' `class` and `set` fields.
// Folders work the same way: a class is "in" a folder when its cards' `class_folder`
// says so, and a set when its cards' `set_folder` says so. Folders nest: a folder is a
// path like "Spring 2027/Biology" (names can't contain "/"). Set folders belong to one class.

// Shown in the footer. Bump this when you release a change.
const APP_VERSION = '1.12.30';

const app = document.getElementById('app');
document.getElementById('version').textContent = `v${APP_VERSION}`;
const crumbs = document.getElementById('crumbs');

// Current view state
// folder = the class folder currently open, setFolder = the set folder currently open.
// pendingColor = the accent color chosen for a brand-new class that has no cards yet;
// it is saved on the class's first card.
let state = { view: 'classes', folder: null, cls: null, setFolder: null, set: null, pendingColor: '' };

// Small element helper: h('button', {onclick: fn}, 'Label')
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Simple line icons (inline SVG, so they work offline and take the text color).
const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  review: '<rect x="3" y="7" width="13" height="13" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v11"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M7 4.5l12 7.5-12 7.5z"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
};

function icon(name) {
  const span = h('span', { className: `icon icon-${name}`, 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return span;
}

// Add elements to the page, skipping empty placeholders (null/false). Passing null
// straight to append() would print the word "null" on screen.
function show(...nodes) {
  app.append(...nodes.filter(n => n != null && n !== false));
}

// ---------- Navigation history (Back button) ----------
// Every move to another screen is remembered, so Back returns to exactly where you were:
// the folder, class or set, or the card you were studying. It is also hooked into the
// browser's history, so a phone's swipe-back or the browser's Back button do the same.
let navIndex = 0;
const navSnapshots = new Map();
const HOME = { view: 'classes', folder: null, cls: null, setFolder: null, set: null, pendingColor: '' };

function snapshot() {
  return { state: { ...state }, study: study ? { ...study } : null };
}

function updateBack() {
  document.getElementById('back').disabled = navIndex === 0;
}

function go(next) {
  const merged = { ...state, ...next };
  if (JSON.stringify(merged) === JSON.stringify(state)) { render(); return; }
  navSnapshots.set(navIndex, snapshot()); // where we are leaving, with any study progress
  for (const key of [...navSnapshots.keys()]) if (key > navIndex) navSnapshots.delete(key);
  state = merged;
  navIndex++;
  history.pushState({ index: navIndex }, '');
  navSnapshots.set(navIndex, snapshot());
  render();
}

window.addEventListener('popstate', e => {
  const index = e.state && typeof e.state.index === 'number' ? e.state.index : 0;
  navSnapshots.set(navIndex, snapshot());
  const snap = navSnapshots.get(index);
  navIndex = index;
  state = snap ? { ...snap.state } : { ...HOME };
  study = snap && snap.study ? { ...snap.study } : null;
  render();
});

history.replaceState({ index: 0 }, '');
// Back sits just below the top bar, in front of the breadcrumbs.
const backBtn = document.getElementById('back');
backBtn.prepend(icon('back'));
backBtn.addEventListener('click', () => history.back());

// The app's name in the top bar goes to the home screen.
document.getElementById('home').addEventListener('click', e => {
  e.preventDefault();
  go({ ...HOME });
});

function uniqueSorted(values) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Folder links in the breadcrumbs are also drop targets, so a class, set or folder can be
// dragged up and out of the folder that's open ("Classes" / the class name = the top level).
function renderCrumbs() {
  crumbs.replaceChildren();
  const link = (label, next) => h('a', { href: '#', onclick: e => { e.preventDefault(); go(next); } }, label);
  const sep = () => h('span', { className: 'sep' }, '›');
  const dropIf = (el, scope, path) => ((state.view === 'classes' && scope === 'class') || (state.view === 'sets' && scope === 'set')
    ? Drag.dropTarget(el, scope, path) : el);
  const parts = [dropIf(link('Classes', { view: 'classes', folder: null, cls: null, setFolder: null, set: null, pendingColor: '' }), 'class', '')];
  const folderSegs = state.folder ? state.folder.split(SEP) : [];
  folderSegs.forEach((seg, i) => parts.push(sep(),
    dropIf(link(seg, { view: 'classes', folder: folderSegs.slice(0, i + 1).join(SEP), cls: null, setFolder: null, set: null }), 'class', folderSegs.slice(0, i + 1).join(SEP))));
  if (state.cls) parts.push(sep(), dropIf(link(state.cls, { view: 'sets', setFolder: null, set: null }), 'set', ''));
  const setFolderSegs = state.setFolder ? state.setFolder.split(SEP) : [];
  setFolderSegs.forEach((seg, i) => parts.push(sep(),
    dropIf(link(seg, { view: 'sets', setFolder: setFolderSegs.slice(0, i + 1).join(SEP), set: null }), 'set', setFolderSegs.slice(0, i + 1).join(SEP))));
  if (state.set) parts.push(sep(), link(state.set, { view: 'set' }));
  if (state.view === 'cosmetics') parts.push(sep(), h('span', {}, 'Cosmetics'));
  if (parts.length > 1) crumbs.append(...parts); // on the home screen it would just repeat the title
}

async function render() {
  updateBack();
  renderCrumbs();
  // The row under the bar (Back + breadcrumbs) takes no space when it has nothing in it.
  document.getElementById('subbar').hidden = backBtn.disabled && !crumbs.childElementCount;
  const cards = await DB.all();
  applyAccent(cards);
  app.replaceChildren();
  if (state.view === 'classes') renderClasses(cards);
  else if (state.view === 'sets') renderSets(cards);
  else if (state.view === 'set') renderSet(cards);
  else if (state.view === 'study') renderStudy(cards);
  else if (state.view === 'game') renderGame();
  else if (state.view === 'cosmetics') renderCosmetics(cards);
}

// ---------- Folders (shared by classes and sets) ----------

// The value a group of cards agrees on for a field (folder name, color): the most common
// one, ties going to the most recently edited, so a stray card can't hide it.
function commonValue(groupCards, field) {
  const tally = new Map();
  for (const c of groupCards) {
    const v = c[field] || '';
    const t = tally.get(v) || { n: 0, at: '' };
    t.n++;
    if ((c.updated_at || '') > t.at) t.at = c.updated_at || '';
    tally.set(v, t);
  }
  let best = '';
  let bestT = null;
  for (const [v, t] of tally) {
    if (!bestT || t.n > bestT.n || (t.n === bestT.n && t.at > bestT.at)) { best = v; bestT = t; }
  }
  return best;
}

// Whichever of the app's two text colors reads better on a background color
// (WCAG contrast ratio), so light accents get dark text.
function readableOn(hex) {
  const lum = x => {
    const [r, g, b] = [1, 3, 5]
      .map(i => parseInt(x.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  return contrast(hex, '#FFFAFA') >= contrast(hex, '#332F31') ? '#FFFAFA' : '#332F31';
}

// Inside a class with an accent color, the top bar and the class's action buttons take
// the accent (see styles.css). On the main screen a class shows its color as a small dot
// (see itemRow). Everywhere else the defaults apply.
function applyAccent(cards) {
  const inClass = state.cls ? cards.filter(c => c.class === state.cls) : [];
  const color = inClass.length ? commonValue(inClass, 'class_color') : (state.cls ? state.pendingColor : '');
  const root = document.documentElement;
  if (color) {
    root.style.setProperty('--accent', color);
    root.style.setProperty('--on-accent', readableOn(color));
    root.classList.add('accented');
  } else {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--on-accent');
    root.classList.remove('accented');
  }
  // The class's cosmetics: its color finish and pattern (see cosmetics.js).
  if (state.cls) Cosmetics.apply(root, { finish: Cardency.finishOf(state.cls), pattern: Cardency.patternOf(state.cls), color, root: true });
  else Cosmetics.clear(root);
  // The browser's own toolbar / phone status area follows the bar color too.
  document.querySelector('meta[name="theme-color"]').setAttribute('content', color || '#4d464a');
}

// One list row: a wide "open" button (name + details) and a ⋯ button that opens a pop-up
// menu for the row. actions: [[label, fn], ...]
// color: a class's accent color, shown as a small dot in front of its name (finish: its color finish).
// colorControl: {value, onChange} adds an accent color picker to the pop-up (classes).
// drag: makes the row draggable (see drag.js). drop: {scope, path} lets things be dropped on it.
function itemRow({ name, meta, lead = null, color = '', finish = 'plain', colorControl = null, onOpen, actions = [], drag = null, drop = null }) {
  const swatch = color ? h('span', { className: `swatch fx-${finish}`, style: `background-color:${color}`, 'aria-hidden': 'true' }) : null;
  const li = h('li', { className: 'row' },
    h('button', { className: 'open', onclick: onOpen },
      h('span', { className: 'name' }, lead, swatch, name),
      h('span', { className: 'meta' }, meta, icon('chevron')),
    ),
    actions.length || colorControl ? h('button', {
      className: 'more',
      title: 'Options',
      'aria-label': `Options for ${name}`,
      onclick: () => openRowMenu({ title: name, color: colorControl, actions }),
    }, icon('more')) : '',
  );
  if (drag) Drag.draggable(li, drag);
  if (drop) Drag.dropTarget(li, drop.scope, drop.path);
  return li;
}

// Page heading; folder pages get a folder icon in front.
function title(text, isFolder = false) {
  return h('h2', { className: 'title' }, isFolder ? icon('folder') : null, text);
}

// A page heading with the class's Cardency wallet beside it; tapping the wallet opens the
// class's cosmetics (except on that screen).
function titleWithWallet(heading, cls) {
  const open = state.view === 'cosmetics' ? null : () => go({ view: 'cosmetics', cls });
  return h('div', { className: 'title-row' }, heading, Cardency.badge(cls, { onclick: open }));
}

// ---------- Cosmetics (bought with a class's Cardency) ----------

function renderCosmetics(cards) {
  const cls = state.cls;
  const inClass = cards.filter(c => c.class === cls);
  const color = inClass.length ? commonValue(inClass, 'class_color') : '';
  const base = color || '#4d464a'; // the bar's color when the class has none
  const owned = Cardency.owned(cls);
  const wallet = Cardency.balance(cls);
  const chosen = { finish: Cardency.finishOf(cls), pattern: Cardency.patternOf(cls), win: Cardency.winEffectOf(cls) };

  // A tile per cosmetic, previewed with what the class uses in the other slot.
  const tile = item => {
    const have = owned.has(item.id);
    const short = item.price - wallet;
    const look = { ...chosen, [item.slot]: item.id };
    const preview = item.slot === 'win'
      ? h('div', { className: 'win-preview', style: `--fx-color:${base}` },
        h('button', { type: 'button', className: 'small secondary', onclick: () => playOutcome('win', item.id, color) }, icon('play'), 'Preview'))
      : h('div', {
      className: 'cos-preview', 'aria-hidden': 'true',
      style: `--fx-color:${base};--fx-text:${readableOn(base)}`,
    },
    h('div', { className: 'fp-strong fp-bar' }, cls),
    h('div', { className: 'fp-row' },
      h('div', { className: 'fp-strong fp-btn' }, 'Play'),
      h('div', { className: 'fp-soft fp-box' }, 'Text')),
    h('div', { className: 'fp-card' }, 'Flash card'));
    if (item.slot !== 'win') Cosmetics.apply(preview, { ...look, color });
    let action;
    if (item.id === chosen[item.slot]) action = h('span', { className: 'finish-using' }, icon('check'), 'Using');
    else if (have) action = h('button', { className: 'small', onclick: () => { Cardency.choose(cls, item.id); render(); } }, 'Use');
    else {
      action = h('button', {
        className: 'small finish-buy', disabled: short > 0,
        onclick: () => buyCosmetic(cls, item),
      }, 'Buy ', Cardency.coin(), ` ${item.price.toLocaleString()}`);
    }
    return h('li', { className: `finish-tile${item.id === chosen[item.slot] ? ' using' : ''}`, 'data-cosmetic': item.id },
      preview,
      h('div', { className: 'finish-info' },
        h('span', { className: 'finish-name' }, item.name),
        h('span', { className: 'finish-note' }, !have && short > 0 ? `${item.note} ${short.toLocaleString()} more Cardency to go.` : item.note)),
      action);
  };

  show(
    titleWithWallet(title('Cosmetics'), cls),
    h('p', { className: 'hint' }, `Spend ${cls}'s Cardency on looks for ${cls}. Study its cards to earn more. ${cls} can use one of each kind at a time.`),
    section('Color finish'),
    h('p', { className: 'hint finish-hint' }, 'A coat on the class color: the top bar, the color dot, the class\'s buttons, its text boxes and its flash cards.'),
    h('ul', { className: 'finish-list' }, FINISHES.map(tile)),
    section('Pattern'),
    h('p', { className: 'hint finish-hint' }, 'A design in the class color: the top bar, the page behind it, the class\'s buttons and its flash cards (kept light there, so cards stay easy to read).'),
    h('ul', { className: 'finish-list' }, PATTERNS.map(tile)),
    section('Win effect'),
    h('p', { className: 'hint finish-hint' }, 'The celebration when you win a game with this class\'s cards. Tap Preview to watch one.'),
    h('ul', { className: 'finish-list' }, WIN_EFFECTS.map(tile)),
  );
}

async function buyCosmetic(cls, item) {
  const ok = await confirmDialog({
    title: `Buy ${item.name}?`,
    message: `${item.name} costs ${item.price.toLocaleString()} Cardency from ${cls}'s wallet (${Cardency.balance(cls).toLocaleString()} now). ${cls} starts using it right away.`,
    confirmText: 'Buy',
  });
  if (!ok) return;
  if (!Cardency.buy(cls, item.id)) await notify(`${cls} doesn't have enough Cardency for ${item.name} yet.`);
  render();
}

// "You earned 12 Cardency" under a round's results (nothing if none was earned).
function cardencyEarned(amount, extra = '') {
  if (!amount) return null;
  return h('p', { className: 'cardency-earned' }, Cardency.coin(), `You earned ${amount.toLocaleString()} Cardency`, extra);
}

// A toolbar button with a + icon.
function addButton(label, onclick) {
  return h('button', { className: 'add', onclick }, icon('plus'), label);
}

function section(text) {
  return h('h3', { className: 'section' }, text);
}

function empty(text) {
  return h('p', { className: 'empty' }, text);
}

// Cards -> [{name, cards, folder}] sorted by name. keyField is 'class' or 'set'.
function groupsOf(cards, keyField, folderField) {
  const map = new Map();
  for (const c of cards) {
    if (!map.has(c[keyField])) map.set(c[keyField], []);
    map.get(c[keyField]).push(c);
  }
  return [...map]
    .map(([name, cs]) => ({ name, cards: cs, folder: commonValue(cs, folderField), color: commonValue(cs, 'class_color') }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// ---- folder paths ("A/B/C") ----

const SEP = '/';

function cleanPath(text) {
  return text.split(SEP).map(x => x.trim()).filter(Boolean).join(SEP);
}

function lastSegment(path) {
  return path.split(SEP).pop();
}

function parentOf(path) {
  return path.split(SEP).slice(0, -1).join(SEP);
}

// Is `path` the folder itself or somewhere under it?
function isInside(path, folder) {
  return path === folder || path.startsWith(folder + SEP);
}

// Swap the leading folder `from` of `path` for `to` ('' = the top level).
function replacePrefix(path, from, to) {
  if (path === from) return to;
  const rest = path.slice(from.length + 1);
  return to ? to + SEP + rest : rest;
}

// ---- empty folders ----
// A folder is saved on the cards inside it, so a folder with nothing in it can't be saved
// that way. Folders made with the "New folder" button are remembered on this device until
// you delete them (Ungroup). They reach your other devices once something is put inside.
// scope: 'class' for class folders, 'set:<class name>' for a class's set folders.

const EMPTY_KEY = 'carduretor_empty_folders';

function loadEmpty() {
  try {
    const list = JSON.parse(localStorage.getItem(EMPTY_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveEmpty(list) {
  const seen = new Set();
  const unique = list.filter(e => {
    const key = `${e.scope}\n${e.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  localStorage.setItem(EMPTY_KEY, JSON.stringify(unique));
}

function emptyFolderPaths(scope) {
  return loadEmpty().filter(e => e.scope === scope).map(e => e.path);
}

function addEmptyFolder(scope, path) {
  saveEmpty([...loadEmpty(), { scope, path }]);
}

// Keep the remembered folders in step when a folder is renamed, moved or ungrouped.
function repathEmptyFolders(scope, oldPath, newPath, dropSelf = false) {
  const out = [];
  for (const e of loadEmpty()) {
    if (e.scope !== scope || !isInside(e.path, oldPath)) { out.push(e); continue; }
    if (e.path === oldPath && dropSelf) continue;
    out.push({ scope, path: replacePrefix(e.path, oldPath, newPath) });
  }
  saveEmpty(out);
}

// Every folder that exists, including ones that only hold other folders (and empty ones).
function allFolderPaths(groups, extraPaths = []) {
  const paths = new Set();
  for (const folder of [...groups.map(g => g.folder), ...extraPaths]) {
    const segs = folder ? folder.split(SEP) : [];
    segs.forEach((_, i) => paths.add(segs.slice(0, i + 1).join(SEP)));
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

// The folders directly inside `open` ('' = top level), each with how many classes (or
// sets) are anywhere inside it.
function childFolders(groups, open, extraPaths = []) {
  const counts = new Map();
  const note = (folder, n) => {
    if (!folder || folder === open) return;
    if (open && !isInside(folder, open)) return;
    const name = (open ? folder.slice(open.length + 1) : folder).split(SEP)[0];
    counts.set(name, (counts.get(name) || 0) + n);
  };
  groups.forEach(g => note(g.folder, 1));
  extraPaths.forEach(p => note(p, 0));
  return [...counts]
    .map(([name, count]) => ({ name, count, path: open ? open + SEP + name : name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// A folder row: opens the folder, can be dragged into another folder, and takes drops.
function folderRow(ctx, f, countText, onOpen, actions) {
  return itemRow({
    name: f.name,
    lead: icon('folder'),
    meta: countText,
    onOpen,
    actions,
    drag: folderDrag(ctx, f.path),
    drop: { scope: ctx.dragScope, path: f.path },
  });
}

// Dragging a folder: it (and everything in it) moves into the folder it's dropped on.
function folderDrag(ctx, path) {
  return {
    scope: ctx.dragScope,
    label: lastSegment(path),
    canDrop: target => target !== parentOf(path) && !isInside(target, path),
    drop: target => changeFolder(ctx, path, target ? target + SEP + lastSegment(path) : lastSegment(path)),
  };
}

// Dragging a class or set into a folder.
function groupDrag(kind, name, currentFolder) {
  return {
    scope: kind,
    label: name,
    canDrop: target => target !== currentFolder,
    drop: target => moveGroupTo(kind, name, target),
  };
}

function countsText(cards) {
  const missed = cards.filter(c => c.status === 0).length;
  return `${plural(cards.length, 'card', 'cards')}${missed ? ` · ${missed} missed` : ''}`;
}

// ctx describes which kind of folder we're working on:
//   {folderField, keyField, inScope, scope}
//   class folders: {'class_folder', 'class', all cards, 'class'}
//   set folders:   {'set_folder', 'set', cards of the open class, 'set:<class>'}

// Re-path everything inside folder `oldPath` (and its subfolders) to start with
// `newPath` instead ('' = the top level).
async function changeFolder(ctx, oldPath, newPath, dropSelf = false) {
  const cards = (await DB.all()).filter(ctx.inScope);
  const byNewPath = new Map();
  for (const g of groupsOf(cards, ctx.keyField, ctx.folderField)) {
    if (!g.folder || !isInside(g.folder, oldPath)) continue;
    const to = replacePrefix(g.folder, oldPath, newPath);
    if (!byNewPath.has(to)) byNewPath.set(to, []);
    byNewPath.get(to).push(...g.cards.map(c => c.id));
  }
  for (const [to, ids] of byNewPath) await DB.updateMany(ids, { [ctx.folderField]: to });
  repathEmptyFolders(ctx.scope, oldPath, newPath, dropSelf);
  render();
}

async function renameFolder(ctx, path) {
  const name = await askText({
    title: 'Rename folder', value: lastSegment(path), confirmText: 'Rename',
  });
  if (!name || name === lastSegment(path)) return;
  if (name.includes(SEP)) { await notify(`Folder names can't contain "${SEP}".`); return; }
  const parent = parentOf(path);
  changeFolder(ctx, path, parent ? parent + SEP + name : name);
}

// Move a whole folder (with everything in it) into another folder.
async function moveFolder(ctx, path, allPaths) {
  const target = await pickFolder({
    title: `Move "${lastSegment(path)}"`,
    message: 'Move this folder, and everything in it, into:',
    current: parentOf(path),
    paths: allPaths.filter(p => !isInside(p, path)),
    topLabel: 'Top level',
  });
  if (target === null) return;
  if (isInside(target, path)) { await notify("A folder can't be moved into itself."); return; }
  const to = target ? target + SEP + lastSegment(path) : lastSegment(path);
  if (to === path) return;
  changeFolder(ctx, path, to);
}

// Dissolve a folder: its classes/sets and subfolders move up one level.
async function ungroupFolder(ctx, path) {
  const ok = await confirmDialog({
    title: `Ungroup "${lastSegment(path)}"?`,
    message: 'Its contents move up one level. Nothing is deleted.',
    confirmText: 'Ungroup',
  });
  if (ok) changeFolder(ctx, path, parentOf(path), true);
}

function folderActions(ctx, path, allPaths) {
  return [
    ['Rename folder', () => renameFolder(ctx, path)],
    ['Move folder', () => moveFolder(ctx, path, allPaths)],
    ['Ungroup', () => ungroupFolder(ctx, path)],
    ['Delete folder', () => deleteFolder(ctx, path), { danger: true }],
  ];
}

// ---------- Deleting ----------
// Deleted cards are removed from your other devices and the Google Sheet on the next sync.

function deleteSummary(cards, keyField) {
  const groups = new Set(cards.map(c => (keyField === 'class' ? c.class : c.set))).size;
  const what = keyField === 'class' ? plural(groups, 'class', 'classes') : plural(groups, 'set', 'sets');
  return `${what} and ${plural(cards.length, 'card', 'cards')}`;
}

const NO_UNDO = "This can't be undone. Export a backup first if you might want them back.";

// Delete a folder and everything in it (subfolders included).
async function deleteFolder(ctx, path) {
  const inside = (await DB.all()).filter(c => ctx.inScope(c) && isInside(c[ctx.folderField] || '', path));
  const ok = await confirmDialog({
    title: `Delete "${lastSegment(path)}"?`,
    message: inside.length
      ? `This deletes the folder and everything in it: ${deleteSummary(inside, ctx.keyField)}.\n\n${NO_UNDO}\n\nTo keep what's inside, use Ungroup instead.`
      : 'This folder is empty.',
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  await DB.removeMany(inside.map(c => c.id));
  saveEmpty(loadEmpty().filter(e => !(e.scope === ctx.scope && isInside(e.path, path))));
  if (ctx.keyField === 'class') {
    const gone = new Set(inside.map(c => c.class));
    // ...and the empty set folders remembered for the deleted classes
    saveEmpty(loadEmpty().filter(e => !(e.scope.startsWith('set:') && gone.has(e.scope.slice(4)))));
  }
  render();
}

// Delete a whole class or set.
async function deleteGroup(kind, name) {
  const cards = await DB.all();
  const targets = kind === 'class'
    ? cards.filter(c => c.class === name)
    : cards.filter(c => c.class === state.cls && c.set === name);
  const ok = await confirmDialog({
    title: `Delete "${name}"?`,
    message: `This deletes the ${kind} and ${kind === 'class' ? `everything in it: ${deleteSummary(targets, 'set')}` : `its ${plural(targets.length, 'card', 'cards')}`}.\n\n${NO_UNDO}`,
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  await DB.removeMany(targets.map(c => c.id));
  if (kind === 'class') saveEmpty(loadEmpty().filter(e => e.scope !== `set:${name}`));
  render();
}

// "New folder" button: names a folder inside the one that's open.
async function createFolder(ctx, open, allPaths) {
  const name = await askText({
    title: 'New folder', message: open ? `Inside "${lastSegment(open)}"` : '', placeholder: 'Folder name', confirmText: 'Create',
  });
  if (!name) return;
  if (name.includes(SEP)) { await notify(`Folder names can't contain "${SEP}".`); return; }
  const path = open ? open + SEP + name : name;
  if (allPaths.includes(path)) { await notify(`There is already a folder named "${name}" here.`); return; }
  addEmptyFolder(ctx.scope, path);
  render();
}

// Move one class (kind 'class') or one set (kind 'set') into a folder.
async function moveGroup(kind, name, currentFolder, existingFolders) {
  const folder = await pickFolder({
    title: `Move "${name}"`,
    message: `Move this ${kind} into:`,
    current: currentFolder,
    paths: existingFolders,
  });
  if (folder === null || folder === currentFolder) return;
  moveGroupTo(kind, name, folder);
}

async function moveGroupTo(kind, name, folder) {
  const folderField = kind === 'class' ? 'class_folder' : 'set_folder';
  const cards = await DB.all();
  const targets = kind === 'class'
    ? cards.filter(c => c.class === name)
    : cards.filter(c => c.class === state.cls && c.set === name);
  await DB.updateMany(targets.map(c => c.id), { [folderField]: folder });
  render();
}

async function setClassColor(name, color) {
  const ids = (await DB.all()).filter(c => c.class === name).map(c => c.id);
  await DB.updateMany(ids, { class_color: color });
  render();
}

// ---------- Classes ----------

function renderClasses(cards) {
  const groups = groupsOf(cards, 'class', 'class_folder');
  const emptyPaths = emptyFolderPaths('class');
  const folders = allFolderPaths(groups, emptyPaths);
  const open = state.folder || '';
  const shown = groups.filter(g => g.folder === open);
  const ctx = { folderField: 'class_folder', keyField: 'class', inScope: () => true, scope: 'class', dragScope: 'class' };

  const folderRows = childFolders(groups, open, emptyPaths).map(f => folderRow(
    ctx, f,
    f.count ? plural(f.count, 'class', 'classes') : 'Empty',
    () => go({ folder: f.path }),
    [['Play a game…', () => playClassFolder(f.path)], ...folderActions(ctx, f.path, folders)]));
  const classRows = shown.map(g => itemRow({
    name: g.name,
    color: g.color,
    finish: Cardency.finishOf(g.name),
    meta: [Cardency.badge(g.name, { small: true }), countsText(g.cards)],
    onOpen: () => go({ view: 'sets', cls: g.name, setFolder: null, set: null, pendingColor: '' }),
    colorControl: { value: g.color, onChange: color => setClassColor(g.name, color) },
    actions: [
      ['Play a game…', () => playClass(g.name)],
      ['Cosmetics', () => go({ view: 'cosmetics', cls: g.name, setFolder: null, set: null, pendingColor: '' })],
      ['Rename', () => renameGroup('class', g.name)],
      ['Move to folder', () => moveGroup('class', g.name, g.folder, folders)],
      ['Delete class', () => deleteGroup('class', g.name), { danger: true }],
    ],
    drag: groupDrag('class', g.name, g.folder),
  }));

  show(
    title(open ? lastSegment(open) : 'Classes', !!open),
    h('div', { className: 'toolbar' },
      addButton('New class', async () => {
        const made = await askNewClass();
        if (made) go({ view: 'sets', cls: made.name, setFolder: null, set: null, pendingColor: made.color });
      }),
      addButton('New folder', () => createFolder(ctx, open, folders)),
      open ? h('button', { className: 'add', onclick: () => playClassFolder(open) }, icon('play'), 'Play') : null,
    ),
    groups.length === 0 && folderRows.length === 0 ? empty('No classes yet. Make one to get started.') : null,
    open && shown.length === 0 && folderRows.length === 0 ? empty('This folder is empty.') : null,
    folderRows.length || classRows.length ? h('ul', { className: 'list' }, folderRows, classRows) : null,
    open ? null : section('Backup'),
    open ? null : h('div', { className: 'toolbar' },
      h('button', { className: 'small', onclick: exportBackup }, 'Export backup'),
      h('button', { className: 'small', onclick: () => importInput.click() }, 'Import backup'),
      importInput,
    ),
  );
}

// ---------- Backup (JSON file) ----------

const importInput = h('input', { type: 'file', accept: 'application/json,.json', style: 'display:none', onchange: importBackup });

async function exportBackup() {
  const cards = await DB.all();
  const data = { app: 'carduretor', version: 1, exported_at: new Date().toISOString(), cards };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = h('a', {
    href: URL.createObjectURL(blob),
    download: `carduretor-backup-${new Date().toISOString().slice(0, 10)}.json`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importBackup(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    await notify('That file is not a valid backup.');
    return;
  }
  if (!data || !Array.isArray(data.cards)) {
    await notify('That file is not a Carduretor backup.');
    return;
  }
  const added = await DB.importCards(data.cards);
  await notify(`Imported ${added} new card${added === 1 ? '' : 's'}. ${data.cards.length - added} skipped (already here or invalid).`, 'Import finished');
  render();
}

// ---------- Sets in a class ----------

function renderSets(cards) {
  const inClass = cards.filter(c => c.class === state.cls);
  const groups = groupsOf(inClass, 'set', 'set_folder');
  const scope = `set:${state.cls}`;
  const emptyPaths = emptyFolderPaths(scope);
  const folders = allFolderPaths(groups, emptyPaths);
  const open = state.setFolder || '';
  const shown = groups.filter(g => g.folder === open);
  const ctx = { folderField: 'set_folder', keyField: 'set', inScope: c => c.class === state.cls, scope, dragScope: 'set' };

  const folderRows = childFolders(groups, open, emptyPaths).map(f => folderRow(
    ctx, f,
    f.count ? plural(f.count, 'set', 'sets') : 'Empty',
    () => go({ setFolder: f.path }),
    [['Review…', () => reviewFolder(f.path)], ['Play a game…', () => playSetFolder(state.cls, f.path)], ...folderActions(ctx, f.path, folders)]));
  const setRows = shown.map(g => itemRow({
    name: g.name,
    meta: countsText(g.cards),
    onOpen: () => go({ view: 'set', set: g.name }),
    actions: [
      ['Play a game…', () => playSet(state.cls, g.name)],
      ['Rename', () => renameGroup('set', g.name)],
      ['Move to folder', () => moveGroup('set', g.name, g.folder, folders)],
      ['Delete set', () => deleteGroup('set', g.name), { danger: true }],
    ],
    drag: groupDrag('set', g.name, g.folder),
  }));

  show(
    titleWithWallet(title(open ? lastSegment(open) : state.cls, !!open), state.cls),
    h('div', { className: 'toolbar' },
      addButton('New set', async () => {
        const name = await askText({ title: 'New set', placeholder: 'Set name', confirmText: 'Create' });
        if (name) go({ view: 'set', set: name });
      }),
      addButton('New folder', () => createFolder(ctx, open, folders)),
      open ? h('button', { className: 'add', onclick: () => reviewFolder(open) }, icon('review'), 'Review') : null,
      h('button', { className: 'add', onclick: () => (open ? playSetFolder(state.cls, open) : playClass(state.cls)) }, icon('play'), 'Play'),
    ),
    groups.length === 0 && folderRows.length === 0 ? empty('No sets yet. A class is saved once it has at least one card.') : null,
    open && shown.length === 0 && folderRows.length === 0 ? empty('This folder is empty.') : null,
    folderRows.length || setRows.length ? h('ul', { className: 'list' }, folderRows, setRows) : null,
  );
}

// ---------- Review sets ----------
// "Review" on a set folder: pick how many cards and which kind, and a new set is made
// in that folder with copies of cards picked at random from every set inside it
// (subfolders included). The copies are independent: practicing them doesn't change the
// originals, and they start as New.

const REVIEW_MODES = [
  ['priority', 'Missed first'],
  ['missed', 'Only missed'],
  ['any', 'Any card'],
  ['stale', 'Not lately'],
];

// Ready-made settings. A preset takes a share (pct) of the cards in the folder, kept
// between min and max cards, so it suits small and large folders alike. Without pct it
// takes every card the mode allows.
const REVIEW_PRESETS = [
  { label: 'Quick', pct: 0.25, min: 5, max: 20, mode: 'priority', note: 'missed first' },
  { label: 'In depth', pct: 0.6, min: 15, max: 50, mode: 'priority', note: 'missed first' },
  { label: 'Missed only', mode: 'missed', note: 'every missed card' },
  { label: 'Not studied lately', pct: 0.3, min: 5, max: 25, mode: 'stale', note: 'oldest first' },
  { label: 'Everything', mode: 'any', note: 'every card, shuffled' },
];

// How many cards a preset gives when `available` cards can be picked.
function presetCount(p, available) {
  if (!p.pct) return available;
  const n = Math.min(Math.max(Math.round(available * p.pct), p.min), p.max);
  return Math.min(n, available);
}

// The text under a preset's name, e.g. "7 cards (25%), missed first".
function presetNote(p, available) {
  if (!p.pct) return p.note;
  return `${plural(presetCount(p, available), 'card', 'cards')} (${Math.round(p.pct * 100)}%), ${p.note}`;
}

// The cards a review can draw from: every card in the folder, with duplicates (the same
// front and back, e.g. from an earlier review set) counted once, as Missed if any copy is.
// lastStudied: when any copy was last marked Right or Wrong ('' = never, or reset).
function reviewPool(classCards, folder) {
  const byText = new Map();
  for (const c of classCards) {
    if (!isInside(c.set_folder || '', folder)) continue;
    const key = `${c.front}\n${c.back}`;
    const seen = byText.get(key);
    const studied = c.status === 2 ? '' : c.status_updated_at || '';
    if (!seen) byText.set(key, { front: c.front, back: c.back, missed: c.status === 0, lastStudied: studied });
    else {
      if (c.status === 0) seen.missed = true;
      if (studied > seen.lastStudied) seen.lastStudied = studied;
    }
  }
  return [...byText.values()];
}

// Pick `count` cards. "Missed first" takes all the missed cards (at random if there are
// more than needed), then fills up with other cards at random. "Not lately" takes the cards
// studied longest ago, never-studied ones first. The result is shuffled.
function pickReview(pool, mode, count) {
  const missed = shuffle(pool.filter(c => c.missed));
  const rest = shuffle(pool.filter(c => !c.missed));
  const ordered = mode === 'missed' ? missed
    : mode === 'priority' ? [...missed, ...rest]
    : mode === 'stale' ? shuffle(pool).sort((a, b) => a.lastStudied.localeCompare(b.lastStudied))
    : shuffle(pool);
  return shuffle(ordered.slice(0, count));
}

function uniqueSetName(base, cards) {
  const taken = new Set(cards.filter(c => c.class === state.cls).map(c => c.set));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

async function reviewFolder(folder) {
  const cards = await DB.all();
  const pool = reviewPool(cards.filter(c => c.class === state.cls), folder);
  if (!pool.length) { await notify('There are no cards in this folder yet.', 'Review'); return; }
  const missedCount = pool.filter(c => c.missed).length;
  const available = mode => (mode === 'missed' ? missedCount : pool.length);

  let mode = 'priority';
  const count = h('input', { type: 'number', className: 'dialog-input count-input', min: 1, inputMode: 'numeric', 'aria-label': 'Number of cards' });
  const countNote = h('span', { className: 'hint' });
  const date = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const name = h('input', {
    type: 'text', className: 'dialog-input', 'aria-label': 'Set name',
    value: uniqueSetName(`Review · ${lastSegment(folder)} · ${date}`, cards),
  });

  const modeButtons = REVIEW_MODES.map(([value, label]) => h('button', {
    type: 'button', className: 'seg', onclick: () => { setMode(value); markPreset(null); },
  }, label));
  const presetButtons = REVIEW_PRESETS.map(p => h('button', {
    type: 'button', className: 'preset', onclick: () => applyPreset(p),
    title: p.pct ? `${Math.round(p.pct * 100)}% of the cards, at least ${p.min} and at most ${p.max}` : '',
  }, h('span', { className: 'preset-name' }, p.label), h('span', { className: 'preset-note' }, presetNote(p, available(p.mode)))));

  function setMode(value) {
    mode = value;
    modeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(REVIEW_MODES[i][0] === value)));
    const max = available(value);
    count.max = max;
    if (+count.value > max) count.value = max;
    countNote.textContent = value === 'missed'
      ? `of ${plural(max, 'missed card', 'missed cards')}`
      : `of ${plural(max, 'card', 'cards')}${value === 'priority' ? ` (${missedCount} missed)` : value === 'stale' ? ', oldest first' : ''}`;
  }
  function markPreset(p) {
    presetButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(REVIEW_PRESETS[i] === p)));
  }
  function applyPreset(p) {
    setMode(p.mode);
    const max = available(p.mode);
    count.value = presetCount(p, max);
    markPreset(p);
  }
  count.addEventListener('input', () => markPreset(null));
  applyPreset(REVIEW_PRESETS[0]);

  const read = () => {
    const n = Math.floor(+count.value);
    const max = available(mode);
    if (!max) { count.focus(); countNote.textContent = 'No missed cards here. Pick another option.'; return undefined; }
    if (!(n >= 1)) { count.focus(); return undefined; }
    const setName = name.value.trim();
    if (!setName) { name.focus(); return undefined; }
    return { n: Math.min(n, max), setName };
  };
  const result = await openModal({
    title: `Review "${lastSegment(folder)}"`,
    className: 'review',
    content: [
      h('div', { className: 'presets' }, presetButtons),
      h('label', { className: 'field-label' }, 'Cards'),
      h('div', { className: 'segmented', role: 'group', 'aria-label': 'Which cards' }, modeButtons),
      h('div', { className: 'count-row' }, count, countNote),
      h('label', { className: 'field-label' }, 'New set name'),
      name,
    ],
    focus: name,
    buttons: [
      { label: 'Cancel', value: null, secondary: true },
      { label: 'Create', secondary: true, value: () => { const r = read(); return r && { ...r, study: false }; } },
      { label: 'Create & study', primary: true, value: () => { const r = read(); return r && { ...r, study: true }; } },
    ],
  });
  if (!result) return;

  const picked = pickReview(pool, mode, result.n);
  const inClass = cards.filter(c => c.class === state.cls);
  const common = {
    cls: state.cls, set: uniqueSetName(result.setName, await DB.all()), setFolder: folder,
    classFolder: commonValue(inClass, 'class_folder'), classColor: commonValue(inClass, 'class_color'),
  };
  for (const c of picked) await DB.add({ ...common, front: c.front, back: c.back });
  go({ view: 'set', setFolder: folder, set: common.set });
  if (result.study) {
    const made = (await DB.all()).filter(c => c.class === state.cls && c.set === common.set);
    startStudy(made, false);
  }
}

// Rename a class or set by updating every card in it.
async function renameGroup(kind, oldName) {
  const name = await askText({ title: `Rename ${kind}`, value: oldName, confirmText: 'Rename' });
  if (!name || name === oldName) return;
  const cards = await DB.all();
  const targets = kind === 'class'
    ? cards.filter(c => c.class === oldName)
    : cards.filter(c => c.class === state.cls && c.set === oldName);
  await DB.updateMany(targets.map(c => c.id), { [kind]: name });
  // A class's set folders that are still empty are remembered under the class's name.
  if (kind === 'class') {
    saveEmpty(loadEmpty().map(e => (e.scope === `set:${oldName}` ? { ...e, scope: `set:${name}` } : e)));
    Cardency.transfer(oldName, name); // the class's Cardency goes with it
  }
  render();
}

// ---------- Cards in a set ----------

function renderSet(cards) {
  const setCards = cards.filter(c => c.class === state.cls && c.set === state.set);
  const missed = setCards.filter(c => c.status === 0);
  const untested = setCards.filter(c => c.status === 2);
  const correct = setCards.filter(c => c.status === 1);

  // New cards join the class's and set's folder; a brand-new class or set joins the folder that is open.
  const inClass = cards.filter(c => c.class === state.cls);
  const classFolder = inClass.length ? commonValue(inClass, 'class_folder') : (state.folder || '');
  const classColor = inClass.length ? commonValue(inClass, 'class_color') : state.pendingColor;
  const setFolder = setCards.length ? commonValue(setCards, 'set_folder') : (state.setFolder || '');

  const front = richPaste(h('textarea', { rows: 2, placeholder: 'Front' }));
  const back = richPaste(h('textarea', { rows: 2, placeholder: 'Back' }));
  const addCard = async () => {
    if (!front.value.trim() && !back.value.trim()) return;
    await DB.add({ cls: state.cls, set: state.set, front: front.value.trim(), back: back.value.trim(), classFolder, setFolder, classColor });
    await render();
    app.querySelector('textarea')?.focus();
  };

  const modeSelect = h('select', { className: 'dialog-select', 'aria-label': 'How the cards are split up' },
    h('option', { value: 'notes' }, 'from notes'),
    h('option', { value: 'lines' }, 'one per line'),
    h('option', { value: 'blocks' }, 'separated by blank lines'));
  modeSelect.value = loadBulkMode();
  const sepSelect = h('select', { className: 'dialog-select', 'aria-label': 'Separator between front and back' },
    h('option', { value: 'comma' }, 'Comma ( , )'), h('option', { value: 'colon' }, 'Colon ( : )'), h('option', { value: 'either' }, 'Colon or comma'));
  sepSelect.value = loadSeparator();
  const sepLabel = h('label', { className: 'bulk-sep' }, 'Front and back are split by a', sepSelect);
  const bulk = richPaste(h('textarea', { rows: 8 }));
  const preview = h('p', { className: 'bulk-preview', 'aria-live': 'polite' });
  const paintPreview = () => {
    if (!bulk.value.trim()) { preview.textContent = ''; return; }
    const { cards: found, skipped } = parseBulk(bulk.value, modeSelect.value, sepSelect.value);
    const fronts = found.slice(0, 6).map(c => c[0].replace(/[*_~`\\]/g, '')).join(' · ');
    preview.textContent = (found.length ? `${plural(found.length, 'card', 'cards')}: ${fronts}${found.length > 6 ? ` and ${found.length - 6} more` : ''}` : 'No cards found yet.')
      + (skipped.length ? ` (Skipping ${skipped.join(' and ')}.)` : '');
  };
  const paintBulkHint = () => {
    const ch = sepSelect.value === 'colon' ? ':' : ',';
    const word = SEP_WORDS[sepSelect.value];
    const mode = modeSelect.value;
    sepLabel.hidden = mode === 'blocks';
    bulk.placeholder = mode === 'blocks'
      ? 'Leave a blank line between cards. The first line is the front, everything under it is the back:\n\nParts of a cell\n- nucleus\n- membrane\n\nMitosis\n- prophase\n- metaphase'
      : mode === 'notes'
        ? `Paste or type your notes. A bold line, or a line with a ${word}, starts a card; the lines under it are the back:\n\n**Front:**\nBack of *the card*\n- Blah blah\n\nFront${ch} Back *again*\n- Blahidy\n- Blah\n- Blah`
        : `One card per line:\nfront${ch} back\n(the first ${word} splits; use a tab instead if the front has one. Type \\n inside a line for a new line, like bullets.)`;
    paintPreview();
  };
  paintBulkHint();
  modeSelect.addEventListener('change', () => { saveBulkMode(modeSelect.value); paintBulkHint(); });
  sepSelect.addEventListener('change', () => { saveSeparator(sepSelect.value); paintBulkHint(); });
  bulk.addEventListener('input', paintPreview);
  const addBulk = async () => {
    const { cards: found, skipped } = parseBulk(bulk.value, modeSelect.value, sepSelect.value);
    for (const [f, b] of found) {
      await DB.add({ cls: state.cls, set: state.set, front: f, back: b, classFolder, setFolder, classColor });
    }
    if (skipped.length) await notify(`Added ${plural(found.length, 'card', 'cards')}. Skipped ${skipped.join(' and ')}.`, 'Bulk add');
    await render();
  };

  show(
    titleWithWallet(title(state.set), state.cls),
    h('div', { className: 'toolbar study-actions' },
      h('button', { onclick: () => startStudy(setCards, false), disabled: setCards.length === 0 }, `Study all (${setCards.length})`),
      h('button', { onclick: () => startStudy(missed, false), disabled: missed.length === 0 }, `Test missed (${missed.length})`),
      h('button', { onclick: () => startStudy(untested, false), disabled: untested.length === 0 }, `Test untested (${untested.length})`),
      h('button', { onclick: () => startStudy(correct, false), disabled: correct.length === 0 }, `Test correct (${correct.length})`),
      h('button', { className: 'play', onclick: () => playSet(state.cls, state.set), disabled: setCards.length === 0 }, icon('play'), 'Play a game'),
    ),
    section('Add card'),
    h('div', { className: 'add-form' }, front, back, h('button', { className: 'primary', onclick: addCard }, 'Add')),
    h('p', { className: 'format-tip' }, 'Formatting: *italic*  **bold**  ~~crossed out~~  `code`. Start a line with - for a bullet or 1. for a numbered list. Pasting from Docs, Word or a web page keeps its formatting.'),
    h('details', { className: 'panel' },
      h('summary', {}, 'Bulk add'),
      h('div', { className: 'bulk' }, h('label', { className: 'bulk-sep' }, 'Cards are', modeSelect), sepLabel, bulk, preview, h('button', { onclick: addBulk }, 'Add all')),
    ),
    h('div', { className: 'section-row' },
      section(`Cards · ${setCards.length}`),
      h('button', {
        className: 'small',
        disabled: setCards.length === 0,
        onclick: async () => {
          const ok = await confirmDialog({ title: 'Reset set?', message: `Reset the status of all ${setCards.length} cards in "${state.set}" to New?`, confirmText: 'Reset' });
          if (!ok) return;
          for (const c of setCards) await DB.setStatus(c.id, 2);
          render();
        },
      }, 'Reset set'),
    ),
    setCards.length === 0 ? empty('No cards yet.') : h('ol', { className: 'list cards' }, setCards.map(cardRow)),
  );
}

// ---------- Bulk add: reading pasted or typed text into cards ----------

// What splits front from back: 'comma' (default), 'colon' or 'either'. Remembered on this device.
const SEP_KEY = 'carduretor_bulk_separator';
const SEP_WORDS = { comma: 'comma', colon: 'colon', either: 'colon or comma' };
function loadSeparator() {
  const v = localStorage.getItem(SEP_KEY);
  return v in SEP_WORDS ? v : 'comma';
}
function saveSeparator(v) {
  localStorage.setItem(SEP_KEY, v in SEP_WORDS ? v : 'comma');
}

// How the box is read: 'notes' (default), 'lines' (one card per line) or 'blocks' (blank lines between cards).
const BULK_MODE_KEY = 'carduretor_bulk_mode';
const BULK_MODES = ['notes', 'lines', 'blocks'];
function loadBulkMode() {
  const v = localStorage.getItem(BULK_MODE_KEY);
  return BULK_MODES.includes(v) ? v : 'notes';
}
function saveBulkMode(v) {
  localStorage.setItem(BULK_MODE_KEY, BULK_MODES.includes(v) ? v : 'notes');
}

// Where front and back split in a line: a tab if there is one, else the first separator.
// Colons and commas between digits (10:30, 1,000) and in links (https://) don't count. -1 = none.
function sepIndex(line, sep = 'comma') {
  const tab = line.indexOf('\t');
  if (tab >= 0) return tab;
  const chars = sep === 'colon' ? ':' : sep === 'either' ? ':,' : ',';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (!chars.includes(ch)) continue;
    if (/\d/.test(line[i - 1] || '') && /\d/.test(line[i + 1] || '')) continue;
    if (ch === ':' && line.startsWith('//', i + 1)) continue;
    return i;
  }
  return -1;
}

const unescapeBulk = s => s.replace(/\\n/g, '\n'); // a typed \n is a new line on the card

// "front, back", "front: back" or "front<TAB>back" -> [front, back]; null if there is no separator.
function parseBulkLine(line, sep = 'comma') {
  const i = sepIndex(line, sep);
  if (i < 0) return null;
  const front = unescapeBulk(line.slice(0, i).trim());
  const back = unescapeBulk(line.slice(i + 1).trim());
  return front || back ? [front, back] : null;
}

// Text -> blocks of lines, split at blank lines (spaces-only lines count as blank).
function splitBlocks(text) {
  return text.replace(/\r/g, '').split(/\n[ \t]*\n/).map(b => b.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')).filter(b => b.trim());
}

// One block (the text between blank lines) is one card. Its first line is read like a front line
// in notes: all bold -> the front; with a separator -> before it is the front, after it starts the
// back; otherwise the whole line is the front. The lines under it are the back (bullets and indents kept).
function parseBlock(block, sep = 'comma') {
  const lines = block.split('\n');
  const head = frontLine(lines[0].trim(), sep);
  const first = head ? head.front : plainFront(lines[0].trim());
  const back = [head && head.rest ? head.rest : null, ...lines.slice(1)].filter(l => l !== null)
    .join('\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\n{3,}/g, '\n\n').trimEnd().replace(/^[ \t]+/, '');
  if (!back.trim()) return null; // a front with nothing to go on the back (one line, no separator)
  return first ? [first, unescapeBulk(back)] : null;
}

const BULLET_LINE = /^\s*(?:[-*•+]|\d+[.)])\s+/;

// A line that is all bold ("**Wordsworth:**", "**Wordsworth**:") -> what's inside; else null.
function boldLineText(t) {
  const m = /^(\*\*|__)(.+?)\1\s*[:,]?$/.exec(t);
  return m && !m[2].includes(m[1]) ? m[2] : null;
}

// A front as plain text: no bold or italic marks, no trailing colon or comma.
function plainFront(s) {
  s = s.replace(/\*\*|__/g, '').trim();
  const m = /^([*_])(.+)\1$/.exec(s);
  if (m) s = m[2].trim();
  return unescapeBulk(s.replace(/\s*[:,]\s*$/, '').trim());
}

// A line that starts a card -> {front, rest}: all bold ("**Wordsworth:**") -> front, nothing after;
// with a separator ("Shelley: Frankenstein") -> what's before it, and what's after it. Else null.
function frontLine(t, sep) {
  const bold = boldLineText(t);
  if (bold !== null && plainFront(bold)) return { front: plainFront(bold), rest: '' };
  const i = sepIndex(t, sep);
  if (i <= 0) return null;
  const head = t.slice(0, i);
  let rest = t.slice(i + 1);
  // A mark opened before the separator closes after it ("**Wordsworth:** Author of"): drop the closer.
  if ((head.match(/\*\*/g) || []).length % 2) rest = rest.replace(/^\s*\*\*/, '');
  if ((head.match(/__/g) || []).length % 2) rest = rest.replace(/^\s*__/, '');
  if ((head.replace(/\*\*/g, '').match(/\*/g) || []).length % 2) rest = rest.replace(/^\s*\*(?!\*)/, '');
  const front = plainFront(head);
  return front ? { front, rest: unescapeBulk(rest.trim()) } : null;
}

// Notes: a line that is all bold, or that has a separator, starts a card (bullets and indented
// lines never do). Bold line: the line is the front, the lines under it the back. Separator line:
// before it is the front, after it (plus the lines under it) the back. A back runs to the next front.
function parseNotes(text, sep = 'comma') {
  const cards = [];
  let cur = null, lead = 0, empty = 0;
  const finish = () => {
    if (!cur) return;
    const back = cur.back.join('\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\n{3,}/g, '\n\n').trimEnd();
    if (back.trim()) cards.push([cur.front, back]); else empty++;
    cur = null;
  };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const t = line.trim();
    const head = t && !BULLET_LINE.test(line) && !/^\s/.test(line) ? frontLine(t, sep) : null;
    if (head) {
      finish();
      cur = { front: head.front, back: head.rest ? [head.rest] : [] };
      continue;
    }
    if (cur) cur.back.push(unescapeBulk(line));
    else if (t) lead++;
  }
  finish();
  const skipped = [];
  if (lead) skipped.push(`${plural(lead, 'line', 'lines')} before the first front`);
  if (empty) skipped.push(`${plural(empty, 'front', 'fronts')} with nothing under ${empty === 1 ? 'it' : 'them'}`);
  return { cards, skipped };
}

// The box -> {cards: [[front, back]], skipped: ['3 lines with no comma or tab', …]}.
function parseBulk(text, mode, sep) {
  if (mode === 'notes') return parseNotes(text, sep);
  const blocks = mode === 'blocks';
  const entries = blocks ? splitBlocks(text) : text.split('\n').filter(l => l.trim());
  const cards = [];
  let bad = 0;
  for (const e of entries) {
    const pair = blocks ? parseBlock(e, sep) : parseBulkLine(e, sep);
    if (pair) cards.push(pair); else bad++;
  }
  const skipped = !bad ? []
    : blocks ? [`${plural(bad, 'block', 'blocks')} with only one line (a front needs a back under it, or a ${SEP_WORDS[sep]} or tab)`]
      : [`${plural(bad, 'line', 'lines')} with no ${SEP_WORDS[sep]} or tab`];
  return { cards, skipped };
}

const STATUS_LABEL = { 0: 'Missed', 1: 'Right', 2: 'New' };

// A card in the list: front and back as plain text with its status. Tap to edit.
function cardRow(card) {
  const status = card.status in STATUS_LABEL ? card.status : 2;
  return h('li', {},
    h('button', { className: 'card-tile', onclick: () => editCard(card), 'aria-label': `Edit card: ${card.front}` },
      h('span', { className: 'card-text' },
        h('span', { className: 'card-front' }, String(card.front ?? '').trim() ? richText(card.front) : '—'),
        h('span', { className: 'card-back' }, String(card.back ?? '').trim() ? richText(card.back) : '—'),
      ),
      h('span', { className: `pill status-${status}` }, STATUS_LABEL[status]),
    ),
  );
}

// Edit pop-up for one card: change the front and back, or delete it.
async function editCard(card) {
  const front = richPaste(h('textarea', { className: 'dialog-input', rows: 3, value: card.front, 'aria-label': 'Front' }));
  const back = richPaste(h('textarea', { className: 'dialog-input', rows: 3, value: card.back, 'aria-label': 'Back' }));
  const result = await openModal({
    title: 'Edit card',
    className: 'edit-card',
    content: [h('label', { className: 'field-label' }, 'Front'), front, h('label', { className: 'field-label' }, 'Back'), back],
    focus: front,
    buttons: [
      { label: 'Delete', value: 'delete', secondary: true, danger: true },
      { label: 'Cancel', value: null, secondary: true },
      { label: 'Save', primary: true, value: () => ({ front: front.value.trim(), back: back.value.trim() }) },
    ],
  });
  if (result === 'delete') {
    const ok = await confirmDialog({ title: 'Delete card?', message: 'This removes the card from the set.', confirmText: 'Delete' });
    if (!ok) return;
    await DB.remove(card.id);
  } else if (result && (result.front !== card.front || result.back !== card.back)) {
    await DB.update(card.id, result);
  } else {
    return;
  }
  render();
}

// ---------- Study mode ----------

let study = null; // { queue, index, flipped, results, shuffled, source }

// Keyboard shortcuts while studying: Space flips, A = Wrong, D = Right (after flipping).
// Set by renderStudy for the card on screen.
let studyKeys = null;

document.addEventListener('keydown', e => {
  if (state.view !== 'study' || !studyKeys) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('.overlay')) return; // a pop-up is open
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  const key = e.key.toLowerCase();
  if (key === ' ' || key === 'spacebar') {
    // Also stops the page scrolling and a focused button being "clicked" by Space.
    e.preventDefault();
    if (!e.repeat && studyKeys.flip) studyKeys.flip();
  } else if (key === 'a' && !e.repeat && studyKeys.wrong) {
    e.preventDefault();
    studyKeys.wrong();
  } else if (key === 'd' && !e.repeat && studyKeys.right) {
    e.preventDefault();
    studyKeys.right();
  } else if (key === 'enter' && studyKeys.enter) {
    e.preventDefault();
    if (!e.repeat) studyKeys.enter();
  } else if (/^[1-9]$/.test(key) && !e.repeat && studyKeys.choose) {
    e.preventDefault();
    studyKeys.choose(+key - 1);
  } else if (key === 'arrowleft' && studyKeys.prev) {
    e.preventDefault();
    studyKeys.prev();
  } else if (key === 'arrowright' && studyKeys.next) {
    e.preventDefault();
    studyKeys.next();
  }
});
// Space on a focused button fires its click when the key is released; block that too.
document.addEventListener('keyup', e => {
  if (state.view === 'study' && (e.key === ' ' || e.key === 'Spacebar') && !document.querySelector('.overlay')) e.preventDefault();
});
const FLASH_MS = 450; // how long the card flashes green/red after Right/Wrong

// How cards are answered: 'flip' (flip it, then say Right or Wrong yourself) or 'choice'
// (pick the back from 4). Chosen at the top of each study session; the last choice is kept.
const STUDY_MODE_KEY = 'carduretor_study_mode';
const STUDY_CHOICES = 4;
function loadStudyMode() {
  try { return localStorage.getItem(STUDY_MODE_KEY) === 'choice' ? 'choice' : 'flip'; } catch { return 'flip'; }
}
function saveStudyMode(mode) {
  try { localStorage.setItem(STUDY_MODE_KEY, mode); } catch {}
}

// The choices for a multiple choice card: its back and up to 3 other backs, from the same set
// first, then the rest of its class. Backs with the same text count once. Fewer than 2 means
// there's nothing to choose between (the card is flipped instead).
function studyChoices(card, all) {
  const norm = t => String(t ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const right = norm(card.back);
  const taken = new Set([right]);
  const wrong = [];
  const take = pool => {
    for (const c of shuffle(pool)) {
      if (wrong.length >= STUDY_CHOICES - 1) return;
      const k = norm(c.back);
      if (!k || taken.has(k)) continue;
      taken.add(k);
      wrong.push(c.back);
    }
  };
  const inClass = all.filter(c => c.class === card.class && c.id !== card.id);
  take(inClass.filter(c => c.set === card.set));
  take(inClass.filter(c => c.set !== card.set));
  return wrong.length ? shuffle([card.back, ...wrong]) : [card.back];
}

function startStudy(cards, shuffled) {
  study = {
    source: cards,
    queue: shuffled ? shuffle(cards) : cards.slice(),
    index: 0,
    flipped: false,
    results: {}, // card id -> 1 (Right) or 0 (Wrong) this round; changing your mind overwrites
    choices: {}, // card id -> the backs offered (multiple choice), kept so going back shows the same ones
    picked: {}, // card id -> which choice was picked (multiple choice; one pick per card)
    paid: {}, // card id -> Cardency paid for it this round (going back to change an answer pays only the difference)
    earned: 0,
    shuffled,
  };
  go({ view: 'study' });
}

// Study the same cards again (e.g. the ones you just tested), with any edits since.
// Cards deleted in the meantime are skipped.
async function repeatStudy(ids, shuffled) {
  const byId = new Map((await DB.all()).map(c => [c.id, c]));
  const cards = ids.map(id => byId.get(id)).filter(Boolean);
  if (cards.length) startStudy(cards, shuffled);
}

// Totals for the round so far. Skipped = cards passed over with Next, never marked.
function studyStats() {
  const marks = study.queue.map(c => study.results[c.id]);
  return {
    right: marks.filter(m => m === 1).length,
    wrong: marks.filter(m => m === 0).length,
    skipped: marks.filter(m => m === undefined).length,
    missedIds: study.queue.filter(c => study.results[c.id] === 0).map(c => c.id),
  };
}

// Move to another card without marking it (Previous / Next).
function stepStudy(delta) {
  const next = study.index + delta;
  if (next < 0 || next > study.queue.length) return;
  study.index = next;
  study.flipped = false;
  render();
}

function renderStudy(allCards) {
  const { queue, index } = study;

  if (index >= queue.length) {
    studyKeys = { prev: () => stepStudy(-1) };
    const { right, wrong, skipped, missedIds } = studyStats();
    show(
      title('Done'),
      h('div', { className: `stats${skipped ? ' three' : ''}` },
        h('div', { className: 'stat' }, h('span', { className: 'num' }, right), h('span', {}, 'Right')),
        h('div', { className: 'stat' }, h('span', { className: 'num' }, wrong), h('span', {}, 'Missed')),
        skipped ? h('div', { className: 'stat' }, h('span', { className: 'num' }, skipped), h('span', {}, 'Skipped')) : null,
      ),
      cardencyEarned(study.earned),
      h('div', { className: 'done-actions' },
        h('button', { onclick: () => repeatStudy(study.source.map(c => c.id), study.shuffled) },
          icon('repeat'), `Repeat these ${plural(study.source.length, 'card', 'cards')}`),
        missedIds.length ? h('button', { onclick: () => repeatStudy(missedIds, study.shuffled) },
          icon('repeat'), `Repeat my misses (${missedIds.length})`) : null,
        h('button', { className: 'secondary', onclick: () => stepStudy(-1) }, icon('back'), 'Previous card'),
        h('button', { className: 'secondary', onclick: () => go({ view: 'set' }) }, 'Back to set'),
      ),
    );
    return;
  }

  const card = queue[index];
  const mode = loadStudyMode();
  if (mode === 'choice' && !study.choices[card.id]) study.choices[card.id] = studyChoices(card, allCards || []);
  const choices = mode === 'choice' ? study.choices[card.id] : null;
  const choice = !!choices && choices.length > 1; // (a card with nothing to choose between is flipped)
  const picked = choice ? study.picked[card.id] : undefined;
  const pickedDone = picked !== undefined;
  const advance = () => { study.index++; study.flipped = false; render(); };

  // A mark's Cardency (going back to change an answer pays only the difference) and its save.
  const record = status => {
    const worth = status === 1 ? CARDENCY.studyRight : CARDENCY.studyWrong;
    const paid = study.paid[card.id] || 0;
    if (worth > paid) {
      study.paid[card.id] = worth;
      study.earned += Cardency.earn(card.class, worth - paid);
      Cardency.float(worth - paid, cardEl);
    }
    study.results[card.id] = status;
    return DB.setStatus(card.id, status);
  };

  const flip = () => { study.flipped = !study.flipped; render(); };
  let answered = false;
  // Right/Wrong: the card flashes green or red, then the next card comes up.
  const mark = status => async () => {
    if (answered) return; // ignore a double tap during the flash
    answered = true;
    cardEl.classList.add(status === 1 ? 'flash-right' : 'flash-wrong');
    app.querySelectorAll('.answer button').forEach(b => { b.disabled = true; });
    await Promise.all([record(status), new Promise(r => setTimeout(r, FLASH_MS))]);
    advance();
  };
  // Multiple choice: the pick is marked at once; the right choice shows green (and yours red if
  // it wasn't), the card shows its back, and Next moves on.
  const choose = async i => {
    if (pickedDone || answered || !choices[i]) return;
    answered = true;
    study.picked[card.id] = i;
    const status = choices[i] === card.back ? 1 : 0;
    await record(status);
    render();
  };
  studyKeys = choice
    ? {
        choose: i => choose(i),
        flip: () => pickedDone && advance(),
        enter: () => pickedDone && advance(),
        prev: () => !answered && stepStudy(-1),
        next: () => !answered && stepStudy(1),
      }
    : {
        flip,
        wrong: () => study.flipped && mark(0)(),
        right: () => study.flipped && mark(1)(),
        prev: () => !answered && stepStudy(-1),
        next: () => !answered && stepStudy(1),
      };

  const showBack = choice ? pickedDone : study.flipped;
  const gotIt = pickedDone && choices[picked] === card.back;
  const cardEl = choice
    ? h('div', { className: `flashcard${pickedDone ? (gotIt ? ' flash-right' : ' flash-wrong') : ''}`, role: 'group', 'aria-label': 'Card' },
        h('span', { className: 'side' }, showBack ? 'Back' : 'Front'),
        h('span', { className: 'face' }, richText(showBack ? card.back : card.front)),
        h('span', { className: 'hint' }, pickedDone ? (gotIt ? 'Right' : 'Wrong') : 'Pick the back'),
      )
    : h('button', { className: 'flashcard', onclick: flip, 'aria-label': 'Flip card' },
        h('span', { className: 'side' }, study.flipped ? 'Back' : 'Front'),
        h('span', { className: 'face' }, richText(study.flipped ? card.back : card.front)),
        h('span', { className: 'hint' }, study.flipped ? '' : 'Tap to flip', study.flipped ? null : h('span', { className: 'kbd-hint' }, ' (or press Space)')),
      );

  const modeBtn = (value, label) => h('button', {
    type: 'button', className: 'seg', 'aria-pressed': String(mode === value),
    onclick: () => { if (mode !== value) { saveStudyMode(value); render(); } },
  }, label);

  let answerRow;
  if (choice) {
    answerRow = h('div', { className: `answer choices${pickedDone ? ' done' : ''}` },
      choices.map((text, i) => h('button', {
        className: 'choice' + (pickedDone && text === card.back ? ' is-right' : '') + (pickedDone && i === picked && text !== card.back ? ' is-wrong' : ''),
        disabled: pickedDone,
        onclick: () => choose(i),
      },
      pickedDone && text === card.back ? icon('check') : pickedDone && i === picked ? icon('x') : h('kbd', {}, String(i + 1)),
      h('span', { className: 'choice-text' }, richText(text)))),
      pickedDone ? h('button', { className: 'choice-next', onclick: advance }, index === queue.length - 1 ? 'Finish' : 'Next card', h('kbd', {}, 'Space')) : null,
    );
  } else if (study.flipped) {
    answerRow = h('div', { className: 'answer' },
      h('button', { className: 'wrong', onclick: mark(0) }, icon('x'), 'Wrong', h('kbd', {}, 'A')),
      h('button', { className: 'right', onclick: mark(1) }, icon('check'), 'Right', h('kbd', {}, 'D')),
    );
  } else {
    answerRow = h('div', { className: 'answer one' }, h('button', { onclick: flip }, 'Flip', h('kbd', {}, 'Space')));
  }

  show(
    h('div', { className: 'study-top' },
      h('span', { className: 'count' }, `${index + 1} / ${queue.length}`),
      h('div', { className: 'toolbar' },
        h('div', { className: 'segmented study-mode', role: 'group', 'aria-label': 'How to answer' },
          modeBtn('flip', 'Card flip'), modeBtn('choice', 'Multiple choice')),
        h('button', { className: 'small', onclick: () => startStudy(study.source, !study.shuffled) }, study.shuffled ? 'Unshuffle' : 'Shuffle'),
        h('button', { className: 'small', onclick: () => go({ view: 'set' }) }, 'Exit'),
      ),
    ),
    h('div', { className: 'progress' },
      h('div', { className: 'bar', style: `width:${(index / queue.length) * 100}%` }),
    ),
    cardEl,
    mode === 'choice' && !choice ? h('p', { className: 'hint study-note' }, 'No other answers in this class to choose from, so flip this one.') : null,
    answerRow,
    h('div', { className: 'step' },
      h('button', { className: 'small secondary', disabled: index === 0, onclick: () => stepStudy(-1) },
        icon('back'), 'Previous', h('kbd', {}, '←')),
      h('button', { className: 'small secondary', onclick: () => stepStudy(1) },
        index === queue.length - 1 ? 'Finish' : 'Next', icon('chevron'), h('kbd', {}, '→')),
    ),
  );
}

render();
