// Cardsweeper: clear a field of hidden mines. Tap a block to break it; double tap, press and
// hold, or right click to flag it. Every SW_QUIZ_EVERY clicks (breaks and flag changes) a
// card pops up that has to be answered right. Breaking a mine asks three cards: two right
// defuses it, two wrong sets it off. The field is one of four seasons, each with its own
// win animation. Registered as a game in GAMES (see games.js).

// =====================================================================
// The puzzle (no DOM)
// =====================================================================

const Sweeper = (() => {
  // Neighbors of (r, c) on a board `rows` tall and `cols` wide, as [r, c] pairs.
  function around(rows, cols, r, c) {
    const out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if ((dr || dc) && rr >= 0 && rr < rows && cc >= 0 && cc < cols) out.push([rr, cc]);
      }
    }
    return out;
  }

  // A board with `mines` mines, none on (sr, sc) or next to it, so the first break always opens an area.
  // -> { rows, cols, mines, mine: bool[r][c], count: number[r][c] }
  function generate(rows, cols, mines, sr, sc) {
    const safe = new Set([sr * cols + sc, ...around(rows, cols, sr, sc).map(([r, c]) => r * cols + c)]);
    const spots = [];
    for (let i = 0; i < rows * cols; i++) if (!safe.has(i)) spots.push(i);
    for (let i = spots.length - 1; i > 0; i--) { // shuffle
      const j = Math.floor(Math.random() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    const mine = Array.from({ length: rows }, () => Array(cols).fill(false));
    spots.slice(0, Math.min(mines, spots.length)).forEach(i => { mine[Math.floor(i / cols)][i % cols] = true; });
    const count = mine.map((row, r) => row.map((_, c) => around(rows, cols, r, c).filter(([rr, cc]) => mine[rr][cc]).length));
    return { rows, cols, mines: Math.min(mines, spots.length), mine, count };
  }

  // Break (r, c) on a board with `open` (Set of keys) and `flags` (Set of keys). Returns the
  // keys newly opened, in the order they spread (a zero opens its neighbors, and so on), each
  // with its distance from the break: [{ key, r, c, depth }]. Flags and opened boxes are left alone.
  function reveal(p, open, flags, r, c) {
    const { rows, cols } = p, out = [];
    const queue = [[r, c, 0]];
    const seen = new Set([r * cols + c]);
    while (queue.length) {
      const [rr, cc, depth] = queue.shift();
      const key = rr * cols + cc;
      if (open.has(key) || flags.has(key) || p.mine[rr][cc]) continue;
      open.add(key);
      out.push({ key, r: rr, c: cc, depth });
      if (p.count[rr][cc] === 0) {
        for (const [ar, ac] of around(rows, cols, rr, cc)) {
          const k = ar * cols + ac;
          if (!seen.has(k)) { seen.add(k); queue.push([ar, ac, depth + 1]); }
        }
      }
    }
    return out;
  }

  // Every box without a mine is open.
  const cleared = (p, open) => open.size === p.rows * p.cols - p.mines;

  return { around, generate, reveal, cleared };
})();

// =====================================================================
// The screen
// =====================================================================

const SW_SIZES = [
  { id: 'easy', name: 'Easy', rows: 8, cols: 8, mines: 10 },
  { id: 'medium', name: 'Medium', rows: 10, cols: 10, mines: 18 },
  { id: 'hard', name: 'Hard', rows: 12, cols: 12, mines: 30 },
  { id: 'expert', name: 'Expert', rows: 14, cols: 18, mines: 40 },
];
const SW_QUIZ_EVERY = 15;   // clicks (breaks and flag changes) between quiz cards
const SW_MINE_CARDS = 3;    // cards asked when a mine is broken...
const SW_MINE_RIGHT = 2;    // ...and how many must be right to defuse it
const SW_DEFAULT_FLAG = '#e53935';
const SW_PREFS_KEY = 'carduretor.cardsweeper'; // { best: { [size id]: seconds } }

// Block colors (checkered pairs) and the colors of opened ground for each season.
const SW_SEASONS = {
  summer: { name: 'Summer', block: ['#6aaa4b', '#5a9440'], open: ['#dcc596', '#d1b886'] },
  fall: { name: 'Fall', block: ['#ec8a3c', '#d3722a'], open: ['#b88a5f', '#ad7f54'] },
  winter: { name: 'Winter', block: ['#f5f7fa', '#dfe4ea'], open: ['#a9bccf', '#9db1c5'] },
  spring: { name: 'Spring', block: ['#6fe04a', '#55bc33'], open: ['#e5af64', '#a87b3d'] },
};
// Mines show as colorful squares (each its own color) with a darker circle in the middle.
const SW_MINE_COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#4dabf7', '#9775fa', '#f783ac', '#38d9a9'];
const SW_NUMBER_COLORS = ['', '#1e5bd8', '#2e8b3a', '#d62f2f', '#3b2a8f', '#8a2b1d', '#1f8a8a', '#222', '#555'];

