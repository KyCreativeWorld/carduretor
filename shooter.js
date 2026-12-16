// Card Shooter: a first person 3D arena where you throw playing cards. A pixel art deck sits in
// the bottom right of the view. Each class throws like a kind of gun (SMG, sniper, AR): how
// often, how hard, how accurately. A practice dummy stands in the arena:
// it has CS_DUMMY_HP health, falls over at 0 and gets back up. Damage numbers fade in and out
// where a card hits. A settings menu sets look sensitivity and the crosshair.
//   Computer: click the view to take the mouse, then click to throw (hold to keep throwing with
//             the SMG and AR); right click or V (hold) zooms the sniper. WASD or the arrow keys move,
//             the mouse looks, Space jumps, C slides (when moving) or crouches, Shift or Q
//             uses the movement ability (Dash or Magic Jump; Double Jump is Space in the air),
//             M opens the class menu, Esc opens the main menu (and lets go of the mouse).
//   Phone:    drag on the left side to move (a stick appears under your thumb), drag on the
//             right side to look, tap the deck to throw, Jump jumps, Slide slides, Scope
//             zooms the sniper.
// Modes: Test (a dummy), and under Play: Duel (one enemy; 'fight' in the code) and Card Stealer (a big map: steal four card stacks
// by answering flash cards at them, past five roaming enemies; E at a stack shows a card,
// 1-4 answers it, F flips it).
// A thrown card flies so you can see it, but the hit counts the moment it leaves your hand.
// Drawn with plain WebGL (no libraries) so it works offline. Registered in GAMES (see games.js).

// =====================================================================
// Classes
// =====================================================================

// Each class throws like a kind of gun. speed is out of 5 (shown as dots); interval is the
// seconds between throws. Aim: a card leaves within `spread` radians of the crosshair; each
// throw adds `bloom` (up to maxSpread), which settles back when you stop. auto: hold to keep
// throwing. scope: hold to zoom in (sniper).
const CS_CLASSES = [
  {
    id: 'speed', name: 'Speed Dealer', kind: 'SMG', speed: 5, damage: 15,
    interval: 0.09, auto: true, spread: 0.01, bloom: 0.003, maxSpread: 0.035,
    note: 'Sprays cards like an SMG. Hold to throw; the spray widens a little the longer you hold.',
  },
  {
    id: 'heavy', name: 'Heavy Handed Player', kind: 'Sniper', speed: 1, damage: 150,
    interval: 1.4, auto: false, spread: 0, bloom: 0, maxSpread: 0, scope: 4,
    note: 'A sniper: one card per click, dead on. No crosshair: zoom in (hold right click or V, or tap Scope) to aim.',
  },
  {
    id: 'poker', name: 'Poker Face', kind: 'AR', speed: 3, damage: 25,
    interval: 0.16, auto: true, spread: 0.002, bloom: 0.002, maxSpread: 0.018,
    note: 'An AR: very accurate, drifts slightly if you hold it.',
  },
];
const CS_MOVE_SPREAD = 0.015, CS_AIR_SPREAD = 0.03; // extra spread while moving / in the air
const CS_CLASS_KEY = 'carduretor_shooter_class';
const csClass = id => CS_CLASSES.find(c => c.id === id) || CS_CLASSES[0];

// Movement abilities, picked below the classes. Dash and Magic Jump are used with Shift or Q
// (the Ability button on a phone) and then need `cooldown` seconds; Double Jump is a second
// jump in the air, once per jump.
const CS_ABILITIES = [
  { id: 'dash', name: 'Dash', cooldown: 2.5, note: 'A quick burst the way you’re looking, even straight up.' },
  { id: 'magic', name: 'Magic Jump', cooldown: 3.5, note: 'Throw a card that bursts where it lands and flings you away from it: fast at first, easing back to normal.' },
  { id: 'double', name: 'Double Jump', cooldown: 0, note: 'Jump again in the air to go higher and head a new way. Once per jump.' },
];
const CS_ABILITY_KEY = 'carduretor_shooter_ability';
const csAbility = id => CS_ABILITIES.find(a => a.id === id) || CS_ABILITIES[2];
const CS_DASH_SPEED = 26, CS_DASH_S = 0.16;  // m/s; how long the burst lasts
const CS_MAGIC_SPEED = 32;   // m/s the magic card flies
const CS_MAGIC_RANGE = 40;   // it bursts only on something within this
const CS_MAGIC_RADIUS = 6;   // you're flung if you're this near the burst
const CS_MAGIC_PUSH = 34;    // m/s it flings you at (right at the burst; half that at the edge)
const CS_MAGIC_UP = 19;      // the most of that which goes upward (about 7 m high)
const CS_BOOST_S = 1.2;      // seconds the fling's extra speed takes to fade

// =====================================================================
// Small math helpers (column-major 4x4 matrices, as WebGL expects)
// =====================================================================

const CS_MAT = {
  identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  },
  // A camera at `eye` looking along the unit vector `f` (y is up).
  look(eye, f) {
    const [sx, sy, sz] = CS_VEC.norm([-f[2], 0, f[0]]); // f × up
    const ux = sy * f[2] - sz * f[1], uy = sz * f[0] - sx * f[2], uz = sx * f[1] - sy * f[0]; // s × f
    return new Float32Array([
      sx, ux, -f[0], 0,
      sy, uy, -f[1], 0,
      sz, uz, -f[2], 0,
      -(sx * eye[0] + sy * eye[1] + sz * eye[2]),
      -(ux * eye[0] + uy * eye[1] + uz * eye[2]),
      (f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2]),
      1,
    ]);
  },
  multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        out[c * 4 + r] = s;
      }
    }
    return out;
  },
  translate(x, y, z) { const m = CS_MAT.identity(); m[12] = x; m[13] = y; m[14] = z; return m; },
  // A turn of `angle` radians around the unit axis (x, y, z).
  rotate(x, y, z, angle) {
    const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
    return new Float32Array([
      t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
      t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
      t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
      0, 0, 0, 1,
    ]);
  },
  chain: (...ms) => ms.reduce((a, b) => CS_MAT.multiply(a, b)),
};

const CS_VEC = {
  norm(v) { const l = Math.hypot(...v) || 1; return v.map(x => x / l); },
  add: (a, b, k = 1) => a.map((x, i) => x + b[i] * k),
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
};

const CS_HEX = hex => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x8a7f86;
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};

// =====================================================================
// The world (no DOM): solid boxes the player bumps into and stands on
// =====================================================================

const CS_ARENA = 24;      // the floor runs from -CS_ARENA to CS_ARENA on x and z
const CS_WALL_H = 4;
const CS_EYE = 1.6;       // eye height above the feet
const CS_RADIUS = 0.35;   // how wide the player is
const CS_STEP = 0.4;      // ledges this low are stepped up onto
// Movement, shared by the player and the enemy. Gravity is strong so jumps are quick and
// snappy (a jump is about 1 m high and lasts about 0.6 s).
const CS_WALK = 8, CS_JUMP = 7.4, CS_GRAVITY = 26;
const CS_STRAFE = 0.85; // moving sideways is a bit slower than forward and back
// Crouching (C while standing still) and sliding (C while moving). A slide shoots you along the
// way you were moving, fast at first and slowing down; you can't steer it. It ends by itself,
// on running into something or off an edge, or at once with C again or a jump (which jumps).
const CS_CROUCH_EYE = 1.0, CS_CROUCH_SPEED = 4;
const CS_SLIDE_SPEED = 17, CS_SLIDE_END = 7, CS_SLIDE_S = 0.8; // m/s at the start and end; seconds
const CS_STAND_H = 1.8, CS_CROUCH_H = 1.2; // how tall you are to cards
const CS_START = { x: 0, z: 4 };                     // Test: the player starts here, facing the dummy
const CS_FIGHT_PLAYER = { x: 0, z: 22, yaw: 0 };     // Fight: the two sides of the arena
const CS_FIGHT_ENEMY = { x: 0, z: -22, yaw: Math.PI };
const CS_DUMMY_AT = { x: 0, z: -4 };
const CS_DUMMY_HP = 150;

// Card Stealer: a bigger map with four large card stacks. Answer `need` flash cards right at a
// stack (not necessarily in a row) to steal it; steal all four to win. Five enemies roam the map;
// you and they come back after being knocked out.
const CS_STEALER = {
  size: 48,                                                   // the floor runs from -48 to 48
  stacks: [{ x: -28, z: -28 }, { x: 28, z: -28 }, { x: -28, z: 28 }, { x: 28, z: 28 }],
  player: [{ x: 0, z: 42 }, { x: 0, z: -42 }, { x: -42, z: 0 }, { x: 42, z: 0 }], // where you (re)appear
  enemies: [{ x: 0, z: -40 }, { x: -40, z: -12 }, { x: 40, z: -12 }, { x: -22, z: 14 }, { x: 22, z: 14 }],
  reach: 3.4,      // how near a stack's middle you must be to take cards from it
  sight: 34,       // how far away an enemy notices you
  respawn: 3,      // seconds you're out after a knockout
  enemyBack: 5,    // seconds an enemy stays down
  retake: 6,       // seconds an enemy must stand at a stolen stack to take it back (when allowed)
  dais: 0.3,       // the stacks stand on low platforms this high
};

// Box kinds, for the shader: 0 floor (grid lines), 1 crate (framed), 2 plain (bands every
// meter), 3 target (rings), 4 card (class color back with a white border), 5 plain, no bands.
// A box with `ghost` is solid to walk into but not drawn and not hit by cards.
function csWorld(accent, { dummy = true, mode = null } = {}) {
  if (mode === 'stealer') return csStealerWorld(accent);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const solids = [];
  const box = (x0, y0, z0, x1, y1, z1, color, kind, extra) => solids.push({ x0, y0, z0, x1, y1, z1, color, kind, ...extra });
  const A = CS_ARENA, wall = [0.30, 0.275, 0.29];

  // The outer walls.
  box(-A - 1, 0, -A - 1, A + 1, CS_WALL_H, -A, wall, 2);
  box(-A - 1, 0, A, A + 1, CS_WALL_H, A + 1, wall, 2);
  box(-A - 1, 0, -A, -A, CS_WALL_H, A, wall, 2);
  box(A, 0, -A, A + 1, CS_WALL_H, A, wall, 2);

  // The dummy's footprint, so it can't be walked through (and crates keep clear of it).
  // (In Fight there's no dummy, but crates still keep clear of its spot, so the arena is the same.)
  const D = CS_DUMMY_AT;
  if (dummy) box(D.x - 0.32, 0, D.z - 0.32, D.x + 0.32, 2, D.z + 0.32, wall, 2, { ghost: true });

  // Pillars in the class color, in a ring.
  const pillar = accent.map(v => v * 0.85);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + Math.PI / 8, r = 15;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    box(x - 0.5, 0, z - 0.5, x + 0.5, 5, z + 0.5, pillar, 2);
  }

  // A low stage in the middle of each side to climb onto.
  for (const [x, z] of [[0, -19], [0, 19], [-19, 0], [19, 0]]) {
    const wide = x === 0;
    const hw = wide ? 4 : 1.5, hd = wide ? 1.5 : 4;
    box(x - hw, 0, z - hd, x + hw, 0.35, z + hd, [0.42, 0.39, 0.41], 2);
    box(x - hw * 0.5, 0.35, z - hd * 0.5, x + hw * 0.5, 0.7, z + hd * 0.5, [0.48, 0.45, 0.47], 2);
  }

  // Crates, singly and in stacks, kept away from where the player starts and the line to the dummy.
  const crate = () => { const t = 0.85 + rnd() * 0.2; return [0.66 * t, 0.50 * t, 0.32 * t]; };
  const clear = (x, z, s) => solids.every(b => x + s < b.x0 - 0.8 || x - s > b.x1 + 0.8 || z + s < b.z0 - 0.8 || z - s > b.z1 + 0.8);
  let placed = 0;
  for (let tries = 0; placed < 26 && tries < 600; tries++) {
    const x = (rnd() * 2 - 1) * (A - 3), z = (rnd() * 2 - 1) * (A - 3);
    const s = 0.5 + Math.floor(rnd() * 3) * 0.25; // half size 0.5, 0.75 or 1
    if (Math.hypot(x, z) < 5 || (Math.abs(x) < 2.5 && z < 6 && z > -7) || !clear(x, z, s)) continue;
    if (Math.hypot(x - CS_FIGHT_PLAYER.x, z - CS_FIGHT_PLAYER.z) < 3.5 || Math.hypot(x - CS_FIGHT_ENEMY.x, z - CS_FIGHT_ENEMY.z) < 3.5) continue;
    box(x - s, 0, z - s, x + s, s * 2, z + s, crate(), 1);
    if (rnd() < 0.35) { // a smaller crate on top
      const t = s * 0.6, ox = (rnd() - 0.5) * (s - t), oz = (rnd() - 0.5) * (s - t);
      box(x + ox - t, s * 2, z + oz - t, x + ox + t, s * 2 + t * 2, z + oz + t, crate(), 1);
    }
    placed++;
  }
  solids.size = A;
  return solids;
}

