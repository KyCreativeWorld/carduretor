// Card Defense: a real-time tower defense game. Enemies walk a winding track while you
// answer flashcards; each right answer earns coins to build and upgrade towers.
// The game logic (TD) comes first and touches no page; the screen follows.

const TD = (() => {
  const COLS = 9, ROWS = 13;

  // The track, as tile corners it turns at (column, row). It enters on the left of row 1
  // and leaves through the bottom.
  const WAYPOINTS = [[-1, 1], [7, 1], [7, 4], [1, 4], [1, 7], [7, 7], [7, 10], [1, 10], [1, 13]];
  const POINTS = WAYPOINTS.map(([c, r]) => [c + 0.5, r + 0.5]);
  const SEGS = [];
  let LENGTH = 0;
  for (let i = 0; i < POINTS.length - 1; i++) {
    const [x1, y1] = POINTS[i], [x2, y2] = POINTS[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    SEGS.push({ x1, y1, x2, y2, len, start: LENGTH });
    LENGTH += len;
  }
  const PATH = new Set();
  for (let i = 0; i < WAYPOINTS.length - 1; i++) {
    let [c, r] = WAYPOINTS[i];
    const [c2, r2] = WAYPOINTS[i + 1];
    const dc = Math.sign(c2 - c), dr = Math.sign(r2 - r);
    for (;;) {
      if (c >= 0 && c < COLS && r >= 0 && r < ROWS) PATH.add(`${c},${r}`);
      if (c === c2 && r === r2) break;
      c += dc; r += dr;
    }
  }
  const onPath = (c, r) => PATH.has(`${c},${r}`);

  // Where something `dist` tiles along the track is.
  function posAt(dist) {
    if (dist <= 0) return [SEGS[0].x1, SEGS[0].y1];
    for (const s of SEGS) {
      if (dist <= s.start + s.len) {
        const t = (dist - s.start) / s.len;
        return [s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t];
      }
    }
    const last = SEGS[SEGS.length - 1];
    return [last.x2, last.y2];
  }

  // range in tiles, rate in shots per second.
  const TOWERS = {
    basic: { name: 'Shooter', cost: 25, range: 2.2, rate: 1.4, dmg: 4, note: 'Cheap, steady shots at one enemy.' },
    frost: { name: 'Frost', cost: 35, range: 1.8, rate: 1, dmg: 1, slow: 0.45, slowTime: 1.6, note: 'Slows every enemy in range.' },
    cannon: { name: 'Cannon', cost: 50, range: 2.1, rate: 0.55, dmg: 7, splash: 1, note: 'Slow shots that hit a group.' },
    sniper: { name: 'Sniper', cost: 75, range: 4.5, rate: 0.4, dmg: 20, note: 'Huge range, big hits on the toughest enemy.' },
  };
  const TOWER_ORDER = ['basic', 'frost', 'cannon', 'sniper'];
  const MAX_LEVEL = 3;

  // speed in tiles per second; lives = how many lives it costs if it gets through.
  const ENEMIES = {
    basic: { hp: 12, speed: 0.8, lives: 1, size: 0.22 },
    fast: { hp: 7, speed: 1.5, lives: 1, size: 0.17 },
    tank: { hp: 40, speed: 0.5, lives: 2, size: 0.3 },
    boss: { hp: 260, speed: 0.4, lives: 5, size: 0.42 },
  };

  // Each wave: groups of [type, how many, seconds between them].
  const WAVES = [
    [['basic', 6, 1.4]],
    [['basic', 10, 1.1]],
    [['basic', 8, 1], ['fast', 5, 0.8]],
    [['tank', 3, 2.2], ['basic', 8, 0.9]],
    [['fast', 12, 0.6]],
    [['tank', 5, 1.8], ['basic', 10, 0.8]],
    [['basic', 12, 0.7], ['fast', 10, 0.6]],
    [['tank', 8, 1.4], ['fast', 8, 0.6]],
    [['basic', 15, 0.6], ['tank', 6, 1.3], ['fast', 10, 0.5]],
    [['boss', 1, 1], ['tank', 6, 1.4], ['fast', 12, 0.5]],
  ];
  const HP_GROWTH = 1.32; // enemies get this much tougher each wave

  const START_COINS = 30, CARD_COINS = 10, START_LIVES = 20, FIRST_WAIT = 30, BREAK = 12;

  function newGame() {
    return {
      coins: START_COINS, lives: START_LIVES, wave: 0, phase: 'ready', timer: FIRST_WAIT,
      queue: [], enemies: [], towers: [], fx: [], time: 0, nextId: 1, built: 0, kills: 0, leaked: 0,
    };
  }

  function stats(t) {
    const b = TOWERS[t.type], k = t.level - 1;
    return {
      range: b.range * (1 + 0.12 * k),
      rate: b.rate * (1 + 0.15 * k),
      dmg: b.dmg * (1 + 0.6 * k),
      splash: b.splash || 0,
      slow: b.slow ? Math.min(0.7, b.slow + 0.08 * k) : 0,
      slowTime: b.slowTime || 0,
    };
  }

  const inside = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
  const towerAt = (s, c, r) => s.towers.find(t => t.c === c && t.r === r) || null;
  const canBuild = (s, c, r) => inside(c, r) && !onPath(c, r) && !towerAt(s, c, r);

  function build(s, type, c, r) {
    const cost = TOWERS[type].cost;
    if (!canBuild(s, c, r) || s.coins < cost) return null;
    const t = { id: s.nextId++, type, c, r, level: 1, cd: 0, spent: cost, angle: -Math.PI / 2 };
    s.coins -= cost;
    s.towers.push(t);
    s.built++;
    return t;
  }
  const upgradeCost = t => (t.level >= MAX_LEVEL ? null : Math.round(TOWERS[t.type].cost * 0.8 * t.level));
  function upgrade(s, t) {
    const cost = upgradeCost(t);
    if (cost === null || s.coins < cost) return false;
    s.coins -= cost;
    t.spent += cost;
    t.level++;
    return true;
  }
  const sellValue = t => Math.floor(t.spent * 0.6);
  function sell(s, t) {
    s.coins += sellValue(t);
    s.towers = s.towers.filter(x => x !== t);
  }

  const hpFor = (type, wave) => Math.round(ENEMIES[type].hp * Math.pow(HP_GROWTH, wave - 1));

  function startWave(s) {
    if (s.phase !== 'ready' && s.phase !== 'break') return;
    s.wave++;
    s.phase = 'wave';
    let at = s.time + 0.5;
    for (const [type, count, gap] of WAVES[s.wave - 1]) {
      for (let i = 0; i < count; i++) { s.queue.push({ type, at }); at += gap; }
      at += 1.5;
    }
  }

  const enemyPos = e => posAt(e.dist);
  const left = s => s.queue.length + s.enemies.length; // enemies still to beat this wave

  function hit(e, dmg) { e.hp -= dmg; }

  // Move the game on by dt seconds.
  function step(s, dt) {
    if (s.phase === 'won' || s.phase === 'lost') return;
    s.time += dt;
    if (s.phase === 'ready' || s.phase === 'break') {
      s.timer -= dt;
      if (s.timer <= 0) startWave(s);
    }
    while (s.queue.length && s.queue[0].at <= s.time) {
      const { type } = s.queue.shift();
      const hp = hpFor(type, s.wave);
      s.enemies.push({ id: s.nextId++, type, hp, maxHp: hp, dist: 0, slowUntil: 0, slowAmt: 0 });
    }

    for (const e of s.enemies) {
      const slow = s.time < e.slowUntil ? e.slowAmt : 0;
      e.dist += ENEMIES[e.type].speed * (1 - slow) * dt;
      if (e.dist >= LENGTH) {
        e.gone = true;
        s.lives -= ENEMIES[e.type].lives;
        s.leaked++;
      }
    }
    s.enemies = s.enemies.filter(e => !e.gone);
    if (s.lives <= 0) { s.lives = 0; s.phase = 'lost'; return; }

    for (const t of s.towers) {
      t.cd -= dt;
      if (t.cd > 0) continue;
      const st = stats(t), tx = t.c + 0.5, ty = t.r + 0.5;
      const inRange = s.enemies.filter(e => {
        if (e.hp <= 0) return false;
        const [x, y] = enemyPos(e);
        return (x - tx) ** 2 + (y - ty) ** 2 <= st.range ** 2;
      });
      if (!inRange.length) { t.cd = 0; continue; }
      t.cd = 1 / st.rate;
      if (t.type === 'frost') {
        for (const e of inRange) {
          hit(e, st.dmg);
          const amt = e.type === 'boss' ? st.slow / 2 : st.slow;
          e.slowAmt = s.time < e.slowUntil ? Math.max(e.slowAmt, amt) : amt;
          e.slowUntil = s.time + st.slowTime;
        }
        s.fx.push({ kind: 'pulse', x: tx, y: ty, r: st.range, ttl: 0.35, max: 0.35 });
        continue;
      }
      const target = t.type === 'sniper'
        ? inRange.reduce((a, b) => (b.hp > a.hp ? b : a))
        : inRange.reduce((a, b) => (b.dist > a.dist ? b : a));
      const [x, y] = enemyPos(target);
      t.angle = Math.atan2(y - ty, x - tx);
      if (t.type === 'cannon') {
        for (const e of s.enemies) {
          const [ex, ey] = enemyPos(e);
          if ((ex - x) ** 2 + (ey - y) ** 2 <= st.splash ** 2) hit(e, st.dmg);
        }
        s.fx.push({ kind: 'boom', x, y, r: st.splash, ttl: 0.3, max: 0.3 });
        s.fx.push({ kind: 'shot', type: t.type, x1: tx, y1: ty, x2: x, y2: y, ttl: 0.12, max: 0.12 });
      } else {
        hit(target, st.dmg);
        s.fx.push({ kind: 'shot', type: t.type, x1: tx, y1: ty, x2: x, y2: y, ttl: t.type === 'sniper' ? 0.25 : 0.1, max: t.type === 'sniper' ? 0.25 : 0.1 });
      }
    }
    const before = s.enemies.length;
    s.enemies = s.enemies.filter(e => e.hp > 0);
    s.kills += before - s.enemies.length;

    for (const f of s.fx) f.ttl -= dt;
    s.fx = s.fx.filter(f => f.ttl > 0);

    if (s.phase === 'wave' && !s.queue.length && !s.enemies.length) {
      if (s.wave >= WAVES.length) s.phase = 'won';
      else { s.phase = 'break'; s.timer = BREAK; }
    }
  }

  return {
    COLS, ROWS, LENGTH, PATH, TOWERS, TOWER_ORDER, ENEMIES, WAVES, MAX_LEVEL, CARD_COINS, START_COINS, START_LIVES,
    onPath, posAt, newGame, stats, canBuild, towerAt, build, upgradeCost, upgrade, sellValue, sell, startWave, step, enemyPos, left, hpFor,
  };
})();

// =====================================================================
// The screen
// =====================================================================

const TD_SPEED = { x: 1 }; // game speed; the tests turn it up
const TD_COLORS = { frost: '#8fd3ff', cannon: '#ffb26b', sniper: '#c9a2ff' }; // the Shooter uses the class color
const TD_ENEMY_COLORS = { basic: '#ff6b6b', fast: '#ffd166', tank: '#e8875f', boss: '#ff4d8d' };

function tdAlive(d) {
  return game && game.data === d && state.view === 'game' && !game.results;
}

function tdAccent() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  return v || '#FFFAFA';
}
const tdTowerColor = (type, accent) => TD_COLORS[type] || accent;