function swPrefs() {
  try { return JSON.parse(localStorage.getItem(SW_PREFS_KEY)) || {}; } catch { return {}; }
}
function swSavePrefs(change) {
  try { localStorage.setItem(SW_PREFS_KEY, JSON.stringify({ ...swPrefs(), ...change })); } catch { /* storage blocked */ }
}
const swSize = id => SW_SIZES.find(s => s.id === id) || SW_SIZES[0];

// The class color of the cards being played (when they share one), else red.
function swFlagColor(cards) {
  const colors = new Set(cards.map(c => c.class_color || ''));
  const [only] = colors;
  return colors.size === 1 && only ? only : SW_DEFAULT_FLAG;
}

const swFlagSvg = color => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'sw-flag');
  svg.setAttribute('aria-hidden', 'true');
  const pole = document.createElementNS(ns, 'path');
  pole.setAttribute('d', 'M7 3v18M4.5 21h7');
  pole.setAttribute('stroke', '#2b2729');
  pole.setAttribute('stroke-width', '2');
  pole.setAttribute('stroke-linecap', 'round');
  const cloth = document.createElementNS(ns, 'path');
  cloth.setAttribute('d', 'M8 3.5l11 4.5-11 4.5z');
  cloth.setAttribute('fill', color);
  cloth.setAttribute('stroke', 'rgba(0,0,0,0.35)');
  cloth.setAttribute('stroke-width', '0.8');
  cloth.setAttribute('stroke-linejoin', 'round');
  svg.append(pole, cloth);
  return svg;
};

// The seasons take turns, round after round: summer, fall, winter, spring, summer, … The last
// one played is remembered, so it carries on across visits.
const SW_SEASON_ORDER = ['summer', 'fall', 'winter', 'spring'];
function swNextSeason() {
  const next = SW_SEASON_ORDER[(SW_SEASON_ORDER.indexOf(swPrefs().season) + 1) % SW_SEASON_ORDER.length]; // not played yet: summer
  swSavePrefs({ season: next });
  return next;
}

function swRender(box, api) {
  const d = api.data;
  d.api = api;
  box.classList.add('cardsweeper');
  if (d.size === undefined) { swBuildSizes(box, d); return; }
  if (!d.season) {
    const size = swSize(d.size);
    Object.assign(d, {
      rows: size.rows, cols: size.cols, mines: size.mines,
      season: swNextSeason(),
      flagColor: swFlagColor(api.cards),
      p: null, open: new Set(), flags: new Set(), defused: new Set(), exploded: null,
      clicks: 0, quizzes: 0, defusedCount: 0, elapsed: 0, started: false, ticker: null,
      deck: [], lastCard: null, pending: null, busy: false, over: false, won: false,
      keepTimer: swPrefs().keepTimer === true,
      right: 0, wrong: 0, missed: [],
    });
  }
  swBuildBoard(box, d);
}

// Size buttons; onPick(id) when one is tapped.
function swSizeButtons(selected, onPick) {
  const buttons = SW_SIZES.map(s => h('button', { type: 'button', className: 'preset', onclick: () => pick(s.id) },
    h('span', { className: 'preset-name' }, `${s.name}`),
    h('span', { className: 'preset-note' }, `${s.cols} × ${s.rows} · ${s.mines} mines`)));
  function pick(id) {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SW_SIZES[i].id === id)));
    onPick(id);
  }
  pick(selected);
  return buttons;
}

// Does the clock keep running while a card pop-up is open? Off by default: it pauses.
// Remembered for next time.
function swTimerSwitch() {
  const box = h('input', { type: 'checkbox', checked: swPrefs().keepTimer === true });
  box.addEventListener('change', () => swSavePrefs({ keepTimer: box.checked }));
  return h('label', { className: 'check-row sw-timer-row' }, box, 'Keep the timer running while I answer cards (otherwise it pauses)');
}

function swBuildSizes(box, d) {
  let size = d.pickSize || 'medium';
  box.append(
    h('p', { className: 'hint' }, `Clear every block that isn't hiding a mine. A number tells how many mines touch that box. On a phone, tap a block and choose the shovel to break it or the flag to mark it. On a computer, click to break and right click to flag. Every ${SW_QUIZ_EVERY} clicks you answer a card.`),
    h('div', { className: 'presets sw-sizes' }, swSizeButtons(size, id => { size = id; d.pickSize = id; })),
    swTimerSwitch(),
    h('button', { type: 'button', className: 'primary sw-start', onclick: () => { d.size = size; d.api.rerender(); } }, 'Start'),
  );
}

