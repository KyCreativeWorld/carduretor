// Cardship: Battleship where every shot has to be earned by answering a card.
//
// Rules (set by the player):
//  - 10x10 grid. Fleet: one 4-long, two 3-long, three 2-long, four 1-long ships.
//    Ships may not touch each other, not even diagonally.
//  - Tap a square to attack it. You get a card first: answer it right and the shot is
//    fired; answer it wrong and your turn is skipped (the card stays until answered).
//  - Hitting a ship earns another shot, for you and for the bot. A miss (or a wrong
//    answer) passes the turn.
//  - Bots (all three finish off a ship once they hit it: they try the squares next to
//    the hit, then continue the line forward or back):
//      easy:   otherwise any square not yet shot at
//      medium: otherwise a random square within RANGE.medium squares of one of your ships
//      hard:   same with a tighter RANGE.hard, so it hits more often
//
// The first half of this file is the game's logic (no screen code); the second half is
// the screen, registered as a game in GAMES (see games.js).

const Cardship = (() => {
  const SIZE = 10;
  const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1]; // largest first
  // How far from one of your ships (in squares, diagonals count) a medium / hard bot looks.
  const RANGE = { easy: Infinity, medium: 2, hard: 1 };
  const LETTERS = 'ABCDEFGHIJ';

  const inBounds = (r, c) => r >= 0 && c >= 0 && r < SIZE && c < SIZE;
  const label = (r, c) => `${LETTERS[c]}${r + 1}`;
  const pick = (list, rng) => list[Math.floor(rng() * list.length)];

  // A board: where the ships are (grid holds the ship object or null) and what has been
  // shot at (shots: 0 = not shot, 1 = miss, 2 = hit).
  function newBoard() {
    const grid = [], shots = [];
    for (let r = 0; r < SIZE; r++) { grid.push(Array(SIZE).fill(null)); shots.push(Array(SIZE).fill(0)); }
    return { grid, shots, ships: [], cleared: [] };
  }

  // After a ship goes down, the squares around it (even diagonally) can't hold a ship.
  // They are only marked for the attacker; they don't count as shots.
  function clearAround(board, ship) {
    if (!board.cleared) board.cleared = [];
    for (const [r, c] of ship.cells) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (inBounds(rr, cc) && !board.shots[rr][cc] && !board.grid[rr][cc] && !board.cleared.some(([a, b]) => a === rr && b === cc)) board.cleared.push([rr, cc]);
        }
      }
    }
  }

  // The squares a ship of `len` would cover starting at (r, c) going right (horiz) or down,
  // or null if it would leave the grid, overlap a ship or touch one (even diagonally).
  function fits(board, len, r, c, horiz) {
    const cells = [];
    for (let i = 0; i < len; i++) cells.push(horiz ? [r, c + i] : [r + i, c]);
    for (const [cr, cc] of cells) {
      if (!inBounds(cr, cc)) return null;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (inBounds(cr + dr, cc + dc) && board.grid[cr + dr][cc + dc]) return null;
        }
      }
    }
    return cells;
  }

  function addShip(board, cells) {
    const ship = { len: cells.length, cells };
    board.ships.push(ship);
    for (const [r, c] of cells) board.grid[r][c] = ship;
    return ship;
  }

  function removeShip(board, ship) {
    board.ships = board.ships.filter(s => s !== ship);
    for (const [r, c] of ship.cells) board.grid[r][c] = null;
  }

  // A random legal fleet, every legal layout equally likely at each step.
  function randomFleet(rng = Math.random) {
    for (let attempt = 0; attempt < 500; attempt++) {
      const board = newBoard();
      let ok = true;
      for (const len of FLEET) {
        const spots = [];
        for (let r = 0; r < SIZE; r++) {
          for (let c = 0; c < SIZE; c++) {
            for (const horiz of len === 1 ? [true] : [true, false]) {
              const cells = fits(board, len, r, c, horiz);
              if (cells) spots.push(cells);
            }
          }
        }
        if (!spots.length) { ok = false; break; }
        addShip(board, pick(spots, rng));
      }
      if (ok) return board;
    }
    throw new Error('Could not place the fleet');
  }

  const isSunk = (board, ship) => ship.cells.every(([r, c]) => board.shots[r][c] === 2);
  const allSunk = board => board.ships.length > 0 && board.ships.every(s => isSunk(board, s));
  const shipsLeft = board => board.ships.filter(s => !isSunk(board, s)).length;

  // Shoot at (r, c). Returns {kind: 'miss' | 'hit' | 'sunk', ship}, or null if that square
  // was already shot at.
  function fire(board, r, c) {
    if (board.shots[r][c] !== 0) return null;
    const ship = board.grid[r][c];
    if (!ship) { board.shots[r][c] = 1; return { kind: 'miss', ship: null }; }
    board.shots[r][c] = 2;
    return { kind: isSunk(board, ship) ? 'sunk' : 'hit', ship };
  }

  // ---- the bot ----

  const unknown = (board, r, c) => inBounds(r, c) && board.shots[r][c] === 0;

  // After a hit: try next to it; with two or more hits in a line, extend the line at one
  // of its two ends. Null when there is no unfinished ship, or nowhere left to try.
  function followUp(board, rng) {
    const active = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (board.shots[r][c] === 2 && !isSunk(board, board.grid[r][c])) active.push([r, c]);
      }
    }
    if (!active.length) return null;
    const left = new Set(active.map(([r, c]) => r * SIZE + c));
    const groups = [];
    for (const [r, c] of active) {
      if (!left.has(r * SIZE + c)) continue;
      const group = [], stack = [[r, c]];
      left.delete(r * SIZE + c);
      while (stack.length) {
        const [cr, cc] = stack.pop();
        group.push([cr, cc]);
        for (const [nr, nc] of [[cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]]) {
          if (left.delete(nr * SIZE + nc)) stack.push([nr, nc]);
        }
      }
      groups.push(group);
    }
    const group = pick(groups, rng);
    let options;
    if (group.length === 1) {
      const [r, c] = group[0];
      options = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
    } else if (group[0][0] === group[1][0]) { // a row
      const cs = group.map(g => g[1]), r = group[0][0];
      options = [[r, Math.min(...cs) - 1], [r, Math.max(...cs) + 1]];
    } else { // a column
      const rs = group.map(g => g[0]), c = group[0][1];
      options = [[Math.min(...rs) - 1, c], [Math.max(...rs) + 1, c]];
    }
    options = options.filter(([r, c]) => unknown(board, r, c));
    return options.length ? pick(options, rng) : null;
  }

  // Where the bot shoots next on `board` (the player's board).
  function botPick(board, level, rng = Math.random) {
    const follow = followUp(board, rng);
    if (follow) return follow;
    let candidates = [];
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (board.shots[r][c] === 0) candidates.push([r, c]);
    const range = RANGE[level];
    if (range !== Infinity) {
      const near = candidates.filter(([r, c]) => board.ships.some(s => !isSunk(board, s)
        && s.cells.some(([sr, sc]) => Math.max(Math.abs(sr - r), Math.abs(sc - c)) <= range)));
      if (near.length) candidates = near;
    }
    return pick(candidates, rng);
  }

  return { SIZE, FLEET, RANGE, LETTERS, label, inBounds, newBoard, clearAround, fits, addShip, removeShip, randomFleet, fire, isSunk, allSunk, shipsLeft, botPick };
})();