// Card Stealer's map: a big walled square with a card stack on a low platform in each corner,
// walls that half hide each stack, lane walls between the corners, a raised middle, pillars and
// crates. A stack is drawn on its own (it changes color when stolen); here it is a `hidden` box:
// solid to walk into and to cards, but not drawn with the world.
function csStealerWorld(accent) {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const solids = [];
  const box = (x0, y0, z0, x1, y1, z1, color, kind, extra) => solids.push({ x0, y0, z0, x1, y1, z1, color, kind, ...extra });
  const A = CS_STEALER.size, wall = [0.30, 0.275, 0.29], low = [0.42, 0.39, 0.41], cover = [0.36, 0.33, 0.35];
  box(-A - 1, 0, -A - 1, A + 1, 5, -A, wall, 2);
  box(-A - 1, 0, A, A + 1, 5, A + 1, wall, 2);
  box(-A - 1, 0, -A, -A, 5, A, wall, 2);
  box(A, 0, -A, A + 1, 5, A, wall, 2);

  // The stacks: a platform, the stack itself, and two walls on its inner sides with a gap at the corner.
  for (const { x, z } of CS_STEALER.stacks) {
    const gx = Math.sign(x), gz = Math.sign(z);
    box(x - 3.5, 0, z - 4, x + 3.5, CS_STEALER.dais, z + 4, low, 2);
    box(x - 1.3, CS_STEALER.dais, z - 1.7, x + 1.3, CS_STEALER.dais + CS_STACK_H, z + 1.7, low, 2, { hidden: true });
    const wz = z - gz * 8, wx = x - gx * 8;
    box(x - 5, 0, wz - 0.35, x + 5, 2.2, wz + 0.35, cover, 2);
    box(wx - 0.35, 0, z - 5, wx + 0.35, 2.2, z + 5, cover, 2);
  }
  // Lane walls between the corners (tall: they block sight).
  for (const [x, z, alongZ] of [[0, 20, true], [0, -20, true], [20, 0, false], [-20, 0, false]]) {
    if (alongZ) box(x - 0.4, 0, z - 6, x + 0.4, 3, z + 6, wall, 2);
    else box(x - 6, 0, z - 0.4, x + 6, 3, z + 0.4, wall, 2);
  }
  // A raised middle with steps up.
  box(-6, 0, -6, 6, 0.35, 6, low, 2);
  box(-3.5, 0.35, -3.5, 3.5, 0.7, 3.5, [0.48, 0.45, 0.47], 2);
  // Pillars in the class color: a ring around the middle and one farther out.
  const pillar = accent.map(v => v * 0.85);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + Math.PI / 8, r = 11;
    box(Math.cos(a) * r - 0.5, 0, Math.sin(a) * r - 0.5, Math.cos(a) * r + 0.5, 5, Math.sin(a) * r + 0.5, pillar, 2);
  }
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2, r = 37;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (CS_STEALER.stacks.some(s => Math.hypot(s.x - x, s.z - z) < 9)) continue;
    box(x - 0.6, 0, z - 0.6, x + 0.6, 5, z + 0.6, pillar, 2);
  }
  // Crates, kept off the platforms, the spawn points and the middle.
  const crate = () => { const t = 0.85 + rnd() * 0.2; return [0.66 * t, 0.50 * t, 0.32 * t]; };
  const clear = (x, z, s) => solids.every(b => x + s < b.x0 - 1 || x - s > b.x1 + 1 || z + s < b.z0 - 1 || z - s > b.z1 + 1);
  const spawns = CS_STEALER.player.concat(CS_STEALER.enemies);
  let placed = 0;
  for (let tries = 0; placed < 70 && tries < 2000; tries++) {
    const x = (rnd() * 2 - 1) * (A - 3), z = (rnd() * 2 - 1) * (A - 3);
    const s = 0.5 + Math.floor(rnd() * 3) * 0.25;
    if (Math.hypot(x, z) < 8 || spawns.some(p => Math.hypot(p.x - x, p.z - z) < 4.5) || !clear(x, z, s)) continue;
    box(x - s, 0, z - s, x + s, s * 2, z + s, crate(), 1);
    if (rnd() < 0.35) {
      const t = s * 0.6, ox = (rnd() - 0.5) * (s - t), oz = (rnd() - 0.5) * (s - t);
      box(x + ox - t, s * 2, z + oz - t, x + ox + t, s * 2 + t * 2, z + oz + t, crate(), 1);
    }
    placed++;
  }
  solids.size = A;
  return solids;
}

// Is (x, z) clear of everything taller than a step (with `margin` to spare)? For picking where
// enemies walk to and appear.
function csFreeSpot(solids, x, z, margin = 0.8) {
  const A = solids.size || CS_ARENA;
  if (Math.abs(x) > A - margin || Math.abs(z) > A - margin) return false;
  return solids.every(b => b.y1 <= CS_STEP || x < b.x0 - margin || x > b.x1 + margin || z < b.z0 - margin || z > b.z1 + margin);
}

// The dummy, standing at the origin and facing +z: a post on a base, a burlap body and head,
// arms out, a target on its chest. The hitboxes match (they don't include the arms).
const CS_DUMMY_PARTS = (() => {
  const wood = [0.45, 0.31, 0.19], dark = [0.32, 0.22, 0.14], burlap = [0.80, 0.69, 0.48];
  return [
    { x0: -0.3, y0: 0, z0: -0.3, x1: 0.3, y1: 0.07, z1: 0.3, color: dark, kind: 5 },
    { x0: -0.05, y0: 0.07, z0: -0.05, x1: 0.05, y1: 0.98, z1: 0.05, color: wood, kind: 5 },
    { x0: -0.3, y0: 0.95, z0: -0.17, x1: 0.3, y1: 1.6, z1: 0.17, color: burlap, kind: 5 },
    { x0: -0.22, y0: 1.06, z0: 0.17, x1: 0.22, y1: 1.5, z1: 0.18, color: burlap, kind: 3 },
    { x0: -0.58, y0: 1.38, z0: -0.06, x1: 0.58, y1: 1.5, z1: 0.06, color: burlap.map(v => v * 0.92), kind: 5 },
    { x0: -0.04, y0: 1.6, z0: -0.04, x1: 0.04, y1: 1.64, z1: 0.04, color: wood, kind: 5 },
    { x0: -0.17, y0: 1.64, z0: -0.16, x1: 0.17, y1: 1.97, z1: 0.16, color: burlap, kind: 5 },
  ];
})();
// Boxes (in local space, at the origin) moved to (x, y, z) in the world.
const csPlace = (boxes, x, y, z) => boxes.map(b => ({ x0: b.x0 + x, x1: b.x1 + x, y0: b.y0 + y, y1: b.y1 + y, z0: b.z0 + z, z1: b.z1 + z }));
const CS_DUMMY_HITBOXES = [
  { x0: -0.32, y0: 0.92, z0: -0.2, x1: 0.32, y1: 1.99, z1: 0.2 },
  { x0: -0.09, y0: 0, z0: -0.09, x1: 0.09, y1: 0.95, z1: 0.09 },
];
// A playing card, lying flat and centered on the origin (long side along z). Big enough to see
// in flight; its face is drawn as pixel art in the shader.
const CS_CARD_PARTS = [{ x0: -0.11, y0: -0.004, z0: -0.15, x1: 0.11, y1: 0.004, z1: 0.15, color: [1, 1, 1], kind: 4 }];
// Card Stealer's big card stack, standing on the origin: a messy pile of giant cards (their white
// edges show) with a card back on top in the color of whoever holds it.
const CS_STACK_H = 1.34;
const CS_STACK_PARTS = (() => {
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const parts = [], layers = 13, t = 0.1;
  for (let i = 0; i < layers; i++) {
    const ox = (rnd() - 0.5) * 0.24, oz = (rnd() - 0.5) * 0.24;
    parts.push({ x0: -1.1 + ox, y0: i * t, z0: -1.5 + oz, x1: 1.1 + ox, y1: (i + 1) * t, z1: 1.5 + oz, color: i % 2 ? [0.86, 0.83, 0.85] : [0.97, 0.95, 0.96], kind: 5 });
  }
  parts.push({ x0: -1.1, y0: layers * t, z0: -1.5, x1: 1.1, y1: CS_STACK_H, z1: 1.5, color: [1, 1, 1], kind: 4 });
  return parts;
})();

// The triangles for a list of boxes (plus the floor if asked). `bottoms` adds the underside,
// which the world never shows but a falling dummy or a flying card does.
function csMesh(solids, { floor = false, bottoms = false } = {}) {
  const pos = [], nrm = [], col = [], uv = [], kind = [];
  const quad = (a, b, c, d, n, color, k, w, hgt) => {
    const corners = [[a, 0, 0], [b, w, 0], [c, w, hgt], [a, 0, 0], [c, w, hgt], [d, 0, hgt]];
    for (const [p, u, v] of corners) {
      pos.push(...p); nrm.push(...n); col.push(...color); uv.push(u, v); kind.push(k);
    }
  };
  if (floor) {
    const F = typeof floor === 'number' ? floor : CS_ARENA;
    quad([-F, 0, F], [F, 0, F], [F, 0, -F], [-F, 0, -F], [0, 1, 0], [0.44, 0.41, 0.43], 0, F * 2, F * 2);
  }
  for (const { x0, y0, z0, x1, y1, z1, color, kind: k, ghost, hidden } of solids) {
    if (ghost || hidden) continue;
    // Crates, targets and cards decorate each face, so their faces run 0..1; the rest measure in meters.
    const unit = k === 1 || k === 3 || k === 4;
    const w = unit ? 1 : x1 - x0, hgt = unit ? 1 : y1 - y0, d = unit ? 1 : z1 - z0;
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color, k, w, hgt);   // front
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], color, k, w, hgt);  // back
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], color, k, d, hgt);  // left
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], color, k, d, hgt);   // right
    quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], color, k, w, d);     // top
    if (bottoms) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], color, k, w, d);
  }
  return { pos, nrm, col, uv, kind, count: pos.length / 3 };
}

// Move the player by (dx, dz) and let gravity act for `dt`. Changes p = {x, y, z, vy, ground}.
function csMove(p, solids, dx, dz, dt) {
  const overlaps = (b, x, z) => x + CS_RADIUS > b.x0 && x - CS_RADIUS < b.x1 && z + CS_RADIUS > b.z0 && z - CS_RADIUS < b.z1;
  const blocks = b => b.y1 > p.y + CS_STEP && b.y0 < p.y + CS_EYE + 0.1;
  // One axis at a time, so the player slides along walls instead of sticking.
  p.x += dx;
  for (const b of solids) {
    if (!blocks(b) || !overlaps(b, p.x, p.z)) continue;
    p.x = dx > 0 ? b.x0 - CS_RADIUS - 1e-4 : b.x1 + CS_RADIUS + 1e-4;
  }
  p.z += dz;
  for (const b of solids) {
    if (!blocks(b) || !overlaps(b, p.x, p.z)) continue;
    p.z = dz > 0 ? b.z0 - CS_RADIUS - 1e-4 : b.z1 + CS_RADIUS + 1e-4;
  }
  // The highest surface under the player that is low enough to stand on.
  let floor = 0;
  for (const b of solids) if (b.y1 <= p.y + CS_STEP && overlaps(b, p.x, p.z)) floor = Math.max(floor, b.y1);
  // Bumping a ceiling (the underside of a stacked crate) stops a jump.
  if (p.vy > 0) {
    for (const b of solids) {
      if (b.y0 >= p.y + CS_EYE && b.y0 < p.y + CS_EYE + p.vy * dt + 0.1 && overlaps(b, p.x, p.z)) { p.vy = 0; break; }
    }
  }
  p.vy -= CS_GRAVITY * dt;
  p.y += p.vy * dt;
  if (p.y <= floor) { p.y = floor; p.vy = 0; p.ground = true; } else if (p.y > floor + 0.02) p.ground = false;
}

// Movement, the same for the player and the enemy: simple and snappy. You move at the speed
// you want right away, on the ground and in the air alike; a jump only adds height, so it never
// changes how fast you strafe. Two small helps make jumps easy to time: a jump still works just
// after running off an edge (coyote time), and a press just before landing waits for the
// ground (the caller buffers it for CS_BUFFER).
const CS_COYOTE = 0.1;  // s after leaving the ground in which a jump still works
const CS_BUFFER = 0.13; // s an early jump press waits for the ground

// Jump, if the body is on the ground (or just left it). True if it jumped.
function csJump(b) {
  if (!b.ground && !(b.coyote > 0)) return false;
  b.vy = CS_JUMP; b.ground = false; b.coyote = 0;
  return true;
}

// Move a body for dt at velocity (wantX, wantZ) in m/s. Returns how far it moved.
function csStep(b, solids, wantX, wantZ, dt) {
  b.vx = wantX; b.vz = wantZ;
  const x0 = b.x, z0 = b.z;
  csMove(b, solids, wantX * dt, wantZ * dt, dt);
  b.coyote = b.ground ? CS_COYOTE : Math.max(0, (b.coyote || 0) - dt);
  return Math.hypot(b.x - x0, b.z - z0);
}

// Where a ray from `o` along unit `dir` first enters box b, or Infinity.
function csRayBox(o, dir, b) {
  let near = 0, far = Infinity;
  const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return Infinity;
      continue;
    }
    let t1 = (lo[i] - o[i]) / dir[i], t2 = (hi[i] - o[i]) / dir[i];
    if (t1 > t2) [t1, t2] = [t2, t1];
    near = Math.max(near, t1);
    far = Math.min(far, t2);
    if (near > far) return Infinity;
  }
  return near;
}

// What a card thrown from `o` along `dir` hits first: { t, what }, where what is 'solid',
// 'floor', the id of one of `targets` ({ id, boxes: [world boxes] }), or null (nothing in range).
function csRay(o, dir, solids, targets = []) {
  const range = 80;
  let best = { t: range, what: null };
  if (dir[1] < 0) {
    const t = -o[1] / dir[1];
    if (t < best.t) best = { t, what: 'floor' };
  }
  for (const b of solids) {
    if (b.ghost) continue;
    const t = csRayBox(o, dir, b);
    if (t < best.t) best = { t, what: 'solid' };
  }
  for (const target of targets) {
    for (const b of target.boxes) {
      const t = csRayBox(o, dir, b);
      if (t < best.t) best = { t, what: target.id };
    }
  }
  return best;
}

// =====================================================================
// The dummy's state (no DOM)
// =====================================================================

const CS_FALL_S = 0.5, CS_DOWN_S = 3, CS_RISE_S = 0.8;

const csNewDummy = (hp = CS_DUMMY_HP) => ({ hp, max: hp, state: 'up', t: 0, axis: [1, 0, 0], wobble: 9 });

// A card hits the dummy (or the enemy, which falls the same way) for `damage`, thrown along
// `dir`. Returns the damage dealt.
function csHitDummy(dm, damage, dir) {
  if (dm.state !== 'up') return 0;
  const [dx, , dz] = CS_VEC.norm([dir[0], 0, dir[2]]);
  dm.axis = [dz, 0, -dx]; // tips the top away from the thrower
  dm.hp = Math.max(0, dm.hp - damage);
  dm.wobble = 0;
  if (dm.hp === 0) { dm.state = 'falling'; dm.t = 0; }
  return damage;
}

// Advance the dummy by dt; returns how far it leans (radians, around dm.axis).
function csStepDummy(dm, dt) {
  dm.t += dt;
  dm.wobble += dt;
  if (dm.state === 'falling' && dm.t >= CS_FALL_S) { dm.state = 'down'; dm.t = 0; }
  else if (dm.state === 'down' && dm.t >= CS_DOWN_S && !dm.stays) { dm.state = 'rising'; dm.t = 0; }
  else if (dm.state === 'rising' && dm.t >= CS_RISE_S) { Object.assign(dm, csNewDummy(dm.max)); }
  const flat = Math.PI / 2;
  if (dm.state === 'falling') return flat * (dm.t / CS_FALL_S) ** 2;
  if (dm.state === 'down') return flat;
  if (dm.state === 'rising') return flat * (1 - dm.t / CS_RISE_S) ** 3;
  return Math.sin(dm.wobble * 18) * 0.16 * Math.exp(-dm.wobble * 5); // a wobble after a hit
}

// =====================================================================
// The enemy (Fight): turns to point at you, walks, and throws cards (no DOM)
// =====================================================================

const CS_ENEMY_HP = 150, CS_PLAYER_HP = 100;
const CS_ENEMY = {
  turn: 5,         // radians per second it can turn
  near: 6,         // backs off when closer than this
  far: 14,         // walks in when farther than this (or when it can't see you)
  react: 0.5,      // seconds it has to see you before it starts throwing
  interval: 0.75,  // seconds between throws (plus up to 0.35 s at random)
  spread: 0.045,   // radians
  damage: 10,
};
// Card Stealer's enemies each throw like one of the classes, picked at random whenever one
// appears (and again when it comes back). Toned down from the player's numbers, since there
// are five of them: the SMG one throws fast and weak and fights up close, the sniper slow,
// hard and accurate from far off (and takes a moment longer to aim), the AR one in between.
const CS_ENEMY_CLASSES = {
  speed: { ...CS_ENEMY, kind: 'SMG', interval: 0.3, damage: 6, spread: 0.06, near: 4, far: 10 },
  poker: { ...CS_ENEMY, kind: 'AR' },
  heavy: { ...CS_ENEMY, kind: 'Sniper', interval: 2.2, damage: 40, spread: 0.012, near: 12, far: 26, react: 1 },
};
const csRandomEnemyClass = () => { const ids = Object.keys(CS_ENEMY_CLASSES); return ids[Math.floor(Math.random() * ids.length)]; };

