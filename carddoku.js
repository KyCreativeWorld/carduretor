// Carddoku: find the hidden cards. An N×N grid is split into N colors; there is exactly
// one card in every row, every column and every color, and no two cards touch (not even
// diagonally). Click or tap a box to add or remove a ✕; right click (or double tap) one to test it with a flashcard.
// The puzzle logic (Carddoku) comes first and touches no page; the screen follows.

const Carddoku = (() => {
  const rand = (n, rng) => Math.floor(rng() * n);
  function shuffled(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1, rng); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // Step 1: place the N cards one at a time at random, following the rules (one per row
  // and column, never touching). Returns cols, where cols[row] = the card's column.
  function placeCards(n, rng) {
    const cols = [];
    const used = new Set();
    const go = row => {
      if (row === n) return true;
      for (const c of shuffled([...Array(n).keys()], rng)) {
        if (used.has(c)) continue;
        if (row > 0 && Math.abs(cols[row - 1] - c) <= 1) continue; // touches the card above
        cols[row] = c; used.add(c);
        if (go(row + 1)) return true;
        used.delete(c);
      }
      return false;
    };
    go(0);
    return cols;
  }

  const NEIGHBORS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  // Step 2: take the cards back one at a time and spread each one's color out from its
  // box. Colors are always connected (they only grow into a touching box).
  function spreadColors(n, cols, rng) {
    const region = Array.from({ length: n }, () => Array(n).fill(-1));
    const order = shuffled([...Array(n).keys()], rng); // the order the cards are taken back
    order.forEach((row, k) => { region[row][cols[row]] = k; });
    const grow = k => {
      const cells = [];
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (region[r][c] !== k) continue;
        for (const [dr, dc] of NEIGHBORS) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < n && cc >= 0 && cc < n && region[rr][cc] === -1) cells.push([rr, cc]);
        }
      }
      if (!cells.length) return false;
      const [r, c] = cells[rand(cells.length, rng)];
      region[r][c] = k;
      return true;
    };
    // each color in turn takes a random-sized splash...
    for (let k = 0; k < n; k++) {
      const size = 1 + rand(Math.ceil(n * 0.9), rng);
      for (let i = 0; i < size; i++) if (!grow(k)) break;
    }
    // ...then whatever is left is shared out, one box at a time, to touching colors
    let open = true;
    while (open) {
      open = false;
      for (const k of shuffled([...Array(n).keys()], rng)) if (grow(k)) open = true;
    }
    return region;
  }

  // How many solutions a puzzle has (stops counting at `limit`). Also returns one
  // solution that differs from `avoid`, when there is one.
  function solve(n, region, limit = 2, avoid = null) {
    let count = 0, other = null;
    const cols = [];
    const go = (row, colMask, regMask) => {
      if (count >= limit) return;
      if (row === n) {
        count++;
        if (!other && avoid && cols.some((c, r) => c !== avoid[r])) other = cols.slice();
        return;
      }
      for (let c = 0; c < n; c++) {
        if (colMask & (1 << c)) continue;
        const k = region[row][c];
        if (regMask & (1 << k)) continue;
        if (row > 0 && Math.abs(cols[row - 1] - c) <= 1) continue;
        cols[row] = c;
        go(row + 1, colMask | (1 << c), regMask | (1 << k));
      }
    };
    go(0, 0, 0);
    return { count, other };
  }

  // Is color k still in one piece?
  function connected(n, region, k) {
    let start = null, total = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (region[r][c] === k) { total++; if (!start) start = [r, c]; }
    if (!start) return false;
    const seen = new Set([start.join()]);
    const stack = [start];
    while (stack.length) {
      const [r, c] = stack.pop();
      for (const [dr, dc] of NEIGHBORS) {
        const rr = r + dr, cc = c + dc, key = `${rr},${cc}`;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n && region[rr][cc] === k && !seen.has(key)) { seen.add(key); stack.push([rr, cc]); }
      }
    }
    return seen.size === total;
  }

  // Step 3: while there is more than one solution, nudge the colors: hand a box from one
  // color to a touching color (never a card's own box, and never breaking a color into
  // pieces), keeping the change when it leaves fewer solutions.
  function makeUnique(n, cols, region, rng, maxSteps) {
    let { count } = solve(n, region, 50);
    for (let step = 0; step < maxSteps && count > 1; step++) {
      const { other } = solve(n, region, 2, cols);
      // prefer boxes where the other solution puts a card: those are the ones to fix
      const targets = other ? other.map((c, r) => [r, c]).filter(([r, c]) => cols[r] !== c) : [];
      let r, c;
      if (targets.length && rng() < 0.7) {
        [r, c] = targets[rand(targets.length, rng)];
        // move a neighbor of it, or the box itself
        if (rng() < 0.5) {
          const [dr, dc] = NEIGHBORS[rand(4, rng)];
          if (r + dr >= 0 && r + dr < n && c + dc >= 0 && c + dc < n) { r += dr; c += dc; }
        }
      } else { r = rand(n, rng); c = rand(n, rng); }
      if (cols[r] === c) continue; // a card's own box keeps its color
      const from = region[r][c];
      const options = [];
      for (const [dr, dc] of NEIGHBORS) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n && region[rr][cc] !== from && !options.includes(region[rr][cc])) options.push(region[rr][cc]);
      }
      if (!options.length) continue;
      const to = options[rand(options.length, rng)];
      region[r][c] = to;
      if (!connected(n, region, from)) { region[r][c] = from; continue; }
      const next = solve(n, region, 50).count;
      if (next < 1 || next > count || (next === count && rng() < 0.5)) { region[r][c] = from; continue; }
      count = next;
    }
    return count === 1;
  }

  // A new random puzzle: { n, cards: [[row, col]...], region: n×n color numbers }.
  function generate(n, rng = Math.random) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const cols = placeCards(n, rng);
      const region = spreadColors(n, cols, rng);
      if (makeUnique(n, cols, region, rng, 60 + n * 30)) {
        return { n, cards: cols.map((c, r) => [r, c]), region, tries: attempt + 1 };
      }
    }
    throw new Error('Could not make a puzzle');
  }

  const isCard = (p, r, c) => p.cards.some(([a, b]) => a === r && b === c);

  return { generate, solve, connected, isCard, placeCards };
})();