// =====================================================================
// The screen
// =====================================================================

const CS_BOT_DELAY = { ms: 1300 }; // pause before each bot shot, so you can follow it
const CS_LEVELS = [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];
const CS_MODES = [['bot', 'Bot'], ['friend', 'Friend (pass and play)']];

// Draw a card. The deck is reshuffled when it runs out, so a small set can be reused.
function csDraw(d) {
  if (!d.deck.length) {
    d.deck = shuffle(d.api.cards);
    if (d.deck.length > 1 && d.lastCard && d.deck[d.deck.length - 1].id === d.lastCard) d.deck.unshift(d.deck.pop());
  }
  const card = d.deck.pop();
  d.lastCard = card.id;
  return card;
}

// The card pop-up. Resolves 1 (Right), 0 (Wrong) or null (closed; the card is kept for
// the next square). Space flips, A = Wrong, D = Right, Escape closes.
function csAskCard(card, title) {
  return new Promise(resolve => {
    let flipped = false, done = false;
    const side = h('span', { className: 'side' }, 'Front');
    const face = h('span', { className: 'face' }, card.front);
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
      face.textContent = flipped ? card.back : card.front;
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
      if (key === 'escape') { e.preventDefault(); e.stopPropagation(); if (!done) close(null); }
      else if (key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) flip(); }
      else if ((key === 'a' || key === 'd') && !e.repeat) { e.preventDefault(); e.stopPropagation(); answer(key === 'd' ? 1 : 0); }
    }

    const overlay = h('div', { className: 'overlay' },
      h('div', { className: 'dialog card-ask', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h3', { className: 'dialog-title' }, title),
        h('p', { className: 'dialog-message' }, 'Answer right to fire. Answer wrong and your turn is skipped.'),
        cardEl,
        slot,
        h('div', { className: 'dialog-buttons' },
          h('button', { className: 'small secondary', onclick: () => { if (!done) close(null); } }, 'Pick another square'),
        ),
      ));
    overlay.addEventListener('mousedown', e => { if (e.target === overlay && !done) close(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    cardEl.focus();
  });
}

// ---- boards on screen ----

// A 10x10 grid of squares. labeled: row numbers and column letters around it.
function csGrid({ labeled, small, onCell, onEnter, onLeave }) {
  const el = h('div', { className: `cs-board${labeled ? ' labeled' : ''}${small ? ' small' : ''}`, onmouseleave: onLeave || (() => {}) });
  const cells = [];
  if (labeled) {
    el.append(h('span', { className: 'lbl' }));
    for (let c = 0; c < Cardship.SIZE; c++) el.append(h('span', { className: 'lbl' }, Cardship.LETTERS[c]));
  }
  for (let r = 0; r < Cardship.SIZE; r++) {
    if (labeled) el.append(h('span', { className: 'lbl' }, r + 1));
    cells.push([]);
    for (let c = 0; c < Cardship.SIZE; c++) {
      const cell = h('button', {
        type: 'button', className: 'cell', 'aria-label': Cardship.label(r, c),
        onclick: onCell ? () => onCell(r, c) : null,
        onmouseenter: onEnter ? () => onEnter(r, c) : null,
      });
      if (!onCell) cell.tabIndex = -1;
      cells[r].push(cell);
      el.append(cell);
    }
  }
  return { el, cells };
}

const csRemaining = board => {
  const left = new Map();
  for (const len of Cardship.FLEET) left.set(len, (left.get(len) || 0) + 1);
  for (const s of board.ships) left.set(s.len, left.get(s.len) - 1);
  return left;
};

// Who is who. Against the bot, player 0 is you and player 1 is the bot.
const csName = (d, i) => (d.mode === 'bot' ? (i === 0 ? 'You' : 'Bot') : `Player ${i + 1}`);
const csWaters = (d, i) => (d.mode === 'bot' ? 'the enemy waters' : `${csName(d, i)}’s waters`);
const csPlayer = () => ({ right: 0, wrong: 0, missed: [], pending: null });

// "hit B3, sank a 2-ship at B4 and missed C5"
function csJoin(list) {
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

// ---- pass-and-play: hide the screen while the device changes hands ----

function csBuildCover(box, d) {
  const who = d.phase === 'place' ? d.placing : d.turn;
  const name = csName(d, who), other = csName(d, 1 - who);
  d.ui = null;
  box.append(h('div', { className: 'cs-cover' },
    h('p', { className: 'cs-cover-kicker' }, 'Pass the device'),
    h('h3', {}, `Hand it to ${name}`),
    h('p', { className: 'hint' }, d.phase === 'place'
      ? `${other}, no peeking. ${name} places their fleet next.`
      : `${other}, no peeking. It’s ${name}’s turn.`),
    h('button', { type: 'button', className: 'primary', onclick: () => { d.cover = false; d.api.rerender(); } }, `I’m ${name}, show my board`),
  ));
}

// ---- placing ships ----

function csBuildPlacement(box, d) {
  const p = d.placing;
  const board = () => d.boards[p];
  const note = h('p', { className: 'hint cs-note', role: 'status' });
  let hover = null;

  const modeButtons = CS_MODES.map(([value, text]) => h('button', {
    type: 'button', className: 'seg', onclick: () => { d.mode = value; paint(); },
  }, text));
  const levelButtons = CS_LEVELS.map(([value, text]) => h('button', {
    type: 'button', className: 'seg', onclick: () => { d.level = value; paint(); },
  }, text));
  const levelBox = h('div', {},
    h('label', { className: 'field-label' }, 'Bot difficulty'),
    h('div', { className: 'segmented three', role: 'group', 'aria-label': 'Bot difficulty' }, levelButtons));
  const intro = h('p', { className: 'hint' });
  const pickers = [4, 3, 2, 1].map(len => h('button', {
    type: 'button', className: 'ship-pick', onclick: () => { d.selLen = len; note.textContent = ''; paint(); },
  }));
  const rotate = h('button', { type: 'button', className: 'small', onclick: () => { d.horiz = !d.horiz; paint(); } });
  const start = h('button', { type: 'button', className: 'primary', onclick: () => csPlaced(d) });

  const grid = csGrid({
    labeled: true,
    onCell: (r, c) => {
      const there = board().grid[r][c];
      if (there) { // pick the ship back up
        Cardship.removeShip(board(), there);
        d.selLen = there.len;
        note.textContent = '';
      } else {
        if (!csRemaining(board()).get(d.selLen)) return;
        const cells = Cardship.fits(board(), d.selLen, r, c, d.horiz);
        if (!cells) { note.textContent = "It doesn't fit there. Ships can't overlap or touch, not even diagonally."; paint(); return; }
        Cardship.addShip(board(), cells);
        note.textContent = '';
        const left = csRemaining(board());
        if (!left.get(d.selLen)) d.selLen = [4, 3, 2, 1].find(l => left.get(l)) || d.selLen;
      }
      hover = null;
      paint();
    },
    onEnter: (r, c) => { hover = [r, c]; paintBoard(); },
    onLeave: () => { hover = null; paintBoard(); },
  });

  function paintBoard() {
    const b = board();
    const preview = hover && !b.grid[hover[0]][hover[1]] && csRemaining(b).get(d.selLen)
      ? { cells: Cardship.fits(b, d.selLen, hover[0], hover[1], d.horiz) } : null;
    const previewKeys = new Set();
    if (preview) {
      for (let i = 0; i < d.selLen; i++) previewKeys.add(d.horiz ? `${hover[0]},${hover[1] + i}` : `${hover[0] + i},${hover[1]}`);
    }
    for (let r = 0; r < Cardship.SIZE; r++) {
      for (let c = 0; c < Cardship.SIZE; c++) {
        let cls = 'cell';
        if (b.grid[r][c]) cls += ' ship';
        else if (previewKeys.has(`${r},${c}`)) cls += preview.cells ? ' preview-ok' : ' preview-bad';
        grid.cells[r][c].className = cls;
      }
    }
  }

  function paint() {
    paintBoard();
    const left = csRemaining(board());
    modeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(CS_MODES[i][0] === d.mode)));
    levelButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(CS_LEVELS[i][0] === d.level)));
    levelBox.hidden = d.mode !== 'bot';
    intro.textContent = d.mode === 'bot'
      ? 'Place your fleet. Tap a square to put the selected ship there, tap a placed ship to pick it up. Ships can’t touch.'
      : `${csName(d, p)}, place your fleet${p === 0 ? '' : ' (Player 1 can’t see this)'}. Tap a square to put the selected ship there, tap a placed ship to pick it up. Ships can’t touch.${p === 0 ? ' Only Player 1’s answers update your cards.' : ''}`;
    pickers.forEach((b, i) => {
      const len = [4, 3, 2, 1][i], n = left.get(len);
      b.replaceChildren(
        h('span', { className: 'ship-blocks', 'aria-hidden': 'true' }, Array.from({ length: len }, () => h('i'))),
        h('span', { className: 'ship-count' }, `×${n}`),
      );
      b.setAttribute('aria-label', `${len}-long ship, ${n} left to place`);
      b.setAttribute('aria-pressed', String(d.selLen === len && n > 0));
      b.classList.toggle('used', n === 0);
    });
    rotate.replaceChildren(icon('repeat'), d.horiz ? 'Horizontal' : 'Vertical', h('kbd', {}, 'R'));
    const placed = board().ships.length, total = Cardship.FLEET.length;
    start.textContent = placed !== total ? `Place all ships (${total - placed} left)`
      : d.mode === 'friend' && p === 0 ? 'Done, pass to Player 2' : 'Start battle';
    start.disabled = placed !== total;
  }

  d.ui = { rotate: () => { d.horiz = !d.horiz; paint(); } };
  box.append(
    p === 0 ? h('label', { className: 'field-label' }, 'Play against') : '',
    p === 0 ? h('div', { className: 'segmented', role: 'group', 'aria-label': 'Play against' }, modeButtons) : '',
    levelBox,
    intro,
    h('label', { className: 'field-label' }, 'Ships'),
    h('div', { className: 'ship-picks' }, pickers),
    h('div', { className: 'toolbar' },
      rotate,
      h('button', { type: 'button', className: 'small', onclick: () => { d.boards[p] = Cardship.randomFleet(); d.selLen = 4; note.textContent = ''; paint(); } }, 'Randomize'),
      h('button', { type: 'button', className: 'small', onclick: () => { d.boards[p] = Cardship.newBoard(); d.selLen = 4; note.textContent = ''; paint(); } }, 'Clear'),
    ),
    h('div', { className: 'cs' }, grid.el),
    note,
    start,
  );
  paint();
}