function tdSetText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

// ---- drawing the map ----

// One tower in the tile at (c, r), in tile units. level 0 = no level pips.
function tdDrawTower(ctx, type, c, r, angle, level, accent) {
  const x = c + 0.5, y = r + 0.5, color = tdTowerColor(type, accent);
  ctx.fillStyle = '#2a2628';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(c + 0.1, r + 0.1, 0.8, 0.8, 0.18); else ctx.rect(c + 0.1, r + 0.1, 0.8, 0.8);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  if (type === 'frost') {
    ctx.lineWidth = 0.08;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(a) * 0.28, y - Math.sin(a) * 0.28);
      ctx.lineTo(x + Math.cos(a) * 0.28, y + Math.sin(a) * 0.28);
      ctx.stroke();
    }
  } else {
    const barrel = type === 'sniper' ? 0.42 : type === 'cannon' ? 0.3 : 0.34;
    ctx.lineWidth = type === 'cannon' ? 0.2 : type === 'sniper' ? 0.07 : 0.11;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * barrel, y + Math.sin(angle) * barrel);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, type === 'cannon' ? 0.24 : 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (level) {
    ctx.fillStyle = 'rgba(255,250,250,0.85)';
    for (let i = 0; i < level; i++) {
      ctx.beginPath(); ctx.arc(x + (i - (level - 1) / 2) * 0.16, r + 0.8, 0.05, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// A tower icon on its own small canvas (the tray and the dragged copy).
function tdTowerIcon(type, accent, px) {
  const cv = h('canvas', { className: 'td-icon', 'aria-hidden': 'true' });
  const dpr = window.devicePixelRatio || 1;
  cv.width = cv.height = Math.round(px * dpr);
  cv.style.width = cv.style.height = `${px}px`;
  const ctx = cv.getContext('2d');
  ctx.setTransform(cv.width, 0, 0, cv.height, 0, 0);
  tdDrawTower(ctx, type, 0, 0, -Math.PI / 4, 0, accent);
  return cv;
}

function tdDraw(canvas, d, mini) {
  const w = canvas.clientWidth, hgt = canvas.clientHeight;
  if (!w || !hgt) return;
  const dpr = window.devicePixelRatio || 1;
  const pw = Math.round(w * dpr), ph = Math.round(hgt * dpr);
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  const ctx = canvas.getContext('2d');
  const s = d.s, accent = d.accent;
  ctx.setTransform(pw / TD.COLS, 0, 0, ph / TD.ROWS, 0, 0); // 1 unit = 1 tile
  ctx.clearRect(0, 0, TD.COLS, TD.ROWS);

  // ground and track
  for (let r = 0; r < TD.ROWS; r++) {
    for (let c = 0; c < TD.COLS; c++) {
      ctx.fillStyle = TD.onPath(c, r) ? '#5c5459' : ((r + c) % 2 ? '#3b3639' : '#3f3a3d');
      ctx.fillRect(c, r, 1, 1);
    }
  }
  // entrance arrow and the exit
  ctx.fillStyle = 'rgba(255,250,250,0.35)';
  ctx.beginPath(); ctx.moveTo(0.15, 1.25); ctx.lineTo(0.55, 1.5); ctx.lineTo(0.15, 1.75); ctx.fill();
  ctx.fillStyle = 'rgba(255,107,107,0.45)';
  ctx.fillRect(1, TD.ROWS - 0.18, 1, 0.18);

  // selection
  if (!mini && d.sel) {
    const t = TD.towerAt(s, d.sel.c, d.sel.r);
    ctx.lineWidth = 0.06;
    ctx.strokeStyle = 'rgba(255,250,250,0.9)';
    ctx.strokeRect(d.sel.c + 0.04, d.sel.r + 0.04, 0.92, 0.92);
    if (t) {
      const st = TD.stats(t);
      ctx.beginPath();
      ctx.arc(t.c + 0.5, t.r + 0.5, st.range, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,250,250,0.07)';
      ctx.fill();
      ctx.lineWidth = 0.03;
      ctx.stroke();
    }
  }

  // towers
  for (const t of s.towers) tdDrawTower(ctx, t.type, t.c, t.r, t.angle, mini ? 0 : t.level, accent);

  // a tower being dragged from the tray: where it would go, and its reach
  if (!mini && d.drag && d.drag.c !== null) {
    const { type, c, r, ok } = d.drag;
    ctx.fillStyle = ok ? 'rgba(111,217,154,0.28)' : 'rgba(255,107,107,0.35)';
    ctx.fillRect(c, r, 1, 1);
    ctx.beginPath();
    ctx.arc(c + 0.5, r + 0.5, TD.TOWERS[type].range, 0, Math.PI * 2);
    ctx.fillStyle = ok ? 'rgba(255,250,250,0.08)' : 'rgba(255,107,107,0.08)';
    ctx.fill();
    ctx.lineWidth = 0.03;
    ctx.strokeStyle = ok ? 'rgba(255,250,250,0.8)' : 'rgba(255,107,107,0.8)';
    ctx.stroke();
    ctx.globalAlpha = 0.75;
    tdDrawTower(ctx, type, c, r, -Math.PI / 2, 0, accent);
    ctx.globalAlpha = 1;
  }

  // enemies
  for (const e of s.enemies) {
    const [x, y] = TD.enemyPos(e);
    const size = TD.ENEMIES[e.type].size;
    ctx.fillStyle = TD_ENEMY_COLORS[e.type];
    ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
    if (s.time < e.slowUntil) {
      ctx.lineWidth = 0.06; ctx.strokeStyle = TD_COLORS.frost;
      ctx.stroke();
    }
    if (!mini && e.hp < e.maxHp) {
      const bw = Math.max(0.5, size * 2.2), by = y - size - 0.14;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(x - bw / 2, by, bw, 0.08);
      ctx.fillStyle = '#6fd99a';
      ctx.fillRect(x - bw / 2, by, bw * Math.max(0, e.hp / e.maxHp), 0.08);
    }
  }

  // shots and blasts
  if (!mini) {
    for (const f of s.fx) {
      const a = Math.max(0, f.ttl / f.max);
      if (f.kind === 'shot') {
        ctx.strokeStyle = tdTowerColor(f.type, accent);
        ctx.globalAlpha = a;
        ctx.lineWidth = f.type === 'sniper' ? 0.06 : 0.04;
        ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2, f.y2); ctx.stroke();
      } else if (f.kind === 'boom') {
        ctx.fillStyle = TD_COLORS.cannon;
        ctx.globalAlpha = a * 0.45;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (1.2 - a * 0.5), 0, Math.PI * 2); ctx.fill();
      } else if (f.kind === 'pulse') {
        ctx.strokeStyle = TD_COLORS.frost;
        ctx.globalAlpha = a * 0.7;
        ctx.lineWidth = 0.05;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (1 - a * 0.6), 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }
}

// ---- the screen: HUD, map, build panel, and the card sheet ----

function tdRender(box, api) {
  const d = api.data;
  if (!d.s) {
    Object.assign(d, {
      s: TD.newGame(), cardsOpen: false, paused: false, sel: null, drag: null,
      deck: [], lastCard: null, card: null, flipped: false, answering: false,
      right: 0, wrong: 0, missed: [], running: false, ending: false,
    });
  }
  d.api = api; // the newest one, for the loop and timers
  d.accent = tdAccent();
  box.classList.add('defense');
  tdBuild(box, d);
  tdStartLoop(d);
}

function tdBuild(box, d) {
  const s = () => d.s;
  const ui = {};

  // HUD
  ui.coins = h('span', { className: 'td-stat td-coins' });
  ui.lives = h('span', { className: 'td-stat td-lives' });
  ui.waveBtn = h('button', { type: 'button', className: 'small td-wave', onclick: () => { TD.startWave(s()); tdPaint(d); } });
  ui.pauseBtn = h('button', { type: 'button', className: 'small td-pause', onclick: () => tdSetPaused(d, !d.paused) });
  const hud = h('div', { className: 'td-hud' },
    h('div', { className: 'td-hud-stats' }, ui.coins, ui.lives),
    h('div', { className: 'td-hud-buttons' }, ui.waveBtn, ui.pauseBtn));

  // map
  ui.map = h('canvas', { className: 'td-map', 'aria-label': 'Tower defense map. Tap a square to build or pick a tower.' });
  ui.map.addEventListener('click', e => {
    const rect = ui.map.getBoundingClientRect();
    const c = Math.floor(((e.clientX - rect.left) / rect.width) * TD.COLS);
    const r = Math.floor(((e.clientY - rect.top) / rect.height) * TD.ROWS);
    tdSelect(d, c, r);
  });
  ui.pausedCover = h('div', { className: 'td-paused' },
    h('p', {}, 'Paused'),
    h('button', { type: 'button', className: 'primary', onclick: () => tdSetPaused(d, false) }, 'Resume'));
  const mapWrap = h('div', { className: 'td-map-wrap' }, ui.map, ui.pausedCover);

  // what you tapped
  ui.panel = h('div', { className: 'td-panel' });

  // the tower tray: drag a tower onto the map (or tap one to build on the selected square)
  ui.tray = TD.TOWER_ORDER.map(type => {
    const def = TD.TOWERS[type];
    const item = h('button', { type: 'button', className: 'td-tray-item', 'aria-label': `${def.name}, ${def.cost} coins. Drag onto the map.` },
      tdTowerIcon(type, d.accent, 34),
      h('span', { className: 'td-tray-name' }, def.name),
      h('span', { className: 'td-tray-cost' }, def.cost));
    item.dataset.type = type;
    tdTrayDrag(d, item, type);
    return item;
  });
  ui.trayNote = h('p', { className: 'hint td-tray-note', role: 'status' });
  const tray = h('div', { className: 'td-tray' }, ui.tray);

  ui.cardsBtn = h('button', { type: 'button', className: 'primary td-cards-btn', onclick: () => tdSetCards(d, true) },
    `Answer cards (+${TD.CARD_COINS} coins each)`, h('kbd', {}, 'Space'));

  // the card sheet
  ui.mini = h('canvas', { className: 'td-mini', 'aria-hidden': 'true' });
  ui.sheetCoins = h('span', { className: 'td-stat td-coins' });
  ui.sheetLives = h('span', { className: 'td-stat td-lives' });
  ui.sheetWave = h('span', { className: 'td-sheet-wave' });
  ui.sheetWarn = h('span', { className: 'td-warn' });
  ui.side = h('span', { className: 'side' });
  ui.face = h('span', { className: 'face' });
  ui.hint = h('span', { className: 'hint' });
  ui.card = h('button', { type: 'button', className: 'flashcard', onclick: () => tdFlip(d), 'aria-label': 'Flip card' }, ui.side, ui.face, ui.hint);
  ui.flipRow = h('div', { className: 'answer one' }, h('button', { type: 'button', onclick: () => tdFlip(d) }, 'Flip', h('kbd', {}, 'Space')));
  ui.answerRow = h('div', { className: 'answer' },
    h('button', { type: 'button', className: 'wrong', onclick: () => tdAnswer(d, 0) }, icon('x'), 'Wrong', h('kbd', {}, 'A')),
    h('button', { type: 'button', className: 'right', onclick: () => tdAnswer(d, 1) }, icon('check'), 'Right', h('kbd', {}, 'D')));
  ui.slot = h('div', { className: 'td-slot' });
  ui.gains = h('div', { className: 'td-gains', 'aria-live': 'polite' });
  ui.sheet = h('div', { className: 'td-sheet', role: 'dialog', 'aria-label': 'Answer cards to earn coins' },
    h('div', { className: 'td-sheet-head' },
      ui.mini,
      h('div', { className: 'td-sheet-info' },
        h('div', { className: 'td-sheet-stats' }, ui.sheetCoins, ui.sheetLives),
        ui.sheetWave,
        ui.sheetWarn),
      h('button', { type: 'button', className: 'td-close', 'aria-label': 'Close cards and show the map', title: 'Show the map (Esc)', onclick: () => tdSetCards(d, false) }, icon('x')),
    ),
    h('div', { className: 'td-card-area' }, ui.gains, ui.card, ui.slot),
    h('p', { className: 'hint td-sheet-note' }, 'Right answers earn coins. Close this to build towers; the enemies keep coming either way.'),
  );

  d.ui = ui;
  d.uiKey = {}; // what the panel was last drawn for
  box.append(hud, mapWrap, ui.panel, h('div', { className: 'td-dock' }, ui.trayNote, tray, ui.cardsBtn), ui.sheet);
  if (!d.card) d.card = csDraw(d);
  tdPaintCard(d);
  tdPaint(d);
}

// Cheap per-frame update of everything that changes as the game runs.
function tdPaint(d) {
  const ui = d.ui, s = d.s;
  if (!ui) return;
  tdDraw(ui.map, d, false);
  ui.sheet.hidden = !d.cardsOpen || d.paused || d.ending;
  if (!ui.sheet.hidden) tdDraw(ui.mini, d, true);

  const coins = `${s.coins} coins`, lives = `♥ ${s.lives}`;
  tdSetText(ui.coins, coins); tdSetText(ui.sheetCoins, coins);
  tdSetText(ui.lives, lives); tdSetText(ui.sheetLives, lives);
  const total = TD.WAVES.length;
  let waveText, sheetWave;
  if (s.phase === 'ready' || s.phase === 'break') {
    const next = s.wave + 1, secs = Math.max(0, Math.ceil(s.timer));
    waveText = `Start wave ${next} · ${secs}s`;
    sheetWave = `Wave ${next} of ${total} in ${secs}s`;
  } else if (s.phase === 'wave') {
    waveText = `Wave ${s.wave}/${total} · ${TD.left(s)} left`;
    sheetWave = `Wave ${s.wave} of ${total}: ${TD.left(s)} enemies left`;
  } else {
    waveText = s.phase === 'won' ? 'All waves cleared!' : 'Overrun';
    sheetWave = waveText;
  }
  tdSetText(ui.waveBtn, waveText);
  ui.waveBtn.disabled = !(s.phase === 'ready' || s.phase === 'break') || d.paused;
  tdSetText(ui.sheetWave, sheetWave);
  const lead = s.enemies.reduce((m, e) => Math.max(m, e.dist), 0) / TD.LENGTH;
  const danger = lead > 0.75;
  tdSetText(ui.sheetWarn, danger ? 'Enemies are near the end!' : '');
  ui.sheet.classList.toggle('danger', danger);
  tdSetText(ui.pauseBtn, d.paused ? 'Resume' : 'Pause');
  ui.pausedCover.hidden = !d.paused;
  ui.cardsBtn.disabled = d.paused || d.ending;
  for (const item of ui.tray) item.classList.toggle('poor', s.coins < TD.TOWERS[item.dataset.type].cost);

  // the build panel only needs redrawing when something it shows changed
  const t = d.sel && TD.towerAt(s, d.sel.c, d.sel.r);
  const key = JSON.stringify([d.sel, s.coins, t && t.level, t && t.id, d.paused]);
  if (d.uiKey.panel !== key) { d.uiKey.panel = key; tdPaintPanel(d); }
}

function tdPaintPanel(d) {
  const { panel } = d.ui, s = d.s, sel = d.sel;
  if (!sel) {
    panel.replaceChildren(h('p', { className: 'hint' }, 'Tap an empty square beside the track to build a tower. Tap a tower to upgrade or sell it.'));
    return;
  }
  const where = `${'ABCDEFGHI'[sel.c]}${sel.r + 1}`;
  const tower = TD.towerAt(s, sel.c, sel.r);
  if (tower) {
    const def = TD.TOWERS[tower.type], st = TD.stats(tower), up = TD.upgradeCost(tower);
    panel.replaceChildren(
      h('div', { className: 'td-panel-head' },
        h('strong', {}, `${def.name} · level ${tower.level} of ${TD.MAX_LEVEL}`),
        h('button', { type: 'button', className: 'small secondary', onclick: () => tdSelect(d, null) }, 'Done')),
      h('p', { className: 'hint' }, `${def.note} Damage ${Math.round(st.dmg * 10) / 10}, range ${Math.round(st.range * 10) / 10}${st.slow ? `, slows ${Math.round(st.slow * 100)}%` : ''}.`),
      h('div', { className: 'toolbar' },
        up === null
          ? h('button', { type: 'button', className: 'small', disabled: true }, 'Max level')
          : h('button', { type: 'button', className: 'small', disabled: s.coins < up, onclick: () => { TD.upgrade(s, tower); tdPaint(d); } }, `Upgrade · ${up} coins`),
        h('button', { type: 'button', className: 'small danger', onclick: () => { TD.sell(s, tower); tdPaint(d); } }, `Sell · +${TD.sellValue(tower)}`)),
    );
    return;
  }
  panel.replaceChildren(
    h('div', { className: 'td-panel-head' },
      h('strong', {}, `Build at ${where}`),
      h('button', { type: 'button', className: 'small secondary', onclick: () => tdSelect(d, null) }, 'Cancel')),
    h('div', { className: 'td-shop' }, TD.TOWER_ORDER.map(type => {
      const def = TD.TOWERS[type];
      return h('button', {
        type: 'button', className: 'td-tower', disabled: s.coins < def.cost,
        onclick: () => { if (TD.build(s, type, sel.c, sel.r)) tdPaint(d); },
      },
      h('span', { className: 'td-swatch', style: `background:${tdTowerColor(type, d.accent)}` }),
      h('span', { className: 'td-tower-name' }, def.name),
      h('span', { className: 'td-tower-cost' }, `${def.cost} coins`),
      h('span', { className: 'td-tower-note' }, def.note));
    })),
    s.coins < TD.TOWERS.basic.cost ? h('p', { className: 'hint' }, 'Not enough coins yet. Answer cards to earn more.') : '',
  );
}

// Drag a tower from the tray onto the map. Touch drags show the tower above your finger.
function tdTrayDrag(d, item, type) {
  let drag = null;
  const note = text => { if (d.ui) d.ui.trayNote.textContent = text; };
  item.addEventListener('pointerdown', e => {
    if (d.paused || d.ending || e.button > 0) return;
    e.preventDefault();
    note('');
    item.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, lift: e.pointerType === 'touch' ? 56 : 0, ghost: null };
  });
  item.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      if (d.s.coins < TD.TOWERS[type].cost) note(`A ${TD.TOWERS[type].name} costs ${TD.TOWERS[type].cost} coins. Answer cards to earn more.`);
      drag.ghost = h('div', { className: 'td-ghost' }, tdTowerIcon(type, d.accent, 44));
      document.body.append(drag.ghost);
    }
    const x = e.clientX, y = e.clientY - drag.lift;
    drag.ghost.style.transform = `translate(${x - 22}px, ${y - 22}px)`;
    const map = d.ui.map.getBoundingClientRect();
    const inside = x >= map.left && x < map.right && y >= map.top && y < map.bottom;
    const c = inside ? Math.floor(((x - map.left) / map.width) * TD.COLS) : null;
    const r = inside ? Math.floor(((y - map.top) / map.height) * TD.ROWS) : null;
    d.drag = { type, c, r, ok: inside && TD.canBuild(d.s, c, r) && d.s.coins >= TD.TOWERS[type].cost };
  });
  const end = (e, cancelled) => {
    if (!drag || e.pointerId !== drag.id) return;
    const wasDrag = drag.moved;
    if (drag.ghost) drag.ghost.remove();
    drag = null;
    const target = d.drag;
    d.drag = null;
    if (cancelled) return;
    if (!wasDrag) { // a tap
      if (d.sel && TD.canBuild(d.s, d.sel.c, d.sel.r)) {
        if (TD.build(d.s, type, d.sel.c, d.sel.r)) note('');
        else note(`A ${TD.TOWERS[type].name} costs ${TD.TOWERS[type].cost} coins.`);
      } else note(`Drag the ${TD.TOWERS[type].name} onto a square beside the track.`);
      tdPaint(d);
      return;
    }
    if (target && target.c !== null) {
      if (target.ok && TD.build(d.s, type, target.c, target.r)) { d.sel = { c: target.c, r: target.r }; note(''); }
      else if (d.s.coins < TD.TOWERS[type].cost) note(`Not enough coins for a ${TD.TOWERS[type].name} (${TD.TOWERS[type].cost}).`);
      else note(TD.onPath(target.c, target.r) ? "Towers can't go on the track." : 'That square is taken.');
    }
    tdPaint(d);
  };
  item.addEventListener('pointerup', e => end(e, false));
  item.addEventListener('pointercancel', e => end(e, true));
}

