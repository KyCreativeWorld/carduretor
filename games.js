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
//   finish({right, wrong, missedIds, note, title, outcome, seed, actions}),  end the round
//                        and show the results. All but the counts are optional:
//                        title, e.g. 'You win!' (default 'Done');
//                        outcome 'win' or 'lose' plays a victory or defeat animation;
//                        seed, an object the next round's `data` starts with (Play again);
//                        actions, extra buttons [{label, primary, run}] above Play again;
//                        bonus: false skips the Cardency win bonus (e.g. pass and play).
//                        nextCardsPicker() and pickOtherCards() help an action choose cards.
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

// Cardency earned in a game round goes to the card's class; the round keeps a total.
function gameEarn(cls, amount) {
  const got = Cardency.earn(cls, amount);
  game.earned = (game.earned || 0) + got;
  if (got && !game.results) Cardency.float(got); // (the win bonus floats on the results screen)
  return got;
}

// The class most of `cards` belong to.
function mainClass(cards) {
  const n = new Map();
  for (const c of cards) n.set(c.class, (n.get(c.class) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

function restartGame(cards, seed = {}) {
  clearOutcome();
  game.cards = cards;
  game.earned = 0;
  game.results = null;
  game.data = { ...seed };
  render();
}

function leaveGame() {
  clearOutcome();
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
    mark: (id, status) => {
      const card = game.cards.find(c => c.id === id);
      if (card) gameEarn(card.class, status === 1 ? CARDENCY.gameRight : CARDENCY.gameWrong);
      return game.updateStatus ? DB.setStatus(id, status) : Promise.resolve();
    },
    finish: summary => {
      game.results = { right: 0, wrong: 0, missedIds: [], ...summary };
      // Winning pays a small bonus into the wallet of the class most of the cards are from
      // (not in pass-and-play, where the win may be the friend's).
      if (summary.outcome === 'win' && summary.bonus !== false) {
        game.results.winBonus = gameEarn(mainClass(game.cards), CARDENCY.winBonus);
      }
      render();
    },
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
  const { right, wrong, missedIds, note, title: heading, outcome, seed, actions = [] } = game.results;
  const byId = new Map(game.cards.map(c => [c.id, c]));
  const misses = missedIds.map(id => byId.get(id)).filter(Boolean);
  show(
    title(heading || 'Done'),
    note ? h('p', { className: 'hint' }, note) : null,
    h('div', { className: 'stats' },
      h('div', { className: 'stat' }, h('span', { className: 'num' }, right), h('span', {}, 'Right')),
      h('div', { className: 'stat' }, h('span', { className: 'num' }, wrong), h('span', {}, 'Missed')),
    ),
    cardencyEarned(game.earned || 0, game.results.winBonus ? ` (including a ${game.results.winBonus} win bonus)` : ''),
    h('div', { className: 'done-actions' },
      actions.map(a => h('button', { className: a.primary ? 'primary' : '', onclick: () => a.run() }, a.icon ? icon(a.icon) : null, a.label)),
      h('button', { onclick: () => restartGame(game.cards, seed) }, icon('repeat'), 'Play again'),
      misses.length >= (game.def.minCards || 1)
        ? h('button', { onclick: () => restartGame(misses, seed) }, icon('repeat'), `Play my misses (${misses.length})`)
        : null,
      h('button', { className: 'secondary', onclick: leaveGame }, 'Close'),
    ),
  );
  if (outcome && !game.results.celebrated) { // once, not again on Back / Forward
    game.results.celebrated = true;
    if (game.results.winBonus) Cardency.float(game.results.winBonus, null, 'win bonus');
    // A win plays the win effect of the class most of the cards are from, in its color.
    const cls = mainClass(game.cards);
    const color = (game.cards.find(c => c.class === cls && c.class_color) || {}).class_color || '';
    playOutcome(outcome, Cardency.winEffectOf(cls), color);
  }
}

// ---------- Choosing cards for the next round ----------

// A "Cards" choice for a pop-up shown after a round: the same cards, just the misses, or
// other cards. pick() resolves the chosen cards, or null if picking others was cancelled.
function nextCardsPicker() {
  const byId = new Map(game.cards.map(c => [c.id, c]));
  const misses = ((game.results && game.results.missedIds) || []).map(id => byId.get(id)).filter(Boolean);
  const opts = [['same', `Same cards (${game.cards.length})`]];
  if (misses.length >= (game.def.minCards || 1)) opts.push(['misses', `My misses (${misses.length})`]);
  opts.push(['other', 'Other cards…']);
  let which = 'same';
  const buttons = opts.map(([value, label]) => h('button', { type: 'button', className: 'seg', onclick: () => choose(value) }, label));
  function choose(value) {
    which = value;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === value)));
  }
  choose('same');
  return {
    el: h('div', {},
      h('label', { className: 'field-label' }, 'Cards'),
      h('div', { className: `segmented${opts.length === 3 ? ' three' : ''}`, role: 'group', 'aria-label': 'Which cards' }, buttons)),
    pick: async () => (which === 'same' ? game.cards : which === 'misses' ? misses : pickOtherCards()),
  };
}