// A fleet is placed: on to the second player, or to the battle.
function csPlaced(d) {
  if (d.boards[d.placing].ships.length !== Cardship.FLEET.length) return;
  if (d.mode === 'friend' && d.placing === 0) {
    d.placing = 1;
    d.boards[1] = Cardship.newBoard();
    d.selLen = 4;
    d.cover = true;
  } else {
    if (d.mode === 'bot') d.boards[1] = Cardship.randomFleet();
    d.phase = 'battle';
    d.turn = 0;
    d.stage = 'aim';
    d.cover = d.mode === 'friend';
    d.msg = d.mode === 'bot'
      ? 'Your turn. Tap a square on the enemy waters to attack.'
      : 'Player 1 goes first. Tap a square on Player 2’s waters to attack.';
  }
  d.ui = null;
  d.api.rerender();
}

// ---- the battle ----

function csBuildBattle(box, d) {
  const me = d.mode === 'bot' ? 0 : d.turn; // whose screen this is
  const foe = 1 - me;
  const status = h('p', { className: 'cs-status', role: 'status' });
  const counts = h('p', { className: 'cs-counts' });
  const attack = csGrid({ labeled: true, onCell: (r, c) => csAttack(d, r, c) });
  const own = csGrid({ small: true });
  const defend = csGrid({ labeled: true }); // your own waters, shown large while the bot shoots
  const fleetLabel = h('span', { className: 'cs-fleet-title' });
  const fleetRow = h('div', { className: 'cs-fleet' });
  const fleetBar = h('div', { className: 'cs-fleet-bar' }, fleetLabel, fleetRow);
  const attackLayer = h('div', { className: 'cs-layer' }, attack.el);
  const defendLayer = h('div', { className: 'cs-layer' }, defend.el);
  const stack = h('div', { className: 'cs cs-stack' }, attackLayer, defendLayer);
  const pass = h('button', { type: 'button', className: 'primary cs-pass', onclick: () => csPass(d) });

  function paintCells(board, grid, isOwn) {
    const recent = new Set(d.lastShots[isOwn ? me : foe].map(([r, c]) => `${r},${c}`));
    const lastShots = d.lastShots[isOwn ? me : foe];
    const lastBot = isOwn ? lastShots[lastShots.length - 1] : null;
    const cleared = new Set(isOwn ? [] : (board.cleared || []).map(([r, c]) => `${r},${c}`));
    const fresh = new Set(!isOwn && d.justSunk ? d.justSunk.map(([r, c]) => `${r},${c}`) : []);
    for (let r = 0; r < Cardship.SIZE; r++) {
      for (let c = 0; c < Cardship.SIZE; c++) {
        const shot = board.shots[r][c], ship = board.grid[r][c];
        let cls = 'cell';
        if (isOwn && ship) cls += ' ship';
        if (shot === 1) cls += ' miss';
        if (shot === 2) cls += Cardship.isSunk(board, ship) ? ' hit sunk' : ' hit';
        if (!shot && cleared.has(`${r},${c}`)) cls += ' cleared';
        if (fresh.has(`${r},${c}`)) cls += ' just-sunk';
        if (!isOwn && d.target && d.target[0] === r && d.target[1] === c) cls += ' target';
        if (!isOwn && d.playerShot && d.playerShot[0] === r && d.playerShot[1] === c) cls += ' incoming';
        if (isOwn && recent.has(`${r},${c}`)) cls += d.stage === 'bot' && lastBot && lastBot[0] === r && lastBot[1] === c ? ' last incoming' : ' last';
        if (!isOwn && (d.stage !== 'aim' || d.turn !== me || shot || cleared.has(`${r},${c}`))) cls += ' locked';
        grid.cells[r][c].className = cls;
      }
    }
  }
  function paint() {
    paintCells(d.boards[foe], attack, false);
    paintCells(d.boards[me], own, true);
    paintCells(d.boards[me], defend, true);
    const incoming = d.stage === 'bot';
    attackLayer.classList.toggle('away', incoming);
    defendLayer.classList.toggle('away', !incoming);
    const shown = d.boards[incoming ? me : foe];
    fleetLabel.textContent = incoming ? (d.mode === 'bot' ? 'Your fleet' : `${csName(d, me)}’s fleet`) : (d.mode === 'bot' ? 'Enemy fleet' : `${csName(d, foe)}’s fleet`);
    fleetRow.replaceChildren(...[...shown.ships].sort((a, b) => b.len - a.len).map(ship => {
      const down = Cardship.isSunk(shown, ship);
      return h('span', { className: `fleet-ship${down ? ' down' : ''}`, 'aria-label': `${ship.len}-long ship${down ? ', sunk' : ''}` },
        Array.from({ length: ship.len }, () => h('i')));
    }));
    status.textContent = d.msg;
    status.classList.toggle('bot-turn', d.stage === 'bot');
    counts.textContent = d.mode === 'bot'
      ? `Enemy ships left: ${Cardship.shipsLeft(d.boards[foe])} · Yours: ${Cardship.shipsLeft(d.boards[me])}`
      : `${csName(d, foe)}’s ships left: ${Cardship.shipsLeft(d.boards[foe])} · Yours: ${Cardship.shipsLeft(d.boards[me])}`;
    pass.hidden = d.stage !== 'pass';
    pass.textContent = `Pass to ${csName(d, foe)}`;
  }

  d.ui = { paint };
  box.append(
    d.mode === 'friend' ? h('p', { className: 'cs-whose' }, `${csName(d, me)}’s turn`) : '',
    fleetBar,
    status,
    pass,
    stack,
    counts,
    h('label', { className: 'field-label cs-fleet-label' }, d.mode === 'bot' ? 'Your fleet' : `${csName(d, me)}’s fleet`),
    own.el,
  );
  paint();
  csResumeBot(d); // e.g. after leaving the screen and coming back mid-turn
}

