// Memorization games: the "Play" pop-up, game screen and results screen.
// A game is any entry in GAMES; the app handles picking the cards, the game screen around
// it, and the results. To add a game, push an object like this onto GAMES:
//
//   {
//     id: 'match',            // unique
//     label: 'Match',         // name in the pop-up and on the game screen
//     note: 'Pair fronts with backs',
//     minCards: 2,            // fewest cards it can be played with (default 1)
//     marks: true,            // false if it never changes Missed/Right (hides that switch)
//     render(box, api) { ... }  // draw into `box`; called again after api.rerender()
//   }
//
// api = {
//   cards,               the cards picked for this round (array of card objects)
//   data,                an object the game can keep its state in; reset on Play again
//   rerender(),          draw the game again after its state changed
//   mark(id, status),    record an answer on the real card: 1 = Right, 0 = Wrong.
//                        Does nothing if the player turned "Update my statuses" off.
//   finish({right, wrong, missedIds, note, title}),  end the round and show the results
//                        (title, e.g. 'You win!', is optional; the default is 'Done')
// }

const GAMES = [];

let game = null; // the round in progress: { def, cards, updateStatus, origin, results, data }

const PLAY_FILTERS = [
  ['all', 'All'],
  ['missed', 'Missed'],
  ['untested', 'Untested'],
  ['correct', 'Correct'],
];

// Pop-up: choose a game and which of `cards` to play with. Resolves
// {def, cards, updateStatus}, or null if cancelled.
async function openPlay({ title, cards }) {
  const groups = {
    all: cards,
    missed: cards.filter(c => c.status === 0),
    untested: cards.filter(c => c.status === 2),
    correct: cards.filter(c => c.status === 1),
  };
  let def = GAMES[0] || null;
  let which = 'all';

  const note = h('p', { className: 'hint play-note' });
  const count = h('input', { type: 'number', className: 'dialog-input count-input', min: 1, inputMode: 'numeric', 'aria-label': 'Number of cards' });
  const countNote = h('span', { className: 'hint' });
  const updateBox = h('input', { type: 'checkbox', checked: true });
  const updateRow = h('label', { className: 'check-row' }, updateBox, 'Update Missed / Right from my answers');

  const gameButtons = GAMES.map(g => h('button', { type: 'button', className: 'preset', onclick: () => pickGame(g) },
    h('span', { className: 'preset-name' }, g.label), h('span', { className: 'preset-note' }, g.note || '')));
  const filterButtons = PLAY_FILTERS.map(([value, label]) => h('button', {
    type: 'button', className: 'seg', onclick: () => pickFilter(value),
  }, `${label} (${groups[value].length})`));

  function pickGame(g) {
    def = g;
    gameButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(GAMES[i] === g)));
    updateRow.style.display = g.marks === false ? 'none' : '';
    note.textContent = '';
  }
  function pickFilter(value) {
    which = value;
    filterButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(PLAY_FILTERS[i][0] === value)));
    const max = groups[value].length;
    count.max = max;
    count.value = max || '';
    countNote.textContent = `of ${plural(max, 'card', 'cards')}`;
    note.textContent = '';
  }
  if (def) pickGame(def);
  else updateRow.style.display = 'none';
  pickFilter('all');

  const read = () => {
    if (!def) { note.textContent = 'There are no games yet.'; return undefined; }
    const pool = groups[which];
    if (!pool.length) { note.textContent = `There are no ${PLAY_FILTERS.find(f => f[0] === which)[1].toLowerCase()} cards here. Pick another option.`; return undefined; }
    const n = Math.min(Math.floor(+count.value), pool.length);
    if (!(n >= 1)) { count.focus(); return undefined; }
    const need = def.minCards || 1;
    if (n < need) { note.textContent = `${def.label} needs at least ${plural(need, 'card', 'cards')}.`; return undefined; }
    const picked = n === pool.length ? pool.slice() : shuffle(pool).slice(0, n);
    return { def, cards: picked, updateStatus: def.marks === false ? false : updateBox.checked };
  };

  return openModal({
    title,
    className: 'play',
    content: [
      h('label', { className: 'field-label' }, 'Game'),
      GAMES.length
        ? h('div', { className: 'presets' }, gameButtons)
        : h('p', { className: 'hint' }, 'No games yet. They are coming soon.'),
      h('label', { className: 'field-label' }, 'Cards'),
      h('div', { className: 'segmented', role: 'group', 'aria-label': 'Which cards' }, filterButtons),
      h('div', { className: 'count-row' }, count, countNote),
      updateRow,
      note,
    ],
    buttons: [
      { label: 'Cancel', value: null, secondary: true },
      { label: 'Play', primary: true, value: read },
    ],
  });
}

