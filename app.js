// Flashcard app UI.
// Classes and sets are derived from the cards' `class` and `set` fields.
// Folders work the same way: a class is "in" a folder when its cards' `class_folder`
// says so, and a set when its cards' `set_folder` says so. Folders nest: a folder is a
// path like "Spring 2027/Biology" (names can't contain "/"). Set folders belong to one class.

// Shown in the footer. Bump this when you release a change.
const APP_VERSION = '1.0.0';

const app = document.getElementById('app');
document.getElementById('version').textContent = `v${APP_VERSION}`;
const crumbs = document.getElementById('crumbs');

// Current view state
// folder = the class folder currently open, setFolder = the set folder currently open.
let state = { view: 'classes', folder: null, cls: null, setFolder: null, set: null };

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

// Add elements to the page, skipping empty placeholders (null/false). Passing null
// straight to append() would print the word "null" on screen.
function show(...nodes) {
  app.append(...nodes.filter(n => n != null && n !== false));
}

function go(next) {
  state = { ...state, ...next };
  render();
}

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

function renderCrumbs() {
  crumbs.replaceChildren();
  const link = (label, next) => h('a', { href: '#', onclick: e => { e.preventDefault(); go(next); } }, label);
  const sep = () => h('span', { className: 'sep' }, '›');
  const parts = [link('Classes', { view: 'classes', folder: null, cls: null, setFolder: null, set: null })];
  const folderSegs = state.folder ? state.folder.split(SEP) : [];
  folderSegs.forEach((seg, i) => parts.push(sep(),
    link(`📁 ${seg}`, { view: 'classes', folder: folderSegs.slice(0, i + 1).join(SEP), cls: null, setFolder: null, set: null })));
  if (state.cls) parts.push(sep(), link(state.cls, { view: 'sets', setFolder: null, set: null }));
  const setFolderSegs = state.setFolder ? state.setFolder.split(SEP) : [];
  setFolderSegs.forEach((seg, i) => parts.push(sep(),
    link(`📁 ${seg}`, { view: 'sets', setFolder: setFolderSegs.slice(0, i + 1).join(SEP), set: null })));
  if (state.set) parts.push(sep(), link(state.set, { view: 'set' }));
  if (parts.length > 1) crumbs.append(...parts); // on the home screen it would just repeat the title
}