// A square on the opponent's board was tapped.
async function csAttack(d, r, c) {
  const t = d.turn, foeBoard = d.boards[1 - t], pl = d.players[t];
  if (d.over || d.cover || d.stage !== 'aim' || d.busy || foeBoard.shots[r][c]) return;
  if ((foeBoard.cleared || []).some(([a, b]) => a === r && b === c)) return; // can't hold a ship
  if (d.mode === 'bot' && t !== 0) return;
  const where = Cardship.label(r, c);
  d.busy = true;
  d.target = [r, c];
  d.ui.paint();
  if (!pl.pending) pl.pending = csDraw(d);
  const answer = await csAskCard(pl.pending, d.mode === 'bot' ? `Attack ${where}` : `${csName(d, t)}: attack ${where}`);
  d.busy = false;
  d.target = null;
  if (answer === null) { d.ui.paint(); return; } // closed: the same card comes up for the next square
  const card = pl.pending;
  pl.pending = null;
  if (d.mode === 'bot' || t === 0) d.api.mark(card.id, answer); // a friend's answers don't change your cards

  if (answer === 0) {
    pl.wrong++;
    if (!pl.missed.includes(card.id)) pl.missed.push(card.id);
    d.log.push('answered wrong, so no shot');
    csTurnOver(d, d.mode === 'bot' ? 'Wrong answer, so your shot is skipped. Bot’s turn.' : 'Wrong answer, so your shot is skipped.');
    return;
  }
  pl.right++;
  d.justSunk = null;
  const shot = Cardship.fire(foeBoard, r, c);
  d.lastShots[1 - t].push([r, c]);
  d.playerShot = [r, c]; // plays the strike animation on that square
  if (shot.kind === 'sunk') { Cardship.clearAround(foeBoard, shot.ship); d.justSunk = shot.ship.cells; }
  const subject = d.mode === 'bot' ? 'You' : csName(d, t);
  if (shot.kind === 'miss') {
    d.log.push(`missed ${where}`);
    csTurnOver(d, d.mode === 'bot' ? `Miss at ${where}. Bot’s turn.` : `Miss at ${where}.`);
  } else if (Cardship.allSunk(foeBoard)) {
    d.msg = `${subject} sank the last ship at ${where}!`;
    csEnd(d, t);
  } else {
    d.log.push(shot.kind === 'sunk' ? `sank a ${shot.ship.len}-ship at ${where}` : `hit ${where}`);
    d.msg = `${shot.kind === 'sunk' ? `Ship sunk! You took out a ${shot.ship.len}-ship` : 'Hit'} at ${where}. ${shot.kind === 'sunk' ? 'The squares around it are marked clear. ' : ''}Shoot again.`;
    d.ui.paint();
  }
}