const swKey = (d, r, c) => r * d.cols + c;

// Spring: a few small flowers dot the unbroken blocks. Each is {color, corner}; breaking its block removes it.
function swPlantSprouts(d) {
  d.flowers = new Map();
  if (d.season !== 'spring') return;
  const keys = shuffle([...Array(d.rows * d.cols).keys()]).slice(0, Math.max(3, Math.round(d.rows * d.cols * 0.1)));
  for (const key of keys) {
    d.flowers.set(key, { color: SW_FLOWER_COLORS[Math.floor(Math.random() * SW_FLOWER_COLORS.length)], corner: Math.floor(Math.random() * 4) });
  }
}

function swBuildBoard(box, d) {
  const { rows, cols } = d;
  const season = SW_SEASONS[d.season];
  if (!d.flowers || d.flowers.season !== d.season) { swPlantSprouts(d); d.flowers.season = d.season; }
  const timer = h('span', { className: 'sw-timer' });
  const quizNote = h('span', { className: 'sw-quiz-note' });
  const mineNote = h('span', { className: 'sw-mine-note' });
  const status = h('p', { className: 'sw-status', role: 'status' });
  const grid = h('div', { className: `sw-grid season-${d.season}`, style: `--rows:${rows};--cols:${cols}`, role: 'grid', 'aria-label': `${season.name} field, ${cols} wide by ${rows} tall` });
  const fx = h('div', { className: 'sw-fx', 'aria-hidden': 'true' });
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const alt = (r + c) % 2;
      const cell = h('button', {
        type: 'button', className: 'sw-cell',
        style: `--block:${season.block[alt]};--open:${season.open[alt]}`,
        onclick: e => { if (e.detail === 0) swBreak(d, r, c); }, // keyboard Enter / Space; taps go through swGestures
      });
      cell.dataset.r = r;
      cell.dataset.c = c;
      cells.push(cell);
      grid.append(cell);
    }
  }
  const board = h('div', { className: 'sw-board', style: `--rows:${rows};--cols:${cols}` });
  const menu = swMakeMenu(d, board, grid);
  board.append(grid, fx, menu.el);
  swGestures(d, grid, menu);

  function paint(fresh = []) {
    const delay = new Map(fresh.map(f => [f.key, f.depth]));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const key = swKey(d, r, c), cell = cells[key];
        const open = d.open.has(key), flagged = !d.won && (d.flags.has(key) || d.defused.has(key)); // a won board has popped its flags off
        const showMine = d.over && !d.won && d.p && d.p.mine[r][c] && !flagged;
        const wrongFlag = d.over && !d.won && d.p && d.flags.has(key) && !d.p.mine[r][c];
        cell.classList.toggle('open', open);
        cell.classList.toggle('flagged', flagged);
        cell.classList.toggle('defused', d.defused.has(key));
        cell.classList.toggle('mine', showMine);
        cell.classList.toggle('exploded', d.exploded === key);
        cell.classList.toggle('wrong-flag', wrongFlag);
        // a darker edge on each side of an unbroken block that faces open ground, so the blocks read as one connected piece
        const edge = (dr, dc) => !open && !d.won && r + dr >= 0 && r + dr < rows && c + dc >= 0 && c + dc < cols && d.open.has(swKey(d, r + dr, c + dc));
        cell.classList.toggle('e-t', edge(-1, 0));
        cell.classList.toggle('e-b', edge(1, 0));
        cell.classList.toggle('e-l', edge(0, -1));
        cell.classList.toggle('e-r', edge(0, 1));
        if (delay.has(key)) {
          cell.classList.remove('just-open');
          void cell.offsetWidth;
          cell.style.setProperty('--d', `${Math.min(delay.get(key), 14) * 28}ms`);
          cell.classList.add('just-open');
        }
        const sprout = d.flowers && !open && !d.won ? d.flowers.get(key) : null; // a small flower on an unbroken block
        const have = cell.querySelector('.sw-sprout');
        if (!sprout && have) have.remove();
        const num = open && d.p && !d.won ? d.p.count[r][c] : 0; // a won field drops its numbers
        const want = flagged ? 'flag' : num ? `n${num}` : showMine ? 'mine' : '';
        if (cell.dataset.show !== want && cell.dataset.show !== 'flower') { // (spring's flowers stay)
          cell.dataset.show = want;
          cell.replaceChildren();
          if (flagged) cell.append(swFlagSvg(d.flagColor));
          else if (num) { cell.textContent = num; cell.style.color = SW_NUMBER_COLORS[num]; }
          else if (showMine) {
            cell.style.setProperty('--mine', SW_MINE_COLORS[(r * 3 + c) % SW_MINE_COLORS.length]);
            cell.append(h('span', { className: 'sw-mine' }));
          }
        }
        if (sprout && !cell.querySelector('.sw-sprout')) {
          cell.append(h('span', { className: `sw-flower sw-sprout corner-${sprout.corner}`, style: `--petal:${sprout.color}` }));
        }
        cell.setAttribute('aria-label', `Row ${r + 1}, column ${c + 1}: ${flagged ? (d.defused.has(key) ? 'defused mine' : 'flagged') : open ? (num ? `${num} ${num === 1 ? 'mine' : 'mines'} nearby` : 'clear') : showMine ? 'mine' : 'block'}`);
        cell.disabled = d.over;
      }
    }
    const flagsUsed = d.flags.size + d.defused.size;
    tdSetText(mineNote, `${d.mines - flagsUsed} mines left`);
    tdSetText(quizNote, d.over ? '' : `Card in ${SW_QUIZ_EVERY - (d.clicks % SW_QUIZ_EVERY)} ${SW_QUIZ_EVERY - (d.clicks % SW_QUIZ_EVERY) === 1 ? 'click' : 'clicks'}`);
    tdSetText(status, d.msg || '');
  }
  const paintClock = () => tdSetText(timer, `${d.busy && !d.keepTimer ? '⏸' : '⏱'} ${cdClock(d.elapsed)}`);

  d.ui = { paint, paintClock, cells, grid, fx };
  if (!d.msg) d.msg = `${season.name} field. Tap a block to start.`;
  box.append(
    h('div', { className: 'sw-bar' }, timer, mineNote, quizNote),
    status,
    board,
    h('p', { className: 'hint sw-rules' }, `On a phone, tap a block, then the shovel (break) or the flag. On a computer, click to break and right click to flag (or press F). A mine costs three cards: get two right to defuse it.`),
  );
  paint();
  paintClock();
  if (d.started && !d.over) swStartClock(d);
  if (d.won && d.p) swSeasonFinal(d); // came back (Back / Forward) after winning
}