// Pick cards from any class: the whole class, a set folder, or one set.
// Resolves the cards, or null if cancelled.
async function pickOtherCards() {
  const all = await DB.all();
  const minCards = (game && game.def.minCards) || 1;
  const classes = [...new Set(all.map(c => c.class))].sort((a, b) => a.localeCompare(b));
  if (!classes.length) { await notify('There are no cards yet.', 'Other cards'); return null; }

  const listPick = async (title, items) => { // items: [{label, note, value}]
    let chosen = null;
    const note = h('p', { className: 'hint play-note' });
    const buttons = items.map(it => h('button', {
      type: 'button', className: 'preset',
      onclick: () => { chosen = it.value; buttons.forEach(b => b.setAttribute('aria-pressed', String(b === btnOf(it)))); note.textContent = ''; },
    }, h('span', { className: 'preset-name' }, it.label), h('span', { className: 'preset-note' }, it.note || '')));
    const btnOf = it => buttons[items.indexOf(it)];
    return openModal({
      title,
      className: 'play pick-cards',
      content: [h('div', { className: 'presets pick-list' }, buttons), note],
      buttons: [
        { label: 'Cancel', value: null, secondary: true },
        { label: 'Next', primary: true, value: () => { if (chosen === null) { note.textContent = 'Pick one first.'; return undefined; } return chosen; } },
      ],
    });
  };

  const cls = await listPick('Other cards: pick a class', classes.map(name => ({
    label: name, note: plural(all.filter(c => c.class === name).length, 'card', 'cards'), value: name,
  })));
  if (cls === null) return null;
  const inClass = all.filter(c => c.class === cls);
  const folders = new Set();
  for (const c of inClass) {
    const parts = (c.set_folder || '').split(SEP).filter(Boolean);
    for (let i = 1; i <= parts.length; i++) folders.add(parts.slice(0, i).join(SEP));
  }
  const sets = [...new Set(inClass.map(c => c.set))].sort((a, b) => a.localeCompare(b));
  const items = [{ label: `All of ${cls}`, note: plural(inClass.length, 'card', 'cards'), value: { kind: 'class' } }];
  for (const f of [...folders].sort((a, b) => a.localeCompare(b))) {
    const n = inClass.filter(c => isInside(c.set_folder || '', f)).length;
    items.push({ label: `Folder: ${f.split(SEP).join(' › ')}`, note: plural(n, 'card', 'cards'), value: { kind: 'folder', path: f } });
  }
  for (const set of sets) {
    items.push({ label: set, note: plural(inClass.filter(c => c.set === set).length, 'card', 'cards'), value: { kind: 'set', set } });
  }
  const where = await listPick(`Other cards: ${cls}`, items);
  if (where === null) return null;
  const cards = where.kind === 'class' ? inClass
    : where.kind === 'folder' ? inClass.filter(c => isInside(c.set_folder || '', where.path))
      : inClass.filter(c => c.set === where.set);
  if (cards.length < minCards) {
    await notify(`${game.def.label} needs at least ${plural(minCards, 'card', 'cards')}.`, 'Other cards');
    return null;
  }
  return cards;
}

// ---------- A flashcard pop-up for games ----------