// The attacker's turn is over: the bot plays, or the device is handed over.
function csTurnOver(d, msg) {
  d.msg = msg;
  if (d.mode === 'bot') { csBotTurn(d); return; }
  d.stage = 'pass';
  d.ui.paint();
}

function csPass(d) {
  if (d.stage !== 'pass' || d.over) return;
  const from = d.turn, to = 1 - from;
  const report = d.log.length ? `${csName(d, from)} ${csJoin(d.log)}. ` : '';
  d.justSunk = null;
  d.playerShot = null;
  d.turn = to;
  d.stage = 'aim';
  d.cover = true;
  d.log = [];
  d.lastShots[from] = []; // the new attacker's old shots stop being outlined
  d.msg = `${report}Your turn: tap a square on ${csWaters(d, from)}.`;
  d.ui = null;
  d.api.rerender();
}

// ---- the bot's turn: it keeps shooting while it hits ----

function csAlive(d) {
  return game && game.data === d && state.view === 'game' && !game.results && !d.over;
}

function csBotTurn(d) {
  d.playerShot = null;
  d.turn = 1;
  d.stage = 'bot';
  d.lastShots[0] = [];
  d.log = [];
  d.ui.paint();
  csResumeBot(d);
}

function csResumeBot(d) {
  if (d.phase !== 'battle' || d.mode !== 'bot' || d.stage !== 'bot' || d.over || d.botRunning) return;
  d.botRunning = true;
  setTimeout(() => csBotStep(d), CS_BOT_DELAY.ms);
}