// ---- input ----

// A mouse click breaks a block at once and a right click flags it. A finger tap on a block opens
// a small menu beside it: a shovel to break it, a flag to mark it. Tap the block again, or
// anywhere else, to close the menu; tap another block to move it there.
function swGestures(d, grid, menu) {
  let last = 'mouse'; // what the latest press was made with ('mouse', 'touch' or 'pen')
  let press = null;   // { r, c, key, el, x, y }: the press in progress
  const cellAt = e => {
    const el = e.target.closest && e.target.closest('.sw-cell');
    return el && grid.contains(el) ? { r: +el.dataset.r, c: +el.dataset.c, key: swKey(d, +el.dataset.r, +el.dataset.c), el } : null;
  };
  const cancel = () => { if (press) { press.el.classList.remove('pressing'); press = null; } };

  grid.addEventListener('pointerdown', e => {
    last = e.pointerType || 'mouse';
    menu.close();
    if (e.button !== 0 || d.over || d.busy) return;
    const at = cellAt(e);
    if (!at) return;
    press = { ...at, x: e.clientX, y: e.clientY };
    press.el.classList.add('pressing');
  });
  grid.addEventListener('pointermove', e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) cancel();
  });
  grid.addEventListener('pointercancel', cancel);
  grid.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') cancel(); });
  grid.addEventListener('pointerup', e => {
    if (e.button !== 0 || !press) return;
    const p = press;
    cancel();
    if (d.over || d.busy) return;
    if (e.pointerType === 'mouse') { swBreak(d, p.r, p.c); return; }
    menu.open(p);
  });
  // The press that landed on a block that already had the menu open should only close it.
  grid.addEventListener('pointerdown', e => {
    const at = cellAt(e);
    menu.was = at && menu.shown === at.key ? at.key : null;
  }, true);
  grid.addEventListener('contextmenu', e => {
    e.preventDefault();
    const at = cellAt(e);
    if (!at || d.over || d.busy || last !== 'mouse') return; // a finger's long press does nothing
    swToggleFlag(d, at.r, at.c);
  });
  grid.addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'f' || e.ctrlKey || e.metaKey || e.altKey) return;
    const at = cellAt(e);
    if (!at) return;
    e.preventDefault();
    swToggleFlag(d, at.r, at.c);
  });
}