// Shows `card`: Space / tap flips, A = Wrong, D = Right, Escape closes. Resolves 1 (Right),
// 0 (Wrong), or the value of the button pressed in `buttons` ([{label, value}]); Escape
// and tapping outside resolve the first button's value (null if there are none).
function askCard({ card, title, message = '', buttons = [] }) {
  const dismiss = buttons.length ? buttons[0].value : null;
  return new Promise(resolve => {
    let flipped = false, done = false;
    const side = h('span', { className: 'side' }, 'Front');
    const face = h('span', { className: 'face' }, ...richText(card.front));
    const hint = h('span', { className: 'hint' }, 'Tap to flip');
    const cardEl = h('button', { className: 'flashcard', onclick: () => flip(), 'aria-label': 'Flip card' }, side, face, hint);
    const slot = h('div', {});
    const flipRow = h('div', { className: 'answer one' }, h('button', { onclick: () => flip() }, 'Flip', h('kbd', {}, 'Space')));
    const answerRow = h('div', { className: 'answer' },
      h('button', { className: 'wrong', onclick: () => answer(0) }, icon('x'), 'Wrong', h('kbd', {}, 'A')),
      h('button', { className: 'right', onclick: () => answer(1) }, icon('check'), 'Right', h('kbd', {}, 'D')));
    slot.append(flipRow);

    function flip() {
      if (done) return;
      flipped = !flipped;
      side.textContent = flipped ? 'Back' : 'Front';
      setRich(face, flipped ? card.back : card.front);
      hint.textContent = flipped ? '' : 'Tap to flip';
      slot.replaceChildren(flipped ? answerRow : flipRow);
    }
    function close(value) {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(value);
    }
    function answer(status) {
      if (done || !flipped) return;
      done = true;
      cardEl.classList.add(status === 1 ? 'flash-right' : 'flash-wrong');
      answerRow.querySelectorAll('button').forEach(b => { b.disabled = true; });
      setTimeout(() => close(status), FLASH_MS);
    }
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'escape') { e.preventDefault(); e.stopPropagation(); if (!done) close(dismiss); }
      else if (key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) flip(); }
      else if ((key === 'a' || key === 'd') && !e.repeat) { e.preventDefault(); e.stopPropagation(); answer(key === 'd' ? 1 : 0); }
    }

    const overlay = h('div', { className: 'overlay' },
      h('div', { className: 'dialog card-ask', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h3', { className: 'dialog-title' }, title),
        message ? h('p', { className: 'dialog-message' }, message) : null,
        cardEl,
        slot,
        buttons.length ? h('div', { className: 'dialog-buttons' },
          buttons.map(b => h('button', { className: 'small secondary', onclick: () => { if (!done) close(b.value); } }, b.label)),
        ) : null,
      ));
    overlay.addEventListener('mousedown', e => { if (e.target === overlay && !done) close(dismiss); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    cardEl.focus();
  });
}

// ---------- Victory / defeat animations ----------

const OUTCOME_MS = 3200;

// Stop a victory / defeat animation early (e.g. the next round started).
function clearOutcome() {
  document.querySelectorAll('.outcome-layer').forEach(l => l.remove());
  const app = document.getElementById('app');
  if (app) app.classList.remove('outcome-win', 'outcome-lose');
}

// The win or lose animation over the screen. A win plays `effect` (a win effect cosmetic:
// confetti, balloons, petals, coins or fireworks) in `color` (default: the accent).
function playOutcome(outcome, effect = 'confetti', color = '') {
  const app = document.getElementById('app');
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  app.classList.remove('outcome-win', 'outcome-lose');
  void app.offsetWidth; // restart the animations
  app.classList.add(outcome === 'win' ? 'outcome-win' : 'outcome-lose');
  setTimeout(() => app.classList.remove('outcome-win', 'outcome-lose'), OUTCOME_MS);
  if (reduced) return;

  const layer = h('div', { className: `outcome-layer ${outcome}`, 'aria-hidden': 'true' });
  if (outcome === 'win') {
    const accent = /^#[0-9a-fA-F]{6}$/.test(color) ? color
      : getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FFFAFA';
    (WIN_EFFECT_DRAW[effect] || WIN_EFFECT_DRAW.confetti)(layer, accent);
  } else {
    layer.append(h('div', { className: 'defeat-vignette' }));
    for (let i = 0; i < 26; i++) {
      const ash = h('i', { className: 'ash' });
      ash.style.cssText = `--x:${Math.random() * 100}vw;--delay:${Math.random() * 1.2}s;--dur:${2 + Math.random() * 1.2}s;--dx:${(Math.random() - 0.5) * 12}vw`;
      layer.append(ash);
    }
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), OUTCOME_MS + 900);
}