// =====================================================================
// The screen
// =====================================================================

const CD_SIZES = [[5, 'Easy'], [6, 'Medium'], [7, 'Hard'], [8, 'Expert'], [9, 'Master']]; // (10 × 10 takes too long to make on a phone)
const CD_COLORS = ['#e8a87c', '#9ad0a8', '#8fb8e8', '#d9a6e0', '#f2d57e', '#e88f9b', '#7fd3cf', '#c9c3a3', '#a5d46a'];
const CD_PENALTY = 3; // right answers needed after testing an empty box
const CD_HELP = { hint: 3, place: 5 }; // right answers a hint / a placed card costs
const CD_HINT_MARKS = 3; // boxes a hint crosses out
const CD_QUIZ_EVERY = 30; // seconds between pop quizzes, when they're on
const CD_PREFS_KEY = 'carduretor.carddoku'; // { quiz: bool, best: { [size]: seconds } }

function cdPrefs() {
  try { return JSON.parse(localStorage.getItem(CD_PREFS_KEY)) || {}; } catch { return {}; }
}
function cdSavePrefs(change) {
  try { localStorage.setItem(CD_PREFS_KEY, JSON.stringify({ ...cdPrefs(), ...change })); } catch { /* storage blocked */ }
}
const cdClock = secs => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;

// The "pop quiz" switch; onChange(on) when flipped. Remembered for next time.
function cdQuizSwitch(on, onChange) {
  const box = h('input', { type: 'checkbox', checked: on });
  box.addEventListener('change', () => { cdSavePrefs({ quiz: box.checked }); onChange(box.checked); });
  return h('label', { className: 'check-row cd-quiz-row' }, box, `Pop quiz: answer a card every ${CD_QUIZ_EVERY} seconds`);
}
const CD_LETTERS = 'ABCDEFGHI';
const cdLabel = (r, c) => `${CD_LETTERS[c]}${r + 1}`;
const cdKey = (r, c) => `${r},${c}`;

