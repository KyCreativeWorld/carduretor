// Phase 1: local-only flashcard app.
// Classes and sets are derived from the cards' `class` and `set` fields.

const app = document.getElementById('app');
const crumbs = document.getElementById('crumbs');

// Current view state
let state = { view: 'classes', cls: null, set: null };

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
  const parts = [h('a', { href: '#', onclick: e => { e.preventDefault(); go({ view: 'classes', cls: null, set: null }); } }, 'Classes')];
  if (state.cls) {
    parts.push(' / ', h('a', { href: '#', onclick: e => { e.preventDefault(); go({ view: 'sets', set: null }); } }, state.cls));
  }
  if (state.set) {
    parts.push(' / ', h('a', { href: '#', onclick: e => { e.preventDefault(); go({ view: 'set' }); } }, state.set));
  }
  crumbs.append(...parts);
}

async function render() {
  renderCrumbs();
  const cards = await DB.all();
  app.replaceChildren();
  if (state.view === 'classes') renderClasses(cards);
  else if (state.view === 'sets') renderSets(cards);
  else if (state.view === 'set') renderSet(cards);
  else if (state.view === 'study') renderStudy();
}

// ---------- Classes ----------

function renderClasses(cards) {
  const classes = uniqueSorted(cards.map(c => c.class));
  app.append(
    h('h2', {}, 'Classes'),
    h('button', {
      onclick: () => {
        const name = prompt('New class name:')?.trim();
        if (name) go({ view: 'sets', cls: name, set: null });
      },
    }, '+ New class'),
    classes.length === 0 ? h('p', {}, 'No classes yet.') : null,
    h('ul', {}, classes.map(cls => {
      const inClass = cards.filter(c => c.class === cls);
      const missed = inClass.filter(c => c.status === 0).length;
      return h('li', {},
        h('button', { onclick: () => go({ view: 'sets', cls, set: null }) }, cls),
        ` (${inClass.length} cards, ${missed} missed) `,
        h('button', { onclick: () => renameGroup('class', cls) }, 'Rename'),
      );
    })),
    h('h3', {}, 'Backup'),
    h('p', {},
      h('button', { onclick: exportBackup }, 'Export backup'),
      ' ',
      h('button', { onclick: () => importInput.click() }, 'Import backup'),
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
  const sets = uniqueSorted(inClass.map(c => c.set));
  app.append(
    h('h2', {}, state.cls),
    h('button', {
      onclick: () => {
        const name = prompt('New set name:')?.trim();
        if (name) go({ view: 'set', set: name });
      },
    }, '+ New set'),
    sets.length === 0 ? h('p', {}, 'No sets yet. A class is saved once it has at least one card.') : null,
    h('ul', {}, sets.map(set => {
      const setCards = inClass.filter(c => c.set === set);
      const missed = setCards.filter(c => c.status === 0).length;
      return h('li', {},
        h('button', { onclick: () => go({ view: 'set', set }) }, set),
        ` (${setCards.length} cards, ${missed} missed) `,
        h('button', { onclick: () => renameGroup('set', set) }, 'Rename'),
      );
    })),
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
  for (const c of targets) await DB.update(c.id, { [kind]: name });
  render();
}

// ---------- Cards in a set ----------

function renderSet(cards) {
  const setCards = cards.filter(c => c.class === state.cls && c.set === state.set);
  const missed = setCards.filter(c => c.status === 0);

  const front = h('textarea', { rows: 2, cols: 30, placeholder: 'Front' });
  const back = h('textarea', { rows: 2, cols: 30, placeholder: 'Back' });
  const addCard = async () => {
    if (!front.value.trim() && !back.value.trim()) return;
    await DB.add({ cls: state.cls, set: state.set, front: front.value.trim(), back: back.value.trim() });
    await render();
    app.querySelector('textarea')?.focus();
  };

  const bulk = h('textarea', { rows: 5, cols: 60, placeholder: 'One card per line:\nfront, back\n(first comma splits; use a tab instead if the front has commas)' });
  const addBulk = async () => {
    let added = 0;
    let skipped = 0;
    for (const line of bulk.value.split('\n')) {
      if (!line.trim()) continue;
      const pair = parseBulkLine(line);
      if (!pair) { skipped++; continue; }
      await DB.add({ cls: state.cls, set: state.set, front: pair[0], back: pair[1] });
      added++;
    }
    if (skipped) alert(`Added ${added} cards. Skipped ${skipped} lines with no comma or tab.`);
    await render();
  };

  app.append(
    h('h2', {}, state.set),
    h('p', {},
      h('button', { onclick: () => startStudy(setCards, false), disabled: setCards.length === 0 }, `Study all (${setCards.length})`),
      ' ',
      h('button', { onclick: () => startStudy(missed, false), disabled: missed.length === 0 }, `Test missed cards (${missed.length})`),
      ' ',
      h('button', {
        disabled: setCards.length === 0,
        onclick: async () => {
          if (!confirm(`Reset status for all ${setCards.length} cards in "${state.set}"?`)) return;
          for (const c of setCards) await DB.setStatus(c.id, 2);
          render();
        },
      }, 'Reset set'),
    ),
    h('h3', {}, 'Add card'),
    h('div', {}, front, ' ', back, ' ', h('button', { onclick: addCard }, 'Add')),
    h('h3', {}, 'Bulk add'),
    h('div', {}, bulk, ' ', h('button', { onclick: addBulk }, 'Add all')),
    h('h3', {}, `Cards (${setCards.length})`),
    setCards.length === 0 ? h('p', {}, 'No cards yet.') : null,
    h('ol', {}, setCards.map(cardRow)),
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

const STATUS_LABEL = { 0: 'wrong', 1: 'right', 2: 'not tested' };

function cardRow(card) {
  const save = field => async e => {
    await DB.update(card.id, { [field]: e.target.value.trim() });
  };
  return h('li', {},
    h('textarea', { rows: 2, cols: 30, value: card.front, onchange: save('front') }),
    ' ',
    h('textarea', { rows: 2, cols: 30, value: card.back, onchange: save('back') }),
    ` [${STATUS_LABEL[card.status] ?? 'not tested'}] `,
    h('button', {
      onclick: async () => {
        if (!confirm('Delete this card?')) return;
        await DB.remove(card.id);
        render();
      },
    }, 'Delete'),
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
    app.append(
      h('h2', {}, 'Done'),
      h('p', {}, `Right: ${study.right}  Wrong: ${study.wrong}`),
      h('button', { onclick: () => go({ view: 'set' }) }, 'Back to set'),
    );
    return;
  }

  const card = queue[index];
  const mark = status => async () => {
    await DB.setStatus(card.id, status);
    if (status === 1) study.right++; else study.wrong++;
    study.index++;
    study.flipped = false;
    render();
  };

  app.append(
    h('p', {},
      `Card ${index + 1} of ${queue.length} `,
      h('button', { onclick: () => startStudy(study.source, !study.shuffled) }, study.shuffled ? 'Unshuffle (restart)' : 'Shuffle (restart)'),
      ' ',
      h('button', { onclick: () => go({ view: 'set' }) }, 'Exit'),
    ),
    h('h2', {}, study.flipped ? card.back : card.front),
    h('p', {}, study.flipped ? '(back)' : '(front)'),
    h('button', { onclick: () => { study.flipped = !study.flipped; render(); } }, 'Flip'),
    study.flipped ? h('p', {},
      h('button', { onclick: mark(1) }, 'Right'),
      ' ',
      h('button', { onclick: mark(0) }, 'Wrong'),
    ) : null,
  );
}

render();