function tdSelect(d, c, r) {
  if (c === null || c === undefined || !(c >= 0 && c < TD.COLS && r >= 0 && r < TD.ROWS)) d.sel = null;
  else if (TD.onPath(c, r)) d.sel = null;
  else if (d.sel && d.sel.c === c && d.sel.r === r) d.sel = null;
  else d.sel = { c, r };
  tdPaint(d);
}

function tdSetPaused(d, paused) {
  if (d.ending) return;
  d.paused = paused;
  tdPaint(d);
}

function tdSetCards(d, open) {
  if (open && (d.paused || d.ending)) return;
  d.cardsOpen = open;
  tdPaint(d);
  if (open) d.ui.card.focus();
}

// ---- the cards ----

function tdPaintCard(d) {
  const ui = d.ui, card = d.card;
  if (!ui || !card) return;
  ui.side.textContent = d.flipped ? 'Back' : 'Front';
  ui.face.textContent = d.flipped ? card.back : card.front;
  ui.hint.textContent = d.flipped ? '' : 'Tap to flip';
  ui.card.classList.remove('flash-right', 'flash-wrong');
  ui.answerRow.querySelectorAll('button').forEach(b => { b.disabled = false; });
  ui.slot.replaceChildren(d.flipped ? ui.answerRow : ui.flipRow);
}