function csBotStep(d) {
  if (!csAlive(d)) { d.botRunning = false; return; } // left the screen: resumes when you come back
  const board = d.boards[0];
  const [r, c] = Cardship.botPick(board, d.level);
  const shot = Cardship.fire(board, r, c);
  const where = Cardship.label(r, c);
  d.lastShots[0].push([r, c]);
  if (shot.kind === 'miss') {
    d.justSunk = null;
    d.msg = `Bot fired at ${where}: miss. Your turn!`;
    setTimeout(() => { // linger on your waters for a moment, then hand the turn back
      d.turn = 0;
      d.stage = 'aim';
      d.lastShots[1] = [];
      d.botRunning = false;
      if (d.ui && d.ui.paint && !d.over) d.ui.paint();
    }, CS_BOT_DELAY.ms);
  } else if (Cardship.allSunk(board)) {
    d.botRunning = false;
    d.msg = `Bot sank your last ship at ${where}.`;
    csEnd(d, 1);
    return;
  } else {
    d.msg = `Bot ${shot.kind === 'sunk' ? `sank your ${shot.ship.len}-ship` : 'hit you'} at ${where} and shoots again…`;
    setTimeout(() => csBotStep(d), CS_BOT_DELAY.ms);
  }
  d.ui.paint();
}