// The two-icon menu for a tapped block: { el, open({r, c, key, el}), close(), shown, was }.
function swMakeMenu(d, board, grid) {
  const shovel = h('button', { type: 'button', className: 'sw-act sw-act-break', 'aria-label': 'Break block' }, swShovelSvg());
  const flagBtn = h('button', { type: 'button', className: 'sw-act sw-act-flag' });
  const el = h('div', { className: 'sw-menu', role: 'group', 'aria-label': 'Block actions', hidden: true }, shovel, flagBtn);
  const menu = { el, shown: null, was: null };
  let chosen = null;

  menu.close = () => {
    menu.shown = null;
    el.hidden = true;
    if (chosen) chosen.classList.remove('chosen');
    chosen = null;
  };
  menu.open = at => {
    if (menu.was === at.key) { menu.was = null; return; } // tapping the open block again closes it
    menu.close();
    menu.shown = at.key;
    chosen = at.el;
    chosen.classList.add('chosen');
    const flagged = d.flags.has(at.key);
    shovel.disabled = flagged; // a flagged block has to be unflagged before it can be broken
    flagBtn.replaceChildren(...[swFlagSvg(d.flagColor), flagged ? h('i', { className: 'sw-act-x', 'aria-hidden': 'true' }) : null].filter(Boolean));
    flagBtn.setAttribute('aria-label', flagged ? 'Remove flag' : 'Place flag');
    shovel.onclick = () => { menu.close(); swBreak(d, at.r, at.c); };
    flagBtn.onclick = () => { menu.close(); swToggleFlag(d, at.r, at.c); };
    el.hidden = false;
    // Above the block (below it in the top row), kept inside the board.
    const b = board.getBoundingClientRect(), r = at.el.getBoundingClientRect();
    const w = el.offsetWidth, hgt = el.offsetHeight;
    const left = Math.min(Math.max(r.left - b.left + r.width / 2 - w / 2, 0), b.width - w);
    const above = r.top - b.top - hgt - 6;
    el.style.left = `${left}px`;
    el.style.top = `${above >= 0 ? above : r.bottom - b.top + 6}px`;
    el.classList.toggle('below', above < 0);
  };
  // A tap anywhere else closes it (the board's own taps are handled by swGestures).
  const outside = e => {
    if (!document.body.contains(board)) { document.removeEventListener('pointerdown', outside, true); return; }
    if (el.hidden || el.contains(e.target) || grid.contains(e.target)) return;
    menu.close();
  };
  document.addEventListener('pointerdown', outside, true);
  return menu;
}

const swShovelSvg = () => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'sw-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M14.5 2.5l3.2 3.2-2.2 2.2-3.2-3.2z" fill="#8a5a2b"/>'
    + '<path d="M13.2 6.8l3.9 3.9-4.2 8.1c-.5.9-1.6 1.2-2.4.6l-3-3c-.6-.8-.3-1.9.6-2.4z" fill="#cfd6dd" stroke="#4b5560" stroke-width="1.2" stroke-linejoin="round"/>'
    + '<path d="M16.2 3.6l4.2 4.2" stroke="#6b4420" stroke-width="2.2" stroke-linecap="round"/>';
  return svg;
};

// ---- moves ----

function swBreak(d, r, c) {
  if (d.over || d.busy || !game || game.data !== d) return;
  const key = swKey(d, r, c);
  if (d.open.has(key) || d.flags.has(key) || d.defused.has(key)) return; // nothing to break
  if (!d.p) { // first break: lay the mines around it
    d.p = Sweeper.generate(d.rows, d.cols, d.mines, r, c);
    d.started = true;
    swStartClock(d);
  }
  d.clicks++;
  if (d.p.mine[r][c]) { swMine(d, r, c); return; }
  const fresh = Sweeper.reveal(d.p, d.open, d.flags, r, c);
  swParticles(d, fresh);
  for (const f of fresh) d.flowers && d.flowers.delete(f.key);
  d.msg = '';
  d.ui.paint(fresh);
  if (Sweeper.cleared(d.p, d.open)) { swWin(d); return; }
  swMaybeQuiz(d);
}

function swToggleFlag(d, r, c) {
  if (d.over || d.busy || !game || game.data !== d) return;
  const key = swKey(d, r, c);
  if (d.open.has(key) || d.defused.has(key)) return;
  if (d.flags.has(key)) d.flags.delete(key); else d.flags.add(key);
  d.clicks++;
  d.msg = '';
  d.ui.paint();
  swMaybeQuiz(d);
}

// Draw a card that isn't already waiting to be answered.
const swDraw = d => d.pending || csDraw(d);

function swRecord(d, card, answer) {
  d.pending = null;
  d.api.mark(card.id, answer);
  if (answer === 1) d.right++;
  else { d.wrong++; if (!d.missed.includes(card.id)) d.missed.push(card.id); }
}

// Ask `card` until it's answered (closing the pop-up brings it back). null if the player left.
async function swAsk(d, card, title, message) {
  let answer = null;
  while (answer === null && game && game.data === d && state.view === 'game' && !game.results) {
    answer = await askCard({ card, title, message });
  }
  return answer;
}