function tdFlip(d) {
  if (!d.cardsOpen || d.answering || d.paused || d.ending) return;
  d.flipped = !d.flipped;
  tdPaintCard(d);
}

function tdAnswer(d, status) {
  if (!d.cardsOpen || !d.flipped || d.answering || d.paused || d.ending) return;
  d.answering = true;
  const card = d.card;
  d.api.mark(card.id, status);
  if (status === 1) {
    d.right++;
    d.s.coins += TD.CARD_COINS;
    const pop = h('span', { className: 'td-gain' }, `+${TD.CARD_COINS}`);
    d.ui.gains.append(pop);
    setTimeout(() => pop.remove(), 900);
  } else {
    d.wrong++;
    if (!d.missed.includes(card.id)) d.missed.push(card.id);
  }
  d.ui.card.classList.add(status === 1 ? 'flash-right' : 'flash-wrong');
  d.ui.answerRow.querySelectorAll('button').forEach(b => { b.disabled = true; });
  setTimeout(() => {
    d.answering = false;
    d.card = csDraw(d);
    d.flipped = false;
    tdPaintCard(d);
  }, FLASH_MS);
}

// ---- the game loop ----

function tdStartLoop(d) {
  if (d.running) return;
  d.running = true;
  let last = null;
  const frame = ts => {
    if (!tdAlive(d)) { d.running = false; return; } // left the screen: the game waits
    const dt = last === null ? 0 : Math.min(0.1, (ts - last) / 1000);
    last = ts;
    if (!d.paused && !d.ending) {
      let todo = dt * TD_SPEED.x;
      while (todo > 0) { const step = Math.min(0.05, todo); TD.step(d.s, step); todo -= step; }
    }
    tdPaint(d);
    if ((d.s.phase === 'won' || d.s.phase === 'lost') && !d.ending) tdEnd(d);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function tdEnd(d) {
  d.ending = true;
  d.cardsOpen = false;
  tdPaint(d);
  const s = d.s, won = s.phase === 'won';
  setTimeout(() => {
    if (!game || game.data !== d || game.results) return;
    d.api.finish({
      title: won ? 'You held the line!' : 'Overrun!',
      outcome: won ? 'win' : 'lose',
      right: d.right,
      wrong: d.wrong,
      missedIds: d.missed.slice(),
      note: (won
        ? `All ${TD.WAVES.length} waves defended with ${s.lives} ${s.lives === 1 ? 'life' : 'lives'} left.`
        : `The enemies broke through on wave ${s.wave} of ${TD.WAVES.length}.`)
        + ` ${s.built} ${s.built === 1 ? 'tower' : 'towers'} built.`,
    });
  }, 1500);
}

// Keys: with the cards open, Space flips, A = Wrong, D = Right, Esc shows the map.
// On the map, Space opens the cards and Esc clears the selection. P pauses.
document.addEventListener('keydown', e => {
  if (!game || game.def.id !== 'defense' || state.view !== 'game' || game.results) return;
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.overlay')) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  const d = game.data;
  if (!d.s || !d.ui) return;
  const key = e.key.toLowerCase();
  if (key === 'p') { e.preventDefault(); if (!e.repeat) tdSetPaused(d, !d.paused); return; }
  if (d.cardsOpen && !d.paused) {
    if (key === ' ') { e.preventDefault(); if (!e.repeat) tdFlip(d); }
    else if (key === 'a' || key === 'd') { e.preventDefault(); if (!e.repeat) tdAnswer(d, key === 'd' ? 1 : 0); }
    else if (key === 'escape') { e.preventDefault(); tdSetCards(d, false); }
  } else if (!d.paused) {
    if (key === ' ') { e.preventDefault(); if (!e.repeat) tdSetCards(d, true); }
    else if (key === 'escape') { e.preventDefault(); tdSelect(d, null); }
  }
});

GAMES.push({
  id: 'defense',
  label: 'Card Defense',
  note: 'Tower defense in real time. Right answers buy towers.',
  minCards: 1,
  render: tdRender,
});