// A card soldier facing +z with its feet at the origin: a playing card for a body, a pale head
// with two dark eyes, one arm out holding a deck. Legs are drawn apart so they can swing.
const CS_ENEMY_PARTS = (() => {
  const dark = [0.18, 0.16, 0.17], pale = [0.92, 0.86, 0.76];
  return [
    { x0: -0.3, y0: 0.85, z0: -0.1, x1: 0.3, y1: 1.55, z1: 0.1, color: [1, 1, 1], kind: 4 },
    { x0: -0.05, y0: 1.55, z0: -0.05, x1: 0.05, y1: 1.59, z1: 0.05, color: dark, kind: 5 },
    { x0: -0.16, y0: 1.59, z0: -0.15, x1: 0.16, y1: 1.91, z1: 0.15, color: pale, kind: 5 },
    { x0: -0.1, y0: 1.73, z0: 0.15, x1: -0.04, y1: 1.79, z1: 0.165, color: dark, kind: 5 },
    { x0: 0.04, y0: 1.73, z0: 0.15, x1: 0.1, y1: 1.79, z1: 0.165, color: dark, kind: 5 },
    { x0: -0.42, y0: 0.95, z0: -0.06, x1: -0.3, y1: 1.5, z1: 0.06, color: dark, kind: 5 },
    { x0: 0.3, y0: 1.3, z0: -0.06, x1: 0.42, y1: 1.42, z1: 0.5, color: dark, kind: 5 },
    { x0: 0.29, y0: 1.42, z0: 0.34, x1: 0.45, y1: 1.47, z1: 0.56, color: [1, 1, 1], kind: 4 },
  ];
})();
const CS_LEG_PARTS = [{ x0: -0.08, y0: -0.85, z0: -0.08, x1: 0.08, y1: 0, z1: 0.08, color: [0.18, 0.16, 0.17], kind: 5 }];
const CS_ENEMY_HAND = [0.37, 1.44, 0.5]; // where its cards leave from (local)
const CS_ENEMY_HITBOX = [{ x0: -0.34, y0: 0, z0: -0.34, x1: 0.34, y1: 1.92, z1: 0.34 }];
// The player as a target, standing or low (crouched or sliding).
const csPlayerBox = (p, low) => csPlace([{ x0: -0.3, y0: 0, z0: -0.3, x1: 0.3, y1: low ? CS_CROUCH_H : CS_STAND_H, z1: 0.3 }], p.x, p.y, p.z);

function csNewEnemy(at = CS_FIGHT_ENEMY, klass = null) {
  return {
    ...csNewDummy(CS_ENEMY_HP), stays: true, klass, // klass: one of CS_ENEMY_CLASSES (null = Fight's enemy, CS_ENEMY)
    x: at.x, y: 0, z: at.z, vy: 0, ground: true, yaw: at.yaw ?? CS_FIGHT_ENEMY.yaw,
    cool: 1.2, seen: 0, stride: 0, legs: 0, clock: 0, dodgeIn: 4, dodgeSide: 1, dodgeT: 0, detour: 0, detourSide: 1, stuckT: 0,
    alert: 0, lastX: at.x, lastZ: at.z, goal: null, goalT: 0, downFor: 0,
  };
}