// Every SW_QUIZ_EVERY clicks: a card that has to be answered right (wrong ones ask another).
async function swMaybeQuiz(d) {
  if (d.over || d.clicks === 0 || d.clicks % SW_QUIZ_EVERY !== 0) return;
  d.busy = true;
  let wrongs = 0;
  for (;;) {
    const card = swDraw(d);
    d.pending = card;
    const answer = await swAsk(d, card, wrongs ? 'Quiz: try another' : 'Quiz time!',
      wrongs ? 'Not quite. Answer this one right to get back to the field.' : `Every ${SW_QUIZ_EVERY} clicks, answer a card right to keep sweeping.`);
    if (answer === null) break; // left the game
    swRecord(d, card, answer);
    if (answer === 1) break;
    wrongs++;
  }
  d.quizzes++;
  d.busy = false;
  if (d.ui) d.ui.paint();
}

// Broke a mine: three cards. SW_MINE_RIGHT right defuses it (it shows as a flag); two wrong sets it off.
async function swMine(d, r, c) {
  const key = swKey(d, r, c);
  d.busy = true;
  d.ui.cells[key].classList.add('ticking');
  let got = 0, missed = 0;
  const allowed = SW_MINE_CARDS - SW_MINE_RIGHT;
  while (got < SW_MINE_RIGHT && missed <= allowed) {
    const card = swDraw(d);
    d.pending = card;
    const answer = await swAsk(d, card, `Mine! ${got} of ${SW_MINE_RIGHT} right`,
      `You hit a mine. Answer ${SW_MINE_RIGHT} of ${SW_MINE_CARDS} cards right to defuse it`
      + (missed ? `; one more wrong and it goes off.` : ` (one can be wrong).`));
    if (answer === null) { d.busy = false; d.clicks--; d.ui.cells[key].classList.remove('ticking'); return; } // left: undo the click
    swRecord(d, card, answer);
    if (answer === 1) got++; else missed++;
  }
  d.busy = false;
  if (d.ui) d.ui.cells[key].classList.remove('ticking');
  if (got >= SW_MINE_RIGHT) {
    d.defused.add(key);
    d.flags.delete(key);
    d.defusedCount++;
    d.msg = `Defused! The mine is flagged.`;
    if (d.ui) d.ui.paint();
    swMaybeQuiz(d);
    return;
  }
  swLose(d, key);
}

// ---- the clock ----

function swStartClock(d) {
  if (d.ticker) return;
  let last = performance.now();
  d.ticker = setInterval(() => {
    const now = performance.now(), dt = Math.min(1, (now - last) / 1000);
    last = now;
    if (!game || game.data !== d || state.view !== 'game' || game.results || d.over) {
      clearInterval(d.ticker);
      d.ticker = null;
      return;
    }
    if (!d.busy || d.keepTimer) d.elapsed += dt; // a card pop-up (busy) pauses it, unless the setting says otherwise
    if (d.ui) d.ui.paintClock();
  }, 250);
}

// ---- effects ----