// ---------- Where the Play pop-up is opened from ----------

// pick: which cards (of every card) to offer.
async function playFrom(title, pick) {
  const cards = (await DB.all()).filter(pick);
  if (!cards.length) { await notify('There are no cards here yet.', 'Play a game'); return; }
  const choice = await openPlay({ title, cards });
  if (choice) startGame(choice);
}

const playSet = (cls, set) => playFrom(`Play · ${set}`, c => c.class === cls && c.set === set);
const playClass = cls => playFrom(`Play · ${cls}`, c => c.class === cls);
// Every set in a set folder (subfolders included), inside one class.
const playSetFolder = (cls, path) => playFrom(`Play · ${lastSegment(path)}`,
  c => c.class === cls && isInside(c.set_folder || '', path));
// Every class in a class folder (subfolders included).
const playClassFolder = path => playFrom(`Play · ${lastSegment(path)}`, c => isInside(c.class_folder || '', path));

// ---------- Playing ----------

function startGame({ def, cards, updateStatus }) {
  game = { def, cards, updateStatus, origin: { ...state }, results: null, data: {} };
  go({ view: 'game' });
}

function restartGame(cards) {
  game.cards = cards;
  game.results = null;
  game.data = {};
  render();
}

function leaveGame() {
  const origin = game ? game.origin : { view: 'classes', folder: null, cls: null, setFolder: null, set: null };
  go({ ...origin });
}

function renderGame() {
  if (!game) { // e.g. the browser's Forward button after a game was cleared
    show(
      title('No game in progress'),
      h('div', { className: 'toolbar' }, h('button', { onclick: () => go({ view: 'classes', folder: null, cls: null, setFolder: null, set: null }) }, 'Home')),
    );
    return;
  }
  const { def } = game;

  if (game.results) {
    renderGameResults();
    return;
  }

  const api = {
    cards: game.cards,
    data: game.data,
    rerender: render,
    mark: (id, status) => (game.updateStatus ? DB.setStatus(id, status) : Promise.resolve()),
    finish: summary => { game.results = { right: 0, wrong: 0, missedIds: [], ...summary }; render(); },
  };
  const box = h('div', { className: 'game', 'data-game': def.id });
  show(
    h('div', { className: 'study-top' },
      h('span', { className: 'count' }, def.label),
      h('div', { className: 'toolbar' },
        h('button', { className: 'small', onclick: leaveGame }, 'Exit'),
      ),
    ),
    box,
  );
  def.render(box, api);
}

function renderGameResults() {
  const { right, wrong, missedIds, note, title: heading } = game.results;
  const byId = new Map(game.cards.map(c => [c.id, c]));
  const misses = missedIds.map(id => byId.get(id)).filter(Boolean);
  show(
    title(heading || 'Done'),
    note ? h('p', { className: 'hint' }, note) : null,
    h('div', { className: 'stats' },
      h('div', { className: 'stat' }, h('span', { className: 'num' }, right), h('span', {}, 'Right')),
      h('div', { className: 'stat' }, h('span', { className: 'num' }, wrong), h('span', {}, 'Missed')),
    ),
    h('div', { className: 'done-actions' },
      h('button', { onclick: () => restartGame(game.cards) }, icon('repeat'), 'Play again'),
      misses.length >= (game.def.minCards || 1)
        ? h('button', { onclick: () => restartGame(misses) }, icon('repeat'), `Play my misses (${misses.length})`)
        : null,
      h('button', { className: 'secondary', onclick: leaveGame }, 'Close'),
    ),
  );
}