const csAngle = a => Math.atan2(Math.sin(a), Math.cos(a)); // wrapped to -pi..pi
// A local point on a figure at (x, y, z) turned to `yaw`, in world space.
function csLocalToWorld([lx, ly, lz], x, y, z, yaw) {
  const th = Math.PI - yaw, c = Math.cos(th), s = Math.sin(th);
  return [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
}

// One step of the enemy's thinking. `solids` block its sight; `blockers` (solids plus the
// player) block its walking. Returns a throw { from, dir } when it throws, else null.
// In Fight it always knows where you are. On a big map a `brain` makes it roam instead:
// { sight, ignore, goal(e) }. It notices you only when it can see you within `sight` and you're
// near (9 m), in front of it, or it's already after you (e.alert, set too when you hit it). Then
// it fights as in Fight; when it loses sight of you it goes to where it last saw you, and after
// a few seconds goes back to walking to goal(e) ({x, z, hold}: hold = stay there).
function csStepEnemy(e, p, solids, blockers, dt, brain = null) {
  if (e.state !== 'up') return null;
  e.clock += dt;
  const K = CS_ENEMY_CLASSES[e.klass] || CS_ENEMY; // how it throws
  const dx = p.x - e.x, dz = p.z - e.z, dist = Math.hypot(dx, dz) || 1e-6;
  const toPlayer = csAngle(Math.atan2(dx, -dz) - e.yaw);

  // Can it see the player's chest?
  const eye = [e.x, e.y + 1.7, e.z], chest = [p.x, p.y + (p.eyeH || CS_EYE) - 0.4, p.z];
  const span = Math.hypot(chest[0] - eye[0], chest[1] - eye[1], chest[2] - eye[2]);
  const look = [(chest[0] - eye[0]) / span, (chest[1] - eye[1]) / span, (chest[2] - eye[2]) / span];
  let sees = !(brain && brain.ignore) && (!brain || dist < brain.sight) && csRay(eye, look, solids).t >= span - 0.2;
  let goal = null; // where it walks when it isn't fighting you
  if (brain) {
    if (sees && (dist < 9 || Math.abs(toPlayer) < 1.2 || e.alert > 0)) { e.alert = 4; e.lastX = p.x; e.lastZ = p.z; }
    else { sees = false; e.alert = Math.max(0, e.alert - dt); }
    if (brain.ignore) e.alert = 0;
    if (!sees) goal = e.alert > 0 ? { x: e.lastX, z: e.lastZ } : brain.goal(e);
  }
  e.seen = sees ? e.seen + dt : 0;

  // Point: turn toward the player (or the way it's walking).
  const tx0 = goal ? goal.x - e.x : dx, tz0 = goal ? goal.z - e.z : dz, tDist = Math.hypot(tx0, tz0) || 1e-6;
  const tx = tx0 / tDist, tz = tz0 / tDist; // toward whatever it's after
  const diff = csAngle(Math.atan2(tx, -tz) - e.yaw);
  e.yaw = csAngle(e.yaw + Math.max(-CS_ENEMY.turn * dt, Math.min(CS_ENEMY.turn * dt, diff)));

  // Walk: in when far or out of sight, back when close, side to side in between. When stuck
  // on something, sidestep for a moment (alternating sides).
  let mx, mz;
  if (e.detour > 0) {
    e.detour -= dt;
    mx = -tz * e.detourSide + tx * 0.3; mz = tx * e.detourSide + tz * 0.3;
  } else if (goal) {
    if (tDist < (goal.hold ? 0.8 : 1.2)) { mx = 0; mz = 0; } else { mx = tx; mz = tz; }
  } else if (!sees || dist > K.far) { mx = tx; mz = tz; }
  else if (dist < K.near) { mx = -tx * 0.7; mz = -tz * 0.7; }
  else { const side = Math.sin(e.clock * 0.9) * 0.6; mx = -tz * side; mz = tx * side; }
  // Dodge: now and then (sooner after being hit) it jumps and runs to one side.
  e.dodgeIn -= dt;
  const pace = CS_WALK;
  if (sees && e.ground && e.dodgeIn <= 0 && csJump(e)) {
    e.dodgeSide = Math.random() < 0.5 ? 1 : -1;
    e.dodgeT = 2 * CS_JUMP / CS_GRAVITY; // as long as the jump lasts
    e.dodgeIn = 3 + Math.random() * 3.5;
  }
  if (e.dodgeT > 0) {
    e.dodgeT -= dt;
    mx = -tz * e.dodgeSide; mz = tx * e.dodgeSide;
  }
  // It moves with the player's physics: speeds (sideways a bit slower), gravity and jumps.
  { const fx = Math.sin(e.yaw), fz = -Math.cos(e.yaw), along = mx * fx + mz * fz;
    mx = fx * along + (mx - fx * along) * CS_STRAFE; mz = fz * along + (mz - fz * along) * CS_STRAFE; }
  const step = pace * dt;
  const moved = csStep(e, blockers, mx * pace, mz * pace, dt);
  const wanted = Math.hypot(mx, mz) * step;
  e.stride += moved * 3.2;
  e.legs += ((e.ground && moved > wanted * 0.3 && wanted > 1e-4 ? 1 : 0) - e.legs) * Math.min(1, dt * 8); // how much the legs swing
  if (e.ground && wanted > 1e-4 && moved < wanted * 0.3 && e.detour <= 0) {
    e.stuckT += dt;
    if (e.stuckT > 0.35) { e.detour = 1.1; e.detourSide = -e.detourSide; e.stuckT = 0; }
  } else e.stuckT = 0;

  // Throw: once it has seen you for a moment and is facing you.
  e.cool -= dt;
  if (!sees || e.seen < K.react || Math.abs(toPlayer) > 0.2 || e.cool > 0) return null;
  e.cool = K.interval + Math.random() * 0.35;
  const pitch = Math.atan2(chest[1] - eye[1], dist);
  const f = [Math.sin(e.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(e.yaw) * Math.cos(pitch)];
  const right = CS_VEC.norm(CS_VEC.cross(f, [0, 1, 0])), up = CS_VEC.cross(right, f);
  const a = Math.random() * Math.PI * 2, r = K.spread * Math.sqrt(Math.random());
  const dir = CS_VEC.norm(CS_VEC.add(CS_VEC.add(f, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a))));
  return { eye, dir, damage: K.damage, from: csLocalToWorld(CS_ENEMY_HAND, e.x, e.y, e.z, e.yaw) };
}

// =====================================================================
// Drawing (WebGL)
// =====================================================================

const CS_SKY = [0.60, 0.72, 0.84];

const CS_VERT = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol; attribute vec2 aUv; attribute float aKind;
uniform mat4 uViewProj; uniform mat4 uModel;
varying vec3 vPos; varying vec3 vNrm; varying vec3 vCol; varying vec2 vUv; varying float vKind;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vPos = world.xyz; vNrm = (uModel * vec4(aNrm, 0.0)).xyz; vCol = aCol; vUv = aUv; vKind = aKind;
  gl_Position = uViewProj * world;
}`;

const CS_FRAG = `
precision mediump float;
uniform vec3 uEye; uniform vec3 uSky; uniform vec3 uAccent; uniform vec3 uCard;
varying vec3 vPos; varying vec3 vNrm; varying vec3 vCol; varying vec2 vUv; varying float vKind;
float line(float v, float w) { float d = abs(fract(v) - 0.5); return smoothstep(0.5 - w, 0.5, d); }
void main() {
  vec3 c = vCol;
  if (vKind < 0.5) {
    // Floor: a tile grid, with the class color every 8 m.
    float minor = max(line(vUv.x, 0.03), line(vUv.y, 0.03));
    float major = max(line(vUv.x / 8.0, 0.006), line(vUv.y / 8.0, 0.006));
    minor *= 1.0 - smoothstep(8.0, 28.0, distance(vPos, uEye)); // far-off lines would shimmer
    c = mix(c, c * 0.72, minor);
    c = mix(c, uAccent, major * 0.6);
  } else if (vKind < 1.5) {
    // Crate: a darker frame around each face, with a diagonal brace.
    vec2 m = min(vUv, vec2(1.0) - vUv);
    float frame = 1.0 - smoothstep(0.08, 0.1, min(m.x, m.y));
    float brace = 1.0 - smoothstep(0.04, 0.06, abs(vUv.x - vUv.y) / 1.4142);
    float plank = line(vUv.y * 4.0, 0.04);
    c = c * (1.0 - 0.12 * plank);
    c = mix(c, c * 0.6, max(frame, brace));
  } else if (vKind < 2.5) {
    // Walls and pillars: faint bands every meter.
    c = c * (1.0 - 0.08 * line(vPos.y, 0.02));
  } else if (vKind < 3.5) {
    // Target: red and cream rings.
    float r = distance(vUv, vec2(0.5)) * 2.0;
    float ring = step(0.5, fract(r * 2.5));
    vec3 target = mix(vec3(0.78, 0.16, 0.14), vec3(0.95, 0.9, 0.8), ring);
    c = r < 1.0 ? target : c;
  } else if (vKind < 4.5) {
    // Card: pixel art, like the deck in hand: a white border around the class color with a
    // diamond lattice, on a grid of 11 x 15 big pixels.
    vec2 g = floor(vUv * vec2(11.0, 15.0));
    float edge = min(min(g.x, 10.0 - g.x), min(g.y, 14.0 - g.y));
    float lattice = (mod(g.x + g.y, 4.0) < 0.5 || mod(g.x - g.y + 40.0, 4.0) < 0.5) ? 1.0 : 0.0;
    c = edge < 0.5 ? vec3(0.98) : (edge < 1.5 ? mix(uCard, vec3(1.0), 0.5) : mix(uCard, vec3(1.0), 0.28 * lattice));
  }
  vec3 sun = normalize(vec3(0.45, 0.85, 0.3));
  float light = 0.55 + 0.45 * max(dot(normalize(vNrm), sun), 0.0);
  c *= light;
  float fog = smoothstep(18.0, 70.0, distance(vPos, uEye));
  gl_FragColor = vec4(mix(c, uSky, fog), 1.0);
}`;

function csGl(canvas, meshes, accent) {
  const gl = canvas.getContext('webgl', { antialias: true }) || canvas.getContext('experimental-webgl');
  if (!gl) return null;
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, CS_VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, CS_FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  const ATTRS = [['aPos', 'pos', 3], ['aNrm', 'nrm', 3], ['aCol', 'col', 3], ['aUv', 'uv', 2], ['aKind', 'kind', 1]];
  const locs = ATTRS.map(([name]) => gl.getAttribLocation(prog, name));
  locs.forEach(loc => gl.enableVertexAttribArray(loc));
  // Each mesh gets its own buffers; drawing one binds them.
  const upload = mesh => ({
    count: mesh.count,
    bufs: ATTRS.map(([, key]) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh[key]), gl.STATIC_DRAW);
      return buf;
    }),
  });
  const gpu = Object.fromEntries(Object.entries(meshes).map(([k, m]) => [k, upload(m)]));

  const u = name => gl.getUniformLocation(prog, name);
  const uViewProj = u('uViewProj'), uModel = u('uModel'), uEye = u('uEye'), uCard = u('uCard');
  gl.uniform3fv(u('uSky'), CS_SKY);
  gl.uniform3fv(u('uAccent'), accent);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);

  const drawMesh = (m, model, cardColor) => {
    gl.uniform3fv(uCard, cardColor || accent);
    m.bufs.forEach((buf, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.vertexAttribPointer(locs[i], ATTRS[i][2], gl.FLOAT, false, 0, 0);
    });
    gl.uniformMatrix4fv(uModel, false, model);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  };

  return {
    // Draws the scene: `items` are [meshName, modelMatrix, cardColor?] (cardColor colors card
    // faces, default the class color). Returns the view-projection matrix.
    draw(eye, f, items, fov = 75) {
      const w = canvas.width, hgt = canvas.height;
      gl.viewport(0, 0, w, hgt);
      gl.clearColor(...CS_SKY, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const proj = CS_MAT.perspective(fov * Math.PI / 180, w / Math.max(1, hgt), 0.05, 200);
      const vp = CS_MAT.multiply(proj, CS_MAT.look(eye, f));
      gl.uniformMatrix4fv(uViewProj, false, vp);
      gl.uniform3fv(uEye, eye);
      for (const [name, model, cardColor] of items) drawMesh(gpu[name], model, cardColor);
      return vp;
    },
    // Free the GPU context (the screen is being rebuilt or left).
    dispose() {
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
    },
  };
}

// World point -> CSS pixels in a w × h view, or null when it is behind the camera.
function csProject(vp, [x, y, z], w, hgt) {
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  if (cw <= 0.05) return null;
  return { x: (cx / cw * 0.5 + 0.5) * w, y: (1 - (cy / cw * 0.5 + 0.5)) * hgt };
}

// =====================================================================
// The deck: pixel art cards held in the bottom right of the view
// =====================================================================

const CS_CARD_W = 22, CS_CARD_H = 30; // one card back, in art pixels

// Paint a card back with its top-left corner at (x, y) on a 2D canvas, one art pixel per unit.
function csPaintCardBack(ctx, x, y, accentHex) {
  const [r, g, b] = CS_HEX(accentHex).map(v => Math.round(v * 255));
  const tint = t => `rgb(${Math.round(r + (255 - r) * t)},${Math.round(g + (255 - g) * t)},${Math.round(b + (255 - b) * t)})`;
  const shade = t => `rgb(${Math.round(r * t)},${Math.round(g * t)},${Math.round(b * t)})`;
  const W = CS_CARD_W, H = CS_CARD_H;
  const px = (col, i, j, w = 1, hgt = 1) => { ctx.fillStyle = col; ctx.fillRect(x + i, y + j, w, hgt); };
  // A dark outline with the corners cut, then a white border.
  px('#2a2528', 1, 0, W - 2, 1); px('#2a2528', 1, H - 1, W - 2, 1);
  px('#2a2528', 0, 1, 1, H - 2); px('#2a2528', W - 1, 1, 1, H - 2);
  px('#FFFAFA', 1, 1, W - 2, H - 2);
  // The colored middle with a diamond lattice and a light inner frame.
  px(shade(0.9), 3, 3, W - 6, H - 6);
  for (let j = 4; j < H - 4; j++) {
    for (let i = 4; i < W - 4; i++) {
      if ((i + j) % 6 === 0 || (i - j + 600) % 6 === 0) px(tint(0.25), i, j);
    }
  }
  px(tint(0.55), 3, 3, W - 6, 1); px(tint(0.55), 3, H - 4, W - 6, 1);
  px(tint(0.55), 3, 3, 1, H - 6); px(tint(0.55), W - 4, 3, 1, H - 6);
  // A white diamond in the middle, outlined.
  const cx = Math.floor(W / 2), cy = Math.floor(H / 2);
  for (let k = -3; k <= 3; k++) {
    const span = 3 - Math.abs(k);
    px(shade(0.45), cx - span - 1, cy + k, span * 2 + 3, 1);
  }
  for (let k = -2; k <= 2; k++) {
    const span = 2 - Math.abs(k);
    px('#FFFAFA', cx - span, cy + k, span * 2 + 1, 1);
  }
  // A shine along the top-left of the white border.
  px('#ffffff', 2, 1, 4, 1); px('#ffffff', 1, 2, 1, 3);
}

// The held deck: a few card edges under the top card, plus a copy of the top card that flicks
// away on a throw. Drawn small and scaled up with crisp pixels.
function csDeck(accentHex) {
  const edges = 4, W = CS_CARD_W + edges, H = CS_CARD_H + edges;
  const canvas = (w, hgt) => { const c = document.createElement('canvas'); c.width = w; c.height = hgt; return c; };
  const deck = canvas(W, H), ctx = deck.getContext('2d');
  // The cards underneath, showing their edges: one dark outline around the bottom card, then
  // thin layers in two shades of white.
  ctx.fillStyle = '#2a2528';
  ctx.fillRect(edges + 1, edges, CS_CARD_W - 2, CS_CARD_H);
  ctx.fillRect(edges, edges + 1, CS_CARD_W, CS_CARD_H - 2);
  for (let e = edges; e >= 1; e--) {
    ctx.fillStyle = e % 2 ? '#cfc6cb' : '#eee8eb';
    ctx.fillRect(e + 1, e + 1, CS_CARD_W - 2, CS_CARD_H - 2);
  }
  csPaintCardBack(ctx, 0, 0, accentHex);
  const top = canvas(CS_CARD_W, CS_CARD_H);
  csPaintCardBack(top.getContext('2d'), 0, 0, accentHex);
  deck.className = 'cs-deck-body';
  top.className = 'cs-flick';
  const box = document.createElement('div');
  box.className = 'cs-hand cs-deck';
  box.style.setProperty('--deck-ratio', `${W} / ${H}`);
  box.style.setProperty('--flick-w', `${CS_CARD_W / W * 100}%`);
  box.append(deck, top);
  return box;
}

// =====================================================================
// Settings: look sensitivity and the crosshair (kept on this device)
// =====================================================================

const CS_SETTINGS_KEY = 'carduretor_shooter_settings';
const CS_DEFAULTS = {
  sens: 1,          // look sensitivity (times the normal speed)
  scopedSens: 1,    // extra factor while zoomed in
  invert: false,    // up/down reversed
  ch: { style: 'cross', color: '#FFFAFA', size: 10, thick: 2, gap: 3, dot: false, outline: true, opacity: 1, dynamic: true },
  // Card Stealer, used when a game starts: cards to answer per stack, how you answer
  // ('choice' = pick from 4, 'flip' = flip and say if you got it), and whether enemies can
  // take back a stolen stack.
  stealer: { need: 5, answer: 'choice', retake: false },
};
const CS_CH_COLORS = ['#FFFAFA', '#4ade80', '#facc15', '#22d3ee', '#f472b6', '#ef4444'];

function csLoadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(CS_SETTINGS_KEY)) || {}; } catch {}
  return { ...CS_DEFAULTS, ...saved, ch: { ...CS_DEFAULTS.ch, ...(saved.ch || {}) }, stealer: { ...CS_DEFAULTS.stealer, ...(saved.stealer || {}) } };
}
function csSaveSettings(st) {
  try { localStorage.setItem(CS_SETTINGS_KEY, JSON.stringify(st)); } catch {}
}

// The crosshair: lines, a center dot and a ring, shown or hidden by style. `spreadPx` widens
// it to show where cards may land (when the "show spread" setting is on).
function csCrosshairEl() {
  return h('div', { className: 'cs-crosshair', 'aria-hidden': 'true' },
    ['t', 'b', 'l', 'r'].map(side => h('span', { className: `ch-piece ch-line ${side}` })),
    h('span', { className: 'ch-piece ch-dot' }),
    h('span', { className: 'ch-piece ch-ring' }));
}
function csStyleCrosshair(el, ch, spreadPx = 0) {
  const extra = ch.dynamic ? spreadPx : 0;
  el.className = `cs-crosshair style-${ch.style}${ch.dot ? ' with-dot' : ''}${ch.outline ? ' outline' : ''}`;
  el.style.setProperty('--ch-color', ch.color);
  el.style.setProperty('--ch-op', ch.opacity);
  el.style.setProperty('--ch-len', `${ch.size}px`);
  el.style.setProperty('--ch-thick', `${ch.thick}px`);
  el.style.setProperty('--ch-gap', `${ch.gap + extra}px`);
  el.style.setProperty('--ch-dot', `${ch.style === 'dot' ? Math.max(ch.thick * 2, ch.size * 0.5) : Math.max(2, ch.thick * 1.5)}px`);
  el.style.setProperty('--ch-ring', `${(ch.size + extra) * 2}px`);
}

// =====================================================================
// The game screen
// =====================================================================

const CS_KEYS = {
  KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b',
  KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
  Space: 'jump',
};
const CS_MOUSE_SPEED = 0.0024; // radians per pixel at sensitivity 1
const CS_TOUCH_SPEED = 0.006;
const CS_FOV = 75;
const CS_CARD_SPEED = 38;      // m/s, for the card you see fly (the hit already counted)
const CS_STUCK_S = 4;          // how long a card stays stuck where it landed
const CS_DMG_MS = 1100;

// A fresh round of `mode` (null = nothing started yet, shown behind the main menu). `rules` are
// Card Stealer's settings, kept for the whole game.
function csModeState(mode, rules = CS_DEFAULTS.stealer) {
  const stealer = mode === 'stealer';
  const at = mode === 'fight' ? CS_FIGHT_PLAYER : stealer ? { ...CS_STEALER.player[0], yaw: 0 } : { ...CS_START, yaw: 0 };
  return {
    mode, player: { x: at.x, y: 0, z: at.z, vy: 0, ground: true }, yaw: at.yaw, pitch: 0,
    dummy: csNewDummy(), enemy: mode === 'fight' ? csNewEnemy() : null,
    myHp: CS_PLAYER_HP, over: null, endShown: false, fightTime: 0,
    started: false, // set by Fight on the class menu: the round runs from then on
    ...(stealer ? {
      rules: { ...rules },
      enemies: CS_STEALER.enemies.map(e => csNewEnemy({ ...e, yaw: Math.atan2(-e.x, e.z) }, csRandomEnemyClass())),
      stacks: CS_STEALER.stacks.map(s => ({ x: s.x, z: s.z, count: 0, owner: null, retake: 0 })),
      downT: 0, knockouts: 0, right: 0, wrong: 0,
    } : {}),
  };
}

function csRender(box, api) {
  const cls = mainClass(api.cards);
  const accentHex = (api.cards.find(c => c.class === cls && c.class_color) || {}).class_color || '#8a7f86';
  const accent = CS_HEX(accentHex);
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const d = api.data;
  // d.mode: null (main menu, nothing started), 'test' or 'fight'. d.menu: which overlay is
  // open: 'main', 'class', 'settings', 'end' (a fight is over) or null (playing).
  if (!d.player) {
    let saved = null;
    try { saved = localStorage.getItem(CS_CLASS_KEY); } catch {}
    let savedAbility = null;
    try { savedAbility = localStorage.getItem(CS_ABILITY_KEY); } catch {}
    Object.assign(d, csModeState(null), { klass: csClass(saved).id, ability: csAbility(savedAbility).id, menu: 'main' });
  }
  const p = d.player;
  const fight = d.mode === 'fight';
  const stealer = d.mode === 'stealer';
  const foes = fight ? [d.enemy] : stealer ? d.enemies : []; // the enemies in this round
  const settings = csLoadSettings();

  // ---- the view and its overlays ----
  const canvas = h('canvas', { className: 'cs-canvas', tabIndex: 0, 'aria-label': 'Card Shooter arena' });
  const help = h('div', { className: 'cs-help' }, coarse
    ? [h('strong', {}, 'Tap to start'), h('span', {}, 'Drag on the left to move, drag on the right to look, tap the deck to throw, Jump to jump, Slide to slide, Ability for your ability.' + (stealer ? ' At a card stack, tap Steal.' : ''))]
    : [h('strong', {}, 'Click to play'), h('span', {}, 'Click to throw, right click or V to zoom (Heavy Handed). WASD or arrows to move, mouse to look, Space to jump, C to slide (or crouch), Shift or Q for your ability, M for classes, Esc for the menu.' + (stealer ? ' At a card stack, E takes a card; answer with 1–4 (flip with F).' : ''))]);
  const stickBase = h('div', { className: 'cs-stick', hidden: true }, h('div', { className: 'cs-knob' }));
  const jumpBtn = h('button', { type: 'button', className: 'cs-jump cs-round', hidden: !coarse, 'aria-label': 'Jump' }, 'Jump');
  const scopeBtn = h('button', { type: 'button', className: 'cs-scope-btn cs-round', hidden: true, 'aria-pressed': 'false' }, 'Scope');
  const slideBtn = h('button', { type: 'button', className: 'cs-slide-btn cs-round', hidden: !coarse, 'aria-label': 'Slide or crouch' }, 'Slide');
  const abilityBtn = h('button', { type: 'button', className: 'cs-ability-btn cs-round', hidden: true });
  // Your movement ability and its cooldown, bottom left.
  const abilityHud = h('div', { className: 'cs-ability' },
    h('span', { className: 'cs-ability-name' }), h('span', { className: 'cs-ability-key' }), h('div', { className: 'cs-ability-bar' }, h('div', {})));
  const menuBtn = h('button', { type: 'button', className: 'cs-menu-btn small secondary' }, 'Menu');
  const classBtn = h('button', { type: 'button', className: 'cs-class-btn small secondary', title: 'Class' });
  const settingsBtn = h('button', { type: 'button', className: 'cs-settings-btn small secondary', 'aria-label': 'Settings', title: 'Settings' }, icon('gear'));
  const crosshair = csCrosshairEl();
  const scope = h('div', { className: 'cs-scope', hidden: true, 'aria-hidden': 'true' }, h('div', { className: 'cs-scope-lens' }));
  const reload = h('div', { className: 'cs-reload', hidden: true }, h('div', {}));
  const hp = h('div', { className: 'cs-hp', hidden: true }, h('div', { className: 'cs-hp-fill' }));
  // Fight: your health (bottom left) and a red flash when you're hit.
  const myHp = h('div', { className: 'cs-me', hidden: !fight && !stealer },
    h('span', { className: 'cs-me-label' }, 'You'),
    h('div', { className: 'cs-me-bar' }, h('div', { className: 'cs-me-fill' })),
    h('span', { className: 'cs-me-num' }));
  const hurt = h('div', { className: 'cs-hurt', 'aria-hidden': 'true' });
  const hand = csDeck(accentHex);
  const handBox = h('div', { className: 'cs-hand-box' + (coarse ? ' tap' : ''), role: coarse ? 'button' : null, 'aria-label': coarse ? 'Throw a card' : null });
  handBox.append(hand);
  const menu = h('div', { className: 'cs-menu', hidden: true });
  // Health bars over the enemies (Fight and Card Stealer) or over the dummy (Test).
  const bars = foes.length ? foes.map((e, i) => i === 0 ? hp : h('div', { className: 'cs-hp', hidden: true }, h('div', { className: 'cs-hp-fill' }))) : [hp];
  // Card Stealer: which class each enemy throws like, over its health bar.
  const kinds = stealer ? foes.map(() => h('div', { className: 'cs-foe-kind', hidden: true })) : [];
  // Card Stealer: the stacks' labels, how many are yours, the prompt at a stack, the flash card,
  // news ("Stack stolen!"), and the knocked out screen.
  const tags = stealer ? d.stacks.map(() => h('div', { className: 'cs-stack-tag', hidden: true },
    h('span', { className: 'cs-tag-text' }), h('div', { className: 'cs-tag-bar' }, h('div', {})))) : [];
  const stealHud = h('div', { className: 'cs-steal-hud', hidden: !stealer });
  const prompt = h('div', { className: 'cs-prompt', hidden: true });
  const stealBtn = h('button', { type: 'button', className: 'cs-steal-btn cs-round', hidden: true }, 'Steal');
  const quizBox = h('div', { className: 'cs-quiz', hidden: true, role: 'dialog', 'aria-label': 'Flash card' });
  const banner = h('div', { className: 'cs-banner', hidden: true, role: 'status' });
  const downBox = h('div', { className: 'cs-down', hidden: true }, h('strong', {}, 'Knocked out'), h('span', {}));
  const wrap = h('div', { className: 'cs-wrap' },
    canvas, hurt, scope, crosshair, ...bars.slice(1), ...kinds, ...tags,
    reload, hp, myHp, abilityHud, handBox, stickBase, jumpBtn, slideBtn, abilityBtn, scopeBtn, stealBtn, help,
    stealHud, prompt, banner, downBox, quizBox,
    h('div', { className: 'cs-top-left' }, menuBtn, classBtn, settingsBtn), menu,
  );
  box.append(wrap);
  csStyleCrosshair(crosshair, settings.ch);

  const solids = csWorld(accent, { dummy: !fight && !stealer, mode: d.mode });
  // The enemy's cards are red, or blue when the class color is already reddish.
  const enemyColor = Math.hypot(accent[0] - 0.8, accent[1] - 0.2, accent[2] - 0.2) < 0.45 ? [0.2, 0.42, 0.85] : [0.8, 0.2, 0.18];
  let gfx = null;
  try {
    gfx = csGl(canvas, {
      world: csMesh(solids, { floor: solids.size }),
      stack: csMesh(CS_STACK_PARTS),
      dummy: csMesh(CS_DUMMY_PARTS, { bottoms: true }),
      enemy: csMesh(CS_ENEMY_PARTS, { bottoms: true }),
      leg: csMesh(CS_LEG_PARTS, { bottoms: true }),
      card: csMesh(CS_CARD_PARTS, { bottoms: true }),
    }, accent);
  } catch (err) { console.error(err); }
  if (!gfx) {
    wrap.replaceChildren(h('p', { className: 'hint' }, 'Card Shooter needs WebGL, which this browser has turned off or doesn\'t support.'));
    return;
  }

  const keys = new Set();
  let jumpBuffer = 0; // a jump press waiting (briefly) for a chance to jump
  let crouchPressed = false; // C was pressed (handled on the next frame)
  let abilityPressed = false; // Shift / Q / the Ability button (handled on the next frame)
  let abilityCool = 0;        // seconds until Dash or Magic Jump can be used again
  const magics = [];          // Magic Jump cards in flight: { from, to, t, dur, boom }
  const booms = [];           // their bursts, drawn over the view: { el, at, born }
  let firing = false, cooldown = 0, bob = 0;
  let bloom = 0;      // extra spread from throwing, settles back to 0
  let scoped = false; // wants to zoom in
  let zoom = 0;       // 0 (normal) .. 1 (zoomed all the way)
  const stick = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 };
  const looks = new Map(); // touch pointerId -> last x, y
  const cards = [];        // flying and stuck cards
  const numbers = [];      // damage numbers: { el, at, born }
  let now = 0;
  let retired = false; // set when a new round replaces this screen
  let escMenuAt = -1e9; // when an Esc the browser kept for itself opened the menu
  let endAt = 0; // when the end-of-fight screen shows (a moment after someone falls)
  const klass = () => csClass(d.klass);

  // How wide the aim is right now, in radians.
  const moving = () => Math.hypot((keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) + stick.dx, (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) - stick.dy) > 0.05;
  const spreadNow = () => {
    const k = klass();
    let s = k.scope && zoom > 0.95 ? 0 : k.spread + bloom;
    if (!p.ground) s += CS_AIR_SPREAD;
    else if (moving()) s += k.scope && zoom > 0.95 ? CS_MOVE_SPREAD * 0.5 : CS_MOVE_SPREAD;
    return s;
  };
  const fov = () => CS_FOV / (1 + ((klass().scope || 1) - 1) * zoom);

  // ---- menus: main, class, settings, and the end of a fight ----
  const showClassBtn = () => { classBtn.textContent = klass().name; };
  // Start Test or Fight: a fresh round in that arena, then pick a class.
  const startMode = mode => {
    retired = true; // this screen's loop stops now (the new one may take a moment to appear)
    Object.assign(d, csModeState(mode, settings.stealer), { menu: 'class' });
    api.rerender(); // rebuilds the screen (the arena differs: Fight has no dummy)
  };
  const pips = n => h('span', { className: 'cs-pips', 'aria-label': `${n} out of 5` },
    [1, 2, 3, 4, 5].map(i => h('span', { className: i <= n ? 'on' : '' })));
  const openMenu = which => {
    if (!which && (!d.mode || d.over)) which = d.over ? 'end' : 'main'; // nothing to go back to
    else if (!which && !d.started) which = 'class'; // the round starts with Fight
    d.menu = which || null;
    menu.hidden = !which;
    help.hidden = !!which || document.pointerLockElement === canvas;
    if (which) {
      firing = false;
      scoped = false;
      keys.clear();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }
    menu.dataset.menu = which || '';
    const item = (label, note, run, extra = {}) => h('button', { type: 'button', className: 'cs-mode', onclick: run, ...extra },
      h('span', { className: 'cs-mode-name' }, label), h('span', { className: 'cs-mode-note' }, note));
    if (which === 'main') {
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Card Shooter'),
        h('div', { className: 'cs-modes' },
          d.mode && !d.over && d.started ? item('Resume', `Back to ${d.mode === 'fight' ? 'the duel' : d.mode === 'stealer' ? 'Card Stealer' : 'testing'}.`, () => openMenu(null), { 'data-mode': 'resume' }) : null,
          item('Test', 'Practice in the arena with a target dummy.', () => startMode('test'), { 'data-mode': 'test' }),
          item('Play', 'A duel, or Card Stealer.', () => openMenu('play'), { 'data-mode': 'play' }),
          item('How to move', 'Jumping, sliding and dodging.', () => openMenu('moves'), { 'data-mode': 'moves' }),
          item('Settings', 'Look sensitivity and the crosshair.', () => openMenu('settings'), { 'data-mode': 'settings' }),
          item('Exit', 'Leave Card Shooter.', () => { retired = true; leaveGame(); }, { 'data-mode': 'exit' })),
      );
      const first = menu.querySelector('.cs-mode');
      if (first) first.focus({ preventScroll: true });
    } else if (which === 'play') {
      // Play: the games against enemies.
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Play'),
        h('div', { className: 'cs-modes' },
          item('Duel', 'Face one enemy from the other side of the arena.', () => startMode('fight'), { 'data-mode': 'fight' }),
          item('Card Stealer', 'Steal 4 card stacks by answering your flash cards at them, past 5 enemies.', () => openMenu('stealer-setup'), { 'data-mode': 'stealer' })),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('main') }, 'Back')),
      );
      menu.querySelector('.cs-mode').focus({ preventScroll: true });
    } else if (which === 'stealer-setup') {
      // Card Stealer's rules, set before the game starts (kept for next time).
      const sr = settings.stealer;
      const choice = (label, options, get, set) => {
        const group = h('div', { className: 'cs-seg', role: 'group', 'aria-label': label },
          options.map(([value, name]) => h('button', {
            type: 'button', className: 'cs-seg-btn', 'data-value': String(value), 'aria-pressed': String(get() === value),
            onclick: e => {
              set(value);
              group.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
              csSaveSettings(settings);
            },
          }, name)));
        return h('div', { className: 'cs-set-row' }, h('span', {}, label), group);
      };
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Card Stealer'),
        h('p', { className: 'cs-end-note' }, 'Steal all 4 card stacks to win. At a stack, answer flash cards right to take it (they don’t have to be in a row). 5 enemies roam the map, and everyone comes back after a knockout.'),
        h('div', { className: 'cs-stealer-set' },
          choice('Cards per stack', [[5, '5'], [10, '10']], () => sr.need, v => { sr.need = v; }),
          choice('Answer by', [['choice', 'Multiple choice'], ['flip', 'Flip the card']], () => sr.answer, v => { sr.answer = v; }),
          choice('Knocked out', [[false, 'Keep everything'], [true, 'Enemies can retake']], () => sr.retake, v => { sr.retake = v; })),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('play') }, 'Back'),
          h('button', { type: 'button', className: 'primary cs-continue', onclick: () => startMode('stealer') }, 'Continue')),
      );
      menu.querySelector('.cs-continue').focus({ preventScroll: true });
    } else if (which === 'moves') {
      const key = (pc, phone) => coarse ? phone : pc;
      const tip = (name, how) => h('li', {}, h('strong', {}, name), ' ', how);
      menu.replaceChildren(
        h('h3', {}, 'How to move'),
        h('ul', { className: 'cs-moves' },
          tip('Slide.', key('Press C while moving.', 'Tap Slide while moving.') + ' You shoot forward fast and low, slowing down as you go. You can’t steer a slide: it goes the way you were moving. End it any time with ' + key('C', 'Slide') + ' again, or by jumping (you jump right out of it).'),
          tip('Crouch.', key('Press C while standing still', 'Tap Slide while standing still') + ' to crouch: lower and slower. Press it again to stand.'),
          tip('Jump.', key('Press Space.', 'Tap Jump.') + ' You keep full control in the air: strafe, turn or stop just as on the ground.'),
          tip('Dodge.', 'Jump while strafing to the side: you’re harder to hit in the air.'),
          tip('Easy timing.', 'A jump still works just after you run off an edge, and one pressed just before you land happens as you touch down.'),
          tip('Abilities.', 'Pick one with your class. Dash (' + key('Shift or Q', 'Ability') + '): a burst the way you look, up included. Magic Jump (' + key('Shift or Q', 'Ability') + '): throw a card at the floor or a wall near you and its burst flings you away from it. Double Jump (' + key('Space', 'Jump') + ' in the air): a second full jump in a new direction.')),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => openMenu('main') }, 'Back')),
      );
      menu.querySelector('button').focus({ preventScroll: true });
    } else if (which === 'end' && stealer) {
      d.endShown = true;
      const secs = Math.round(d.fightTime), time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'You stole every stack!'),
        h('p', { className: 'cs-end-note' }, `Time ${time}. ${d.right} of ${d.right + d.wrong} cards right. Knocked out ${d.knockouts === 1 ? 'once' : `${d.knockouts} times`}.`),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => startMode('stealer') }, 'Play again'),
          h('button', { type: 'button', onclick: () => openMenu('main') }, 'Main menu')),
      );
      menu.querySelector('button').focus({ preventScroll: true });
    } else if (which === 'end') {
      d.endShown = true;
      const won = d.over === 'win';
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, won ? 'You win!' : 'Knocked out'),
        h('p', { className: 'cs-end-note' }, won
          ? `You beat the enemy in ${Math.round(d.fightTime)} seconds with ${d.myHp} health left.`
          : `The enemy had ${d.enemy.hp} of ${CS_ENEMY_HP} health left.`),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => startMode('fight') }, 'Duel again'),
          h('button', { type: 'button', onclick: () => openMenu('main') }, 'Main menu')),
      );
      menu.querySelector('button').focus({ preventScroll: true });
    } else if (which === 'class') {
      menu.replaceChildren(
        h('h3', {}, 'Choose your class'),
        h('p', { className: 'cs-class-hint' }, 'Pick a class and a movement ability, then Fight.'),
        h('div', { className: 'cs-classes' }, CS_CLASSES.map(c => h('button', {
          type: 'button',
          className: 'cs-class' + (c.id === d.klass ? ' chosen' : ''),
          'data-class': c.id,
          onclick: () => pick(c.id),
        },
        h('span', { className: 'cs-class-name' }, c.name, h('span', { className: 'cs-kind' }, c.kind)),
        h('span', { className: 'cs-stat' }, h('span', {}, 'Throwing speed'), pips(c.speed)),
        h('span', { className: 'cs-stat' }, h('span', {}, 'Damage'), h('strong', {}, String(c.damage))),
        h('span', { className: 'cs-class-note' }, c.note)))),
        h('h4', { className: 'cs-ability-title' }, 'Movement ability'),
        h('div', { className: 'cs-abilities', role: 'group', 'aria-label': 'Movement ability' }, CS_ABILITIES.map(a => h('button', {
          type: 'button',
          className: 'cs-ability-opt',
          'data-ability': a.id,
          'aria-pressed': String(a.id === d.ability),
          onclick: () => pickAbility(a.id),
        },
        h('span', { className: 'cs-ability-opt-name' }, a.name),
        h('span', { className: 'cs-ability-opt-key' }, abilityKeys(a) + (a.cooldown ? ` · ${a.cooldown} s cooldown` : ' · no cooldown')),
        h('span', { className: 'cs-class-note' }, a.note)))),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary cs-fight', onclick: () => fightNow() }, 'Fight')),
      );
      const chosen = menu.querySelector('.cs-class.chosen');
      if (chosen) chosen.focus({ preventScroll: true });
    } else if (which === 'settings') {
      renderSettings();
    } else {
      canvas.focus({ preventScroll: true });
    }
  };
  // How to use an ability, in words.
  const abilityKeys = a => a.id === 'double' ? (coarse ? 'Jump in the air' : 'Space in the air') : (coarse ? 'Ability button' : 'Shift or Q');
  const showAbility = () => {
    const a = csAbility(d.ability);
    abilityHud.querySelector('.cs-ability-name').textContent = a.name;
    abilityHud.querySelector('.cs-ability-key').textContent = coarse ? '' : (a.id === 'double' ? 'Space ×2' : 'Shift / Q');
    abilityBtn.textContent = a.id === 'magic' ? 'Magic' : a.name;
    abilityBtn.hidden = !coarse || a.id === 'double';
  };
  // Choosing an ability keeps the menu open (a class still has to be picked to play).
  const pickAbility = id => {
    d.ability = id;
    abilityCool = 0;
    try { localStorage.setItem(CS_ABILITY_KEY, id); } catch {}
    menu.querySelectorAll('.cs-ability-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ability === id)));
    showAbility();
  };
  // Choosing a class only marks it; Fight starts (or goes back to) the round.
  const pick = id => {
    d.klass = id;
    cooldown = 0;
    bloom = 0;
    try { localStorage.setItem(CS_CLASS_KEY, id); } catch {}
    showClassBtn();
    menu.querySelectorAll('.cs-class').forEach(b => b.classList.toggle('chosen', b.dataset.class === id));
  };
  const fightNow = () => { d.started = true; openMenu(null); };
  menuBtn.addEventListener('click', () => openMenu(d.menu === 'main' ? null : 'main'));
  classBtn.addEventListener('click', () => openMenu(d.menu === 'class' ? null : 'class'));
  settingsBtn.addEventListener('click', () => openMenu(d.menu === 'settings' ? null : 'settings'));
  showClassBtn();
  showAbility();

  function renderSettings() {
    const st = settings, ch = st.ch;
    const preview = csCrosshairEl();
    const save = () => {
      csSaveSettings(st);
      csStyleCrosshair(preview, ch, 0);
      csStyleCrosshair(crosshair, ch, 0);
    };
    const slider = (label, get, set, min, max, step, fmt) => {
      const out = h('output', {}, fmt(get()));
      const input = h('input', {
        type: 'range', min, max, step, value: get(), 'aria-label': label,
        oninput: () => { set(Number(input.value)); out.textContent = fmt(get()); save(); },
      });
      return h('label', { className: 'cs-set-row' }, h('span', {}, label), input, out);
    };
    const toggle = (label, get, set) => {
      const input = h('input', { type: 'checkbox', checked: get(), onchange: () => { set(input.checked); save(); } });
      return h('label', { className: 'cs-set-row cs-check' }, h('span', {}, label), input);
    };
    const styles = h('div', { className: 'cs-seg', role: 'group', 'aria-label': 'Crosshair style' },
      [['cross', 'Cross'], ['dot', 'Dot'], ['circle', 'Circle']].map(([id, name]) => h('button', {
        type: 'button', className: 'cs-seg-btn', 'aria-pressed': String(ch.style === id),
        onclick: e => {
          ch.style = id;
          styles.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
          save();
        },
      }, name)));
    const custom = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(ch.color) ? ch.color : '#fffafa', 'aria-label': 'Custom crosshair color' });
    const colors = h('div', { className: 'cs-colors' },
      CS_CH_COLORS.map(c => h('button', {
        type: 'button', className: 'cs-color', style: `background:${c}`, 'aria-label': c, 'aria-pressed': String(ch.color.toLowerCase() === c.toLowerCase()),
        onclick: () => setColor(c),
      })),
      custom);
    const setColor = c => {
      ch.color = c;
      colors.querySelectorAll('.cs-color').forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('aria-label').toLowerCase() === c.toLowerCase())));
      save();
    };
    custom.addEventListener('input', () => setColor(custom.value));
    const times = v => `${v.toFixed(2)}×`;
    menu.replaceChildren(
      h('h3', {}, 'Settings'),
      h('div', { className: 'cs-settings' },
        h('section', {},
          h('h4', {}, 'Looking'),
          slider('Sensitivity', () => st.sens, v => { st.sens = v; }, 0.1, 3, 0.05, times),
          slider('Zoomed sensitivity', () => st.scopedSens, v => { st.scopedSens = v; }, 0.1, 2, 0.05, times),
          toggle('Invert up and down', () => st.invert, v => { st.invert = v; }),
        ),
        h('section', {},
          h('h4', {}, 'Crosshair'),
          h('div', { className: 'cs-ch-preview' }, preview),
          h('div', { className: 'cs-set-row' }, h('span', {}, 'Style'), styles),
          h('div', { className: 'cs-set-row' }, h('span', {}, 'Color'), colors),
          slider('Size', () => ch.size, v => { ch.size = v; }, 2, 30, 1, v => `${v}`),
          slider('Thickness', () => ch.thick, v => { ch.thick = v; }, 1, 6, 0.5, v => `${v}`),
          slider('Gap', () => ch.gap, v => { ch.gap = v; }, 0, 15, 1, v => `${v}`),
          slider('Opacity', () => ch.opacity, v => { ch.opacity = v; }, 0.2, 1, 0.05, v => `${Math.round(v * 100)}%`),
          toggle('Center dot', () => ch.dot, v => { ch.dot = v; }),
          toggle('Dark outline', () => ch.outline, v => { ch.outline = v; }),
          toggle('Grow with spread', () => ch.dynamic, v => { ch.dynamic = v; }),
        ),
      ),
      h('div', { className: 'cs-menu-actions' },
        h('button', { type: 'button', className: 'secondary', onclick: () => {
          Object.assign(settings, JSON.parse(JSON.stringify(CS_DEFAULTS)), { stealer: settings.stealer }); // (Card Stealer's rules live on its own screen)
          csSaveSettings(settings);
          csStyleCrosshair(crosshair, settings.ch, 0);
          renderSettings();
        } }, 'Reset to defaults'),
        h('button', { type: 'button', className: 'primary', onclick: () => openMenu(d.mode && !d.over ? null : 'main') }, 'Done'),
      ),
    );
    save();
  }

  // ---- throwing ----
  const flick = () => {
    hand.classList.remove('throw');
    void hand.getBoundingClientRect(); // restart the animation
    hand.classList.add('throw');
  };
  const view = () => {
    const pitch = d.pitch;
    const f = [Math.sin(d.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(d.yaw) * Math.cos(pitch)];
    const right = CS_VEC.norm(CS_VEC.cross(f, [0, 1, 0]));
    const up = CS_VEC.cross(right, f);
    return { eye: [p.x, p.y + (p.eyeH || CS_EYE), p.z], f, right, up };
  };
  const throwCard = () => {
    const k = klass();
    cooldown = k.interval;
    const { eye, f, right, up } = view();
    // The card leaves somewhere inside the spread cone around the crosshair.
    const spread = spreadNow(), a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
    const dir = CS_VEC.norm(CS_VEC.add(CS_VEC.add(f, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a))));
    const hit = csRay(eye, dir, solids, throwTargets());
    const at = CS_VEC.add(eye, dir, hit.t);
    const foe = typeof hit.what === 'number' ? foes[hit.what] : null;
    if (foe) {
      if (foe.dodgeIn > 0.4 && Math.random() < 0.35) foe.dodgeIn = 0.15 + Math.random() * 0.25; // flinch into a dodge
      foe.alert = 4; foe.lastX = p.x; foe.lastZ = p.z; // now it's after you
    }
    if (hit.what === 'dummy' || foe) {
      const dealt = csHitDummy(foe || d.dummy, k.damage, dir);
      if (dealt) damageNumber(dealt, at, k.damage >= 100);
    }
    bloom = Math.min(k.maxSpread - k.spread, bloom + k.bloom);
    // The card you see starts at the hand (or the middle when zoomed) and flies to where the hit landed.
    const from = zoom > 0.5 ? CS_VEC.add(CS_VEC.add(eye, up, -0.15), f, 0.4)
      : CS_VEC.add(CS_VEC.add(CS_VEC.add(eye, right, 0.28), up, -0.26), f, 0.45);
    addCard(from, at, dir, foe ? 'enemy' : hit.what, CS_CARD_SPEED * (k.scope ? 2 : 1), d.yaw, null);
    flick();
  };
  // A card you can see, flying from `from` to `at` (where the ray along `dir` hit `what`).
  // It sticks in walls, crates and the floor for a while; one that hit someone disappears.
  const addCard = (from, at, dir, what, speed, yaw, color) => {
    const dist = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    const to = what ? CS_VEC.add(at, dir, what === 'floor' ? 0 : -0.04) : at; // poke out of a surface
    if (what === 'floor') to[1] = 0.004;
    cards.push({ from, to, t: 0, dur: Math.max(0.04, dist / speed), spin: 0, yaw, color, stuck: false, sticks: what === 'solid' || what === 'floor' });
    if (cards.length > 80) cards.shift();
  };
  // An enemy throws. A hit costs you health and flashes the view red (and closes a flash card).
  const enemyThrow = (shot, e) => {
    const hit = csRay(shot.eye, shot.dir, solids, [{ id: 'player', boxes: csPlayerBox(p, p.crouch || !!p.slide) }]);
    const at = CS_VEC.add(shot.eye, shot.dir, hit.t);
    if (hit.what === 'player') {
      d.myHp = Math.max(0, d.myHp - shot.damage);
      hurt.classList.remove('on');
      void hurt.offsetWidth; // restart the flash
      hurt.classList.add('on');
      if (quiz) closeQuiz();
    }
    addCard(shot.from, at, shot.dir, hit.what, CS_CARD_SPEED * 0.8, e.yaw, enemyColor);
  };
  // A press throws right away (so a quick tap counts); automatic classes keep throwing while held.
  const startFiring = () => {
    if (d.over || retired || d.downT > 0) return;
    firing = true;
    if (cooldown === 0) throwCard();
  };

  // ---- movement abilities ----
  // What a card can hit besides the world: the dummy, or the enemies that are up.
  const throwTargets = () => {
    const targets = [];
    if (!foes.length && d.dummy.state === 'up') targets.push({ id: 'dummy', boxes: csPlace(CS_DUMMY_HITBOXES, CS_DUMMY_AT.x, 0, CS_DUMMY_AT.z) });
    foes.forEach((e, i) => { if (e.state === 'up') targets.push({ id: i, boxes: csPlace(CS_ENEMY_HITBOX, e.x, e.y, e.z) }); });
    return targets;
  };
  // Magic Jump: a gold card flies at the crosshair and bursts when it reaches something in range.
  const throwMagic = () => {
    const { eye, f, right, up } = view();
    const hit = csRay(eye, f, solids, throwTargets());
    const boom = hit.what !== null && hit.t <= CS_MAGIC_RANGE;
    const to = CS_VEC.add(eye, f, boom ? Math.max(0, hit.t - 0.05) : CS_MAGIC_RANGE);
    const from = CS_VEC.add(CS_VEC.add(CS_VEC.add(eye, right, 0.28), up, -0.26), f, 0.45);
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    magics.push({ from, to, t: 0, dur: Math.max(0.03, dist / CS_MAGIC_SPEED), boom, spin: 0 });
    flick();
  };
  // The burst flings you (no one else) away from it: harder the nearer you are, always a bit
  // upward. The sideways part fades over CS_BOOST_S; you can steer on top of it.
  const burst = at => {
    const el = h('div', { className: 'cs-boom' });
    wrap.append(el);
    booms.push({ el, at, born: now });
    for (let i = 0; i < 8; i++) { // card shards flying out
      const a = i / 8 * Math.PI * 2;
      addCard(at, CS_VEC.add(at, [Math.cos(a) * 1.4, 0.6 + (i % 3) * 0.3, Math.sin(a) * 1.4]), [0, 1, 0], null, 9, a, [1, 0.78, 0.25]);
    }
    if (d.downT > 0) return;
    const center = [p.x, p.y + (p.eyeH || CS_EYE) * 0.55, p.z];
    const off = CS_VEC.add(center, at, -1), dist = Math.hypot(...off);
    if (dist > CS_MAGIC_RADIUS) return;
    const away = dist > 1e-3 ? off.map(v => v / dist) : [0, 1, 0];
    const dir = CS_VEC.norm([away[0], away[1] + 0.6, away[2]]);
    const push = CS_MAGIC_PUSH * (1 - 0.5 * dist / CS_MAGIC_RADIUS);
    p.vy = Math.min(CS_MAGIC_UP, dir[1] * push);
    p.ground = false;
    p.boost = { vx: dir[0] * push, vz: dir[2] * push, t: 0, dur: CS_BOOST_S };
    p.slide = null; p.crouch = false; p.dash = null;
  };

  // ---- Card Stealer: stacks, flash cards, news ----
  const stackColor = st => st.owner === 'player' ? accent : st.owner === 'enemy' ? enemyColor : [0.72, 0.69, 0.71];
  const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  // The stack you're close enough to take cards from (one you don't hold yet), or null.
  const stackHere = () => {
    if (!stealer || d.downT > 0 || d.over) return null;
    let best = null;
    d.stacks.forEach(st => { if (st.owner !== 'player' && flatDist(p, st) < CS_STEALER.reach && (!best || flatDist(p, st) < flatDist(p, best))) best = st; });
    return best;
  };
  let newsUntil = 0;
  const news = (text, kind = '') => {
    banner.textContent = text;
    banner.className = 'cs-banner' + (kind ? ` ${kind}` : '');
    banner.hidden = false;
    newsUntil = now + 2.4;
  };
  // The cards come up in a shuffled order, all of them before any repeats.
  let queue = [], lastCard = null;
  const nextCard = () => {
    if (!queue.length) {
      queue = shuffle(api.cards);
      if (queue.length > 1 && queue[queue.length - 1] === lastCard) queue.unshift(queue.pop());
    }
    lastCard = queue.pop();
    return lastCard;
  };
  const plain = t => String(t ?? '').trim();
  // The flash card at a stack: { stack, card, choices (multiple choice) or flipped (flip),
  // picked, result: null | 1 | 0, until (when the next card comes up) }.
  let quiz = null;
  // Closing returns to the game. When the player closed it (×, E or Esc) the mouse is taken
  // again for looking, where the browser allows that; otherwise a click on the view does it.
  const closeQuiz = (byPlayer = false) => {
    quiz = null; quizBox.hidden = true; quizBox.replaceChildren();
    if (byPlayer && !coarse && canvas.requestPointerLock && document.pointerLockElement !== canvas && !d.menu) {
      try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {}
    }
    help.hidden = document.pointerLockElement === canvas || !!d.menu || coarse;
    if (!d.menu) canvas.focus({ preventScroll: true });
  };
  const openQuiz = st => {
    const card = nextCard();
    const backs = [...new Set(api.cards.map(c => plain(c.back)).filter(b => b && b !== plain(card.back)))];
    // Multiple choice needs other answers to choose from; with too few, the card is flipped instead.
    const choices = d.rules.answer === 'choice' && backs.length >= 1
      ? shuffle([plain(card.back), ...shuffle(backs).slice(0, 3)]) : null;
    const first = !quiz;
    quiz = { stack: st, card, choices, flipped: false, picked: null, result: null, until: 0 };
    drawQuiz();
    // The card fills much of the screen and frees the mouse to click an answer (without
    // opening the menu, as losing the mouse otherwise would).
    if (first && document.pointerLockElement === canvas) document.exitPointerLock();
    help.hidden = true;
  };
  const answerQuiz = (result, picked = null) => {
    if (!quiz || quiz.result !== null) return;
    quiz.result = result;
    quiz.picked = picked;
    quiz.until = now + (result ? 0.55 : 1.5);
    api.mark(quiz.card.id, result);
    if (result) { d.right++; quiz.stack.count++; } else d.wrong++;
    drawQuiz();
  };
  const flipQuiz = () => { if (quiz && !quiz.choices && quiz.result === null) { quiz.flipped = !quiz.flipped; drawQuiz(); } };
  const kbd = text => coarse ? null : h('kbd', {}, text);
  function drawQuiz() {
    if (!quiz) return;
    const { stack: st, card, choices, flipped, result } = quiz;
    const n = d.stacks.indexOf(st) + 1;
    const head = h('div', { className: 'cs-quiz-head' },
      h('span', {}, `Stack ${n} · ${st.count} of ${d.rules.need}`),
      h('button', { type: 'button', className: 'cs-quiz-close', 'aria-label': 'Close the card and go back to the game', title: 'Back to the game (E or Esc)', onclick: () => closeQuiz(true) }, '×'));
    const face = h('div', { className: 'cs-quiz-face' }, ...richText(!choices && flipped ? card.back : card.front));
    let rows;
    if (choices) {
      rows = h('div', { className: 'cs-choices' }, choices.map((c, i) => {
        const right = c === plain(card.back);
        return h('button', {
          type: 'button',
          className: 'cs-choice' + (result !== null && right ? ' right' : '') + (result === 0 && quiz.picked === i ? ' wrong' : ''),
          disabled: result !== null,
          onclick: () => answerQuiz(right ? 1 : 0, i),
        }, kbd(String(i + 1)), h('span', {}, ...richText(c)));
      }));
    } else if (!flipped) {
      rows = h('div', { className: 'cs-choices one' }, h('button', { type: 'button', className: 'cs-choice', onclick: flipQuiz }, kbd('F'), h('span', {}, 'Flip')));
    } else {
      rows = h('div', { className: 'cs-choices two' },
        h('button', { type: 'button', className: 'cs-choice got', disabled: result !== null, onclick: () => answerQuiz(1) }, kbd('1'), h('span', {}, 'I got it')),
        h('button', { type: 'button', className: 'cs-choice missed', disabled: result !== null, onclick: () => answerQuiz(0) }, kbd('2'), h('span', {}, 'I missed it')));
    }
    quizBox.className = 'cs-quiz' + (result === 1 ? ' right' : result === 0 ? ' wrong' : '');
    quizBox.replaceChildren(head, h('div', { className: 'cs-quiz-side' }, !choices && flipped ? 'Back' : 'Front'), face, rows,
      coarse ? null : h('p', { className: 'cs-quiz-keys' }, choices ? 'Click an answer or press 1–4. Esc, E or × goes back to the game.'
        : (flipped ? 'Press 1 if you got it, 2 if you missed it. ' : 'Press F to flip. ') + 'Esc, E or × goes back to the game.'));
    quizBox.hidden = false;
  }
  // After an answer shows for a moment: the stack is stolen, or the next card comes up.
  const stepQuiz = () => {
    if (!quiz) return;
    if (quiz.stack.owner === 'player' || flatDist(p, quiz.stack) > CS_STEALER.reach + 1) { closeQuiz(); return; }
    if (quiz.result === null || now < quiz.until) return;
    const st = quiz.stack;
    if (st.count >= d.rules.need) {
      st.owner = 'player'; st.count = d.rules.need; st.retake = 0;
      closeQuiz();
      const mine = d.stacks.filter(x => x.owner === 'player').length;
      if (mine === d.stacks.length) { d.over = 'win'; endAt = now + 1.4; firing = false; news('Every stack is yours!', 'good'); }
      else news(`Stack stolen! ${mine} of ${d.stacks.length}`, 'good');
    } else openQuiz(st);
  };
  const toggleQuiz = () => {
    if (quiz) { closeQuiz(true); return; }
    const st = stackHere();
    if (st) openQuiz(st);
  };
  stealBtn.addEventListener('click', e => { e.preventDefault(); if (!d.menu) toggleQuiz(); });
  // Where an enemy walks when it isn't after you: somewhere new on the map, now and then; or,
  // when enemies may retake stacks, to a stack you hold, to stand beside it.
  const goalFor = e => {
    const held = d.stacks.filter(st => st.owner === 'player');
    if (e.goal && e.goal.hold && !(d.rules.retake && held.includes(e.goal.stack))) e.goal = null;
    e.goalT -= 1 / 60;
    if (e.goal && (e.goal.hold || (flatDist(e, e.goal) > 1.2 && e.goalT > 0))) return e.goal;
    if (d.rules.retake && held.length && Math.random() < 0.6) {
      const st = held[Math.floor(Math.random() * held.length)];
      const side = Math.random() < 0.5;
      e.goal = side ? { x: st.x - Math.sign(st.x) * 2.3, z: st.z, hold: true, stack: st } : { x: st.x, z: st.z - Math.sign(st.z) * 2.7, hold: true, stack: st };
      return e.goal;
    }
    const A = CS_STEALER.size - 4;
    for (let tries = 0; tries < 30; tries++) {
      const x = (Math.random() * 2 - 1) * A, z = (Math.random() * 2 - 1) * A;
      if (csFreeSpot(solids, x, z, 1)) { e.goal = { x, z }; break; }
    }
    e.goalT = 14; // give up on a goal it can't reach
    return e.goal || { x: e.x, z: e.z };
  };
  // A spot to (re)appear: of `spots`, the one farthest from `others` (and clear).
  const farthest = (spots, others) => spots.reduce((best, s) => {
    const near = others.length ? Math.min(...others.map(o => flatDist(o, s))) : 0;
    return near > best.near ? { s, near } : best;
  }, { s: spots[0], near: -1 }).s;
  const upFoes = () => foes.filter(e => e.state === 'up');

  // ---- damage numbers ----
  const damageNumber = (amount, at, big) => {
    const el = h('div', { className: 'cs-dmg' + (big ? ' big' : '') }, String(amount));
    wrap.append(el);
    numbers.push({ el, at: CS_VEC.add(at, [(Math.random() - 0.5) * 0.3, 0.1, 0]), born: now });
  };

  // ---- sizing ----
  const fit = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr)), hgt = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; }
  };

  // ---- looking ----
  const turn = (dx, dy, base) => {
    const zoomed = 1 / (1 + ((klass().scope || 1) - 1) * zoom); // slower when zoomed in
    const s = base * settings.sens * (zoom > 0 ? zoomed * settings.scopedSens : 1);
    d.yaw += dx * s;
    d.pitch = Math.max(-1.5, Math.min(1.5, d.pitch - dy * s * (settings.invert ? -1 : 1)));
  };

  // ---- keyboard ----
  const playing = () => document.pointerLockElement === canvas || wrap.contains(document.activeElement) || wrap.classList.contains('expanded');
  const onKeyDown = e => {
    if (!playing() || document.querySelector('.overlay')) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.key !== 'Escape') return;
    if (e.key === 'Escape') {
      if (d.menu === 'end') return;
      if (quiz && !d.menu) { e.preventDefault(); closeQuiz(true); return; }
      if (performance.now() - escMenuAt < 400) return; // the same Esc already opened the menu
      if (d.menu === 'stealer-setup') { e.preventDefault(); openMenu('play'); return; }
      if (d.menu === 'moves' || d.menu === 'play' || (d.menu === 'settings' && !d.mode) || (d.menu === 'class' && !d.started)) { e.preventDefault(); openMenu('main'); return; }
      if (d.menu) { e.preventDefault(); openMenu(null); return; }
      // (Esc with the mouse free opens the menu.)
      if (d.mode && document.pointerLockElement !== canvas) { e.preventDefault(); openMenu('main'); return; }
    }
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyQ') && !e.metaKey && !e.ctrlKey) {
      if (!e.repeat && !d.menu) abilityPressed = true; return; // Dash or Magic Jump
    }
    if (e.code === 'KeyV' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); if (!d.menu && klass().scope) scoped = true; return; } // hold to zoom, like right click
    if (e.code === 'KeyC' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); if (!e.repeat && !d.menu) crouchPressed = true; return; }
    if (stealer && !d.menu && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.code === 'KeyE') { e.preventDefault(); if (!e.repeat) toggleQuiz(); return; }
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
      if (quiz && digit) {
        e.preventDefault();
        const i = Number(digit[1]) - 1;
        if (quiz.choices) { if (i < quiz.choices.length) answerQuiz(quiz.choices[i] === plain(quiz.card.back) ? 1 : 0, i); }
        else if (quiz.flipped && i < 2) answerQuiz(i === 0 ? 1 : 0);
        return;
      }
      if (quiz && e.code === 'KeyF') { e.preventDefault(); if (!e.repeat) flipQuiz(); return; }
    }
    if (e.code === 'KeyM' && !e.metaKey && !e.ctrlKey && d.mode && !d.over) { e.preventDefault(); openMenu(d.menu === 'class' ? null : 'class'); return; }
    const k = CS_KEYS[e.code];
    if (!k || d.menu) return;
    e.preventDefault();
    if (k === 'jump') { if (!e.repeat) jumpBuffer = CS_BUFFER; } else keys.add(k);
  };
  const onKeyUp = e => { if (e.code === 'KeyV') scoped = false; const k = CS_KEYS[e.code]; if (k) keys.delete(k); };
  const onBlur = () => { keys.clear(); firing = false; scoped = false; };

  // ---- mouse ----
  const onMouseMove = e => {
    if (document.pointerLockElement !== canvas) return;
    turn(e.movementX, e.movementY, CS_MOUSE_SPEED);
  };
  const onLockChange = () => {
    const locked = document.pointerLockElement === canvas;
    wrap.classList.toggle('locked', locked);
    help.hidden = locked || !!d.menu || !!quiz;
    if (!locked) { keys.clear(); firing = false; scoped = false; }
    if (!locked && quiz) return; // the flash card freed the mouse on purpose
    // While playing, the browser takes the first Esc to free the mouse (the page never sees
    // that key press), so losing the mouse that way opens the menu, as Esc should.
    if (!locked && !d.menu && !d.over && !retired && canvas.isConnected) { openMenu('main'); escMenuAt = performance.now(); }
  };
  const onMouseUp = e => {
    if (e.button === 0) firing = false;
    if (e.button === 2) scoped = false;
  };

  // ---- touch (and mouse) on the view ----
  // Mouse buttons come through mousedown, which (unlike pointerdown) fires for a second button
  // pressed while the first is held: throwing while holding the zoom.
  canvas.addEventListener('mousedown', e => {
    canvas.focus({ preventScroll: true });
    if (d.menu || quiz) return;
    if (document.pointerLockElement === canvas) {
      if (e.button === 0) startFiring();
      else if (e.button === 2 && klass().scope) scoped = true;
      return;
    }
    if (e.button === 0 && canvas.requestPointerLock) {
      const r = canvas.requestPointerLock();
      if (r && r.catch) r.catch(() => {});
    }
  });
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return; // (see mousedown)
    canvas.focus({ preventScroll: true });
    if (d.menu) return;
    e.preventDefault();
    help.hidden = true;
    try { canvas.setPointerCapture(e.pointerId); } catch {} // (keeps the drag when the finger slides off)
    const r = canvas.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 2 && stick.id === null) {
      Object.assign(stick, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
      stickBase.hidden = false;
      stickBase.style.left = `${e.clientX - r.left}px`;
      stickBase.style.top = `${e.clientY - r.top}px`;
      stickBase.firstChild.style.transform = '';
    } else {
      looks.set(e.pointerId, [e.clientX, e.clientY]);
    }
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId === stick.id) {
      const max = 50;
      let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0;
      const len = Math.hypot(dx, dy);
      if (len > max) { dx *= max / len; dy *= max / len; }
      stick.dx = dx / max; stick.dy = dy / max;
      stickBase.firstChild.style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (looks.has(e.pointerId)) {
      const [lx, ly] = looks.get(e.pointerId);
      turn(e.clientX - lx, e.clientY - ly, CS_TOUCH_SPEED);
      looks.set(e.pointerId, [e.clientX, e.clientY]);
    }
  });
  const release = e => {
    if (e.pointerId === stick.id) { stick.id = null; stick.dx = stick.dy = 0; stickBase.hidden = true; }
    looks.delete(e.pointerId);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  jumpBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) jumpBuffer = CS_BUFFER; });
  slideBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) crouchPressed = true; });
  abilityBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) abilityPressed = true; });
  // On a phone the scope is a toggle button.
  scopeBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) scoped = !scoped; });
  // On a phone the deck is the throw button: tap, or hold to keep throwing.
  if (coarse) {
    handBox.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) { help.hidden = true; startFiring(); } });
    const stopFiring = () => { firing = false; };
    handBox.addEventListener('pointerup', stopFiring);
    handBox.addEventListener('pointercancel', stopFiring);
    handBox.addEventListener('pointerleave', stopFiring);
    handBox.addEventListener('contextmenu', e => e.preventDefault());
  }

  // The game fills the browser window (not the browser's own full screen mode), with the
  // page behind it kept from scrolling. Exit in the main menu leaves it.
  wrap.classList.add('expanded');
  document.documentElement.classList.add('cs-expanded');

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('pointerlockchange', onLockChange);
  window.addEventListener('blur', onBlur);
  const stop = () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('pointerlockchange', onLockChange);
    window.removeEventListener('blur', onBlur);
    // (A new round's view may already be up; only let the page scroll again when none is.)
    if (![...document.querySelectorAll('.cs-wrap.expanded')].some(w => w !== wrap)) document.documentElement.classList.remove('cs-expanded');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  };

  // ---- the loop ----
  let last = null;
  const frame = ts => {
    if (retired || !canvas.isConnected) { stop(); gfx.dispose(); return; } // left the game screen (or it was rebuilt)
    const dt = last === null ? 0 : Math.min(0.05, (ts - last) / 1000);
    last = ts;
    now += dt;
    fit();
    const k = klass();

    // Moving. Wanted direction, relative to where the player faces: x = right, z = forward.
    let mx = 0, mz = 0;
    const out = d.downT > 0; // knocked out (Card Stealer), waiting to come back
    if (!d.menu && !d.over && !out) {
      mx = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) + stick.dx;
      mz = (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) - stick.dy;
    }
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    mx *= CS_STRAFE; // sideways is a bit slower
    const speed = (p.crouch ? CS_CROUCH_SPEED : CS_WALK) * (zoom > 0.5 ? 0.55 : 1); // m/s, slower while zoomed in
    const sin = Math.sin(d.yaw), cos = Math.cos(d.yaw);
    const wx = (mx * cos + mz * sin), wz = (mx * sin - mz * cos); // the held direction, in the world

    // C: slide when moving on the ground, end a slide, or crouch / stand up.
    if (crouchPressed && !d.menu && !d.over && !out) {
      if (p.slide) p.slide = null;
      else if (p.ground && len > 0.1) {
        const l = Math.hypot(wx, wz);
        p.slide = { x: wx / l, z: wz / l, t: 0 };
        p.crouch = false;
      } else p.crouch = !p.crouch;
    }
    crouchPressed = false;
    if (jumpBuffer > 0 && !d.menu && !d.over && !out) {
      if (csJump(p)) { jumpBuffer = 0; p.slide = null; p.crouch = false; } // a jump ends a slide (and a crouch)
      else if (d.ability === 'double' && !p.ground && !p.usedDouble && !p.dash) {
        // Double Jump: a full jump from mid air, heading wherever you steer now.
        p.vy = CS_JUMP; p.usedDouble = true; p.boost = null; jumpBuffer = 0;
      }
    }
    jumpBuffer = Math.max(0, jumpBuffer - dt);
    // Dash or Magic Jump, when off cooldown.
    abilityCool = Math.max(0, abilityCool - dt);
    if (abilityPressed && !d.menu && !d.over && !out && abilityCool === 0 && d.ability !== 'double') {
      if (d.ability === 'dash') {
        const { f } = view();
        p.dash = { x: f[0], y: f[1], z: f[2], t: 0 };
        p.slide = null; p.crouch = false; p.boost = null;
      } else throwMagic();
      abilityCool = csAbility(d.ability).cooldown;
    }
    abilityPressed = false;
    // A slide goes its own way (held keys don't steer it), slowing from CS_SLIDE_SPEED to CS_SLIDE_END.
    let vx = wx * speed, vz = wz * speed, slideSpeed = 0;
    if (p.slide) {
      p.slide.t += dt;
      const k01 = Math.min(1, p.slide.t / CS_SLIDE_S);
      slideSpeed = CS_SLIDE_SPEED + (CS_SLIDE_END - CS_SLIDE_SPEED) * k01 * (2 - k01); // eases out
      vx = p.slide.x * slideSpeed; vz = p.slide.z * slideSpeed;
    }
    // A fling's extra speed, fading (faster once you've landed).
    if (p.boost) {
      p.boost.t += dt * (p.ground && p.boost.t > 0.08 ? 2.5 : 1);
      const left = Math.max(0, 1 - p.boost.t / p.boost.dur), fade = left * left;
      vx += p.boost.vx * fade; vz += p.boost.vz * fade;
      if (left <= 0) p.boost = null;
    }
    // A dash goes straight the way you looked (gravity held off), then eases out.
    if (p.dash) {
      p.dash.t += dt;
      vx = p.dash.x * CS_DASH_SPEED; vz = p.dash.z * CS_DASH_SPEED;
      p.vy = p.dash.y * CS_DASH_SPEED + CS_GRAVITY * dt;
      if (p.dash.t >= CS_DASH_S) {
        p.boost = { vx: vx * 0.45, vz: vz * 0.45, t: 0, dur: 0.3 };
        p.vy = Math.max(0, p.dash.y) * CS_DASH_SPEED * 0.35;
        p.dash = null;
      }
    }
    const foeBoxes = e => csPlace(CS_ENEMY_HITBOX, e.x, e.y, e.z);
    const upNow = upFoes();
    const moved = csStep(p, upNow.length ? solids.concat(...upNow.map(foeBoxes)) : solids, vx, vz, dt);
    if (p.slide && (p.slide.t >= CS_SLIDE_S || !p.ground || moved < slideSpeed * dt * 0.3)) p.slide = null; // done, off an edge, or hit something
    if (p.ground) p.usedDouble = false;
    // Stay inside the arena (a dash or fling could otherwise clear the outer walls).
    const edge = (solids.size || CS_ARENA) - CS_RADIUS - 0.01;
    p.x = Math.max(-edge, Math.min(edge, p.x)); p.z = Math.max(-edge, Math.min(edge, p.z));
    // The view lowers when crouched or sliding, smoothly.
    const eyeTo = p.crouch || p.slide ? CS_CROUCH_EYE : CS_EYE;
    p.eyeH = (p.eyeH || CS_EYE) + (eyeTo - (p.eyeH || CS_EYE)) * Math.min(1, dt * 14);

    // Fight: the enemy acts; the round ends when one of you is down.
    if (fight && !d.menu && !d.over) {
      d.fightTime += dt;
      const blockers = solids.concat(csPlayerBox(p, false));
      const shot = csStepEnemy(d.enemy, p, solids, blockers, dt);
      if (shot) enemyThrow(shot, d.enemy);
      if (d.enemy.state !== 'up') { d.over = 'win'; endAt = now + CS_FALL_S + 0.6; }
      else if (d.myHp <= 0) { d.over = 'lose'; endAt = now + 0.9; firing = false; }
    }
    // Card Stealer: five enemies roam; anyone knocked out comes back after a moment.
    if (stealer && !d.menu && !d.over) {
      d.fightTime += dt;
      const brain = { sight: CS_STEALER.sight, ignore: out, goal: goalFor };
      foes.forEach(e => {
        if (e.state === 'up') {
          const others = upNow.filter(o => o !== e).map(foeBoxes);
          const blockers = solids.concat(out ? [] : csPlayerBox(p, false), ...others);
          const shot = csStepEnemy(e, p, solids, blockers, dt, brain);
          if (shot && !out) enemyThrow(shot, e);
        } else if (e.state === 'down' && (e.downFor += dt) >= CS_STEALER.enemyBack) {
          const at = farthest(CS_STEALER.enemies, [p]);
          Object.assign(e, csNewEnemy({ ...at, yaw: Math.atan2(-at.x, at.z) }, csRandomEnemyClass())); // a new class each time
        }
      });
      // Enemies can take back a stolen stack by standing at it (when the rules allow).
      if (d.rules.retake) {
        d.stacks.forEach(st => {
          if (st.owner !== 'player') return;
          const guarded = upFoes().some(e => flatDist(e, st) < CS_STEALER.reach);
          st.retake = guarded ? st.retake + dt : Math.max(0, st.retake - dt * 0.5);
          if (st.retake >= CS_STEALER.retake) {
            st.owner = 'enemy'; st.count = 0; st.retake = 0;
            news('An enemy took back a stack!', 'bad');
          }
        });
      }
      // You: knocked out at 0 health, back after a few seconds where enemies are fewest.
      if (!out && d.myHp <= 0) {
        d.downT = CS_STEALER.respawn; d.knockouts++;
        closeQuiz(); firing = false; scoped = false; p.slide = null; p.crouch = false;
      } else if (out && (d.downT -= dt) <= 0) {
        d.downT = 0;
        const at = farthest(CS_STEALER.player, upFoes());
        Object.assign(p, { x: at.x, y: 0, z: at.z, vy: 0, ground: true, slide: null, crouch: false });
        d.yaw = Math.atan2(-at.x, at.z); d.pitch = 0; d.myHp = CS_PLAYER_HP;
      }
      stepQuiz();
    }
    if (d.over && !d.endShown && now >= endAt) openMenu('end');

    // Zooming (only the sniper has a scope).
    const wantZoom = scoped && !!k.scope && !d.menu;
    zoom = Math.max(0, Math.min(1, zoom + (wantZoom ? dt : -dt) / 0.15));
    scopeBtn.hidden = !coarse || !k.scope;
    scopeBtn.setAttribute('aria-pressed', String(scoped));
    scope.hidden = zoom < 0.9;
    wrap.classList.toggle('zoomed', zoom >= 0.9);
    wrap.classList.toggle('no-cross', !!k.scope); // the sniper only aims through its scope

    // Throwing, and spread settling back.
    cooldown = Math.max(0, cooldown - dt);
    if (firing && cooldown === 0 && !d.menu && !d.over && k.auto) throwCard();
    if (!firing || !k.auto) bloom = Math.max(0, bloom - dt * k.maxSpread * 4);
    reload.hidden = cooldown === 0 || k.interval < 0.6; // only the slow throwers need to see it fill
    if (!reload.hidden) reload.firstChild.style.width = `${(1 - cooldown / k.interval) * 100}%`;

    // The dummy and the cards.
    const D = CS_DUMMY_AT;
    const items = [['world', CS_MAT.identity()]];
    if (!foes.length) {
      const lean = csStepDummy(d.dummy, dt), ax = d.dummy.axis;
      items.push(['dummy', CS_MAT.multiply(CS_MAT.translate(D.x, 0, D.z), CS_MAT.rotate(ax[0], ax[1], ax[2], lean))]);
    }
    for (const e of foes) {
      // An enemy: body turned to its yaw, leaning when hit or falling; legs swing as it walks.
      const lean = d.menu ? csStepDummy(e, 0) : csStepDummy(e, dt), ax = e.axis;
      const base = CS_MAT.chain(CS_MAT.translate(e.x, e.y, e.z), CS_MAT.rotate(ax[0], ax[1], ax[2], lean), CS_MAT.rotate(0, 1, 0, Math.PI - e.yaw));
      const swing = Math.sin(e.stride) * 0.6 * e.legs;
      items.push(['enemy', base, enemyColor]);
      items.push(['leg', CS_MAT.chain(base, CS_MAT.translate(-0.15, 0.85, 0), CS_MAT.rotate(1, 0, 0, swing)), enemyColor]);
      items.push(['leg', CS_MAT.chain(base, CS_MAT.translate(0.15, 0.85, 0), CS_MAT.rotate(1, 0, 0, -swing)), enemyColor]);
    }
    if (stealer) for (const st of d.stacks) items.push(['stack', CS_MAT.translate(st.x, CS_STEALER.dais, st.z), stackColor(st)]);
    for (let i = cards.length - 1; i >= 0; i--) {
      const c = cards[i];
      if (!c.stuck) {
        c.t += dt;
        c.spin += dt * 26;
        if (c.t >= c.dur) {
          if (!c.sticks) { cards.splice(i, 1); continue; }
          c.stuck = true;
          c.until = now + CS_STUCK_S;
        }
      } else if (now >= c.until) { cards.splice(i, 1); continue; }
      const t = Math.min(1, c.t / c.dur);
      const at = CS_VEC.add(c.from, CS_VEC.add(c.to, c.from, -1), t);
      items.push(['card', CS_MAT.chain(CS_MAT.translate(...at), CS_MAT.rotate(0, 1, 0, -c.yaw + c.spin), CS_MAT.rotate(1, 0, 0, 0.08)), c.color]);
    }

    for (let i = magics.length - 1; i >= 0; i--) {
      const m = magics[i];
      if (!d.menu) { m.t += dt; m.spin += dt * 30; }
      if (m.t >= m.dur) { magics.splice(i, 1); if (m.boom) burst(m.to); continue; }
      const at = CS_VEC.add(m.from, CS_VEC.add(m.to, m.from, -1), m.t / m.dur);
      items.push(['card', CS_MAT.chain(CS_MAT.translate(...at), CS_MAT.rotate(0, 1, 0, m.spin), CS_MAT.rotate(1, 0, 0, 0.4)), [1, 0.78, 0.25]]);
    }

    const { eye, f } = view();
    const vp = gfx.draw(eye, f, items, fov());

    // The crosshair widens with the spread (how far from the middle a card may land, in pixels).
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const spreadPx = Math.tan(spreadNow()) / Math.tan(fov() * Math.PI / 360) * ch / 2;
    csStyleCrosshair(crosshair, settings.ch, Math.max(0, spreadPx - 1));

    // Overlays placed over the 3D view: health bars over the dummy or the enemies (on the big
    // map, only enemies you can see), and the damage numbers.
    (foes.length ? foes : [d.dummy]).forEach((target, i) => {
      const head = foes.length ? [target.x, target.y + 2.25, target.z] : [D.x, 2.2, D.z];
      let top = target.state === 'up' ? csProject(vp, head, cw, ch) : null;
      if (top && stealer) {
        const span = Math.hypot(head[0] - eye[0], head[1] - eye[1], head[2] - eye[2]);
        if (span > 45 || csRay(eye, CS_VEC.norm(CS_VEC.add(head, eye, -1)), solids).t < span - 0.3) top = null;
      }
      const bar = bars[i];
      bar.hidden = !top;
      if (top) {
        bar.style.transform = `translate(${top.x}px, ${top.y}px) translate(-50%, -100%)`;
        bar.firstChild.style.width = `${target.hp / target.max * 100}%`;
      }
      const kind = kinds[i];
      if (kind) {
        kind.hidden = !top;
        if (top) {
          kind.textContent = (CS_ENEMY_CLASSES[target.klass] || CS_ENEMY_CLASSES.poker).kind;
          kind.style.transform = `translate(${top.x}px, ${top.y - 9}px) translate(-50%, -100%)`;
        }
      }
    });
    if (stealer) {
      // Each stack's label (seen through walls, so you can find them): how far along you are.
      d.stacks.forEach((st, i) => {
        const tag = tags[i], at = csProject(vp, [st.x, CS_STEALER.dais + CS_STACK_H + 0.9, st.z], cw, ch);
        tag.hidden = !at || (quiz && quiz.stack === st); // (the open card shows it)
        if (tag.hidden) return;
        tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
        const dist = Math.round(flatDist(p, st));
        tag.className = 'cs-stack-tag' + (st.owner ? ` ${st.owner}` : '');
        tag.firstChild.textContent = st.owner === 'player' ? (st.retake > 0 ? 'Being taken back!' : 'Yours')
          : `${st.owner === 'enemy' ? 'Taken back · ' : ''}${st.count}/${d.rules.need} · ${dist} m`;
        const bar = tag.lastChild;
        bar.hidden = st.owner === 'player' ? st.retake <= 0 : st.count === 0;
        bar.firstChild.style.width = `${(st.owner === 'player' ? st.retake / CS_STEALER.retake : st.count / d.rules.need) * 100}%`;
      });
      const mine = d.stacks.filter(st => st.owner === 'player').length;
      stealHud.replaceChildren(h('span', {}, `Stacks ${mine}/${d.stacks.length}`),
        ...d.stacks.map(st => h('span', { className: 'cs-pip' + (st.owner ? ` ${st.owner}` : '') })));
      // At a stack: how to take a card.
      const here = !quiz && !d.menu ? stackHere() : null;
      prompt.hidden = !here || coarse;
      if (here) prompt.replaceChildren(h('kbd', {}, 'E'), ` Steal a card (${here.count}/${d.rules.need})`);
      stealBtn.hidden = !here || !coarse;
      quizBox.classList.toggle('behind', !!d.menu);
      downBox.hidden = !out;
      if (out) downBox.lastChild.textContent = `Back in ${Math.ceil(d.downT)}`;
      if (!banner.hidden && now >= newsUntil) banner.hidden = true;
    }
    if (fight || stealer) {
      myHp.querySelector('.cs-me-fill').style.width = `${d.myHp / CS_PLAYER_HP * 100}%`;
      myHp.querySelector('.cs-me-num').textContent = String(d.myHp);
      myHp.classList.toggle('low', d.myHp <= 30);
    }
    for (let i = booms.length - 1; i >= 0; i--) {
      const b = booms[i];
      if (now - b.born > 0.45) { b.el.remove(); booms.splice(i, 1); continue; }
      const s = csProject(vp, b.at, cw, ch);
      b.el.hidden = !s;
      if (s) b.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    }
    // The ability's cooldown (or whether the double jump is used up).
    {
      const a = csAbility(d.ability);
      const ready = a.cooldown ? abilityCool === 0 : !(p.usedDouble && !p.ground);
      abilityHud.classList.toggle('ready', ready);
      abilityHud.classList.toggle('raised', !myHp.hidden);
      abilityHud.lastChild.firstChild.style.width = `${a.cooldown ? (1 - abilityCool / a.cooldown) * 100 : ready ? 100 : 0}%`;
      abilityBtn.classList.toggle('cooling', !ready);
    }
    for (let i = numbers.length - 1; i >= 0; i--) {
      const n = numbers[i], age = (now - n.born) * 1000;
      if (age > CS_DMG_MS) { n.el.remove(); numbers.splice(i, 1); continue; }
      const s = csProject(vp, CS_VEC.add(n.at, [0, age / CS_DMG_MS * 0.5, 0]), cw, ch);
      n.el.hidden = !s;
      if (s) n.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    }

    // The hand bobs while walking.
    const walking = len > 0.05 && p.ground && !p.slide;
    bob += walking ? dt * 10 : 0;
    const amp = walking ? 1 : 0;
    handBox.style.transform = `translate(${Math.sin(bob) * 5 * amp}px, ${Math.abs(Math.cos(bob)) * 6 * amp + (p.ground ? 0 : -6)}px)`;

    requestAnimationFrame(frame);
  };
  openMenu(d.menu || null);
  requestAnimationFrame(frame);
}

GAMES.push({
  id: 'cardshooter',
  label: 'Card Shooter',
  note: 'Throw cards in a first person arena: practice, fight an enemy, or steal card stacks by answering your cards.',
  minCards: 1,
  render: csRender,
});