// Little bits of the broken blocks' color fly out of each newly opened box.
function swParticles(d, fresh) {
  if (!d.ui || !fresh.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { fx, cells } = d.ui;
  const per = Math.max(1, Math.min(7, Math.floor(140 / fresh.length)));
  const box = fx.getBoundingClientRect();
  const season = SW_SEASONS[d.season];
  for (const f of fresh) {
    const rect = cells[f.key].getBoundingClientRect();
    const cx = rect.left - box.left + rect.width / 2, cy = rect.top - box.top + rect.height / 2;
    const color = season.block[(f.r + f.c) % 2];
    const flower = d.flowers && d.flowers.get(f.key); // its petals fly too
    for (let i = 0; i < per + (flower ? 5 : 0); i++) {
      const bit = document.createElement('i');
      bit.className = 'sw-bit';
      const angle = Math.random() * Math.PI * 2, dist = rect.width * (0.5 + Math.random() * 0.9);
      bit.style.cssText = `left:${cx}px;top:${cy}px;background:${flower && i >= per ? flower.color : color};`
        + `--dx:${Math.cos(angle) * dist}px;--dy:${Math.sin(angle) * dist - rect.width * 0.4}px;`
        + `--rot:${(Math.random() - 0.5) * 540}deg;--s:${Math.max(3, rect.width * (0.14 + Math.random() * 0.12))}px;`
        + `animation-delay:${Math.min(f.depth, 14) * 28}ms`;
      fx.append(bit);
      setTimeout(() => bit.remove(), 900 + Math.min(f.depth, 14) * 28);
    }
  }
}

// ---- the end ----

function swLose(d, key) {
  d.over = true;
  d.exploded = key;
  clearInterval(d.ticker);
  d.ticker = null;
  d.msg = 'Boom! The mine went off.';
  if (d.ui) {
    d.ui.paint();
    d.ui.grid.classList.add('boom');
  }
  setTimeout(() => {
    if (!game || game.data !== d || game.results) return;
    const opened = d.open.size, total = d.rows * d.cols - d.mines;
    d.api.finish({
      title: 'Boom!',
      outcome: 'lose',
      right: d.right,
      wrong: d.wrong,
      missedIds: d.missed.slice(),
      note: `A mine went off after ${cdClock(d.elapsed)}. You cleared ${Math.round((opened / total) * 100)}% of the ${SW_SEASONS[d.season].name.toLowerCase()} field`
        + `${d.defusedCount ? ` and defused ${plural(d.defusedCount, 'mine', 'mines')}` : ''}.`,
      seed: { size: d.size },
      actions: [{ label: 'Choose a size', run: () => swContinue(d.size) }],
    });
  }, 1600);
}

function swWin(d) {
  d.over = true;
  d.won = true;
  clearInterval(d.ticker);
  d.ticker = null;
  // Every mine left ends up flagged.
  for (let r = 0; r < d.rows; r++) for (let c = 0; c < d.cols; c++) if (d.p.mine[r][c] && !d.defused.has(swKey(d, r, c))) d.flags.add(swKey(d, r, c));
  for (const key of [...d.flags]) if (!d.p.mine[Math.floor(key / d.cols)][key % d.cols]) d.flags.delete(key);
  const secs = Math.floor(d.elapsed); // the same number the clock shows
  d.ui.paintClock();
  const best = (swPrefs().best || {})[d.size];
  const record = best === undefined || secs < best;
  if (record) swSavePrefs({ best: { ...(swPrefs().best || {}), [d.size]: secs } });
  d.msg = `Field cleared in ${cdClock(secs)}!`;
  d.ui.paint();
  const ms = swSeasonWin(d);
  setTimeout(() => {
    if (!game || game.data !== d || game.results) return;
    const size = swSize(d.size);
    d.api.finish({
      title: 'Field cleared!',
      outcome: 'win',
      right: d.right,
      wrong: d.wrong,
      missedIds: d.missed.slice(),
      note: `You swept the ${size.name.toLowerCase()} ${SW_SEASONS[d.season].name.toLowerCase()} field (${size.cols} × ${size.rows}, ${size.mines} mines) in ${cdClock(secs)}`
        + `${record ? (best === undefined ? '' : ', a new best!') : ` (best ${cdClock(best)})`}.`
        + `${d.defusedCount ? ` ${plural(d.defusedCount, 'mine', 'mines')} defused.` : ''}`
        + `${d.quizzes ? ` ${plural(d.quizzes, 'quiz', 'quizzes')} answered.` : ''}`,
      seed: { size: d.size },
      actions: [{ label: 'Choose a size', run: () => swContinue(d.size) }],
    });
  }, ms);
}

const SW_FLOWER_COLORS = ['#ff8fb8', '#ffffff', '#c792ea', '#ffd166', '#ff6f91'];
const SW_LEAF_COLORS = ['#d9480f', '#e8590c', '#f08c00', '#c92a2a', '#a65e2e', '#f59f00'];

// The season's win animation on the board (instant: just its final look). Returns how long to
// wait before the results.
function swSeasonWin(d, instant = false) {
  const { cells, grid, fx } = d.ui;
  const reduced = instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) grid.classList.add('settled');
  const { rows, cols } = d;
  const openCells = [], blocks = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = swKey(d, r, c);
      (d.open.has(key) ? openCells : blocks).push({ key, r, c, el: cells[key] });
    }
  }
  grid.classList.add('won', `won-${d.season}`);
  swFlagsPopOff(d, blocks, reduced);
  const delayOf = cell => (reduced ? 0 : cell.r * 90 + Math.random() * 120);

  if (d.season === 'summer' || d.season === 'spring') {
    // Water pours in from the top and fills the open spaces.
    for (const cell of openCells) { cell.el.style.setProperty('--wd', `${delayOf(cell)}ms`); cell.el.classList.add('watered'); }
    if (d.season === 'summer') {
      // About two thirds of the blocks touching the water turn to sand.
      const touching = blocks.filter(b => Sweeper.around(rows, cols, b.r, b.c).some(([r, c]) => d.open.has(swKey(d, r, c))));
      const sand = shuffle(touching).slice(0, Math.round(touching.length * 2 / 3));
      for (const b of sand) { b.el.style.setProperty('--wd', `${reduced ? 0 : 600 + b.r * 90}ms`); b.el.classList.add('sand'); }
    } else {
      // The flagged blocks turn green and flowers bloom from them.
      for (const b of blocks) {
        b.el.style.setProperty('--wd', `${reduced ? 0 : 500 + Math.random() * 500}ms`);
        b.el.classList.add('meadow');
        const small = d.flowers && d.flowers.get(b.key); // a small flower already there grows into the big one
        const petal = small ? small.color : SW_FLOWER_COLORS[Math.floor(Math.random() * SW_FLOWER_COLORS.length)];
        const flower = h('span', { className: `sw-flower${small ? ' grown' : ''}`, style: `--petal:${petal};--fd:${reduced ? 0 : 900 + Math.random() * 700}ms` });
        b.el.replaceChildren(flower);
        b.el.dataset.show = 'flower';
      }
    }
  } else if (d.season === 'fall') {
    // Leaves drift down and pile up in the open spaces.
    for (const cell of openCells) {
      const delay = reduced ? 0 : Math.random() * 1500;
      cell.el.style.setProperty('--wd', `${delay + 700}ms`);
      cell.el.style.setProperty('--leaf', SW_LEAF_COLORS[Math.floor(Math.random() * SW_LEAF_COLORS.length)]);
      cell.el.classList.add('leafy');
      if (reduced) continue;
      const box = fx.getBoundingClientRect(), rect = cell.el.getBoundingClientRect();
      for (let i = 0; i < 2; i++) {
        const leaf = document.createElement('i');
        leaf.className = 'sw-leaf';
        leaf.style.cssText = `left:${rect.left - box.left + rect.width * (0.2 + Math.random() * 0.6)}px;top:${rect.top - box.top + rect.height / 2}px;`
          + `--fall:${rect.top - box.top + rect.height}px;--sway:${(Math.random() - 0.5) * 60}px;--s:${rect.width * 0.42}px;`
          + `background:${SW_LEAF_COLORS[Math.floor(Math.random() * SW_LEAF_COLORS.length)]};animation-delay:${delay + i * 200}ms`;
        fx.append(leaf);
        setTimeout(() => leaf.remove(), delay + 1600);
      }
    }
  } else {
    // Winter: the open spaces ice over, spreading out from the middle.
    const midR = (rows - 1) / 2, midC = (cols - 1) / 2;
    for (const cell of openCells) {
      const dist = Math.hypot(cell.r - midR, cell.c - midC);
      cell.el.style.setProperty('--wd', `${reduced ? 0 : dist * 160 + Math.random() * 80}ms`);
      cell.el.classList.add('iced');
    }
  }
  return reduced ? 1200 : 3400;
}