function cdRender(box, api) {
  const d = api.data;
  d.api = api;
  box.classList.add('carddoku');
  if (d.size === undefined) { cdBuildSizes(box, d); return; }
  if (d.quiz === undefined) d.quiz = !!cdPrefs().quiz;
  if (!d.p) {
    const p = Carddoku.generate(d.size);
    Object.assign(d, {
      p, n: d.size, colors: shuffle(CD_COLORS).slice(0, d.size),
      marks: new Set(), revealed: new Map(), found: 0, wrongTests: 0, penalty: 0,
      earn: null, hinted: new Set(), hints: 0, placed: 0, elapsed: 0, quizClock: 0, quizzes: 0, ticker: null,
      deck: [], lastCard: null, pending: null, busy: false, over: false,
      right: 0, wrong: 0, missed: [], msg: 'Find the hidden cards. Click or tap a box to add or remove a ✕. Right click (or double tap) a box to test it.',
    });
  }
  cdBuildBoard(box, d);
}

// Size buttons; onPick(size) when one is tapped.
function cdSizeButtons(selected, onPick) {
  const buttons = CD_SIZES.map(([n, name]) => h('button', { type: 'button', className: 'preset', onclick: () => pick(n) },
    h('span', { className: 'preset-name' }, `${n} × ${n}`),
    h('span', { className: 'preset-note' }, `${name} · ${n} hidden cards`)));
  function pick(n) {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(CD_SIZES[i][0] === n)));
    onPick(n);
  }
  pick(selected);
  return buttons;
}

function cdBuildSizes(box, d) {
  let size = d.pickSize || 6, quiz = !!cdPrefs().quiz;
  box.append(
    h('p', { className: 'hint' }, 'Every row, every column and every color hides exactly one card, and no two cards touch, not even diagonally. Pick a grid size.'),
    h('div', { className: 'presets cd-sizes' }, cdSizeButtons(size, n => { size = n; d.pickSize = n; })),
    cdQuizSwitch(quiz, on => { quiz = on; }),
    h('button', { type: 'button', className: 'primary cd-start', onclick: () => { d.size = size; d.quiz = quiz; d.api.rerender(); } }, 'Start'),
  );
}

function cdBuildBoard(box, d) {
  const { n, p } = d;
  const status = h('p', { className: 'cd-status', role: 'status' });
  const counts = h('p', { className: 'cd-counts' });
  const timer = h('span', { className: 'cd-timer' });
  const quizNote = h('span', { className: 'cd-quiz-note' });
  const grid = h('div', { className: 'cd-grid', style: `--n:${n}` });
  const cells = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const k = p.region[r][c];
      const edge = (rr, cc) => (rr < 0 || rr >= n || cc < 0 || cc >= n || p.region[rr][cc] !== k);
      const cell = h('button', {
        type: 'button', className: 'cd-cell',
        onclick: e => { if (e.detail === 0) cdTap(d, r, c); }, // keyboard (Enter / Space); taps go through cdStroke
        style: [
          `background:${d.colors[k]}`,
          `border-top-width:${edge(r - 1, c) ? 3 : 1}px`,
          `border-right-width:${edge(r, c + 1) ? 3 : 1}px`,
          `border-bottom-width:${edge(r + 1, c) ? 3 : 1}px`,
          `border-left-width:${edge(r, c - 1) ? 3 : 1}px`,
        ].join(';'),
      });
      cells.push(cell);
      grid.append(cell);
    }
  }
  cdStroke(d, grid, cells);
  const penaltyBtn = h('button', { type: 'button', className: 'primary cd-penalty', onclick: () => cdPenalty(d) });
  const clearBtn = h('button', { type: 'button', className: 'small', onclick: () => { d.marks.clear(); paint(); } }, 'Clear ✕ marks');
  const hintBtn = h('button', { type: 'button', className: 'small cd-hint', onclick: () => cdEarn(d, 'hint') });
  const placeBtn = h('button', { type: 'button', className: 'small cd-place', onclick: () => cdEarn(d, 'place') });
  const helpLabel = (kind, text) => {
    const need = CD_HELP[kind], got = d.earn && d.earn.kind === kind ? d.earn.got : 0;
    return got ? `${text} · ${got} of ${need} right` : `${text} (${need} right answers)`;
  };

  function paint() {
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const cell = cells[r * n + c], key = cdKey(r, c), shown = d.revealed.get(key);
        cell.classList.toggle('marked', d.marks.has(key));
        cell.classList.toggle('hinted', d.hinted.has(key));
        cell.classList.toggle('found', shown === 'card');
        cell.classList.toggle('empty', shown === 'empty');
        cell.classList.toggle('locked', d.over || d.penalty > 0 || !!shown);
        cell.setAttribute('aria-label', `${cdLabel(r, c)}${shown === 'card' ? ', card found' : shown === 'empty' ? ', empty' : d.marks.has(key) ? ', marked ✕' : ''}`);
      }
    }
    status.textContent = d.msg;
    status.classList.toggle('bad', d.penalty > 0);
    counts.textContent = `Cards found: ${d.found} of ${n} · Wrong tests: ${d.wrongTests}`;
    penaltyBtn.hidden = !(d.penalty > 0) || d.over;
    penaltyBtn.textContent = `Answer ${plural(d.penalty, 'more card', 'more cards')} right to continue`;
    clearBtn.disabled = !d.marks.size || d.over;
    hintBtn.textContent = helpLabel('hint', 'Hint');
    placeBtn.textContent = helpLabel('place', 'Place a card');
    hintBtn.disabled = d.over || d.penalty > 0 || !cdHintBoxes(d).length;
    placeBtn.disabled = d.over || d.penalty > 0;
  }

  const paintClock = () => {
    tdSetText(timer, `⏱ ${cdClock(d.elapsed)}`);
    tdSetText(quizNote, d.quiz && !d.over ? `Pop quiz in ${Math.max(0, Math.ceil(CD_QUIZ_EVERY - d.quizClock))}s` : '');
  };
  d.ui = { paint, paintClock };
  box.append(
    h('div', { className: 'cd-clock' }, timer, quizNote),
    status,
    penaltyBtn,
    h('div', { className: 'cd-board' }, grid),
    counts,
    h('div', { className: 'toolbar cd-tools' }, hintBtn, placeBtn, clearBtn),
    h('p', { className: 'hint cd-rules' }, 'One card in every row, column and color. Cards never touch, not even diagonally. Click or tap a box to add or remove a ✕ (or drag across boxes to cross out many). Right click, or double tap, a box to test it with a flashcard (T on a keyboard).'),
  );
  paint();
  paintClock();
  cdStartClock(d);
}