function csEnd(d, winner) {
  d.over = true;
  d.stage = 'over';
  d.ui.paint();
  setTimeout(() => {
    if (!game || game.data !== d || game.results) return;
    const [a, b] = d.players;
    if (d.mode === 'bot') {
      d.api.finish({
        title: winner === 0 ? 'You win!' : 'You lost',
        outcome: winner === 0 ? 'win' : 'lose',
        right: a.right,
        wrong: a.wrong,
        missedIds: a.missed.slice(),
        note: winner === 0 ? `You sank the whole enemy fleet on ${d.level}.` : `The ${d.level} bot sank your fleet.`,
      });
    } else {
      d.api.finish({
        title: `${csName(d, winner)} wins!`,
        outcome: 'win', // someone at the device won
        right: a.right + b.right,
        wrong: a.wrong + b.wrong,
        missedIds: [...new Set([...a.missed, ...b.missed])],
        note: `${csName(d, winner)} sank the whole fleet. Player 1: ${a.right} right, ${a.wrong} missed · Player 2: ${b.right} right, ${b.wrong} missed.`,
      });
    }
  }, 1400);
}

// ---- registered as a game ----

function csRender(box, api) {
  const d = api.data;
  if (!d.phase) {
    Object.assign(d, {
      phase: 'place', mode: 'bot', level: 'medium', selLen: 4, horiz: true,
      boards: [Cardship.newBoard(), null], placing: 0, turn: 0, stage: 'aim', cover: false,
      msg: '', log: [], lastShots: [[], []], deck: [], lastCard: null, target: null,
      busy: false, botRunning: false, over: false, players: [csPlayer(), csPlayer()],
    });
  }
  d.api = api; // the newest one, for timers that outlive a redraw
  box.classList.add('cardship');
  if (d.cover) csBuildCover(box, d);
  else if (d.phase === 'place') csBuildPlacement(box, d);
  else csBuildBattle(box, d);
}

// R rotates the ship while placing.
document.addEventListener('keydown', e => {
  if (!game || game.def.id !== 'cardship' || state.view !== 'game' || game.results) return;
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.overlay')) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  const d = game.data;
  if (e.key.toLowerCase() === 'r' && d.phase === 'place' && d.ui && d.ui.rotate && !e.repeat) { e.preventDefault(); d.ui.rotate(); }
});

GAMES.push({
  id: 'cardship',
  label: 'Cardship',
  note: 'Battleship against a bot or a friend. Answer a card to fire.',
  minCards: 1,
  render: csRender,
});