// On a win every flag pops off its box and tumbles down off the screen.
function swFlagsPopOff(d, blocks, instant) {
  const flagged = blocks.filter(b => d.flags.has(b.key) || d.defused.has(b.key));
  const layer = instant ? null : h('div', { className: 'outcome-layer sw-falling', 'aria-hidden': 'true' });
  flagged.forEach((b, i) => {
    if (layer) {
      const rect = b.el.getBoundingClientRect();
      const flag = swFlagSvg(d.flagColor);
      flag.setAttribute('class', 'sw-flag sw-flag-falling');
      const dir = Math.random() < 0.5 ? -1 : 1;
      flag.style.cssText = `left:${rect.left + rect.width * 0.14}px;top:${rect.top + rect.height * 0.14}px;`
        + `width:${rect.width * 0.72}px;height:${rect.height * 0.72}px;`
        + `--hop:${-(rect.height * (0.8 + Math.random() * 0.8))}px;--dx:${dir * (20 + Math.random() * 60)}px;`
        + `--drop:${window.innerHeight - rect.top + rect.height * 2}px;--spin:${dir * (200 + Math.random() * 360)}deg;`
        + `animation-delay:${Math.min(i, 12) * 28 + Math.random() * 40}ms`;
      layer.append(flag);
    }
  });
  if (layer && flagged.length) {
    document.body.append(layer);
    setTimeout(() => layer.remove(), 2300);
  }
}

// The final look of a won board, without animating (the screen was redrawn after the win).
const swSeasonFinal = d => swSeasonWin(d, true);

// After a round: pick a size and which cards, then sweep a new field.
async function swContinue(size) {
  const cards = nextCardsPicker();
  let picked = size;
  const choice = await openModal({
    title: 'New field',
    className: 'play sw-continue',
    content: [h('div', { className: 'presets sw-sizes' }, swSizeButtons(size, id => { picked = id; })), swTimerSwitch(), cards.el],
    buttons: [
      { label: 'Cancel', value: null, secondary: true },
      { label: 'Play', primary: true, value: () => picked },
    ],
  });
  if (choice === null) return;
  const chosen = await cards.pick();
  if (chosen) restartGame(chosen, { size: choice });
}

GAMES.push({
  id: 'cardsweeper',
  label: 'Cardsweeper',
  note: `Clear the field without setting off a mine. A card every ${SW_QUIZ_EVERY} clicks.`,
  minCards: 1,
  render: swRender,
});