// The puzzle clock: counts while you're on the screen. With pop quizzes on, a card pops
// up every CD_QUIZ_EVERY seconds; that countdown waits while another card is open.
function cdStartClock(d) {
  if (d.ticker) return;
  let last = performance.now();
  d.ticker = setInterval(() => {
    const now = performance.now(), dt = Math.min(1, (now - last) / 1000);
    last = now;
    if (!game || game.data !== d || state.view !== 'game' || game.results || d.over) { // left (or done): stop
      clearInterval(d.ticker);
      d.ticker = null;
      return;
    }
    d.elapsed += dt;
    if (d.quiz && !d.busy && !(d.penalty > 0)) {
      d.quizClock += dt * CD_QUIZ_SPEED.x;
      if (d.quizClock >= CD_QUIZ_EVERY) { d.quizClock = 0; cdQuiz(d); }
    }
    if (d.ui) d.ui.paintClock();
  }, 250);
}

const CD_QUIZ_SPEED = { x: 1 }; // the tests speed it up

// A pop quiz: one card that has to be answered (closing it brings it back).
async function cdQuiz(d) {
  if (d.busy || d.over) return;
  d.busy = true;
  const card = d.pending || csDraw(d);
  d.pending = card;
  let answer = null;
  while (answer === null && !d.over && game && game.data === d && state.view === 'game') {
    answer = await askCard({ card, title: 'Pop quiz!', message: `Answer this card to get back to the puzzle. Quizzes come every ${CD_QUIZ_EVERY} seconds.` });
  }
  d.busy = false;
  if (answer === null) return; // left the screen: the card waits for later
  d.pending = null;
  d.quizzes++;
  d.api.mark(card.id, answer);
  if (answer === 1) d.right++;
  else { d.wrong++; if (!d.missed.includes(card.id)) d.missed.push(card.id); }
  if (d.ui) d.ui.paint();
}