// Win effects: each fills the outcome layer with pieces that animate (see "Win effects" in styles.css).
const WIN_EFFECT_DRAW = (() => {
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const piece = (cls, vars) => { // an <i> with these style properties
    const el = h('i', { className: cls });
    el.style.cssText = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
    return el;
  };
  return {
    confetti(layer, accent) {
      const colors = [accent, '#ffd166', '#6fd99a', '#8fd3ff', '#ff8fb1', '#FFFAFA'];
      for (let i = 0; i < 90; i++) {
        const fromLeft = i % 2 === 0;
        layer.append(piece('confetti', {
          '--x': `${fromLeft ? rnd(4, 22) : rnd(78, 96)}vw`,
          '--dx': `${(fromLeft ? 1 : -1) * rnd(10, 50)}vw`,
          '--up': `${rnd(30, 75)}vh`,
          '--spin': `${(Math.random() < 0.5 ? -1 : 1) * rnd(360, 1080)}deg`,
          '--delay': `${rnd(0, 0.35)}s`,
          '--dur': `${rnd(1.9, 3)}s`,
          background: colors[i % colors.length],
          width: `${rnd(6, 12)}px`,
          height: `${rnd(8, 16)}px`,
        }));
      }
    },
    balloons(layer, accent) {
      const colors = [accent, Cosmetics.mix(accent, '#ffffff', 0.35), Cosmetics.mix(accent, '#000000', 0.25), Cosmetics.mix(accent, '#ffffff', 0.6), '#ffd166'];
      for (let i = 0; i < 16; i++) {
        const size = rnd(38, 60);
        layer.append(piece('balloon', {
          '--x': `${(i / 16) * 100 + rnd(-3, 3)}vw`,
          '--sway': `${rnd(-6, 6)}vw`,
          '--tilt': `${rnd(-12, 12)}deg`,
          '--delay': `${rnd(0, 0.9)}s`,
          '--dur': `${rnd(2.8, 3.8)}s`,
          '--b': colors[i % colors.length],
          width: `${size}px`,
          height: `${size * 1.2}px`,
        }));
      }
    },
    petals(layer, accent) {
      const colors = [accent, Cosmetics.mix(accent, '#ffffff', 0.4), Cosmetics.mix(accent, '#ffffff', 0.7), Cosmetics.mix(accent, '#000000', 0.2)];
      for (let i = 0; i < 70; i++) {
        const size = rnd(9, 16);
        layer.append(piece('petal', {
          '--x': `${rnd(-5, 100)}vw`,
          '--dx': `${rnd(-18, 18)}vw`,
          '--spin': `${(Math.random() < 0.5 ? -1 : 1) * rnd(180, 540)}deg`,
          '--delay': `${rnd(0, 1.2)}s`,
          '--dur': `${rnd(2.4, 3.6)}s`,
          background: pick(colors),
          width: `${size}px`,
          height: `${size * 0.75}px`,
        }));
      }
    },
    coins(layer) {
      for (let i = 0; i < 40; i++) {
        const size = rnd(20, 32);
        const coin = piece('coin-drop', {
          '--x': `${rnd(0, 96)}vw`,
          '--delay': `${rnd(0, 1.1)}s`,
          '--dur': `${rnd(1.6, 2.6)}s`,
          '--flip': `${rnd(0.35, 0.7)}s`,
          width: `${size}px`,
          height: `${size}px`,
          'font-size': `${size * 0.55}px`,
        });
        coin.textContent = 'C';
        layer.append(coin);
      }
    },
    fireworks(layer, accent) {
      const colors = [accent, Cosmetics.mix(accent, '#ffffff', 0.45), '#ffd166', '#FFFAFA'];
      for (let burst = 0; burst < 6; burst++) {
        const x = rnd(15, 85), y = rnd(14, 52), delay = burst * 0.42 + rnd(0, 0.2);
        const color = burst % 2 ? '#ffd166' : accent;
        layer.append(piece('rocket', { '--x': `${x}vw`, '--y': `${y}vh`, '--delay': `${delay}s`, background: color }));
        const sparks = 32;
        for (let i = 0; i < sparks; i++) {
          layer.append(piece('spark', {
            '--x': `${x}vw`, '--y': `${y}vh`,
            '--a': `${(i / sparks) * 360 + rnd(-4, 4)}deg`,
            '--d': `${rnd(90, 170)}px`,
            '--delay': `${delay + 0.55}s`,
            background: i % 3 ? color : pick(colors),
          }));
        }
      }
    },
  };
})();