async function render() {
  renderCrumbs();
  const cards = await DB.all();
  applyAccent(cards);
  app.replaceChildren();
  if (state.view === 'classes') renderClasses(cards);
  else if (state.view === 'sets') renderSets(cards);
  else if (state.view === 'set') renderSet(cards);
  else if (state.view === 'study') renderStudy();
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

// Inside a class with an accent color: buttons take the accent and the page gets the
// top-of-screen gradient (see styles.css). Everywhere else the defaults apply.
function applyAccent(cards) {
  const inClass = state.cls ? cards.filter(c => c.class === state.cls) : [];
  const color = inClass.length ? commonValue(inClass, 'class_color') : '';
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
}

// Small colored dot for lists; nothing when the class has no color.
function swatch(color) {
  return color ? h('span', { className: 'dot', style: `background:${color}` }) : null;
}

// One list row: a wide "open" button (name + details) and a ⋯ button that reveals
// the row's other actions. actions: [[label, onclick], ...]
function itemRow({ name, meta, lead = null, onOpen, actions = [] }) {
  const row = h('li', { className: 'row' });
  row.append(
    h('button', { className: 'open', onclick: onOpen },
      h('span', { className: 'name' }, lead, name),
      h('span', { className: 'meta' }, meta),
    ),
    actions.length ? h('button', {
      className: 'more',
      title: 'More actions',
      'aria-label': `More actions for ${name}`,
      onclick: () => row.classList.toggle('show-actions'),
    }, '⋯') : '',
    actions.length ? h('div', { className: 'actions' },
      actions.map(([label, fn]) => h('button', { className: 'small', onclick: fn }, label)),
    ) : '',
  );
  return row;
}

function title(text) {
  return h('h2', { className: 'title' }, text);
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

// Every folder that exists, including ones that only hold other folders.
function allFolderPaths(groups) {
  const paths = new Set();
  for (const g of groups) {
    const segs = g.folder ? g.folder.split(SEP) : [];
    segs.forEach((_, i) => paths.add(segs.slice(0, i + 1).join(SEP)));
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

// The folders directly inside `open` ('' = top level), each with how many classes (or
// sets) are anywhere inside it.
function childFolders(groups, open) {
  const counts = new Map();
  for (const g of groups) {
    if (!g.folder || g.folder === open) continue;
    if (open && !isInside(g.folder, open)) continue;
    const rest = open ? g.folder.slice(open.length + 1) : g.folder;
    const name = rest.split(SEP)[0];
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count, path: open ? open + SEP + name : name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function folderRow(name, countText, onOpen, actions) {
  return itemRow({
    name,
    lead: h('span', { className: 'icon' }, '📁'),
    meta: countText,
    onOpen,
    actions,
  });
}

function countsText(cards) {
  const missed = cards.filter(c => c.status === 0).length;
  return `${plural(cards.length, 'card', 'cards')}${missed ? ` · ${missed} missed` : ''}`;
}

// Re-path everything inside folder `oldPath` (and its subfolders) to start with
// `newPath` instead ('' = the top level). inScope picks which cards to look at: all
// cards for classes, one class for sets.
async function changeFolder(folderField, keyField, inScope, oldPath, newPath) {
  const cards = (await DB.all()).filter(inScope);
  const byNewPath = new Map();
  for (const g of groupsOf(cards, keyField, folderField)) {
    if (!g.folder || !isInside(g.folder, oldPath)) continue;
    const to = replacePrefix(g.folder, oldPath, newPath);
    if (!byNewPath.has(to)) byNewPath.set(to, []);
    byNewPath.get(to).push(...g.cards.map(c => c.id));
  }
  for (const [to, ids] of byNewPath) await DB.updateMany(ids, { [folderField]: to });
  render();
}

function renameFolder(folderField, keyField, inScope, path) {
  const name = prompt(`Rename folder "${lastSegment(path)}" to:`, lastSegment(path))?.trim();
  if (!name || name === lastSegment(path)) return;
  if (name.includes(SEP)) { alert(`Folder names can't contain "${SEP}".`); return; }
  const parent = parentOf(path);
  changeFolder(folderField, keyField, inScope, path, parent ? parent + SEP + name : name);
}

// Move a whole folder (with everything in it) into another folder.
function moveFolder(folderField, keyField, inScope, path, allPaths) {
  const msg = `Move folder "${lastSegment(path)}" into which folder? Type its full path, ` +
    `like Spring 2027${SEP}Biology (blank = top level).` +
    (allPaths.length ? `\nExisting folders: ${allPaths.join(', ')}` : '');
  const answer = prompt(msg, parentOf(path));
  if (answer === null) return;
  const target = cleanPath(answer);
  if (isInside(target, path)) { alert("A folder can't be moved into itself."); return; }
  const to = target ? target + SEP + lastSegment(path) : lastSegment(path);
  if (to === path) return;
  changeFolder(folderField, keyField, inScope, path, to);
}

// Dissolve a folder: its classes/sets and subfolders move up one level.
function ungroupFolder(folderField, keyField, inScope, path) {
  if (!confirm(`Ungroup folder "${lastSegment(path)}"? Its contents move up one level; nothing is deleted.`)) return;
  changeFolder(folderField, keyField, inScope, path, parentOf(path));
}

function folderActions(folderField, keyField, inScope, path, allPaths) {
  return [
    ['Rename folder', () => renameFolder(folderField, keyField, inScope, path)],
    ['Move folder', () => moveFolder(folderField, keyField, inScope, path, allPaths)],
    ['Ungroup', () => ungroupFolder(folderField, keyField, inScope, path)],
  ];
}

// Move one class (kind 'class') or one set (kind 'set') into a folder.
async function moveGroup(kind, name, currentFolder, existingFolders) {
  const folderField = kind === 'class' ? 'class_folder' : 'set_folder';
  const msg = `Move ${kind} "${name}" to which folder? Type its full path, like Spring 2027${SEP}Biology ` +
    `(blank = no folder; a new name creates the folder).` +
    (existingFolders.length ? `\nExisting folders: ${existingFolders.join(', ')}` : '');
  const answer = prompt(msg, currentFolder);
  if (answer === null) return;
  const folder = cleanPath(answer);
  if (folder === currentFolder) return;
  const cards = await DB.all();
  const targets = kind === 'class'
    ? cards.filter(c => c.class === name)
    : cards.filter(c => c.class === state.cls && c.set === name);
  await DB.updateMany(targets.map(c => c.id), { [folderField]: folder });
  render();
}

// ---------- Classes ----------

function renderClasses(cards) {
  const groups = groupsOf(cards, 'class', 'class_folder');
  const folders = allFolderPaths(groups);
  const open = state.folder || '';
  const shown = groups.filter(g => g.folder === open);
  const allScope = () => true;

  const subfolders = childFolders(groups, open);
  const folderRows = subfolders.map(f => folderRow(f.name, plural(f.count, 'class', 'classes'),
    () => go({ folder: f.path }),
    folderActions('class_folder', 'class', allScope, f.path, folders)));
  const classRows = shown.map(g => itemRow({
    name: g.name,
    lead: swatch(g.color),
    meta: countsText(g.cards),
    onOpen: () => go({ view: 'sets', cls: g.name, setFolder: null, set: null }),
    actions: [
      ['Rename', () => renameGroup('class', g.name)],
      ['Move to folder', () => moveGroup('class', g.name, g.folder, folders)],
    ],
  }));

  show(
    title(open ? `📁 ${lastSegment(open)}` : 'Classes'),
    h('div', { className: 'toolbar' },
      h('button', {
        onclick: () => {
          const name = prompt('New class name:')?.trim();
          if (name) go({ view: 'sets', cls: name, setFolder: null, set: null });
        },
      }, open ? `+ New class in "${lastSegment(open)}"` : '+ New class'),
    ),
    groups.length === 0 ? empty('No classes yet. Make one to get started.') : null,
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
    alert('That file is not a valid backup.');
    return;
  }
  if (!data || !Array.isArray(data.cards)) {
    alert('That file is not a Carduretor backup.');
    return;
  }
  const added = await DB.importCards(data.cards);
  alert(`Imported ${added} new card${added === 1 ? '' : 's'}. ${data.cards.length - added} skipped (already here or invalid).`);
  render();
}

// ---------- Sets in a class ----------

function renderSets(cards) {
  const inClass = cards.filter(c => c.class === state.cls);
  const groups = groupsOf(inClass, 'set', 'set_folder');
  const folders = allFolderPaths(groups);
  const open = state.setFolder || '';
  const shown = groups.filter(g => g.folder === open);
  const inThisClass = c => c.class === state.cls;
  const classColor = commonValue(inClass, 'class_color');
  // 'change' fires when the picker is closed, not on every drag, so it queues one update.
  const setClassColor = async color => {
    await DB.updateMany(inClass.map(c => c.id), { class_color: color });
    render();
  };

  const folderRows = childFolders(groups, open).map(f => folderRow(f.name, plural(f.count, 'set', 'sets'),
    () => go({ setFolder: f.path }),
    folderActions('set_folder', 'set', inThisClass, f.path, folders)));
  const setRows = shown.map(g => itemRow({
    name: g.name,
    meta: countsText(g.cards),
    onOpen: () => go({ view: 'set', set: g.name }),
    actions: [
      ['Rename', () => renameGroup('set', g.name)],
      ['Move to folder', () => moveGroup('set', g.name, g.folder, folders)],
    ],
  }));

  show(
    title(open ? `📁 ${lastSegment(open)}` : state.cls),
    // Accent color setting: on the class's main page only, once the class has cards.
    open || inClass.length === 0 ? null : h('div', { className: 'setting' },
      h('label', { htmlFor: 'accent-input' }, 'Accent color'),
      h('input', { id: 'accent-input', type: 'color', value: classColor || '#FFFAFA', onchange: e => setClassColor(e.target.value) }),
      classColor
        ? h('button', { className: 'small', onclick: () => setClassColor('') }, 'Clear')
        : h('span', { className: 'hint' }, 'Not set'),
    ),
    h('div', { className: 'toolbar' },
      h('button', {
        onclick: () => {
          const name = prompt('New set name:')?.trim();
          if (name) go({ view: 'set', set: name });
        },
      }, open ? `+ New set in "${lastSegment(open)}"` : '+ New set'),
    ),
    groups.length === 0 ? empty('No sets yet. A class is saved once it has at least one card.') : null,
    open && shown.length === 0 && folderRows.length === 0 ? empty('This folder is empty.') : null,
    folderRows.length || setRows.length ? h('ul', { className: 'list' }, folderRows, setRows) : null,
  );
}

// Rename a class or set by updating every card in it.
async function renameGroup(kind, oldName) {
  const name = prompt(`Rename ${kind} "${oldName}" to:`, oldName)?.trim();
  if (!name || name === oldName) return;
  const cards = await DB.all();
  const targets = kind === 'class'
    ? cards.filter(c => c.class === oldName)
    : cards.filter(c => c.class === state.cls && c.set === oldName);
  await DB.updateMany(targets.map(c => c.id), { [kind]: name });
  render();
}

// ---------- Cards in a set ----------

function renderSet(cards) {
  const setCards = cards.filter(c => c.class === state.cls && c.set === state.set);
  const missed = setCards.filter(c => c.status === 0);

  // New cards join the class's and set's folder; a brand-new class or set joins the folder that is open.
  const inClass = cards.filter(c => c.class === state.cls);
  const classFolder = inClass.length ? commonValue(inClass, 'class_folder') : (state.folder || '');
  const classColor = commonValue(inClass, 'class_color');
  const setFolder = setCards.length ? commonValue(setCards, 'set_folder') : (state.setFolder || '');

  const front = h('textarea', { rows: 2, placeholder: 'Front' });
  const back = h('textarea', { rows: 2, placeholder: 'Back' });
  const addCard = async () => {
    if (!front.value.trim() && !back.value.trim()) return;
    await DB.add({ cls: state.cls, set: state.set, front: front.value.trim(), back: back.value.trim(), classFolder, setFolder, classColor });
    await render();
    app.querySelector('textarea')?.focus();
  };

  const bulk = h('textarea', { rows: 6, placeholder: 'One card per line:\nfront, back\n(first comma splits; use a tab instead if the front has commas)' });
  const addBulk = async () => {
    let added = 0;
    let skipped = 0;
    for (const line of bulk.value.split('\n')) {
      if (!line.trim()) continue;
      const pair = parseBulkLine(line);
      if (!pair) { skipped++; continue; }
      await DB.add({ cls: state.cls, set: state.set, front: pair[0], back: pair[1], classFolder, setFolder, classColor });
      added++;
    }
    if (skipped) alert(`Added ${added} cards. Skipped ${skipped} lines with no comma or tab.`);
    await render();
  };

  show(
    title(state.set),
    h('div', { className: 'toolbar' },
      h('button', { onclick: () => startStudy(setCards, false), disabled: setCards.length === 0 }, `Study all (${setCards.length})`),
      h('button', { onclick: () => startStudy(missed, false), disabled: missed.length === 0 }, `Test missed (${missed.length})`),
      h('button', {
        className: 'small',
        disabled: setCards.length === 0,
        onclick: async () => {
          if (!confirm(`Reset status for all ${setCards.length} cards in "${state.set}"?`)) return;
          for (const c of setCards) await DB.setStatus(c.id, 2);
          render();
        },
      }, 'Reset set'),
    ),
    section('Add card'),
    h('div', { className: 'add-form' }, front, back, h('button', { onclick: addCard }, 'Add')),
    h('details', { className: 'panel' },
      h('summary', {}, 'Bulk add'),
      h('div', { className: 'bulk' }, bulk, h('button', { onclick: addBulk }, 'Add all')),
    ),
    section(`Cards · ${setCards.length}`),
    setCards.length === 0 ? empty('No cards yet.') : h('ol', { className: 'list cards' }, setCards.map(cardRow)),
  );
}

// "front, back" or "front<TAB>back" -> [front, back]; null if there is no separator.
function parseBulkLine(line) {
  let i = line.indexOf('\t');
  if (i < 0) i = line.indexOf(',');
  if (i < 0) return null;
  const front = line.slice(0, i).trim();
  const back = line.slice(i + 1).trim();
  return front || back ? [front, back] : null;
}

const STATUS_LABEL = { 0: 'Missed', 1: 'Right', 2: 'New' };

function cardRow(card) {
  const save = field => async e => {
    await DB.update(card.id, { [field]: e.target.value.trim() });
  };
  const status = card.status in STATUS_LABEL ? card.status : 2;
  return h('li', { className: 'card-row' },
    h('textarea', { rows: 2, value: card.front, 'aria-label': 'Front', onchange: save('front') }),
    h('textarea', { rows: 2, value: card.back, 'aria-label': 'Back', onchange: save('back') }),
    h('div', { className: 'card-side' },
      h('span', { className: `pill status-${status}` }, STATUS_LABEL[status]),
      h('button', {
        className: 'small',
        onclick: async () => {
          if (!confirm('Delete this card?')) return;
          await DB.remove(card.id);
          render();
        },
      }, 'Delete'),
    ),
  );
}

// ---------- Study mode ----------

let study = null; // { queue, index, flipped, right, wrong, shuffled, source }

function startStudy(cards, shuffled) {
  study = {
    source: cards,
    queue: shuffled ? shuffle(cards) : cards.slice(),
    index: 0,
    flipped: false,
    right: 0,
    wrong: 0,
    shuffled,
  };
  go({ view: 'study' });
}

function renderStudy() {
  const { queue, index } = study;

  if (index >= queue.length) {
    show(
      title('Done'),
      h('div', { className: 'stats' },
        h('div', { className: 'stat' }, h('span', { className: 'num' }, study.right), h('span', {}, 'Right')),
        h('div', { className: 'stat' }, h('span', { className: 'num' }, study.wrong), h('span', {}, 'Missed')),
      ),
      h('div', { className: 'toolbar' },
        h('button', { onclick: () => go({ view: 'set' }) }, 'Back to set'),
      ),
    );
    return;
  }

  const card = queue[index];
  const flip = () => { study.flipped = !study.flipped; render(); };
  const mark = status => async () => {
    await DB.setStatus(card.id, status);
    if (status === 1) study.right++; else study.wrong++;
    study.index++;
    study.flipped = false;
    render();
  };

  show(
    h('div', { className: 'study-top' },
      h('span', { className: 'count' }, `${index + 1} / ${queue.length}`),
      h('div', { className: 'toolbar' },
        h('button', { className: 'small', onclick: () => startStudy(study.source, !study.shuffled) }, study.shuffled ? 'Unshuffle' : 'Shuffle'),
        h('button', { className: 'small', onclick: () => go({ view: 'set' }) }, 'Exit'),
      ),
    ),
    h('div', { className: 'progress' },
      h('div', { className: 'bar', style: `width:${(index / queue.length) * 100}%` }),
    ),
    h('button', { className: 'flashcard', onclick: flip, 'aria-label': 'Flip card' },
      h('span', { className: 'side' }, study.flipped ? 'Back' : 'Front'),
      h('span', { className: 'face' }, study.flipped ? card.back : card.front),
      h('span', { className: 'hint' }, study.flipped ? '' : 'Tap to flip'),
    ),
    study.flipped
      ? h('div', { className: 'answer' },
          h('button', { onclick: mark(0) }, 'Wrong'),
          h('button', { onclick: mark(1) }, 'Right'),
        )
      : h('div', { className: 'answer one' }, h('button', { onclick: flip }, 'Flip')),
  );
}

render();