// Press and drag across boxes to cross them all out (or, starting on a ✕, to erase).
// A press that stays on one box is a tap. Moves and the release are watched on the
// whole page, and the box under the finger is looked up, since touch keeps sending
// events to the box the press started on.
function cdStroke(d, grid, cells) {
  let last = 'mouse';  // what the latest press was made with ('mouse', 'touch' or 'pen')
  let prevTap = null;  // a finger's last tap: { key, was, at }, to spot a double tap
  const at = (x, y) => {
    const el = document.elementFromPoint(x, y);
    const i = el ? cells.indexOf(el.closest('.cd-cell')) : -1;
    return i < 0 ? null : [Math.floor(i / d.n), i % d.n];
  };
  grid.addEventListener('pointerdown', e => {
    last = e.pointerType || 'mouse';
    if (e.button > 0 || d.over || d.busy) return;
    const start = at(e.clientX, e.clientY);
    if (!start) return;
    e.preventDefault();
    const stroke = { id: e.pointerId, start, dragging: false, erase: d.marks.has(cdKey(...start)), last: start.join() };
    const paintOne = ([r, c]) => {
      const key = cdKey(r, c);
      if (d.revealed.has(key)) return;
      if (stroke.erase) d.marks.delete(key); else d.marks.add(key);
    };
    const move = ev => {
      if (ev.pointerId !== stroke.id) return;
      const here = at(ev.clientX, ev.clientY);
      if (!here || here.join() === stroke.last) return;
      if (d.penalty > 0) return; // crossing out waits until the penalty is answered
      ev.preventDefault();
      if (!stroke.dragging) { stroke.dragging = true; paintOne(stroke.start); }
      stroke.last = here.join();
      paintOne(here);
      d.ui.paint();
    };
    const up = ev => {
      if (ev.pointerId !== stroke.id) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (ev.type === 'pointerup' && !stroke.dragging) {
        if (ev.pointerType === 'mouse') { cdTap(d, ...stroke.start); return; }
        // A finger: the first tap marks / unmarks at once. A second tap on the same box soon after
        // is a double tap: put the first tap's change back and test the box instead.
        const key = cdKey(...stroke.start), now = performance.now();
        if (prevTap && prevTap.key === key && now - prevTap.at < CD_DOUBLE_MS && !d.busy && d.penalty === 0) {
          if (prevTap.was) d.marks.add(key); else d.marks.delete(key);
          prevTap = null;
          d.ui.paint();
          cdTest(d, ...stroke.start);
          return;
        }
        const was = d.marks.has(key);
        cdTap(d, ...stroke.start);
        prevTap = d.marks.has(key) === was ? null : { key, was, at: now };
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  // A right click tests the box. (A finger's long press does nothing.)
  grid.addEventListener('contextmenu', e => {
    e.preventDefault();
    const box = at(e.clientX, e.clientY);
    if (!box || last !== 'mouse' || d.over || d.busy) return;
    cdTestBox(d, ...box);
  });
  grid.addEventListener('keydown', e => { // T tests the box that has the focus
    if (e.key.toLowerCase() !== 't' || e.ctrlKey || e.metaKey || e.altKey) return;
    const i = cells.indexOf(e.target.closest('.cd-cell'));
    if (i < 0) return;
    e.preventDefault();
    cdTestBox(d, Math.floor(i / d.n), i % d.n);
  });
}

const CD_DOUBLE_MS = 350; // two taps this close together on one box are a double tap

// Click or tap a box: add a ✕, or take it away again.
function cdTap(d, r, c) {
  const key = cdKey(r, c);
  if (d.over || d.busy || d.revealed.has(key)) return;
  if (d.penalty > 0) { cdPenalty(d); return; }
  if (d.marks.has(key)) d.marks.delete(key); else d.marks.add(key);
  d.ui.paint();
}

// Right click, double tap or T: test a box with a flashcard.
function cdTestBox(d, r, c) {
  const key = cdKey(r, c);
  if (d.over || d.busy || d.revealed.has(key)) return;
  if (d.penalty > 0) { cdPenalty(d); return; }
  cdTest(d, r, c);
}

async function cdTest(d, r, c) {
  const key = cdKey(r, c), where = cdLabel(r, c);
  d.busy = true;
  if (!d.pending) d.pending = csDraw(d);
  const answer = await askCard({
    card: d.pending,
    title: `Test ${where}`,
    message: 'Answer right to see if a card is hidden here. Answer wrong and nothing is revealed.',
    buttons: d.marks.has(key)
      ? [{ label: 'Keep the ✕', value: 'keep' }, { label: 'Clear the ✕', value: 'clear' }]
      : [{ label: 'Never mind', value: 'keep' }],
  });
  d.busy = false;
  if (answer === 'keep' || answer === 'clear' || answer === null) { // closed: the card waits for the next test
    if (answer === 'clear') d.marks.delete(key);
    d.ui.paint();
    return;
  }
  const card = d.pending;
  d.pending = null;
  d.api.mark(card.id, answer);
  if (answer === 0) {
    d.wrong++;
    if (!d.missed.includes(card.id)) d.missed.push(card.id);
    d.marks.delete(key); // a wrong answer doesn't leave a ✕ behind
    d.msg = `Wrong answer, so ${where} stays hidden. Right click (or double tap) it to try another card.`;
    d.ui.paint();
    return;
  }
  d.right++;
  d.marks.delete(key);
  if (Carddoku.isCard(d.p, r, c)) {
    d.revealed.set(key, 'card');
    d.found++;
    if (d.found === d.n) { cdEnd(d); return; }
    d.msg = `Card found at ${where}! ${plural(d.n - d.found, 'card', 'cards')} to go.`;
    d.ui.paint();
    return;
  }
  d.revealed.set(key, 'empty');
  d.wrongTests++;
  d.penalty = CD_PENALTY;
  d.msg = `No card at ${where}. Answer ${CD_PENALTY} cards right to keep going.`;
  d.ui.paint();
  cdPenalty(d);
}

// After testing an empty box: answer cards until CD_PENALTY are right.
async function cdPenalty(d) {
  if (d.busy || d.over) return;
  d.busy = true;
  while (d.penalty > 0) {
    const card = d.pending || csDraw(d);
    d.pending = card;
    const done = CD_PENALTY - d.penalty;
    const answer = await askCard({
      card,
      title: `Penalty: ${done} of ${CD_PENALTY} right`,
      message: `That box was empty. Answer ${plural(d.penalty, 'more card', 'more cards')} right to get back to the puzzle.`,
      buttons: [{ label: 'Later', value: null }],
    });
    if (answer === null) break;
    d.pending = null;
    d.api.mark(card.id, answer);
    if (answer === 1) { d.right++; d.penalty--; }
    else { d.wrong++; if (!d.missed.includes(card.id)) d.missed.push(card.id); }
    if (d.penalty === 0) d.msg = 'Back to the puzzle. Click or tap a box to add or remove a ✕. Right click (or double tap) a box to test it.';
    if (d.ui) d.ui.paint();
  }
  d.busy = false;
  if (d.ui) d.ui.paint();
}

// Boxes a hint may cross out: hidden, not marked yet, and not a card.
function cdHintBoxes(d) {
  const out = [];
  for (let r = 0; r < d.n; r++) {
    for (let c = 0; c < d.n; c++) {
      const key = cdKey(r, c);
      if (!d.marks.has(key) && !d.revealed.has(key) && !Carddoku.isCard(d.p, r, c)) out.push([r, c]);
    }
  }
  return out;
}

// Answer cards to earn a hint or a placed card. Wrong answers don't count; "Later" keeps
// the progress for next time (switching to the other kind starts over).
async function cdEarn(d, kind) {
  if (d.busy || d.over || d.penalty > 0) return;
  const need = CD_HELP[kind], name = kind === 'hint' ? 'Hint' : 'Place a card';
  if (!d.earn || d.earn.kind !== kind) d.earn = { kind, got: 0 };
  d.busy = true;
  while (d.earn.got < need) {
    const card = d.pending || csDraw(d);
    d.pending = card;
    const answer = await askCard({
      card,
      title: `${name}: ${d.earn.got} of ${need} right`,
      message: kind === 'hint'
        ? `Answer ${plural(need - d.earn.got, 'more card', 'more cards')} right and ${CD_HINT_MARKS} boxes that can't hold a card get crossed out.`
        : `Answer ${plural(need - d.earn.got, 'more card', 'more cards')} right and one hidden card is placed for you.`,
      buttons: [{ label: 'Later', value: null }],
    });
    if (answer === null) break;
    d.pending = null;
    d.api.mark(card.id, answer);
    if (answer === 1) { d.right++; d.earn.got++; }
    else { d.wrong++; if (!d.missed.includes(card.id)) d.missed.push(card.id); }
    d.ui.paint();
  }
  d.busy = false;
  if (d.earn && d.earn.got >= need) {
    d.earn = null;
    if (kind === 'hint') cdGiveHint(d); else cdPlaceCard(d);
  }
  if (d.ui && !d.over) d.ui.paint();
}

// Cross out a few boxes that can't hold a card, from the rows, columns and colors whose
// card hasn't been found yet when possible.
function cdGiveHint(d) {
  const open = cdHintBoxes(d);
  const foundRows = new Set(), foundCols = new Set(), foundColors = new Set();
  for (const [key, what] of d.revealed) {
    if (what !== 'card') continue;
    const [r, c] = key.split(',').map(Number);
    foundRows.add(r); foundCols.add(c); foundColors.add(d.p.region[r][c]);
  }
  const useful = open.filter(([r, c]) => !foundRows.has(r) && !foundCols.has(c) && !foundColors.has(d.p.region[r][c]));
  const pool = shuffle(useful.length >= CD_HINT_MARKS ? useful : open).slice(0, CD_HINT_MARKS);
  if (!pool.length) { d.msg = 'There are no boxes left to cross out.'; return; }
  d.hints++;
  d.hinted = new Set(pool.map(([r, c]) => cdKey(r, c)));
  for (const key of d.hinted) d.marks.add(key);
  const names = pool.map(([r, c]) => cdLabel(r, c));
  d.msg = `Hint: no card at ${names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0]}. They're crossed out.`;
  const hinted = d.hinted;
  setTimeout(() => { if (d.hinted === hinted) { d.hinted = new Set(); if (d.ui) d.ui.paint(); } }, 2500);
}

// Reveal one hidden card.
function cdPlaceCard(d) {
  const left = d.p.cards.filter(([r, c]) => !d.revealed.has(cdKey(r, c)));
  if (!left.length) return;
  const [r, c] = left[Math.floor(Math.random() * left.length)];
  d.marks.delete(cdKey(r, c));
  d.revealed.set(cdKey(r, c), 'card');
  d.found++;
  d.placed++;
  if (d.found === d.n) { cdEnd(d); return; }
  d.msg = `Card placed at ${cdLabel(r, c)}. ${plural(d.n - d.found, 'card', 'cards')} to go.`;
}

function cdEnd(d) {
  d.over = true;
  const secs = Math.round(d.elapsed), best = (cdPrefs().best || {})[d.n];
  const record = best === undefined || secs < best;
  if (record) cdSavePrefs({ best: { ...(cdPrefs().best || {}), [d.n]: secs } });
  d.msg = `Card found! That's all ${d.n}.`;
  d.ui.paint();
  setTimeout(() => {
    if (!game || game.data !== d || game.results) return;
    const tests = d.wrongTests;
    d.api.finish({
      title: 'Puzzle solved!',
      outcome: 'win',
      right: d.right,
      wrong: d.wrong,
      missedIds: d.missed.slice(),
      note: `You found all ${d.n} cards on the ${d.n} × ${d.n} grid ${tests ? `with ${plural(tests, 'wrong test', 'wrong tests')}` : 'without a single wrong test'}`
        + `${d.hints || d.placed ? ` (${[d.hints ? plural(d.hints, 'hint', 'hints') : '', d.placed ? `${d.placed} placed for you` : ''].filter(Boolean).join(', ')})` : ''}.`
        + ` Time: ${cdClock(secs)}${record ? (best === undefined ? '' : ' (a new best!)') : ` (best ${cdClock(best)})`}.`
        + (d.quizzes ? ` ${plural(d.quizzes, 'pop quiz', 'pop quizzes')} answered.` : ''),
      seed: { size: d.n, quiz: d.quiz }, // Play again: a new puzzle, same size and quiz setting
      actions: [{ label: 'Choose a size', run: () => cdContinue(d.n, d.quiz) }],
    });
  }, 1200);
}

// After a puzzle: pick a size and which cards, then play a new puzzle.
async function cdContinue(size, quizOn) {
  const cards = nextCardsPicker();
  let picked = size, quiz = quizOn;
  const choice = await openModal({
    title: 'New puzzle',
    className: 'play cd-continue',
    content: [h('div', { className: 'presets cd-sizes' }, cdSizeButtons(size, n => { picked = n; })), cdQuizSwitch(quiz, on => { quiz = on; }), cards.el],
    buttons: [
      { label: 'Cancel', value: null, secondary: true },
      { label: 'Play', primary: true, value: () => picked },
    ],
  });
  if (choice === null) return;
  const chosen = await cards.pick();
  if (chosen) restartGame(chosen, { size: choice, quiz });
}

GAMES.push({
  id: 'carddoku',
  label: 'Carddoku',
  note: 'A logic puzzle. Find the hidden cards: one per row, column and color.',
  minCards: 1,
  render: cdRender,
});
