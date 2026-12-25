// Card Shooter: a first person 3D arena where you throw playing cards. A pixel art deck sits in
// the bottom right of the view. Each class throws like a kind of gun (SMG, sniper, AR): how
// often, how hard, how accurately. A practice dummy stands in the arena:
// it has CS_DUMMY_HP health, falls over at 0 and gets back up. Damage numbers pop in where a card hits
// (the moment it's thrown) and fade out. A settings menu sets look sensitivity and the crosshair.
//   Computer: click the view to take the mouse, then click to throw (hold to keep throwing with
//             the SMG and AR); right click or V (hold) zooms the sniper. WASD or the arrow keys move,
//             the mouse looks, Space jumps, C slides (when moving) or crouches, Shift or Q
//             uses the movement ability (Dash or Magic Jump; Double Jump is Space in the air),
//             M opens the class menu, Esc opens the main menu (and lets go of the mouse).
//   Phone:    drag on the left side to move (a stick appears under your thumb), drag on the
//             right side to look, tap the deck to throw, Jump jumps, Slide slides, Scope
//             zooms the sniper.
// Modes: Test (a dummy), and under Play: Duel (one enemy; 'fight' in the code) and Card Stealer (a castle
// on three levels, with tunnels, ground and walls: steal three card stacks by answering flash cards at them,
// past roaming enemies (5, or 1 to 10 as set), who drop health packs; E at a stack shows a card, 1-4 answers it, F flips it;
// walk into a ladder to climb it), and Capture the Card (the same castle with seven flags made of cards:
// answer flash cards at a flag to capture it, enemies capture by standing at one; each side scores a point a
// second per flag held, and the most points after 3 or 5 minutes wins).
// A thrown card flies so you can see it, but the hit counts the moment it leaves your hand.
// Drawn with plain WebGL (no libraries) so it works offline. Registered in GAMES (see games.js).

// =====================================================================
// Classes
// =====================================================================

// Each class throws like a kind of gun. interval is the shot cooldown: the seconds between
// throws (shown in the class menu). Aim: a card leaves within `spread` radians of the crosshair; each
// throw adds `bloom` (up to maxSpread), which settles back when you stop. auto: hold to keep
// throwing. Every class aims down sights (hold right click or V): `ads` is how far it zooms in,
// tightening its spread; scope: the sniper's scope instead (zooms further, no crosshair). head: damage for a hit to the head (else damage).
// ammo: throws before a reload (R, or on its own when empty), which takes `reload` seconds.
// look: how the deck is held and what flies (damage is per throw, whatever it looks like):
//   twin   two half decks, one in each hand, throwing from each in turn (52 = a deck in all)
//   double one deck, two cards at once in a thicker shot (26 throws = 52 cards)
//   brick  one thick deck held pointing out like a barrel, firing 8 cards at once as a block
const CS_ADS_TIGHT = 0.6; // aiming down sights takes this share off the spread
const CS_SPREAD_K = 0.4;  // every weapon's spread (moving, jumping and the shotgun's cone too; the bots' too), times this
const CS_CLASSES = [
  {
    id: 'speed', name: 'Speed Dealer', kind: 'SMG', damage: 10, head: 12,
    interval: 0.06, auto: true, spread: 0.01, bloom: 0.003, maxSpread: 0.035, ads: 1.25,
    ammo: 52, reload: 1.2, look: 'twin',
    note: 'Sprays cards like an SMG from a half deck in each hand. Hold to throw; the spray widens a little the longer you hold.',
  },
  {
    id: 'heavy', name: 'Heavy Handed Player', kind: 'Sniper', damage: 75, head: 150,
    interval: 1.5, auto: false, spread: 0, bloom: 0, maxSpread: 0, scope: 4,
    ammo: 6, reload: 1.8, look: 'brick',
    note: 'A sniper: a thick deck that fires 8 cards at once per click, dead on. No crosshair: zoom in (hold right click or V, or tap Scope) to aim.',
  },
  {
    id: 'poker', name: 'Poker Face', kind: 'AR', damage: 15, head: 18,
    interval: 0.1, auto: true, spread: 0.002, bloom: 0.002, maxSpread: 0.018, ads: 1.4,
    ammo: 26, reload: 1.3, look: 'double',
    note: 'An AR: two cards per throw, very accurate, drifts slightly if you hold it.',
  },
  {
    id: 'deliberate', name: 'Deliberate Dealer', kind: 'Rifle', damage: 22, head: 25,
    interval: 0.2, auto: true, spread: 0.002, bloom: 0.002, maxSpread: 0.018, ads: 1.6,
    ammo: 26, reload: 1.8, look: 'double',
    note: 'A heavier AR: slower throws that hit harder, and a longer reload.',
  },
  {
    id: 'counter', name: 'Card Counter', kind: 'Semi-auto', damage: 35, head: 50,
    interval: 0.3, auto: false, spread: 0.001, bloom: 0.004, maxSpread: 0.012, ads: 1.8,
    ammo: 12, reload: 1.5, look: 'double',
    note: 'A semi-auto rifle: one hard-hitting throw per click, precise, with twelve throws before a reload.',
  },
  {
    // (a shotgun: `pellets` cards at once, inside a cone `cone` radians wide around the aim)
    id: 'pickup', name: 'Fifty-Two Pickup', kind: 'Shotgun', damage: 14, head: 17, pellets: 8, cone: 0.075,
    interval: 0.85, auto: false, spread: 0, bloom: 0, maxSpread: 0, ads: 1.3,
    ammo: 6, reload: 2.1, look: 'fan',
    note: 'A shotgun: 8 cards fan out in your hand and all fly at once, 14 damage each. Deadly up close; far away, most miss. Six throws before a reload.',
  },
  {
    // (a burst rifle: each click throws `burst` cards, `gap` s apart; `interval` is the wait after)
    id: 'quads', name: 'Four of a Kind', kind: 'Burst', damage: 18, head: 25, burst: 4, gap: 0.07,
    interval: 0.42, auto: false, spread: 0.002, bloom: 0.003, maxSpread: 0.012, ads: 1.6,
    ammo: 24, reload: 1.6, look: 'fan',
    note: 'A burst rifle: each click, a fan of 4 cards flies out one after another, 18 damage each, precise. Six bursts before a reload.',
  },
];
const CS_MOVE_SPREAD = 0.015, CS_AIR_SPREAD = 0.03; // extra spread while moving / in the air
// The hurt window: just after a hit lands on someone (you, an enemy, a teammate), hits from
// anyone else are ignored this long, so many cards at once don't all stack. Shorter than the
// quickest throws (0.06 s), and one thrower's own cards always count (a stream, Spread Hand).
const CS_HURT_GUARD = 0.05;
const CS_STEADY_S = 0.3; // the first card after this long without throwing goes dead on the crosshair (no spread)
const CS_CLASS_KEY = 'carduretor_shooter_class';
const csClass = id => CS_CLASSES.find(c => c.id === id) || CS_CLASSES[0];

// Movement abilities, picked below the classes. Dash and Magic Jump are used with Shift or Q
// (the Ability button on a phone) and then need `cooldown` seconds; Double Jump is a second
// jump in the air, once per jump.
const CS_ABILITIES = [
  { id: 'dash', name: 'Dash', cooldown: 2.5, note: 'A quick burst the way you’re looking, even straight up.' },
  { id: 'magic', name: 'Magic Jump', cooldown: 3.5, note: 'Throw a card that bursts where it lands and flings you away from it: fast at first, easing back to normal.' },
  { id: 'double', name: 'Double Jump', cooldown: 0, note: 'You move 20% faster. Jump again in the air to go higher and head a new way, keeping your speed (a slide jump’s too). Once per jump.' },
];
const CS_ABILITY_KEY = 'carduretor_shooter_ability';
// Combat boosts, picked below the movement abilities: something thrown or set off at once with F
// (the Boost button on a phone), like a movement ability, then `cooldown` seconds before the next.
// Lobbed ones arc (and go off where they land); the rest fly straight. Their numbers: CS_CB.
const CS_COMBAT = [
  { id: 'burst', name: 'Card Burst', cooldown: 12, note: 'Lob a bundle of cards that bursts just after it lands, catching everyone within 7 m: up to 45 damage, less toward the edge, and it knocks enemies back.' },
  { id: 'spread', name: 'Spread Hand', cooldown: 9, note: 'Fan out 7 cards at once in a wide cone, 14 damage each: deadly up close, most miss far away. Uses none of your deck.' },
  { id: 'wall', name: 'Card Wall', cooldown: 16, toggle: true, note: 'Put up a big standing card as a wall right where you look (or a few meters ahead, if you look farther off). Cards, people and eyes don’t get through. It stays until you press it again to take it back, so you can put it somewhere else: one at a time, no cooldown.' }, // (toggle: yours has no cooldown; the bots' still do)
  { id: 'glare', name: 'Glare', cooldown: 15, note: 'Shoot out a shiny card that flashes a moment later (or when it hits something). Enemies that can see the flash lose track of you for 2.5 s. Look away: it blinds you too if you\'re looking at it.' },
  { id: 'sticky', name: 'Sticky Ace', cooldown: 11, note: 'Throw an ace that sticks where it lands. On an enemy it pops right away; on a wall or the floor it waits like a mine and pops when an enemy comes near: 50 damage up close, 20 at the edge.' },
  { id: 'smoke', name: 'Smoke Shuffle', cooldown: 15, note: 'Lob a deck that bursts into a cloud of card dust for 6 s. No one can see through it.' },
  { id: 'heal', name: 'Healing Whirl', cooldown: 20, note: 'Lob a deck that spins up a green whirl of cards 8 m across for 5 s: everyone inside heals 7 health every half second, enemies too, so keep them out.' },
  { id: 'hurricane', name: 'Card Hurricane', cooldown: 20, note: 'Lob a deck that spins up a whirl of cards 8 m across for 4 s: 12 damage every half second to each enemy inside.' },
  { id: 'radar', name: 'Card Radar', cooldown: 16, note: 'Send out a pulse that finds every enemy within 40 m: for 5 s their health bars show through walls, outlined in red, so you know where they are.' },
];
const CS_CB = {
  lob: 17, lobUp: 4, gravity: 20, fly: 40, // m/s: lobbed throws (plus some upward) and straight ones (Card Burst's: burst.lob, farther)
  burst: { radius: 7, max: 45, min: 15, fuse: 0.5, push: 10, lob: 24 },
  spread: { cards: 7, cone: 0.13, damage: 14, head: 18 },
  wall: { width: 4.2, height: 3.15, thick: 0.5, time: 5, range: 20, reach: 14, near: 2, fallback: 4 }, // (yours goes where you look, up to `reach` m, at least `near` m off; looking farther, `fallback` m ahead) // (time: how long a bot's stands; yours stays until you take it back)
  glare: { radius: 22, time: 2.5, speed: 24, fuse: 0.7 }, // (it flies out at `speed` and goes off after `fuse` s, or sooner on what it hits)
  sticky: { fuse: 0.35, arm: 0.5, trigger: 2.5, life: 25, damage: 50, splash: 20, radius: 3 }, // (fuse: from tripping to popping; a mine waits up to `life` s; whoever trips it is in its reach)
  smoke: { radius: 3.5, time: 6 },
  heal: { radius: 4, time: 5, every: 0.5, amount: 7 }, // (Healing Whirl: a Card Hurricane that heals everyone in it, either side)
  hurricane: { radius: 4, time: 4, every: 0.5, damage: 12 },
  radar: { range: 40, time: 5 }, // (an enemy's tells its whole side where you are)
};
const CS_CB_LOBBED = new Set(['burst', 'smoke', 'hurricane', 'heal']);
const CS_HEAL_GREEN = [0.3, 0.85, 0.45]; // (Healing Whirl's cards and ground)
const CS_COMBAT_KEY = 'carduretor_shooter_combat';
// Powers: one small buff that's always on, picked with the rest of the loadout (one at a time).
const CS_POWERS = [
  { id: 'shark', name: 'Card Shark', kind: 'Lifesteal', note: 'You heal 15% of the damage your throws deal.' },
  { id: 'sharp', name: 'Sharp Eye', kind: 'Damage', note: 'Your hits deal 20% more damage, and headshots 30% more.' },
  { id: 'thick', name: 'Thick Deck', kind: 'Health', note: '100 more health: 250 instead of 150.' },
  { id: 'hands', name: 'Fast Hands', kind: 'Reload', note: 'Reloads take half the time, and you throw 20% faster.' },
  { id: 'quiet', name: 'Soft Step', kind: 'Stealth', note: 'Enemies hear your footsteps only half as far away, and you move 20% faster and jump 20% higher.' },
];
const CS_POWER_KEY = 'carduretor_shooter_power';
const csPower = id => CS_POWERS.find(a => a.id === id) || CS_POWERS[0];
const csCombat = id => CS_COMBAT.find(a => a.id === id) || CS_COMBAT[0];
const csAbility = id => CS_ABILITIES.find(a => a.id === id) || CS_ABILITIES[2];
const CS_DASH_SPEED = 26, CS_DASH_S = 0.25;  // m/s; how long the burst lasts (about 6.5 m, then easing out)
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
  scale(x, y, z) { const m = CS_MAT.identity(); m[0] = x; m[5] = y; m[10] = z; return m; },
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
  scale: (a, k) => a.map(x => x * k),
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
};

const CS_HEX = hex => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x8a7f86;
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};

// The enemies' color: red, or blue when the class color is already reddish.
const csEnemyColor = accent => Math.hypot(accent[0] - 0.8, accent[1] - 0.2, accent[2] - 0.2) < 0.45 ? [0.2, 0.42, 0.85] : [0.8, 0.2, 0.18];

// =====================================================================
// The world (no DOM): solid boxes the player bumps into and stands on
// =====================================================================

const CS_ARENA = 24;      // the floor runs from -CS_ARENA to CS_ARENA on x and z
const CS_WALL_H = 4;
const CS_EYE = 1.6;       // eye height above the feet
const CS_RADIUS = 0.35;   // how wide the player is
const CS_STEP = 0.4;      // ledges this low are stepped up onto
// Juggernaut: its body is CS_JUG.size times as big (to the eye and to cards), with CS_JUG.hp times
// the health, moving at CS_JUG.speed of the usual pace, and more accurate (CS_JUG.aim). Bodies carry size (1 when not set).
const CS_JUG = { size: 3, hp: 30, speed: 0.75, radius: 0.6, aim: 0.45 }; // (aim: its spread is this share of the usual)
const csSize = b => (b && b.size) || 1;
const csRad = b => (csSize(b) > 1 ? CS_JUG.radius : CS_RADIUS); // (narrower than its size would make it, so it still fits between blocks)
// A bot crouched (e.low, 0 standing to 1 down: Genius bots behind cover) is this much lower
// (its body, head and eyes; its legs bend to fit).
const CS_BOT_CROUCH = 0.5;
// A Genius bot's map of you (and of itself): 4 m cells, 2 m a level.
const csGKey = (x, y, z) => `${Math.round(x / 4)},${Math.round(y / 2)},${Math.round(z / 4)}`;
const csLow = b => ((b && b.low) || 0) * CS_BOT_CROUCH * csSize(b);
const csEyeY = b => 1.7 * csSize(b) - csLow(b); // a bot's eyes, above its feet
// Movement, shared by the player and the enemy. Gravity is strong so jumps are quick and
// snappy (a jump lasts about 0.65 s).
const CS_WALK = 8, CS_JUMP = 8.6, CS_GRAVITY = 26; // (a jump rises about 1.4 m: one block, CS_BLOCK, is an easy jump up)
const CS_DOUBLE_JUMP = 10.5; // a double jump's second rises about 2.1 m: from the top of the first, about 3.5 m, so a Card Wall (3.15 m) is an easy hop
const CS_DOUBLE_FAST = 1.2; // Double Jump: you move this much faster (on foot and in the air)
const CS_STRAFE = 0.85; // moving sideways is a bit slower than forward and back
// Crouching (C while standing still) and sliding (C while moving). A slide shoots you along the
// way you were moving, fast at first and slowing down; you can't steer it. It ends by itself,
// on running into something or off an edge, or at once with C again or a jump (which jumps).
const CS_CROUCH_EYE = 1.0, CS_CROUCH_SPEED = 4;
const CS_SLIDE_SPEED = 14, CS_SLIDE_END = 9, CS_SLIDE_S = 0.8; // m/s at the start and end (faster than walking, 8); seconds
const CS_STAND_H = 1.8, CS_CROUCH_H = 1.2; // how tall you are to cards
const CS_START = { x: 0, z: 4 };                     // Test: the player starts here, facing the dummy
const CS_FIGHT_PLAYER = { x: 0, z: 29, yaw: 0 };       // Duel: the two ends of its arena (see csDuelWorld)
const CS_FIGHT_ENEMY = { x: 0, z: -29, yaw: Math.PI };
const CS_DUMMY_AT = { x: 0, z: -4 };
const CS_DUMMY_HP = 150;

// Card Stealer: a castle map (see csStealerWorld) with three large card stacks. Answer `need`
// flash cards right at a stack (not necessarily in a row) to steal it; steal all three to win.
// Enemies (5 unless set otherwise, up to 10) roam the map; you and they come back after being
// knocked out, in your bases.
const CS_STEALER = {
  size: 48,        // the map runs from -48 to 48
  ground: 4,       // the three levels: the tunnels' floor is at 0, the ground at this height (the
  roof: 3.4,       //   tunnels' roofs are this high, under it), and the castle walls, towers and
  wall: 10,        //   sky bridges are walked on at this height (6 m, four blocks, over the ground)
  // The stacks, toward the middle: in the big fort's yard, in the chamber under its north west
  // corner, and on top of its south east tower.
  stacks: [{ x: 0, y: 4, z: 0, where: 'Ground' }, { x: -12, y: 0, z: -12, where: 'Tunnel' }, { x: 13, y: 10, z: 13, where: 'Wall' }],
  // Where you and the enemies (re)appear: the spawn rooms of the two bases, in opposite corners.
  player: [{ x: -44.5, y: 4, z: 44.5 }, { x: -46.5, y: 4, z: 42 }, { x: -42, y: 4, z: 46.5 }, { x: -46.5, y: 4, z: 46.5 }, { x: -42, y: 4, z: 42 }],
  enemies: [{ x: 44.5, y: 4, z: -44.5 }, { x: 46.5, y: 4, z: -42 }, { x: 42, y: 4, z: -46.5 }, { x: 46.5, y: 4, z: -46.5 }, { x: 42, y: 4, z: -42 },
    { x: 44.5, y: 4, z: -42 }, { x: 44.5, y: 4, z: -46.5 }, { x: 42, y: 4, z: -44.5 }, { x: 46.5, y: 4, z: -44.5 }, { x: 43.2, y: 4, z: -43.2 }], // (one each, up to 10)
  rooms: [[-48, 40, -40.6, 48], [40.6, -48, 48, -40]], // the spawn rooms (yours, theirs): x0, z0, x1, z1
  reach: 3.4,      // how near a stack's middle you must be to take cards from it
  sight: 34,       // how far away an enemy notices you
  respawn: 3,      // seconds you're out after a knockout
  enemyBack: 5,    // seconds an enemy stays down
  retake: 6,       // seconds an enemy must stand at a stolen stack to take it back (when allowed)
  search: 15,      // seconds an enemy searches around where it last saw you
  patrol: 30,      // about how long an enemy patrols one stack before moving on to another
  dais: 0.3,       // the stacks stand on low platforms this high
  heal: 35,        // a health pack (dropped by a knocked out enemy) gives back this much
  packLife: 25,    // seconds a health pack stays before it vanishes
};

// Capture the Card: the same castle, with flags (made of cards) spread over it in place of the
// stacks. Answer `need` flash cards at a flag to capture it; an enemy captures one by standing
// at it for `take` seconds. Each side scores `rate` points a second for each flag it holds; the
// side with more points when the time (3 or 5 minutes) runs out wins.
const CS_CAPTURE = {
  flags: [
    { x: 0, y: 4, z: 0, where: 'Yard' }, { x: -12, y: 0, z: -12, where: 'Tunnel' }, { x: 13, y: 10, z: 13, where: 'Tower' },
    { x: -24, y: 4, z: 20, where: 'West field' }, { x: 24, y: 4, z: -20, where: 'East field' },
    { x: -38, y: 10, z: 4, where: 'West tower' }, { x: 38, y: 10, z: -4, where: 'East tower' },
  ],
  take: 6,
  rate: 1,
};
// Team Deathmatch: you and AI teammates (your color) against the enemies on the castle map. Each
// team has `lives` (the same for both); every knockout costs that team one, and the team that
// runs out first loses. Teammates come back in your spawn room, at these spots (the enemies'
// spawn spots turned around to your side: the castle is the same both ways).
const CS_TDM_ALLY_SPOTS = CS_STEALER.enemies.map(e => ({ x: -e.x, y: e.y, z: -e.z }));
// How high a flag's middle is over its platform (lower in the tunnels, under their roof).
const csFlagTop = f => (f.y < 1 ? 2.1 : 2.9);

// Box kinds, for the shader: 0 floor (grid lines), 1 crate (framed), 2 plain (bands every
// meter), 3 target (rings), 4 card (class color back with a white border), 5 plain, no bands,
// 6 castle stone (bricks), 7 earth (grass on top, dark stone at the sides), 8 wood (planks),
// 12 Duel's gray blocks (a grid), 13 cloth in the wearer's side's color (the enemies' coats).
// A box with `ghost` is solid to walk into but not drawn and not hit by cards.
// Crate cover, from standard blocks (CS_BLOCK, each its own crate): mostly a stack three high,
// sometimes a wall of them two wide, now and then a single low one (sometimes with a small crate
// on top). `high` is the most blocks it can be (less under a low roof).
const csCrateShape = (rnd, high = 3) => {
  const k = rnd();
  if (k < 0.55) return { w: 1, d: 1, h: high };
  if (k < 0.8) { const alongX = rnd() < 0.5; return { w: alongX ? 2 : 1, d: alongX ? 1 : 2, h: high }; }
  return { w: 1, d: 1, h: 1, small: rnd() < 0.4 };
};
// Builds shape `sh` with its middle at (x, z), standing on y; color() gives each crate's color.
function csCrates(box, color, x, y, z, sh) {
  const B = CS_BLOCK, x0 = x - sh.w * B / 2, z0 = z - sh.d * B / 2;
  for (let i = 0; i < sh.w; i++) for (let j = 0; j < sh.d; j++) for (let k = 0; k < sh.h; k++) {
    box(x0 + i * B, y + k * B, z0 + j * B, x0 + (i + 1) * B, y + (k + 1) * B, z0 + (j + 1) * B, color(), 1);
  }
  if (sh.small) box(x - 0.45, y + B, z - 0.45, x + 0.45, y + B + 0.9, z + 0.45, color(), 1);
}

function csWorld(accent, { dummy = true, mode = null, rules = null } = {}) {
  if (mode === 'orb') return csOrbWorld(rules && rules.teams === 8 ? 8 : 4);
  if (mode === 'stealer' || mode === 'capture' || mode === 'tdm') return csStealerWorld(accent, mode);
  if (mode === 'fight') return csDuelWorld(accent);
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
    box(x - 0.75, 0, z - 0.75, x + 0.75, 3 * CS_BLOCK, z + 0.75, pillar, 2); // (a block wide, three high)
  }

  // A low stage in the middle of each side to climb onto.
  for (const [x, z] of [[0, -19], [0, 19], [-19, 0], [19, 0]]) {
    const wide = x === 0;
    const hw = wide ? 4 : 1.5, hd = wide ? 1.5 : 4;
    box(x - hw, 0, z - hd, x + hw, 0.35, z + hd, [0.42, 0.39, 0.41], 2);
    box(x - hw * 0.5, 0.35, z - hd * 0.5, x + hw * 0.5, 0.7, z + hd * 0.5, [0.48, 0.45, 0.47], 2);
  }

  // Crate cover (standard blocks, see csCrates), kept away from where the player starts and the line to the dummy.
  const crate = () => { const t = 0.85 + rnd() * 0.2; return [0.66 * t, 0.50 * t, 0.32 * t]; };
  const clear = (x, z, hx, hz) => solids.every(b => x + hx < b.x0 - 0.8 || x - hx > b.x1 + 0.8 || z + hz < b.z0 - 0.8 || z - hz > b.z1 + 0.8);
  let placed = 0;
  for (let tries = 0; placed < 26 && tries < 600; tries++) {
    const x = (rnd() * 2 - 1) * (A - 3), z = (rnd() * 2 - 1) * (A - 3);
    const sh = csCrateShape(rnd), hx = sh.w * CS_BLOCK / 2, hz = sh.d * CS_BLOCK / 2, s = Math.max(hx, hz);
    if (Math.hypot(x, z) < 5 || (Math.abs(x) < 2.5 + s && z < 6 && z > -7) || !clear(x, z, hx, hz)) continue;
    if (Math.hypot(x, z - 22) < 3.5 || Math.hypot(x, z + 22) < 3.5) continue; // (the old Fight spots: kept clear)
    csCrates(box, crate, x, 0, z, sh);
    placed++;
  }
  solids.size = A;
  return solids;
}

// Duel's arena: a 63 x 63 m field built from standard blocks (CS_BLOCK: 1.5 m, the medium crate;
// one is an easy jump up). Cover is shapes of blocks three high (T, 4.5 m): O's (with an arched
// door), L's, H's, T's, U's, pluses, Z's, tables (a top on four legs, to walk under or stand on),
// walls with windows to catch a glimpse through, and tall pillars; with single low blocks here and
// there. Their tops are a second dueling ground, with blocks on top here and there for cover up
// there (a jump of two blocks or less crosses most gaps). To get up: step blocks (one block high:
// a double jump from one reaches the top), two rare stepped ramps (the only way up for bots), or a
// Dash or Magic Jump. Both halves are the same, turned half way round; each end keeps a clear strip
// to spawn in (see csDuelSpot). Everything sits on the block grid, so the shader's seams (every
// 1.5 m) fall where blocks meet.
const CS_BLOCK = 1.5;
// The player's half, a block a character, from the back (row 20, where you start) to the middle
// (row 0); columns run from x = -31.5 (left) to 31.5. The enemies' half is this turned round.
//   # cover, 3 blocks high      @ a platform, 3 high      ^ cover with a block on top (4 high)
//   P a tall pillar, 4 high     n a table top or arch (just the top block, to walk under)
//   w a window (the middle block left out)   o low cover, 1 block   s a step block, 1 block
//   R a ramp (built on its own)  . open
const CS_DUEL_ROWS = [
    '..........................................', // 20
    '..o.#....RR...............................', // 19
    '....###..RR.....................#.....o...', // 18
    '.........RR...................###.........', // 17
    '.#nn#....RR.....oo.........o.....s^###....', // 16
    '.nnnn....@@@......................#..#....', // 15
    '.nnnn....@@@......................#..#....', // 14
    '.#nn#.....................#..o....#..#....', // 13
    '............###^s...oo....#...R...........', // 12
    '............#.............#...R..#......P.', // 11
    '..##.o......#...##.....s##^##.R..#........', // 10
    '..##.o......#.................R.....P.....', // 9
    '..................##w#w##.....#.#.........', // 8
    '...P..........................#.#..s#.....', // 7
    '......####.......#...........s#^#...#.....', // 6
    '.....s#..n...o.s###...........#.#...w.....', // 5
    '......#..#.......#.....P......#.#...#.....', // 4
    '......^###.............................##.', // 3
    '.P............##.#...............o.....#..', // 2
    '...........P.......#nn#....P..........##..', // 1
    '..................snnnn...................', // 0
].reverse();
function csDuelWorld(accent) {
  const B = CS_BLOCK, A = 21 * B, T = 3 * B, WALL_H = 8;
  const solids = [];
  const box = (x0, y0, z0, x1, y1, z1, color) => solids.push({ x0, y0, z0, x1, y1, z1, color, kind: 12 });
  // A box in the player's half and its twin turned round into the enemies' half.
  const pair = (x0, y0, z0, x1, y1, z1, color) => { box(x0, y0, z0, x1, y1, z1, color); box(-x1, y0, -z1, -x0, y1, -z0, color); };
  const wallC = [0.36, 0.34, 0.35], topC = [0.46, 0.44, 0.45], tallC = [0.52, 0.50, 0.51], lowC = [0.58, 0.56, 0.57], stepC = [0.42, 0.40, 0.41], roofC = [0.40, 0.38, 0.39], pillarC = [0.48, 0.46, 0.47];
  // The outer walls (too high to get over).
  box(-A - 1, 0, -A - 1, A + 1, WALL_H, -A, wallC);
  box(-A - 1, 0, A, A + 1, WALL_H, A + 1, wallC);
  box(-A - 1, 0, -A, -A, WALL_H, A, wallC);
  box(A, 0, -A, A + 1, WALL_H, A, wallC);
  // What each character stands for: its boxes, [from, to] in blocks and a color.
  const parts = {
    '#': [[0, 3, tallC]], '@': [[0, 3, topC]], '^': [[0, 3, tallC], [3, 4, lowC]], P: [[0, 4, pillarC]],
    n: [[2, 3, roofC]], w: [[0, 1, tallC], [2, 3, tallC]], o: [[0, 1, lowC]], s: [[0, 1, stepC]],
  };
  // Each row's runs of the same character, as one box each.
  CS_DUEL_ROWS.forEach((row, r) => {
    for (let c = 0; c < row.length;) {
      let e = c;
      while (e + 1 < row.length && row[e + 1] === row[c]) e++;
      for (const [y0, y1, color] of parts[row[c]] || []) pair((c - 21) * B, y0 * B, r * B, (e - 20) * B, y1 * B, (r + 1) * B, color);
      c = e + 1;
    }
  });
  // A ramp: 12 steps 0.375 m high and 0.5 m deep (6 m, four blocks long: gentle enough for anyone to
  // walk up), from x0 to x1 wide, starting at a platform's edge z = from and going down along dir.
  const ramp = (x0, x1, from, dir) => {
    for (let k = 0; k < 12; k++) {
      const za = from + dir * 0.5 * k, zb = from + dir * 0.5 * (k + 1);
      pair(x0, 0, Math.min(za, zb), x1, T - 0.375 * k, Math.max(za, zb), stepC);
      // A low rail along each side of the bottom three steps: you get on at the bottom end (from
      // the side, a body would catch on the step above and stick).
      if (k >= 9) for (const [a0, a1] of [[x0 - 0.2, x0], [x1, x1 + 0.2]]) pair(a0, 0, Math.min(za, zb), a1, T - 0.375 * k + 0.6, Math.max(za, zb), stepC);
    }
  };
  ramp(-18, -15, 24, 1);      // up to the platform at the back, from behind it
  ramp(13.5, 15, 13.5, 1);    // up to the H, from behind it
  return Object.assign(solids, { size: A });
}

// Card Stealer's map: a castle on three levels. Tunnels run through the earth (their floor is 0),
// the ground is on top of it (CS_STEALER.ground), and castle walls, towers and the sky bridges
// between them are walked on higher up (CS_STEALER.wall). Your base is a small fort in one
// corner, the enemies' in the opposite one, each with a spawn room the other side can't get into
// (an invisible barrier in its doors, which stops cards and sight too). A big fort in the middle,
// with walls from it to the other two corners, splits the map into your side and theirs: you get
// across through its yard, a gate in each of those walls, the tunnels, or over the top. Stairs
// join the levels; ladders (walk into one to climb it) and holes down into the tunnels are
// shortcuts. Each side's half is the other's turned half way round, except the tunnels, which
// are mirrored so both bases are as far from the chamber with the tunnel stack.
// A stack is drawn on its own; here it is a `hidden` box: solid to walk into and to cards.
// The returned boxes carry extra lists: ladders (see csLadderAt), deco (drawn but not solid:
// ladder rungs, flag poles) and flags (drawn on their own, in each side's color).
function csStealerWorld(accent, mode = 'stealer') {
  const S = CS_STEALER, A = S.size, G = S.ground, T = S.roof, W = S.wall, GATE = 3.6;
  const solids = [], deco = [], ladders = [], flags = [];
  const tops = [];   // wall and tower tops, which get battlements: { r, color }
  const spans = [];  // bridges (battlements stop where they meet one)
  const clear = [];  // no battlements here (where stairs and ladders come out on top)
  const gates = [];  // the middles of gates and doors (crates keep away)
  const box = (x0, y0, z0, x1, y1, z1, color, kind, extra) => { const b = { x0, y0, z0, x1, y1, z1, color, kind, ...extra }; solids.push(b); return b; };
  const flip = ([x0, z0, x1, z1]) => [-x1, -z1, -x0, -z0]; // the other side's copy (turned half way round)
  const swap = ([x0, z0, x1, z1]) => [z0, x0, z1, x1];     // mirrored across the x = z line
  const mixc = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
  const stone = [0.6, 0.58, 0.54], towerC = [0.54, 0.52, 0.49], grass = [0.42, 0.55, 0.32], wood = [0.52, 0.37, 0.22];
  const side = [mixc(stone, accent, 0.2), mixc(stone, csEnemyColor(accent), 0.2)]; // the bases' stone

  // The earth, on a 1 m grid: 0 earth (solid from 0 up to the ground), 1 tunnel (only a roof
  // under the ground), 2 open (stairwells and holes). Merged into as few boxes as it takes.
  const N = 2 * A, cell = new Uint8Array(N * N);
  const mark = ([x0, z0, x1, z1], v) => {
    for (let i = x0 + A; i < x1 + A; i++) for (let j = z0 + A; j < z1 + A; j++) cell[i * N + j] = v;
  };
  const tunnels = [[-18, -18, -6, -6], [-40, -14, -18, -10], [-40, -14, -36, 30]]; // the chamber, then your way to it
  tunnels.forEach(r => { mark(r, 1); mark(swap(r), 1); });
  const baseStairs = [-40, 30, -36, 37], yardStairs = [-6, -10, 1, -7];
  const holes = [[-40, 10, -38, 12], [-18, -10, -16, -8]];
  [baseStairs, swap(baseStairs), yardStairs, ...holes, ...holes.map(swap)].forEach(r => mark(r, 2));
  const used = new Uint8Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const v = cell[i * N + j];
      if (used[i * N + j] || v === 2) continue;
      let j1 = j;
      while (j1 + 1 < N && cell[i * N + j1 + 1] === v && !used[i * N + j1 + 1]) j1++;
      let i1 = i;
      const rowFits = r => { for (let jj = j; jj <= j1; jj++) if (cell[r * N + jj] !== v || used[r * N + jj]) return false; return true; };
      while (i1 + 1 < N && rowFits(i1 + 1)) i1++;
      for (let ii = i; ii <= i1; ii++) for (let jj = j; jj <= j1; jj++) used[ii * N + jj] = 1;
      box(i - A, v ? T : 0, j - A, i1 + 1 - A, G, j1 + 1 - A, grass, 7, v ? { under: true } : null);
    }
  }
  const isOpen = (x, z) => {
    const i = Math.floor(x) + A, j = Math.floor(z) + A;
    return i >= 0 && j >= 0 && i < N && j < N && cell[i * N + j] === 2;
  };

  // Stairs over r from height y0 to y1, rising toward `dir` ('x+', 'x-', 'z+' or 'z-'): steps a
  // little under CS_STEP high, the last one up onto whatever is at the top end.
  const stairs = (r, y0, y1, dir) => {
    const [x0, z0, x1, z1] = r, n = Math.round((y1 - y0) / 0.36), alongX = dir[0] === 'x', up = dir[1] === '+';
    const lo = alongX ? x0 : z0, hi = alongX ? x1 : z1, d = (hi - lo) / (n - 1);
    for (let t = 1; t < n; t++) {
      const s0 = up ? lo + (t - 1) * d : hi - t * d, y = y0 + t * (y1 - y0) / n;
      if (alongX) box(s0, y0, z0, s0 + d, y, z1, towerC, 6);
      else box(x0, y0, s0, x1, y, s0 + d, towerC, 6);
    }
  };
  // Railings on the ground around a stairwell, on the sides named ('x0', 'x1', 'z0', 'z1').
  const rails = ([x0, z0, x1, z1], sides) => {
    const t = 0.25, hgt = G + 0.9;
    if (sides.includes('x0')) box(x0 - t, G, z0 - t, x0, hgt, z1 + t, towerC, 6);
    if (sides.includes('x1')) box(x1, G, z0 - t, x1 + t, hgt, z1 + t, towerC, 6);
    if (sides.includes('z0')) box(x0, G, z0 - t, x1, hgt, z0, towerC, 6);
    if (sides.includes('z1')) box(x0, G, z1, x1, hgt, z1 + t, towerC, 6);
  };
  // Down into the tunnels: from each base's yard, and from the big fort's yard to the chamber.
  stairs(baseStairs, 0, G, 'z+'); rails(baseStairs, ['x0', 'x1', 'z0']);
  stairs(swap(baseStairs), 0, G, 'x+'); rails(swap(baseStairs), ['z0', 'z1', 'x0']);
  stairs(yardStairs, 0, G, 'x+'); rails(yardStairs, ['z0', 'z1', 'x0']);

  // A ladder on a face: (fx, fz) is the middle of its foot, on the face; (nx, nz) the way the face
  // looks; it goes from y0 up to y1 (where you step off onto the top).
  const ladder = (fx, fz, nx, nz, y0, y1) => {
    const ax = nz ? 1 : 0, az = nx ? 1 : 0; // along the face
    const part = (a0, a1, d0, d1, h0, h1) => {
      const xs = [fx + ax * a0 + nx * d0, fx + ax * a1 + nx * d1], zs = [fz + az * a0 + nz * d0, fz + az * a1 + nz * d1];
      deco.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: h0, y1: h1, z0: Math.min(...zs), z1: Math.max(...zs), color: wood, kind: 5 });
    };
    part(-0.55, -0.45, 0, 0.14, y0, y1 + 0.6);
    part(0.45, 0.55, 0, 0.14, y0, y1 + 0.6);
    for (let y = y0 + 0.35; y < y1; y += 0.4) part(-0.45, 0.45, 0.04, 0.1, y, y + 0.06);
    const xs = [fx - ax * 0.6, fx + ax * 0.6 + nx * 0.3], zs = [fz - az * 0.6, fz + az * 0.6 + nz * 0.3];
    ladders.push({ x0: Math.min(...xs, fx + nx * 0.3), x1: Math.max(...xs, fx), z0: Math.min(...zs, fz + nz * 0.3), z1: Math.max(...zs, fz), y0, y1: y1 - 0.2, top: y1, fx, fz, nx, nz });
    clear.push([fx - 1.3, fz - 1.3, fx + 1.3, fz + 1.3]);
  };
  // Up out of the holes.
  ladder(-40, 11, 1, 0, 0, G); ladder(-18, -9, 1, 0, 0, G);   // (your side)
  ladder(11, -40, 0, 1, 0, G); ladder(-9, -18, 0, 1, 0, G);   // (theirs: mirrored)

  // A wall up to W, with a gate through it (a range along its length) if asked.
  const wall = (r, color, gate) => {
    const [x0, z0, x1, z1] = r, alongX = x1 - x0 > z1 - z0;
    tops.push({ r, color });
    if (!gate) { box(x0, G, z0, x1, W, z1, color, 6); return; }
    const [g0, g1] = gate;
    gates.push(alongX ? [(g0 + g1) / 2, (z0 + z1) / 2] : [(x0 + x1) / 2, (g0 + g1) / 2]);
    if (alongX) {
      box(x0, G, z0, g0, W, z1, color, 6); box(g1, G, z0, x1, W, z1, color, 6);
      box(g0, G + GATE, z0, g1, W, z1, color, 6, { under: true });
    } else {
      box(x0, G, z0, x1, W, g0, color, 6); box(x0, G, g1, x1, W, z1, color, 6);
      box(x0, G + GATE, g0, x1, W, g1, color, 6, { under: true });
    }
  };
  const tower = (r, color = towerC) => { box(r[0], G, r[1], r[2], W, r[3], color, 6); tops.push({ r, color }); };
  // A sky bridge at W, with railings, held up by stone pillars when it's long.
  const bridge = r => {
    const [x0, z0, x1, z1] = r, alongX = x1 - x0 > z1 - z0;
    box(x0, W - 0.4, z0, x1, W, z1, wood, 8, { under: true });
    spans.push(r);
    if (alongX) { box(x0, W, z0 - 0.2, x1, W + 0.7, z0, wood, 8); box(x0, W, z1, x1, W + 0.7, z1 + 0.2, wood, 8); }
    else { box(x0 - 0.2, W, z0, x0, W + 0.7, z1, wood, 8); box(x1, W, z0, x1 + 0.2, W + 0.7, z1, wood, 8); }
    const len = alongX ? x1 - x0 : z1 - z0, k = Math.floor(len / 9);
    for (let i = 1; i <= k; i++) {
      const t = i / (k + 1), cx = alongX ? x0 + len * t : (x0 + x1) / 2, cz = alongX ? (z0 + z1) / 2 : z0 + len * t;
      box(cx - 0.5, G, cz - 0.5, cx + 0.5, W - 0.4, cz + 0.5, towerC, 6);
    }
  };
  const flipGate = g => g && [-g[1], -g[0]];

  // The big fort in the middle: four walls with a gate in each, a tower at each corner, stairs
  // up inside, a ladder up the outside of each wall, and the ground stack in its yard.
  wall([-10, -14, 10, -11], stone, [-2, 2]); wall([-10, 11, 10, 14], stone, [-2, 2]);
  wall([-14, -10, -11, 10], stone, [-2, 2]); wall([11, -10, 14, 10], stone, [-2, 2]);
  [[-16, -16, -10, -10], [10, -16, 16, -10], [-16, 10, -10, 16], [10, 10, 16, 16]].forEach(r => tower(r));
  stairs([3.5, -11, 10, -9], G, W, 'x+'); clear.push([7, -12, 10.5, -8.5]);
  stairs([-10, 9, -3.5, 11], G, W, 'x-'); clear.push([-10.5, 8.5, -7, 12]);
  ladder(-6, -14, 0, -1, G, W); ladder(6, 14, 0, 1, G, W); ladder(-14, -6, -1, 0, G, W); ladder(14, 6, 1, 0, G, W);

  // Each side's half: the wall from the big fort to a corner (with a gate), its towers, the
  // base, the field towers, and the bridges joining them all. Side 0 is yours, 1 theirs.
  const half = (s, f) => {
    const R = s ? flip : r => r;
    const lad = (fx, fz, nx, nz) => s ? ladder(-fx, -fz, -nx, -nz, G, W) : ladder(fx, fz, nx, nz, G, W);
    // The dividing wall, zigzagging out to a corner.
    wall(R([-27, -15, -16, -12]), stone, s ? flipGate([-23, -20]) : [-23, -20]);
    tower(R([-33, -18, -27, -12])); lad(-30, -12, 0, 1);
    wall(R([-31.5, -30, -28.5, -18]), stone);
    tower(R([-33, -36, -27, -30])); lad(-27, -33, 1, 0);
    wall(R([-48, -34.5, -33, -31.5]), stone);
    // The base: two walls (the map's edge makes the other two), a gate in each, a corner tower
    // with this side's flag, stairs up inside, and the spawn room.
    const c = side[s];
    wall(R([-29, 30, -26, 48]), c, s ? flipGate([35, 39]) : [35, 39]);
    wall(R([-48, 26, -30, 29]), c, s ? flipGate([-46, -42]) : [-46, -42]);
    tower(R([-30, 24, -24, 30]), c);
    const fl = s ? 27 : -27;
    deco.push({ x0: fl - 0.07, y0: W, z0: -fl - 0.07, x1: fl + 0.07, y1: W + 3.4, z1: -fl + 0.07, color: [0.3, 0.25, 0.2], kind: 5 });
    flags.push({ x: fl, y: W + 2.3, z: -fl, side: s });
    const st = R([-31, 41, -29, 47.5]);
    stairs(st, G, W, s ? 'z+' : 'z-');
    clear.push(R([-29.6, 39.6, -28, 42.6]));
    // The spawn room: walls and a roof, two doors with the barrier in them.
    const room = (r, color, extra) => { const q = R(r); box(q[0], G, q[1], q[2], G + 3.6, q[3], color, 6, extra); };
    room([-48, 39.4, -46, 40], c); room([-43, 39.4, -40, 40], c);   // the north wall, door at x -46..-43
    room([-40.6, 40, -40, 43], c); room([-40.6, 46, -40, 48], c);   // the east wall, door at z 43..46
    [[-46, 39.4, -43, 40], [-40.6, 43, -40, 46]].forEach(r => {
      const q = R(r);
      box(q[0], G + 2.8, q[1], q[2], G + 3.6, q[3], c, 6, { under: true });                          // over the door
      box(q[0], G, q[1], q[2], G + 2.8, q[3], c, 6, { hidden: true, pass: s ? 'enemy' : 'player' }); // the barrier
      gates.push([(q[0] + q[2]) / 2, (q[1] + q[3]) / 2]);
    });
    { const q = R([-48, 39.4, -40, 48]); box(q[0], G + 3.6, q[1], q[2], G + 4.2, q[3], c, 6, { under: true }); }
    // Field towers with ladders, and the bridges.
    tower(R([-17, 27, -11, 33])); lad(-14, 33, 0, 1);
    tower(R([-41, 1, -35, 7])); lad(-41, 3, -1, 0);
    tower(R([-44, -24, -38, -18])); lad(-44, -21, -1, 0);
    bridge(R([-24, 27, -17, 29]));     // base tower to the south field tower
    bridge(R([-15, 16, -13, 27]));     // on to the big fort's corner tower
    bridge(R([-39, 7, -37, 26]));      // base wall to the west field tower
    bridge(R([-35, 4, -14, 6]));       // on to the big fort's wall
    bridge(R([-40, -18, -38, 1]));     // the west field tower to the north one
    bridge(R([-38, -22, -31.5, -20])); // and on to the dividing wall
  };
  half(0); half(1);

  // The map's edge: a high outer wall.
  const E = A + 1, edgeH = G + 8;
  box(-E, G, -E, E, edgeH, -A, towerC, 6); box(-E, G, A, E, edgeH, E, towerC, 6);
  box(-E, G, -A, -A, edgeH, A, towerC, 6); box(A, G, -A, E, edgeH, A, towerC, 6);

  // Battlements: merlons along the edges of the wall and tower tops, except where a top meets
  // another top or a bridge, and where stairs or a ladder come out.
  const inside = ([x0, z0, x1, z1], x, z) => x > x0 && x < x1 && z > z0 && z < z1;
  for (const { r, color } of tops) {
    const [x0, z0, x1, z1] = r;
    for (const [ax, az, bx, bz, nx, nz] of [[x0, z0, x1, z0, 0, -1], [x0, z1, x1, z1, 0, 1], [x0, z0, x0, z1, -1, 0], [x1, z0, x1, z1, 1, 0]]) {
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.6));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
        const ox = cx + nx * 0.4, oz = cz + nz * 0.4, mx = cx - nx * 0.25, mz = cz - nz * 0.25;
        if (Math.abs(ox) > A || Math.abs(oz) > A) continue; // against the outer wall
        if (tops.some(o => o.r !== r && inside(o.r, ox, oz)) || spans.some(o => inside(o, ox, oz)) || clear.some(o => inside(o, mx, mz))) continue;
        const hx = nx ? 0.25 : 0.4, hz = nz ? 0.25 : 0.4;
        box(mx - hx, W, mz - hz, mx + hx, W + 0.8, mz + hz, color, 6);
      }
    }
  }

  // Capture the Card: the flags, each on a low platform with a pole (the flag itself is drawn on
  // its own, in its holder's color).
  if (mode === 'capture') {
    CS_CAPTURE.flags.forEach(({ x, y, z }) => {
      box(x - 1.5, y, z - 1.5, x + 1.5, y + S.dais, z + 1.5, towerC, 6);
      box(x - 0.08, y + S.dais, z - 0.08, x + 0.08, y + S.dais + csFlagTop({ y }) + 0.5, z + 0.08, [0.3, 0.25, 0.2], 5); // (solid: cards hit it)
    });
  }
  // Card Stealer: the stacks, each on a low platform.
  if (mode === 'stealer') S.stacks.forEach(({ x, y, z }, i) => {
    const big = y === G ? 3.5 : 2.5;
    box(x - big, y, z - big, x + big, y + S.dais, z + big, towerC, 6);
    box(x - 1.3, y + S.dais, z - 1.7, x + 1.3, y + S.dais + CS_STACK_H, z + 1.7, towerC, 6, { hidden: true, stack: i }); // (taken out once stolen)
  });

  // Crates for cover (standard blocks, see csCrates): a few in the chamber (two high, under its
  // roof), more on the ground, kept off stairwells, holes, gates and ladders.
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const crateC = () => { const t = 0.85 + rnd() * 0.2; return [0.66 * t, 0.50 * t, 0.32 * t]; };
  [[-16.5, -16.5], [-7.5, -13.5], [-13.5, -7.5]].forEach(([x, z]) => csCrates(box, crateC, x, 0, z, { w: 1, d: 1, h: 2 }));
  const free = (x, z, hx, hz) => {
    if (gates.some(([gx, gz]) => Math.hypot(gx - x, gz - z) < 5.5) || ladders.some(l => Math.hypot(l.fx - x, l.fz - z) < 2.5)) return false;
    if (S.player.concat(S.enemies).some(p => Math.hypot(p.x - x, p.z - z) < 6)) return false;
    for (let gx = x - hx - 1.5; gx <= x + hx + 1.5; gx += 0.5) for (let gz = z - hz - 1.5; gz <= z + hz + 1.5; gz += 0.5) if (isOpen(gx, gz)) return false;
    return solids.every(b => b.y1 <= G + 0.01 || b.y0 >= G + 3 * CS_BLOCK + 0.1 || x + hx < b.x0 - 1.2 || x - hx > b.x1 + 1.2 || z + hz < b.z0 - 1.2 || z - hz > b.z1 + 1.2);
  };
  for (let placed = 0, tries = 0; placed < 48 && tries < 3000; tries++) {
    const x = (rnd() * 2 - 1) * (A - 3), z = (rnd() * 2 - 1) * (A - 3);
    const sh = csCrateShape(rnd);
    if (!free(x, z, sh.w * CS_BLOCK / 2, sh.d * CS_BLOCK / 2)) continue;
    csCrates(box, crateC, x, G, z, sh);
    placed++;
  }

  return Object.assign(solids, { size: A, ladders, deco, flags, floor: { color: [0.34, 0.31, 0.29], kind: 6 } });
}

// =====================================================================
// Orbwars' map
// =====================================================================

// Orbwars: 4 or 8 teams, each with a base on its own floating island and an orb to guard. The
// islands float high up (y), with open sky far below: falling under `fall` knocks you out. Team 0
// is yours. Magic is gathered in each base's magic room, arcane magic in the arcane room on the
// island in the middle.
const CS_ORB = {
  y: 40, fall: 26,
  colors: [[0.30, 0.78, 0.40], [0.88, 0.30, 0.30], [0.32, 0.53, 0.92], [0.93, 0.78, 0.25], [0.93, 0.53, 0.22], [0.22, 0.76, 0.73], [0.88, 0.40, 0.72], [0.85, 0.84, 0.86]],
  names: ['Green', 'Red', 'Blue', 'Yellow', 'Orange', 'Teal', 'Pink', 'White'],
  magic: [0.36, 0.76, 1.0], arcane: [0.74, 0.42, 1.0],
  reach: 3.2,     // how near an orb you must be to break it (answering cards, or for a bot, standing there)
  take: 14,       // seconds one bot standing at an orb (with none of its team there) takes to break it
  gain: 5 / 3,    // magic a second, standing in any base's magic room (a sniper: 42 s there)
  // Each base's team chest: magic and arcane put in it are kept through knockouts. Another team can
  // steal from it: each right answer there takes `steal` of what's inside; a bot standing there
  // (with none of the team about) takes `botSteal` of it a second.
  chest: { reach: 2.6, steal: 0.25, botSteal: 0.08 },
  // Orb shields (bought in the shop, for your own orb): each makes breaking it take `more` again
  // as many cards (or as long, for bots), up to `max` of them.
  shield: { cost: 60, max: 3, more: 0.5 },
  pool: 100,      // a magic room with no one in it builds up magic (at `gain` a second) to this much...
  poolTake: 25,   // ...which whoever comes in collects, this much a second (shared among those there)
  arcanePool: 40,     // the arcane room too: empty, it builds up arcane (at `arcaneGain` a second) to this much,
  arcanePoolTake: 10, // collected this much a second by whoever's there
  arcaneGain: 0.5, // arcane magic a second, standing in the arcane room in the middle (a power: 100 s there)
};
// Orbwars teams' play styles (one for each team's bots, at random): defensive (half of them stay
// home, answering threats from farther off, seldom robbing), aggressive (no one stays home; less
// shopping, more robbing), smart (all home at first, buying everything and saving arcane for powers,
// then out to attack once the team is powered up: everyone fully kitted and 2 powers, or 4 minutes in).
const CS_ORB_STYLES = ['defensive', 'aggressive', 'smart'];
const CS_ORB_SMART = { powers: 2, by: 240 };
// Orbwars' shop (open in any magic room): what each weapon, movement ability and combat boost
// costs in magic. Knocked out, you lose what you bought (back to the free SMG); unspent magic stays.
const CS_ORB_PRICES = {
  klass: { speed: 0, poker: 40, pickup: 40, deliberate: 50, quads: 50, counter: 60, heavy: 70 },
  ability: { dash: 40, double: 45, magic: 50 },
  combat: { spread: 30, smoke: 30, sticky: 35, glare: 35, radar: 35, burst: 40, wall: 40, heal: 45, hurricane: 50 },
  shield: { orb: 60 }, // (see CS_ORB.shield)
  // Powers cost arcane magic (gathered in the arcane room, spent in a magic room). They're the whole
  // team's: bought by anyone on it, everyone on it has it. They stack (each once) and stay after a
  // knockout; unspent arcane goes to whoever knocked you out.
  power: { shark: 50, sharp: 50, thick: 50, hands: 50, quiet: 50 },
};

// The orb's gem, around its middle (drawn spinning, in its team's color).
const CS_ORB_GEM = [[-0.55, -0.55, -0.55, 0.55, 0.55, 0.55], [-0.85, -0.2, -0.25, 0.85, 0.2, 0.25], [-0.25, -0.2, -0.85, 0.25, 0.2, 0.85], [-0.3, 0.55, -0.3, 0.3, 0.95, 0.3]];
// Where everything goes, for `teams` (4 or 8) teams. The map is a square: the middle island (half
// size C) with the arcane room, then a square middle ring (its middle line R1 out, RW to each side)
// joined to it by a bridge on each side, then the bases' islands (half size BH) R2 out, each joined
// to the ring by a bridge straight in. With 4 teams there's a base on each side; with 8, two on
// each side, S to either side of its middle. Neighboring bases are joined by stepping stones.
// Each base: c (its middle), o (the way out from the map's middle), t (along its side),
// L(u, v) (a spot u along t and v out along o, from c, in the world), spawns, orb, magic room.
function csOrbLayout(teams = 4) {
  const eight = teams === 8;
  const C = 16, R1 = eight ? 46 : 36, RW = 3.5, R2 = eight ? 86 : 72, BH = 14, S = eight ? 30 : 0;
  const sides = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // (north first, then clockwise)
  const bases = [];
  for (const [ox, oz] of sides) {
    const tx = -oz, tz = ox;
    for (const off of eight ? [-S, S] : [0]) {
      const c = { x: ox * R2 + tx * off, z: oz * R2 + tz * off };
      const L = (u, v) => ({ x: c.x + tx * u + ox * v, z: c.z + tz * u + oz * v });
      bases.push({ c, o: { x: ox, z: oz }, t: { x: tx, z: tz }, off, L });
    }
  }
  // Clockwise order around the map (so each base's neighbors are the ones next to it in the list).
  bases.sort((a, b) => Math.atan2(a.c.x, -a.c.z) - Math.atan2(b.c.x, -b.c.z));
  const Y = CS_ORB.y;
  bases.forEach((b, i) => {
    b.team = i; b.color = CS_ORB.colors[i];
    const yaw = (x, z) => Math.atan2(-x, z); // (facing the map's middle from x, z)
    b.spawns = [[-2.5, -1.5], [2.5, -1.5], [-2.5, 3.5], [2.5, 3.5]].map(([u, v]) => { const at = b.L(u, v); return { x: at.x, y: Y, z: at.z, yaw: yaw(at.x, at.z) }; });
    const o = b.L(0, 1); b.orb = { x: o.x, y: Y + 1.65, z: o.z };
  });
  return { teams, eight, C, R1, RW, R2, BH, S, Y, bases, size: R2 + BH + 14 };
}

// The map itself (boxes, like the other maps). Each base is a small fort in its team's color: a
// doorway toward the middle and one on each side, the orb on a dais in the yard, and the magic room
// at the back (roofed, with a glowing floor). The arcane room in the middle glows purple. Floating
// rocks: stepping stones between neighbors (a plain jump apart), and some only a movement ability
// gets to: perches over the middle bridges and behind each base (too high for a double jump:
// Dash or Magic Jump), perches beside each base's bridge (the same), and rocks from the ring to
// the middle island beside its bridges (too high for a plain jump: any ability).
function csOrbWorld(teams = 4) {
  const Lay = csOrbLayout(teams), { C, R1, RW, R2, BH, Y, bases } = Lay;
  const solids = [], deco = [];
  const box = (x0, y0, z0, x1, y1, z1, color, kind, extra) => {
    const b = { x0: Math.min(x0, x1), y0, z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1, z1: Math.max(z0, z1), color, kind, ...extra };
    solids.push(b); return b;
  };
  const mixc = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
  const grass = [0.42, 0.56, 0.32], rock = [0.45, 0.41, 0.38], dark = [0.36, 0.33, 0.31], wood = [0.55, 0.40, 0.25], stone = [0.62, 0.60, 0.57];
  const arcStone = [0.44, 0.36, 0.54];
  // A floating island over x0..x1, z0..z1 with its top at `top`: grass on rock, narrowing below.
  const island = (x0, z0, x1, z1, top = Y, deep = 12, rockTop = false) => {
    if (rockTop) box(x0, top - 0.5, z0, x1, top, z1, rock, 15);
    else box(x0, top - 0.5, z0, x1, top, z1, grass, 7);
    const w = Math.abs(x1 - x0), d = Math.abs(z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const layers = [[0, 0.25, 0], [0.25, 0.5, 0.18], [0.5, 0.75, 0.38], [0.75, 1, 0.6]];
    for (const [a, b, k] of layers) {
      const hw = Math.max(0.4, w / 2 * (1 - k)), hd = Math.max(0.4, d / 2 * (1 - k));
      box(cx - hw, top - 0.5 - deep * b + 0.01, cz - hd, cx + hw, top - 0.5 - deep * a, cz + hd, k > 0.5 ? dark : rock, 15);
    }
  };
  // A rock (a small island) w by w, its top at `top`.
  const floater = (x, z, w, top) => island(x - w / 2, z - w / 2, x + w / 2, z + w / 2, top, Math.max(3, w * 1.3), true);
  // A bridge: planks 0.5 m thick on two beams.
  const bridge = (x0, z0, x1, z1) => {
    box(x0, Y - 0.5, z0, x1, Y, z1, wood, 8);
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const lo = alongX ? Math.min(z0, z1) : Math.min(x0, x1), hi = alongX ? Math.max(z0, z1) : Math.max(x0, x1);
    for (const at of [lo + 0.4, hi - 0.4]) {
      if (alongX) box(x0, Y - 1.1, at - 0.25, x1, Y - 0.5, at + 0.25, dark, 8);
      else box(at - 0.25, Y - 1.1, z0, at + 0.25, Y - 0.5, z1, dark, 8);
    }
  };
  // Cover: a stack of crates (standard blocks) or a boulder.
  const crateC = () => [0.66, 0.50, 0.32];
  const crates = (x, z, sh) => csCrates(box, crateC, x, Y, z, sh);
  const boulder = (x, z, w, hgt) => { box(x - w / 2, Y, z - w / 2, x + w / 2, Y + hgt, z + w / 2, rock, 15); box(x - w / 2 + 0.3, Y + hgt, z - w / 2 + 0.3, x + w / 2 - 0.3, Y + hgt + 0.4, z + w / 2 - 0.3, rock, 15); };

  // The middle island and the arcane room: purple stone, a doorway on each side, a roof with a
  // crystal on it, and a glowing floor.
  island(-C, -C, C, C, Y, 16);
  const AR = 6, AH = 5, door = 1.5, tw = 0.8;
  for (const [ox, oz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const tx = -oz, tz = ox;
    for (const [u0, u1] of [[-AR, -door], [door, AR]]) {
      const a = { x: tx * u0 + ox * AR, z: tz * u0 + oz * AR }, b = { x: tx * u1 + ox * (AR - tw), z: tz * u1 + oz * (AR - tw) };
      box(a.x, Y, a.z, b.x, Y + AH, b.z, arcStone, 6);
    }
    const a = { x: tx * -door + ox * AR, z: tz * -door + oz * AR }, b = { x: tx * door + ox * (AR - tw), z: tz * door + oz * (AR - tw) };
    box(a.x, Y + 3.2, a.z, b.x, Y + AH, b.z, arcStone, 6); // (over the doorway)
  }
  box(-AR - 0.4, Y + AH, -AR - 0.4, AR + 0.4, Y + AH + 0.5, AR + 0.4, arcStone, 6);
  box(-0.6, Y + AH + 0.5, -0.6, 0.6, Y + AH + 3.5, 0.6, CS_ORB.arcane, 14);
  box(-1.1, Y + AH + 1.4, -0.3, 1.1, Y + AH + 2.4, 0.3, CS_ORB.arcane, 14);
  box(-0.3, Y + AH + 1.4, -1.1, 0.3, Y + AH + 2.4, 1.1, CS_ORB.arcane, 14);
  const arcane = { x0: -AR + tw + 0.3, z0: -AR + tw + 0.3, x1: AR - tw - 0.3, z1: AR - tw - 0.3 };
  box(arcane.x0, Y, arcane.z0, arcane.x1, Y + 0.05, arcane.z1, CS_ORB.arcane, 14, { pad: 'arcane' });
  // Cover around it.
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { boulder(sx * 11, sz * 11, 2.2, 1.6); crates(sx * 11, sz * 6.5, { w: 1, d: 1, h: 1 }); crates(sx * 6.5, sz * 11, { w: 1, d: 1, h: 1 }); }

  // The middle ring, and the bridges to it from the middle island.
  const Ro = R1 + RW, Ri = R1 - RW;
  island(-Ro, -Ro, Ro, -Ri, Y, 7); island(-Ro, Ri, Ro, Ro, Y, 7);
  island(-Ro, -Ri, -Ri, Ri, Y, 7); island(Ri, -Ri, Ro, Ri, Y, 7);
  bridge(-2, -Ri, 2, -C); bridge(-2, C, 2, Ri); bridge(-Ri, -2, -C, 2); bridge(C, -2, Ri, 2);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    boulder(sx * R1, sz * R1, 2.4, 1.8);
    crates(sx * R1, sz * (R1 * 0.55), { w: 1, d: 1, h: 2 }); crates(sx * (R1 * 0.55), sz * R1, { w: 1, d: 1, h: 2 });
  }

  // The bases.
  const perches = [];
  bases.forEach(b => {
    const { L, color } = b;
    const R = (u0, v0, u1, v1) => { const a = L(u0, v0), c = L(u1, v1); return [a.x, a.z, c.x, c.z]; };
    const at = (u0, v0, u1, v1, y0, y1, col, kind, extra) => { const [x0, z0, x1, z1] = R(u0, v0, u1, v1); return box(x0, y0, z0, x1, y1, z1, col, kind, extra); };
    { const [x0, z0, x1, z1] = R(-BH, -BH, BH, BH); island(x0, z0, x1, z1, Y, 14); }
    // The bridge in to the ring.
    const inner = R2 - Ro; // (from the island's middle in to the ring's outer edge)
    { const [x0, z0, x1, z1] = R(-2, -BH, 2, -inner); bridge(x0, z0, x1, z1); }
    // The fort: walls 4.5 m high (three blocks), 1 m thick.
    const wallC = mixc(stone, color, 0.45), H = 4.5, V0 = -7, V1 = 11, U = 9;
    at(-U, V0, -2, V0 + 1, Y, Y + H, wallC, 6); at(2, V0, U, V0 + 1, Y, Y + H, wallC, 6); at(-2, V0, 2, V0 + 1, Y + 3.2, Y + H, wallC, 6); // (in toward the middle, a doorway 4 m wide)
    at(-U, V1 - 1, U, V1, Y, Y + H, wallC, 6); // (the back)
    for (const s of [-1, 1]) { // (the sides, each with a doorway 3 m wide)
      at(s * U, V0, s * (U - 1), -3, Y, Y + H, wallC, 6); at(s * U, 0, s * (U - 1), V1, Y, Y + H, wallC, 6); at(s * U, -3, s * (U - 1), 0, Y + 3.2, Y + H, wallC, 6);
    }
    for (let u = -U; u < U; u += 3) at(u, V0, u + 1.5, V0 + 1, Y + H, Y + H + 0.6, wallC, 6); // (battlements along the front)
    // The magic room, at the back: a wall with a doorway, a roof, a glowing floor.
    at(-(U - 1), 4.4, -1.5, 5, Y, Y + H - 0.6, wallC, 6); at(1.5, 4.4, U - 1, 5, Y, Y + H - 0.6, wallC, 6); at(-1.5, 4.4, 1.5, 5, Y + 3.2, Y + H - 0.6, wallC, 6);
    at(-U, 4.4, U, V1, Y + H - 0.6, Y + H - 0.2, wallC, 6);
    const pad = at(-(U - 1.4), 5.4, U - 1.4, V1 - 1.4, Y, Y + 0.05, CS_ORB.magic, 14, { pad: 'magic', team: b.team });
    b.magic = { x0: pad.x0, z0: pad.z0, x1: pad.x1, z1: pad.z1 };
    // The orb, on a dais in the yard: a gem in the team's color (solid, but drawn on its own, spinning:
    // see CS_ORB_GEM; taken away when it's broken).
    at(-1.6, -0.6, 1.6, 2.6, Y, Y + 0.35, wallC, 6);
    at(-0.25, 0.75, 0.25, 1.25, Y + 0.35, Y + 1.1, wallC, 6);
    const o = b.orb;
    box(o.x - 0.55, Y + 1.1, o.z - 0.55, o.x + 0.55, Y + 2.2, o.z + 0.55, color, 14, { orb: b.team, hidden: true });
    box(o.x - 0.85, Y + 1.45, o.z - 0.25, o.x + 0.85, Y + 1.85, o.z + 0.25, color, 14, { orb: b.team, hidden: true });
    box(o.x - 0.25, Y + 1.45, o.z - 0.85, o.x + 0.25, Y + 1.85, o.z + 0.85, color, 14, { orb: b.team, hidden: true });
    box(o.x - 0.3, Y + 2.2, o.z - 0.3, o.x + 0.3, Y + 2.6, o.z + 0.3, color, 14, { orb: b.team, hidden: true });
    // The team's chest, in the yard beside the orb (a wooden chest with a lid in the team's color).
    at(5, 1.5, 6.4, 2.5, Y, Y + 0.75, mixc(wood, dark, 0.3), 8, { chest: b.team });
    at(4.95, 1.45, 6.45, 2.55, Y + 0.75, Y + 0.95, mixc(wood, color, 0.55), 8, { chest: b.team });
    // Cover outside the fort, by the bridge.
    { const c1 = L(-6, -11), c2 = L(6, -11); crates(c1.x, c1.z, { w: 1, d: 1, h: 2 }); crates(c2.x, c2.z, { w: 2, d: 1, h: 1 }); }
    // A perch behind the base, over its back wall (Dash or Magic Jump).
    { const pc = L(0, BH + 6.5); perches.push({ x: pc.x, y: Y + 4.5, z: pc.z, side: b.team }); floater(pc.x, pc.z, 4, Y + 4.5); }
    // A perch beside the bridge in to the ring (Dash or Magic Jump).
    { const m = L(-10, -(BH + inner) / 2); perches.push({ x: m.x, y: Y + 3.2, z: m.z, side: b.team }); floater(m.x, m.z, 3, Y + 3.2); }
  });

  // Perches over the middle bridges (Dash or Magic Jump).
  [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([ox, oz], i) => {
    const s = i % 2 ? 1 : -1, m = (C + Ri) / 2, side = 6.5 * s;
    floater(ox * m + -oz * side, oz * m + ox * side, 4, Y + 5);
    perches.push({ x: ox * m + -oz * side, y: Y + 5, z: oz * m + ox * side, side: null });
  });
  // A way across from the ring to the middle island beside each middle bridge, past the choke point
  // (any ability): rocks a little too high for a plain jump (1.4 m), 3 m wide and about 7 m apart.
  [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([ox, oz], i) => {
    const side = (i % 2 ? -1 : 1) * 10, n = Lay.eight ? 2 : 1;
    for (let k = 1; k <= n; k++) { const f = C + (Ri - C) * k / (n + 1); floater(ox * f + -oz * side, oz * f + ox * side, 3, Y + 1.7); }
  });
  // Stepping stones from each base to the next one around (a plain jump apart, gently up and down).
  const inIsland = (b, x, z) => Math.abs((x - b.c.x) * b.t.x + (z - b.c.z) * b.t.z) < BH + 0.2 && Math.abs((x - b.c.x) * b.o.x + (z - b.c.z) * b.o.z) < BH + 0.2;
  bases.forEach((b1, i) => {
    const b2 = bases[(i + 1) % bases.length];
    const th1 = Math.atan2(b1.c.z, b1.c.x), r1 = Math.hypot(b1.c.x, b1.c.z), r2 = Math.hypot(b2.c.x, b2.c.z);
    let dth = Math.atan2(b2.c.z, b2.c.x) - th1; while (dth > Math.PI) dth -= 2 * Math.PI; while (dth < -Math.PI) dth += 2 * Math.PI;
    const P = t => { const r = r1 + (r2 - r1) * t, a = th1 + dth * t; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
    const pts = []; let len = 0, prev = P(0);
    for (let k = 0; k <= 400; k++) { const q = P(k / 400); len += Math.hypot(q.x - prev.x, q.z - prev.z); prev = q; pts.push({ ...q, s: len }); }
    const out = pts.filter(q => !inIsland(b1, q.x, q.z) && !inIsland(b2, q.x, q.z));
    const s0 = out[0].s, s1 = out[out.length - 1].s, n = Math.max(1, Math.round((s1 - s0) / 4.8) - 1), step = (s1 - s0) / (n + 1);
    for (let j = 1; j <= n; j++) {
      const want = s0 + step * j, q = pts.reduce((a, c) => (Math.abs(c.s - want) < Math.abs(a.s - want) ? c : a));
      floater(q.x, q.z, 3, Y - 0.2 + 1.2 * Math.sin(Math.PI * j / (n + 1)));
    }
  });
  return Object.assign(solids, { size: Lay.size, deco, ladders: [], void: true, layout: Lay, arcane, perches });
}

// =====================================================================
// Finding the way (Card Stealer's enemies)
// =====================================================================

// A grid of spots a body can stand on, 1 m apart on every level, each joined to the spots next to
// it that it can walk (or drop) to, and ladder feet joined to their tops. `team` says which spawn
// room barriers let it through. Built once per round.
const CS_NAV_R = 0.45; // a little wider than a body, so routes keep off walls
// Jumps across a gap (Orbwars' rocks), d m across and rising dh m (falling, if less than 0): who
// can make one, as bits: 1 anyone (a plain jump at a walk), 2 Double Jump (the second at the top of
// the first), 4 Dash (a jump, then a dash toward the far side at its top), 8 Magic Jump (thrown up
// to about 6 m and across). With some room to spare; a player can do as much with each.
const CS_LEAP_ANY = 1, CS_LEAP_BITS = { double: 2, dash: 4, magic: 8 };
function csLeapMask(d, dh) {
  const g = CS_GRAVITY, ya = CS_JUMP * CS_JUMP / (2 * g), ta = CS_JUMP / g;
  const down = (vy, y0) => { const q = vy * vy - 2 * g * (dh - y0); return q < 0 ? null : (vy + Math.sqrt(q)) / g; }; // (time to come down to dh, from y0 going up at vy)
  let m = 0;
  const t1 = down(CS_JUMP, 0);
  if (t1 && dh < ya - 0.3 && d <= CS_WALK * t1 * 0.8) m |= 1;
  const t2 = down(CS_DOUBLE_JUMP, ya);
  if (t2 && dh < ya + CS_DOUBLE_JUMP * CS_DOUBLE_JUMP / (2 * g) - 0.25 && d <= CS_WALK * CS_DOUBLE_FAST * (ta + t2) * 0.85) m |= 2; // (Double Jump: 20% faster)
  const rise = Math.max(0, dh - ya + 0.8), dash = CS_DASH_SPEED * CS_DASH_S;
  if (rise < dash * 0.85 && d <= Math.sqrt(dash * dash - rise * rise) + CS_WALK * ta + 2) m |= 4;
  if (dh <= 5.1 && d <= 11) m |= 8;
  return m;
}
function csNavBuild(solids, team, size = 1) { // (size: a juggernaut's, CS_JUG.size, needs more room)
  const big = size > 1, A = solids.size, R = big ? CS_JUG.radius + 0.06 : CS_NAV_R, Ai = Math.floor(A - R), N = 2 * Ai + 1, H = CS_EYE * size + 0.1, STEP = CS_STEP * size; // (spots on every whole meter a body fits in, even when the map's size isn't whole)
  const boxes = solids.filter(b => b.pass !== team);
  const C = 2, M = Math.ceil(2 * A / C), cells = Array.from({ length: M * M }, () => []);
  const ci = v => { const i = Math.floor((v + A) / C); return i < 0 ? 0 : i >= M ? M - 1 : i; };
  for (const b of boxes) {
    const i1 = ci(b.x1 + R), j0 = ci(b.z0 - R), j1 = ci(b.z1 + R);
    for (let i = ci(b.x0 - R); i <= i1; i++) for (let j = j0; j <= j1; j++) cells[i * M + j].push(b);
  }
  const near = (x, z) => cells[ci(x) * M + ci(z)];
  const hits = (b, x, z) => x + R > b.x0 && x - R < b.x1 && z + R > b.z0 && z - R < b.z1;
  // The floor under a body at (x, z) with its feet at (or falling from) y; whether it's blocked
  // there. (`list` is near(x, z).)
  const low = solids.void ? -Infinity : 0; // (Orbwars: no ground under the islands)
  // (Orbwars: a spot stands on what a real body would, so no route walks over a gap it would fall through.)
  const RF = solids.void ? CS_RADIUS - 0.05 : R, stands = (b, x, z) => x + RF > b.x0 && x - RF < b.x1 && z + RF > b.z0 && z - RF < b.z1;
  const floorAt = (x, z, y, list = near(x, z)) => { let f = low; for (const b of list) if (b.y1 <= y + STEP && b.y1 > f && stands(b, x, z)) f = b.y1; return f; };
  const blocked = (x, z, y, list = near(x, z)) => { for (const b of list) if (b.y1 > y + STEP && b.y0 < y + H && hits(b, x, z)) return true; return false; };
  // Walk straight from (x0, y0, z0) to (x1, z1), stepping up and dropping down as csMove does:
  // the height it ends at, or null if something is in the way.
  const march = (x0, y0, z0, x1, z1) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25));
    let y = y0;
    for (let i = 1; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, list = near(x, z);
      if (blocked(x, z, y, list)) return null;
      y = floorAt(x, z, y, list);
      if (y === -Infinity) return null; // (off an island's edge)
    }
    return y;
  };
  const nodes = [], cols = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = i - Ai, z = j - Ai, here = [];
      const ys = new Set(solids.void ? [] : [0]);
      for (const b of near(x, z)) if (hits(b, x, z)) ys.add(b.y1);
      for (const y of ys) {
        if (Math.abs(floorAt(x, z, y) - y) > 1e-6 || blocked(x, z, y) || here.some(k => nodes[k].y === y)) continue;
        here.push(nodes.length);
        nodes.push({ x, y, z, edges: [] }); // edges: [to, cost, climb]
      }
      cols.push(here);
    }
  }
  const col = (x, z) => {
    const i = Math.round(x) + Ai, j = Math.round(z) + Ai;
    return i < 0 || j < 0 || i >= N || j >= N ? [] : cols[i * N + j];
  };
  for (const n of nodes) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const there = col(n.x + dx, n.z + dz);
      if (!there.length) continue;
      const y = march(n.x, n.y, n.z, n.x + dx, n.z + dz);
      if (y === null) continue;
      const k = there.find(k => Math.abs(nodes[k].y - y) < 0.05);
      if (k !== undefined) n.edges.push([k, Math.hypot(dx, dz), false]);
    }
  }
  // Ladders: from the spot in front of the foot to the spot past the top.
  for (const L of solids.ladders || []) {
    const pick = (x, z, y) => col(x, z).reduce((best, k) => best < 0 || Math.abs(nodes[k].y - y) < Math.abs(nodes[best].y - y) ? k : best, -1);
    const foot = pick(L.fx + L.nx, L.fz + L.nz, L.y0), top = pick(L.fx - L.nx, L.fz - L.nz, L.top);
    if (foot >= 0 && top >= 0 && Math.abs(nodes[top].y - L.top) < 0.5) nodes[foot].edges.push([top, (L.top - L.y0) * 1.3 + 1, true]);
  }
  // Jumps (Orbwars): from the edge of each island or rock to the nearest spot on each other one
  // (not joined to it by walking) that some jump can reach, clear of anything overhead. Edges carry
  // who can make them (csLeapMask's bits) as a fourth value.
  if (solids.void && !big) {
    const comp = new Int32Array(nodes.length).fill(-1), back = nodes.map(() => []);
    nodes.forEach((n, k) => { for (const [t] of n.edges) back[t].push(k); });
    let nc = 0;
    for (let s0 = 0; s0 < nodes.length; s0++) {
      if (comp[s0] >= 0) continue;
      const q = [s0]; comp[s0] = nc;
      while (q.length) { const k = q.pop(); for (const t of nodes[k].edges.map(e => e[0]).concat(back[k])) if (comp[t] < 0) { comp[t] = nc; q.push(t); } }
      nc++;
    }
    const JR = 11;
    const solidUnder = n => near(n.x, n.z).some(b => Math.abs(b.y1 - n.y) < 0.01 && n.x > b.x0 + 0.4 && n.x < b.x1 - 0.4 && n.z > b.z0 + 0.4 && n.z < b.z1 - 0.4);
    const clear = (a, b, top) => {
      const pts = [[a.x, a.y + 1, a.z], [(a.x + b.x) / 2, top, (a.z + b.z) / 2], [b.x, b.y + 1, b.z]];
      for (let i = 0; i < 2; i++) {
        const o = pts[i], v = CS_VEC.add(pts[i + 1], o, -1), len = Math.hypot(...v);
        if (len > 0.01 && csRay(o, CS_VEC.norm(v), boxes).t < len) return false;
      }
      return true;
    };
    nodes.forEach((a, ka) => {
      if (a.edges.length >= 8) return; // (only from an edge)
      const best = new Map(); // other island -> [spot, cost, mask]
      for (let dx = -JR; dx <= JR; dx++) for (let dz = -JR; dz <= JR; dz++) {
        const d = Math.hypot(dx, dz);
        if (d > JR || d < 1.5) continue;
        for (const kb of col(a.x + dx, a.z + dz)) {
          if (comp[kb] === comp[ka]) continue;
          const b = nodes[kb];
          if (!solidUnder(b)) continue; // (a landing well inside a top, not on its corner)
          const m = csLeapMask(d, b.y - a.y);
          if (!m) continue;
          const cost = d + (m & CS_LEAP_ANY ? 0.3 : 5), cur = best.get(comp[kb]);
          if (!cur || cost < cur[1]) best.set(comp[kb], [kb, cost, m]);
        }
      }
      for (const [kb, cost, m] of best.values()) {
        const b = nodes[kb];
        if (clear(a, b, Math.max(a.y, b.y) + 1.8)) a.edges.push([kb, cost, false, m]);
      }
    });
  }
  return { nodes, col, march, size: A };
}

// The spot nearest (x, y, z) that a body there could walk to (or else just the nearest), or -1.
function csNavNearest(nav, { x, y, z }) {
  let best = -1, bestScore = Infinity, fallback = -1, fallScore = Infinity;
  for (let r = 1; r <= 3 && best < 0; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r && r > 1) continue; // (only the new ring)
        for (const k of nav.col(x + dx, z + dz)) {
          const n = nav.nodes[k];
          const score = Math.hypot(n.x - x, n.z - z) + 2 * Math.max(0, n.y - y - 0.5) + Math.max(0, y - n.y);
          if (score < fallScore) { fallScore = score; fallback = k; }
          if (score < bestScore) {
            const end = nav.march(x, y, z, n.x, n.z);
            if (end !== null && Math.abs(end - n.y) < 0.05) { bestScore = score; best = k; }
          }
        }
      }
    }
  }
  return best >= 0 ? best : fallback;
}

// The cheapest way from spot a to spot b (A*): { path: [spots], climb: [whether each is reached
// by a ladder] }, or null.
function csNavPath(nav, a, b, can = CS_LEAP_ANY) { // (can: the jumps (csLeapMask's bits) the body can make)
  const { nodes } = nav, n = nodes.length, goal = nodes[b];
  const g = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), up = new Uint8Array(n), done = new Uint8Array(n), leap = new Uint8Array(n);
  const heap = []; // [f, k], smallest f first
  const push = item => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  const guess = k => Math.hypot(nodes[k].x - goal.x, nodes[k].z - goal.z);
  g[a] = 0; push([guess(a), a]);
  while (heap.length) {
    const [, k] = pop();
    if (done[k]) continue;
    done[k] = 1;
    if (k === b) break;
    for (const [to, cost, climb, need] of nodes[k].edges) {
      if (need && !(need & can)) continue;
      const c = g[k] + cost;
      if (c < g[to]) { g[to] = c; prev[to] = k; up[to] = climb ? 1 : 0; leap[to] = need ? need & can : 0; push([c + guess(to), to]); }
    }
  }
  if (!done[b]) return null;
  const path = [], climb = [], jump = [];
  const kind = m => !m ? '' : m & CS_LEAP_ANY ? 'jump' : m & 2 ? 'double' : m & 4 ? 'dash' : 'magic';
  for (let k = b; k >= 0; k = prev[k]) { path.push(k); climb.push(!!up[k]); jump.push(kind(leap[k])); if (k === a) break; }
  return { path: path.reverse(), climb: climb.reverse(), jump: jump.reverse() };
}

// Every spot reachable from `from`, but for those `skip(spot)` leaves out.
function csNavReach(nav, from, skip = () => false) {
  const start = csNavNearest(nav, from), seen = new Uint8Array(nav.nodes.length), out = [];
  if (start < 0) return out;
  const queue = [start];
  seen[start] = 1;
  while (queue.length) {
    const k = queue.pop();
    if (!skip(nav.nodes[k])) out.push(nav.nodes[k]);
    for (const [to] of nav.nodes[k].edges) if (!seen[to]) { seen[to] = 1; queue.push(to); }
  }
  return out;
}

// Where body e should head next to get to `target` ({x, y, z}): the next spot on its route,
// worked out again when the target moves, every few seconds, or when it gets knocked off it.
// Kept on e.route. Straight at the target when there is no route.
function csNavSteer(nav, e, target) {
  let r = e.route;
  const can = CS_LEAP_ANY | (CS_LEAP_BITS[e.ability] || 0); // (the jumps it can make: a plain one, and with its ability)
  if (!r || r.again || r.can !== can || e.clock - r.at > 3 || Math.hypot(r.tx - target.x, r.tz - target.z) > 2.5 || Math.abs(r.ty - target.y) > 1.5) {
    if (r && e.leap) return { x: e.leap.x, y: e.leap.y, z: e.leap.z }; // (mid jump: finish it first)
    const a = csNavNearest(nav, e), b = csNavNearest(nav, target);
    r = e.route = { found: a >= 0 && b >= 0 ? csNavPath(nav, a, b, can) : null, i: 0, at: e.clock, tx: target.x, ty: target.y, tz: target.z, cut: true, can };
  }
  const f = r.found;
  if (!f) return target;
  const spot = i => nav.nodes[f.path[i]];
  // Past each spot it has reached; then (now and then) straight on to a later one it can walk
  // to on the same level, so it doesn't zigzag along the grid.
  while (r.i < f.path.length && Math.hypot(spot(r.i).x - e.x, spot(r.i).z - e.z) < 0.7 && Math.abs(spot(r.i).y - e.y) < 1.2) { r.i++; r.cut = true; }
  if (r.cut && e.ground) {
    r.cut = false;
    for (let k = 0; k < 8 && r.i + 1 < f.path.length && !f.climb[r.i + 1] && !(f.jump && f.jump[r.i + 1]); k++) {
      const next = spot(r.i + 1);
      if (Math.abs(next.y - e.y) > 0.3) break;
      const y = nav.march(e.x, e.y, e.z, next.x, next.z);
      if (y === null || Math.abs(y - next.y) > 0.05) break;
      r.i++;
    }
  }
  if (r.i >= f.path.length) return target;
  const w = spot(r.i), jump = f.jump && f.jump[r.i];
  // At the edge before a jump on its route: csStepEnemy makes it (e.leapTo).
  if (jump && r.i > 0) { const from = spot(r.i - 1); if (e.ground && Math.hypot(from.x - e.x, from.z - e.z) < 1.2 && Math.abs(from.y - e.y) < 0.6) e.leapTo = { x: w.x, y: w.y, z: w.z, kind: jump }; }
  if (e.ground && w.y > e.y + 1.2 && !f.climb[r.i] && !jump) r.again = true; // fell off its route: find a new one
  return w;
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
// The AR's shot: two cards side by side, slightly overlapping, a wider and thicker throw.
const CS_CARD2_PARTS = [-1, 1].map(s => ({ x0: -0.11 + s * 0.065, y0: -0.004 + s * 0.005, z0: -0.15 - s * 0.02, x1: 0.11 + s * 0.065, y1: 0.004 + s * 0.005, z1: 0.15 - s * 0.02, color: [1, 1, 1], kind: 4 }));
// The sniper's shot: 8 cards stacked in a block, flying long side first.
const CS_BRICK_PARTS = Array.from({ length: 8 }, (_, i) => ({ x0: -0.11, y0: -0.034 + i * 0.0085, z0: -0.15, x1: 0.11, y1: -0.028 + i * 0.0085, z1: 0.15, color: i % 2 ? [1, 1, 1] : [0.86, 0.84, 0.85], kind: 4 }));
// A flag (Card Stealer's bases): a card, flying from a pole at the origin, in the side's color.
const CS_FLAG_PARTS = [{ x0: 0.07, y0: -0.5, z0: -0.025, x1: 1.47, y1: 0.5, z1: 0.025, color: [1, 1, 1], kind: 4 }];
// A health pack, standing on the origin: a white box with red crosses on the top and sides.
const CS_PACK_PARTS = (() => {
  const white = [0.96, 0.95, 0.95], red = [0.86, 0.16, 0.16], k = 5;
  const parts = [{ x0: -0.25, y0: 0, z0: -0.25, x1: 0.25, y1: 0.3, z1: 0.25, color: white, kind: k }];
  parts.push({ x0: -0.17, y0: 0.3, z0: -0.05, x1: 0.17, y1: 0.312, z1: 0.05, color: red, kind: k });
  parts.push({ x0: -0.05, y0: 0.3, z0: -0.17, x1: 0.05, y1: 0.312, z1: 0.17, color: red, kind: k });
  for (const sgn of [1, -1]) {
    const z0 = sgn > 0 ? 0.25 : -0.262, z1 = sgn > 0 ? 0.262 : -0.25;
    parts.push({ x0: -0.12, y0: 0.11, z0, x1: 0.12, y1: 0.19, z1, color: red, kind: k });
    parts.push({ x0: -0.04, y0: 0.03, z0, x1: 0.04, y1: 0.27, z1, color: red, kind: k });
    parts.push({ x0: z0, y0: 0.11, z0: -0.12, x1: z1, y1: 0.19, z1: 0.12, color: red, kind: k });
    parts.push({ x0: z0, y0: 0.03, z0: -0.04, x1: z1, y1: 0.27, z1: 0.04, color: red, kind: k });
  }
  return parts;
})();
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

// The triangles for a list of boxes (plus the floor if asked: `floor` is its half width, with an
// optional color and kind). `bottoms` adds the underside to every box (a falling dummy, a flying
// card); a box off the ground always gets one (a table top or an arch to see up into, a block on
// top of another, a tunnel's roof), so nothing raised is hollow from below.
function csMesh(solids, { floor = false, bottoms = false, floorColor = [0.44, 0.41, 0.43], floorKind = 0 } = {}) {
  const pos = [], nrm = [], col = [], uv = [], kind = [];
  const quad = (a, b, c, d, n, color, k, w, hgt) => {
    const corners = [[a, 0, 0], [b, w, 0], [c, w, hgt], [a, 0, 0], [c, w, hgt], [d, 0, hgt]];
    for (const [p, u, v] of corners) {
      pos.push(...p); nrm.push(...n); col.push(...color); uv.push(u, v); kind.push(k);
    }
  };
  if (floor) {
    const F = typeof floor === 'number' ? floor : CS_ARENA;
    quad([-F, 0, F], [F, 0, F], [F, 0, -F], [-F, 0, -F], [0, 1, 0], floorColor, floorKind, F * 2, F * 2);
  }
  for (const { x0, y0, z0, x1, y1, z1, color, kind: k, ghost, hidden, under } of solids) {
    if (ghost || hidden) continue;
    // Crates, targets and cards decorate each face, so their faces run 0..1; the rest measure in meters.
    const unit = k === 1 || k === 3 || k === 4 || k === 14;
    const w = unit ? 1 : x1 - x0, hgt = unit ? 1 : y1 - y0, d = unit ? 1 : z1 - z0;
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color, k, w, hgt);   // front
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], color, k, w, hgt);  // back
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], color, k, d, hgt);  // left
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], color, k, d, hgt);   // right
    quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], color, k, w, d);     // top
    if (bottoms || under || y0 > 0.01) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], color, k, w, d);
  }
  return { pos, nrm, col, uv, kind, count: pos.length / 3 };
}

// Move the player by (dx, dz) and let gravity act for `dt`. Changes p = {x, y, z, vy, ground}.
// A box with `pass` (a spawn room's barrier) doesn't stop a body of that team (p.team).
function csMove(p, solids, dx, dz, dt) {
  const sz = csSize(p), RAD = csRad(p), STEP = CS_STEP * sz, TOP = CS_EYE * sz + 0.1; // (a juggernaut is wider, taller, and steps higher)
  const overlaps = (b, x, z) => x + RAD > b.x0 && x - RAD < b.x1 && z + RAD > b.z0 && z - RAD < b.z1 && !(b.pass && b.pass === p.team);
  const blocks = b => b.y1 > p.y + STEP && b.y0 < p.y + TOP;
  // One axis at a time, so the player slides along walls instead of sticking. A box it was
  // already in before the step (one that just came back, say) doesn't push it: pushing it out
  // to an edge could put it through a wall.
  const x0 = p.x;
  p.x += dx;
  for (const b of solids) {
    if (!blocks(b) || !overlaps(b, p.x, p.z) || overlaps(b, x0, p.z)) continue;
    p.x = dx > 0 ? b.x0 - RAD - 1e-4 : b.x1 + RAD + 1e-4;
  }
  const z0 = p.z;
  p.z += dz;
  for (const b of solids) {
    if (!blocks(b) || !overlaps(b, p.x, p.z) || overlaps(b, p.x, z0)) continue;
    p.z = dz > 0 ? b.z0 - RAD - 1e-4 : b.z1 + RAD + 1e-4;
  }
  // The highest surface under the player that is low enough to stand on.
  let floor = 0;
  for (const b of solids) if (b.y1 <= p.y + STEP && overlaps(b, p.x, p.z)) floor = Math.max(floor, b.y1);
  // Bumping a ceiling (the underside of a stacked crate, a tunnel's roof) stops a jump, a dash or
  // a climb, with the head kept just under it (any higher and the ceiling would count as a wall).
  p.vy -= CS_GRAVITY * dt;
  const head = p.y + TOP;
  p.y += p.vy * dt;
  if (p.vy > 0) {
    for (const b of solids) {
      if (b.y0 >= head - 1e-6 && b.y0 < p.y + TOP && overlaps(b, p.x, p.z)) { p.y = b.y0 - TOP - 1e-4; p.vy = 0; }
    }
  }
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
// Whether there's something to stand on under (x, z), from a little over y down `depth` m (Orbwars'
// edges: below them, only sky).
function csFloorUnder(solids, x, y, z, depth = 8) {
  const m = CS_RADIUS - 0.05; // (where a body's edge would still be on it)
  for (const b of solids) if (b.y1 <= y + 0.6 && b.y1 >= y - depth && x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m) return true;
  return false;
}
function csJump(b) {
  if (!b.ground && !(b.coyote > 0)) return false;
  b.vy = CS_JUMP * (b.jumpK || 1); b.ground = false; b.coyote = 0; // (jumpK: Soft Step's higher jump)
  return true;
}

// Ladders (Card Stealer): a body against one and moving toward it climbs it at CS_CLIMB, up to
// its top, where it steps off onto what's there. Moving any other way lets go.
const CS_CLIMB = 5; // m/s
// The ladder body b climbs when it moves at (wantX, wantZ), or null. A ladder is { x0, z0, x1, z1:
// the strip in front of its face, y0, y1: the heights it's climbable between, nx, nz: the way its
// face looks }.
function csLadderAt(b, ladders, wantX, wantZ) {
  const sp = Math.hypot(wantX, wantZ), reach = CS_RADIUS + 0.15;
  if (!ladders || sp < 0.5) return null;
  for (const L of ladders) {
    if (b.y < L.y0 - 0.5 || b.y >= L.y1) continue;
    const rx = L.nx ? reach : 0, rz = L.nz ? reach : 0; // (out from the face it may be a step away; along it, in front of the ladder)
    if (b.x + rx < L.x0 || b.x - rx > L.x1 || b.z + rz < L.z0 || b.z - rz > L.z1) continue;
    if ((wantX * L.nx + wantZ * L.nz) / sp < -0.5) return L;
  }
  return null;
}

// Move a body for dt at velocity (wantX, wantZ) in m/s, climbing any of `ladders` it pushes into.
// Returns how far it moved.
function csStep(b, solids, wantX, wantZ, dt, ladders = solids.ladders) {
  b.vx = wantX; b.vz = wantZ;
  b.onLadder = !b.dash && !!csLadderAt(b, ladders, wantX, wantZ);
  if (b.onLadder) b.vy = CS_CLIMB + CS_GRAVITY * dt; // (gravity is taken off again in csMove)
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
// No range limit on throws (everyone's): farther than any map is across, so a card goes as far as
// it's aimed, spread and all. (Not Infinity: points along the ray are worked out from it.)
const CS_RAY_RANGE = 500;
function csRay(o, dir, solids, targets = []) {
  const range = CS_RAY_RANGE;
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

// Does a cloud of Smoke Shuffle ({ x, y (its ground), z, r }) stand between points a and b?
function csSmokeBlocks(a, b, clouds) {
  if (!clouds || !clouds.length) return false;
  const d = CS_VEC.add(b, a, -1), len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1e-9;
  return clouds.some(c => {
    const m = [c.x, c.y + c.r * 0.5, c.z]; // (a ball, its middle a little up from the ground)
    const t = Math.max(0, Math.min(1, ((m[0] - a[0]) * d[0] + (m[1] - a[1]) * d[1] + (m[2] - a[2]) * d[2]) / len2));
    return Math.hypot(a[0] + d[0] * t - m[0], a[1] + d[1] * t - m[1], a[2] + d[2] * t - m[2]) < c.r * 0.9;
  });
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

const CS_ENEMY_HP = 150, CS_PLAYER_HP = 150;
const CS_ENEMY = {
  turn: 5,         // radians per second it can turn
  near: 6,         // backs off when closer than this
  far: 14,         // walks in when farther than this (or when it can't see you)
  react: 0.5,      // seconds it has to see you before it starts throwing
  interval: 0.1,   // seconds between throws (the classes' shot cooldowns, plus up to a quarter more)
  spread: 0.105,   // radians: wide, so much of a spray misses unless you stand still up close
  damage: 7,
  speed: 120,      // m/s its cards fly: they take time to reach you, and only hurt if they do
  ammo: 26,        // throws before it stops to reload
  reload: 1.3,     // seconds a reload takes
  look: 'double',  // what its throws look like (see CS_CLASSES)
};
// Card Stealer's enemies each throw like one of the classes, picked at random whenever one
// appears (and again when it comes back), as fast as that class does. Since there are several
// of them their cards are much less accurate and hit for less, and they fly (dodgeable) rather
// than hitting at once (fast, and aimed a little ahead of you, so only a quick change of
// direction dodges them): counting reloads, each lands about 15 damage a second on someone at
// the range it likes (up close for the SMG, far off for the sniper).
const CS_ENEMY_CLASSES = {
  speed: { ...CS_ENEMY, kind: 'SMG', interval: 0.06, damage: 3, spread: 0.13, speed: 100, near: 4, far: 10, ammo: 52, reload: 1.2, look: 'single' },
  poker: { ...CS_ENEMY, kind: 'AR' },
  deliberate: { ...CS_ENEMY, kind: 'Rifle', interval: 0.2, damage: 10, spread: 0.077, speed: 135, near: 8, far: 18, reload: 1.8 },
  counter: { ...CS_ENEMY, kind: 'Semi-auto', interval: 0.3, damage: 10, spread: 0.06, speed: 150, near: 10, far: 22, ammo: 6, reload: 1.5 },
  heavy: { ...CS_ENEMY, kind: 'Sniper', interval: 1.5, damage: 30, spread: 0.031, speed: 200, near: 12, far: 26, react: 1, ammo: 6, reload: 1.8, look: 'brick' },
};
const csRandomEnemyClass = () => { const ids = Object.keys(CS_ENEMY_CLASSES); return ids[Math.floor(Math.random() * ids.length)]; };
// They get a random movement ability too (see csStepEnemy for how each uses it).
const csRandomEnemyAbility = () => CS_ABILITIES[Math.floor(Math.random() * CS_ABILITIES.length)].id;
// A combat boost and a power, picked when it appears. Soft Step isn't among the powers: you don't
// listen for enemies.
const CS_ENEMY_POWERS = ['shark', 'sharp', 'thick', 'hands'];
const csRandomEnemyCombat = () => CS_COMBAT[Math.floor(Math.random() * CS_COMBAT.length)].id;
const csRandomEnemyPower = () => CS_ENEMY_POWERS[Math.floor(Math.random() * CS_ENEMY_POWERS.length)];

// Advanced bot settings (each game's setup screen, kept in settings.adv by game: fight, jug, tdm,
// stealer, capture): for each side ('enemy', 'ally') what its bots may use and how well they play
// (diff: one of CS_DIFFS; kept now, used by the bots later), and any bot set apart on its own
// (adv.bots['enemy-0'] and so on). A bot always keeps something to use in each kind.
const CS_DIFFS = [['simple', 'Simple'], ['skilled', 'Skilled'], ['expert', 'Expert'], ['genius', 'Genius']];
const CS_BOT_PICKS = [
  { key: 'klass', label: 'Weapons', opts: Object.keys(CS_ENEMY_CLASSES).map(id => [id, csClass(id).name]) },
  { key: 'ability', label: 'Abilities', opts: CS_ABILITIES.map(a => [a.id, a.name]) },
  { key: 'combat', label: 'Combat boosts', opts: CS_COMBAT.map(a => [a.id, a.name]) },
  { key: 'power', label: 'Powers', opts: CS_ENEMY_POWERS.map(id => [id, csPower(id).name]) },
];
const csBotCfg = () => ({ diff: 'simple', ...Object.fromEntries(CS_BOT_PICKS.map(c => [c.key, c.opts.map(o => o[0])])) });
// The rules for bot i of `side` under a game's advanced settings (null: none set).
const csBotRules = (adv, side, i) => (adv && ((adv.bots && adv.bots[`${side}-${i}`]) || adv[side])) || null;
// Fit bot e to its rules: whatever it has that isn't allowed is swapped for something that is.
function csFitBot(e, r) {
  if (!r) return;
  const oldPower = e.power;
  for (const c of CS_BOT_PICKS) {
    const ok = r[c.key];
    if (!ok || !ok.length) continue;
    const v = e[c.key];
    if (v == null && c.key !== 'klass' && ok.length >= c.opts.length) continue; // (none, as the game gives it, while all are allowed)
    if (ok.includes(c.key === 'klass' ? v || 'poker' : v)) continue; // (Duel's plain enemy throws as the AR does)
    e[c.key] = ok[Math.floor(Math.random() * ok.length)];
  }
  if ((oldPower === 'thick') !== (csHas(e, 'thick'))) { // (Thick Deck's health, given or taken back)
    const more = (csHas(e, 'thick') ? 1 : -1) * CS_PW.thick * (e.jug ? CS_JUG.hp : 1);
    e.max += more; e.hp = Math.max(e.state === 'up' ? 1 : 0, Math.min(e.max, e.hp + more));
  }
  e.diff = r.diff || 'simple';
}
// Difficulty (see CS_DIFFS), as a level: 0 simple (as bots always played), 1 skilled (aims a
// little better, plays its tag smarter, reloads behind cover), 2 expert (all that, aims 40%
// better, and moves far better: slide jumps, its ability all the time, high ground).
// 3 genius: an expert that aims better still, moves even more, and learns how you play (see
// csRender's Genius): e.gStyle (how it should move), e.gRange (the distance it fights best at),
// e.gHigh and e.gCover (how much high ground and cover suit it against you), 0..1.
// A movement style from weights ({ slide: 2, walk: 1, ... }), at random by weight.
function csPickStyle(w) {
  if (!w) return 'slide';
  let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(w)) if ((r -= v) <= 0) return k;
  return 'slide';
}
const CS_GENIUS_KEY = 'carduretor_shooter_genius';
const csLevel = e => (e.diff === 'genius' ? 3 : e.diff === 'expert' ? 2 : e.diff === 'skilled' ? 1 : 0);
// Genius with Card Wall: puts one up at once between itself and your shots (`ahead` m toward
// you), stays behind it `hold` s, and can again after `cool` s (+ up to 2).
const CS_GENIUS_WALL = { ahead: 1.8, hold: 1.4, cool: 7 };
const CS_EXPERT_SLIDE = 7; // m/s an expert's slide jumps add to its walk (about a slide's speed in all)
const CS_LEVEL = {
  spread: [1, 0.8, 0.6, 0.5],     // its throws' spread, times this (skilled 20% tighter, expert 40%, genius 50%)
  lead: [0.4, 0.5, 0.55, 0.6],    // how far ahead of a moving target it aims (share of the card's flight)
};
// The powers' numbers: Sharp Eye (damage, and headshots' instead), Thick Deck (extra health), Fast
// Hands (reload time share; throws come this much faster), Soft Step (moving faster; jumping higher).
const CS_PW = { sharp: 1.2, sharpHead: 1.3, thick: 100, reload: 0.5, fire: 1.2, quietSpeed: 1.2, quietJump: 1.2 };
// Whether someone has a power: the one picked (d.power, e.power), or one of those bought in Orbwars (powers).
const csHas = (who, id) => !!who && (who.power === id || (!!who.powers && who.powers.includes(id)));
const csSharp = (damage, head) => Math.round(damage * (head ? CS_PW.sharpHead : CS_PW.sharp));
// A card (or a boost) hits an enemy or a teammate. Returns the damage dealt.
const csHitFoe = (e, damage, dir) => csHitDummy(e, damage, dir);

// A blocky magician facing +z with its feet at the origin, about as tall as a person (2 m with its
// top hat): a tailcoat in its side's color (kind 13) over a white shirt front and a bow tie, a
// cream head with card-suit (spade) eyes, a black top hat with a band in its color, and its right
// arm reaching forward, white-gloved, with a deck in hand. Its left arm (with a wand) and its legs
// are drawn apart (CS_ARM_PARTS, CS_LEG_PARTS) so they can swing as it walks.
const CS_MAGE = { dark: [0.13, 0.12, 0.13], coat: [1, 1, 1], white: [0.96, 0.95, 0.93], skin: [0.94, 0.88, 0.8], pants: [0.22, 0.21, 0.24] };
const CS_ENEMY_PARTS = (() => {
  const { dark, coat, white, skin } = CS_MAGE;
  const part = (x0, y0, z0, x1, y1, z1, color, kind = 5) => ({ x0, y0, z0, x1, y1, z1, color, kind });
  // A spade, in pixels, centered at (x, y) on the front of the head.
  const spade = (x, y) => [
    part(x - 0.007, y + 0.02, 0.13, x + 0.007, y + 0.032, 0.138, dark),   // (the point,
    part(x - 0.017, y + 0.006, 0.13, x + 0.017, y + 0.02, 0.138, dark),   //   widening
    part(x - 0.027, y - 0.012, 0.13, x + 0.027, y + 0.006, 0.138, dark),  //   to the lobes,
    part(x - 0.006, y - 0.03, 0.13, x + 0.006, y - 0.012, 0.138, dark),   //   and the stem)
  ];
  return [
    part(-0.22, 0.8, -0.12, 0.22, 1.42, 0.12, coat, 13),            // the coat
    part(-0.18, 0.55, -0.13, 0.18, 0.8, -0.08, coat, 13),           // its tails
    part(-0.07, 1.02, 0.12, 0.07, 1.42, 0.13, white),               // shirt front
    part(-0.07, 1.33, 0.13, 0.07, 1.39, 0.145, dark),               // bow tie
    part(-0.02, 1.15, 0.13, 0.02, 1.18, 0.14, dark),                // a button
    part(-0.13, 1.44, -0.13, 0.13, 1.72, 0.13, skin),               // head
    ...spade(-0.06, 1.6), ...spade(0.06, 1.6),                      // eyes
    part(-0.035, 1.5, 0.13, 0.035, 1.515, 0.136, dark),             // mouth
    part(-0.18, 1.72, -0.18, 0.18, 1.75, 0.18, dark),               // hat: brim,
    part(-0.122, 1.75, -0.122, 0.122, 1.8, 0.122, coat, 13),        //   band,
    part(-0.12, 1.8, -0.12, 0.12, 1.98, 0.12, dark),                //   crown
    part(0.22, 1.24, -0.06, 0.34, 1.36, 0.4, coat, 13),             // right arm, reaching forward
    part(0.215, 1.235, 0.4, 0.345, 1.365, 0.5, white),              // its glove
    part(0.2, 1.365, 0.36, 0.36, 1.41, 0.58, [1, 1, 1], 4),         // the deck in its hand
  ];
})();
// Hung from the shoulder (left arm, with a glove and a wand held forward) and the hips (legs, with
// shoes), swinging about there.
const CS_ARM_PARTS = [
  { x0: -0.06, y0: -0.5, z0: -0.06, x1: 0.06, y1: 0, z1: 0.06, color: CS_MAGE.coat, kind: 13 },
  { x0: -0.065, y0: -0.6, z0: -0.065, x1: 0.065, y1: -0.5, z1: 0.065, color: CS_MAGE.white, kind: 5 },
  { x0: -0.014, y0: -0.57, z0: 0.065, x1: 0.014, y1: -0.542, z1: 0.3, color: CS_MAGE.dark, kind: 5 },
  { x0: -0.016, y0: -0.572, z0: 0.3, x1: 0.016, y1: -0.54, z1: 0.36, color: CS_MAGE.white, kind: 5 },
];
const CS_LEG_PARTS = [
  { x0: -0.1, y0: -0.72, z0: -0.11, x1: 0.1, y1: 0, z1: 0.11, color: CS_MAGE.pants, kind: 5 },
  { x0: -0.105, y0: -0.8, z0: -0.12, x1: 0.105, y1: -0.72, z1: 0.17, color: CS_MAGE.dark, kind: 5 },
];
const CS_ARM_AT = [-0.28, 1.4], CS_HIP_X = 0.11, CS_HIP_Y = 0.8; // (the left shoulder: x, y; the hips: ±x, y)
const CS_ENEMY_HAND = [0.28, 1.39, 0.55]; // where its cards leave from (local)
// What cards hit on an enemy (or a teammate): each part of it, turned the way it faces; the legs
// and the swinging arm count where they swing.
const CS_ENEMY_HITS = [
  { x0: -0.22, y0: 0.8, z0: -0.13, x1: 0.22, y1: 1.42, z1: 0.14 },   // body (with its tails and bow tie)
  { x0: -0.18, y0: 0.55, z0: -0.14, x1: 0.18, y1: 0.8, z1: -0.08 },  // tails
  { x0: -0.13, y0: 1.44, z0: -0.13, x1: 0.13, y1: 1.72, z1: 0.14 },  // head
  { x0: -0.18, y0: 1.72, z0: -0.18, x1: 0.18, y1: 1.98, z1: 0.18 },  // hat
  { x0: 0.2, y0: 1.23, z0: -0.06, x1: 0.36, y1: 1.41, z1: 0.58 },    // right arm and deck
  { x0: -0.35, y0: 0.8, z0: -0.3, x1: -0.21, y1: 1.4, z1: 0.3 },     // left arm, as far as it swings
  { x0: -0.22, y0: 0, z0: -0.32, x1: 0.22, y1: 0.8, z1: 0.32 },      // legs, as far as they swing
];
function csFoeHitboxes(e) {
  const k = csSize(e); // (a juggernaut's are all bigger)
  return CS_ENEMY_HITS.map(b => {
    const cs = [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]].map(([lx, lz]) => csLocalToWorld([lx * k, 0, lz * k], e.x, e.y, e.z, e.yaw));
    const xs = cs.map(c => c[0]), zs = cs.map(c => c[2]);
    const legs = b.y0 === 0, low = csLow(e); // (crouched: all of it lower, the legs shorter)
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: e.y + b.y0 * k - (legs ? 0 : low), y1: e.y + b.y1 * k - low, z0: Math.min(...zs), z1: Math.max(...zs) };
  });
}
// Its body for bumping into (walking, and walls of cards standing up): a box round all of it.
const CS_ENEMY_HITBOX = [{ x0: -0.34, y0: 0, z0: -0.34, x1: 0.34, y1: 1.98, z1: 0.34 }];
// The heads (an enemy's, the dummy's), for headshots: a hit whose line also goes through one.
const CS_ENEMY_HEAD = { x0: -0.17, y0: 1.44, z0: -0.17, x1: 0.17, y1: 1.98, z1: 0.17 }; // (round its head and hat, whichever way it faces)
const CS_DUMMY_HEAD = { x0: -0.19, y0: 1.62, z0: -0.18, x1: 0.19, y1: 1.99, z1: 0.18 };
// Those, sized to a body (a juggernaut's bigger): its box round all of it, and its head.
const csScaleBox = (b, k) => ({ x0: b.x0 * k, y0: b.y0 * k, z0: b.z0 * k, x1: b.x1 * k, y1: b.y1 * k, z1: b.z1 * k });
const csFoeBox = e => { const b = csPlace([csScaleBox(CS_ENEMY_HITBOX[0], csSize(e))], e.x, e.y, e.z); b[0].y1 -= csLow(e); return b; };
const csFoeHead = e => { const h = csPlace([csScaleBox(CS_ENEMY_HEAD, csSize(e))], e.x, e.y - csLow(e), e.z)[0]; return h; };
// Where a bot's cards leave from, in the world.
const csHandAt = e => { const h = csLocalToWorld(CS_ENEMY_HAND.map(v => v * csSize(e)), e.x, e.y, e.z, e.yaw); h[1] -= csLow(e); return h; };
// The player as a target, standing or low (crouched or sliding).
const csPlayerBox = (p, low) => { const k = csSize(p); return csPlace([{ x0: -0.3 * k, y0: 0, z0: -0.3 * k, x1: 0.3 * k, y1: (low ? CS_CROUCH_H : CS_STAND_H) * k, z1: 0.3 * k }], p.x, p.y, p.z); };

// Bot tags: each bot (enemy or teammate) gets one when it first appears and keeps it all game,
// through knockouts and rounds. It's never shown; it decides how the bot plays:
//   aggressive: after its target nearly all the time: gets in close, hardly takes cover, searches
//     longer, and (on the castle) keeps a rough idea of where you are; always hunts.
//   safe: keeps its health up: at full or nearly (75%+) it fights as usual; below that it holds
//     back (waits for you rather than searching, fights from the far end of its range); below
//     half it retreats out of sight to cover and goes for healing (Healing Whirls from farther,
//     health packs on the castle).
//   objective: goes for the objective (guarding the stacks, capturing flags); in Duel and Team
//     Deathmatch, a team player: sticks with its teammates and goes after whoever one is fighting.
//     In between aggressive and safe otherwise.
//   flanker: doesn't come at you head on: circles round to your side or back first.
//   lurker: waits at a spot with a view (high up if it can), and doesn't push in when it sees
//     you; moves on after a while, or when shot at.
//   support: stays with its teammates (the most hurt, or one in a fight), lobs its Healing Whirl
//     (which it more often has) on them; only given to a bot with teammates.
const CS_TAGS = ['aggressive', 'safe', 'objective', 'flanker', 'lurker', 'support'];
// Tags for a side's n bots: dealt from shuffled decks of all of them, so there are about as many
// of each (`mates` false: no support, for a bot with no teammates).
function csDealTags(n, mates = true) {
  const kinds = CS_TAGS.filter(t => mates || t !== 'support'), out = [];
  while (out.length < n) out.push(...[...kinds].sort(() => Math.random() - 0.5));
  return out.slice(0, n);
}
function csNewEnemy(at = CS_FIGHT_ENEMY, klass = null, ability = null, combat = csRandomEnemyCombat(), power = csRandomEnemyPower(), tag = csDealTags(1)[0]) {
  if (tag === 'support' && combat !== 'heal' && Math.random() < 0.5) combat = 'heal'; // (support: more often a Healing Whirl)
  return {
    tag,
    ...csNewDummy(CS_ENEMY_HP + (power === 'thick' ? CS_PW.thick : 0)), stays: true, klass, // (Thick Deck: 250 health)
    // its combat boost (cbUse: one it's using this step, for the screen to carry out; cbT: a gold
    // flash after using one) and power; dazzle: seconds left blinded by a Glare
    combat, power, cbT: 0, cbCool: 3 + Math.random() * 4, cbUse: null, dazzle: 0, underFire: 0, fireFrom: null, cover: null, coverIn: 0, // klass: one of CS_ENEMY_CLASSES (null = Fight's enemy, CS_ENEMY)
    ability, abCool: 2, dash: null, boost: null, usedDouble: false, climb: false, flinch: false, magicAt: null, // ability: a CS_ABILITIES id, or null
    x: at.x, y: at.y || 0, z: at.z, vy: 0, ground: true, yaw: at.yaw ?? CS_FIGHT_ENEMY.yaw, team: 'enemy',
    cool: 1.2, ammo: null, seen: 0, stride: 0, legs: 0, clock: 0, dodgeIn: 4, dodgeSide: 1, dodgeT: 0, detour: 0, detourSide: 1, stuckT: 0,
    alert: 0, lastX: at.x, lastZ: at.z, goal: null, goalT: 0, downFor: 0, dropped: false, counted: false,
    // (coming back forgets what it was doing: its search, its area to sweep, whom it was after)
    mode: null, lastSeen: undefined, searchFor: undefined, hintAt: undefined, calledAt: undefined, cell: null, tgt: null, pickIn: 0, waitUntil: 0,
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
// it fights as in Fight; when it can't see you it walks to goal(e) ({x, y, z, hold}: hold =
// stay there), which knows where and when it last saw you (e.lastX/Y/Z, e.lastSeen).
// Taking cover: when it's being shot at (e.underFire, set by the screen as cards fly past it),
// a spot near it (on its way to `target` if it can, so it moves up from cover to cover) that
// the shooter's eye (`from`) can't see its chest or head at: free to stand in, with footing, and
// a straight walk away. Null when there's none.
// peek: only a spot with a peek spot beside it (`peek`, 1 to 2.2 m to its side, also free to
// stand in and walk to) that does see the shooter: to hide behind and step out from to shoot.
const CS_COVER = { reach: [2.5, 4, 6, 8.5], spots: 12, fire: 2.2, hold: [0.7, 1.6], again: [2.5, 4.5], chance: 0.8, near: 3 };
// (Genius, low: also cover that hides it only crouched (see CS_BOT_CROUCH), which it peeks over
// by standing up; and it keeps away from where it has been knocked out (e.gDown, by csGKey).)
const CS_COVER_STAND = [[0, 1.15], [0, 1.7], [1, 1.4], [-1, 1.4]], CS_COVER_LOW = [[0, 0.7], [0, 1.35], [1, 0.95], [-1, 0.95]];
function csFindCover(e, from, target, solids, back = false, peek = false, low = false) { // (back: away from the target, to get out of the fight)
  const A = (solids.size || CS_ARENA) - 0.6;
  const toT0 = Math.hypot(target.x - e.x, target.z - e.z);
  const hidden = (x, y, z, pts = CS_COVER_STAND) => { // (chest and head, across the body's width)
    const fx = x - from[0], fz = z - from[2], fl = Math.hypot(fx, fz) || 1, sx = -fz / fl * 0.45, sz = fx / fl * 0.45;
    return pts.every(([w, hh]) => {
      const v = [x + sx * w - from[0], y + hh - from[1], z + sz * w - from[2]], span = Math.hypot(...v);
      return span > 1 && csRay(from, CS_VEC.scale(v, 1 / span), solids).t < span - 0.4;
    });
  };
  const fits = (x, y, z) => !solids.some(b => !b.ghost && !(b.pass && b.pass === e.team)
    && x + 0.35 > b.x0 && x - 0.35 < b.x1 && z + 0.35 > b.z0 && z - 0.35 < b.z1 && y + 1.8 > b.y0 && y + 0.15 < b.y1);
  const footing = (x, y, z) => y < 0.3 || csRay([x, y + 0.5, z], [0, -1, 0], solids).t < 0.85;
  let best = null, bestScore = Infinity;
  const turn = Math.random() * Math.PI * 2;
  for (const r of CS_COVER.reach) for (let k = 0; k < CS_COVER.spots; k++) {
    const a = turn + k * Math.PI * 2 / CS_COVER.spots, dx = Math.cos(a), dz = Math.sin(a);
    const x = e.x + dx * r, z = e.z + dz * r, y = e.y;
    if (Math.abs(x) > A || Math.abs(z) > A) continue;
    const toT = Math.hypot(target.x - x, target.z - z);
    if (toT < CS_COVER.near) continue;
    const died = e.gDown ? Math.min(3, e.gDown[csGKey(x, y, z)] || 0) * 3 : 0; // (genius: not where it keeps getting knocked out)
    const score = r + (toT - toT0) * (back ? -1.2 : 1.2) + died; // (nearer and further forward is better; or back)
    if (score >= bestScore) continue;
    if (!fits(x, y, z) || !footing(x, y, z)) continue;
    const stand = hidden(x, y, z), crouch = !stand && low && hidden(x, y, z, CS_COVER_LOW);
    if (!stand && !crouch) continue;
    if (csRay([e.x, y + 0.6, e.z], [dx, 0, dz], solids).t < r - 0.3) continue; // (a wall in the way)
    const sight = (ax, az) => { // (its eye, standing, to the shooter's chest: as it sees, in csStepEnemy)
      const o = [ax, y + 1.7 * csSize(e), az], v = [from[0] - ax, from[1] - 0.4 - o[1], from[2] - az], span = Math.hypot(...v);
      return csRay(o, CS_VEC.scale(v, 1 / span), solids).t >= span - 0.2;
    };
    const peeks = [];
    if (peek && crouch && sight(x, z)) peeks.push({ x, y, z, up: true }); // (over it: standing up, right there)
    if (peek) { // (a step to its side, out of cover, with a clear shot at the shooter: the nearest each side)
      const fx = x - from[0], fz = z - from[2], fl = Math.hypot(fx, fz) || 1, sx = -fz / fl, sz = fx / fl;
      const sides = new Set();
      for (const off of [1, -1, 1.6, -1.6, 2.2, -2.2]) {
        if (sides.has(Math.sign(off))) continue;
        const qx = x + sx * off, qz = z + sz * off;
        if (Math.abs(qx) > A || Math.abs(qz) > A || !fits(qx, y, qz) || !footing(qx, y, qz)) continue;
        if (csRay([x, y + 0.6, z], [sx * Math.sign(off), 0, sz * Math.sign(off)], solids).t < Math.abs(off) - 0.2) continue;
        const sh = Math.sign(off) * 0.35; // (and from a little short of it, where it may stop)
        if (sight(qx, qz) && sight(qx - sx * sh, qz - sz * sh)) { peeks.push({ x: qx, y, z: qz }); sides.add(Math.sign(off)); }
      }
    }
    if (peek && !peeks.length) continue;
    best = { x, y, z, ...(peeks.length ? { peek: peeks[0], peeks } : {}), ...(crouch ? { low: true } : {}) }; bestScore = score;
  }
  return best;
}

function csStepEnemy(e, p, solids, blockers, dt, brain = null) {
  if (e.state !== 'up') return null;
  e.clock += dt;
  const K = CS_ENEMY_CLASSES[e.klass] || CS_ENEMY; // how it throws
  let dx = p.x - e.x, dz = p.z - e.z, dist = Math.hypot(dx, dz) || 1e-6;
  let toPlayer = csAngle(Math.atan2(dx, -dz) - e.yaw);

  // Can it see the player's chest?
  const eye = [e.x, e.y + csEyeY(e), e.z];
  let chest = [p.x, p.y + (p.eyeH || CS_EYE) - 0.4, p.z];
  const span = Math.hypot(chest[0] - eye[0], chest[1] - eye[1], chest[2] - eye[2]);
  const look = [(chest[0] - eye[0]) / span, (chest[1] - eye[1]) / span, (chest[2] - eye[2]) / span];
  let sees = !(brain && brain.ignore) && (!brain || dist < brain.sight) && csRay(eye, look, solids).t >= span - 0.2;
  if (sees && csSmokeBlocks(eye, chest, solids.clouds)) sees = false; // (Smoke Shuffle hides you)
  if (e.dazzle > 0) { e.dazzle = Math.max(0, e.dazzle - dt); sees = false; } // (blinded by a Glare)
  let goal = null; // where it walks when it isn't fighting you
  if (brain) {
    if (sees && (dist < 9 || Math.abs(toPlayer) < 1.2 || e.alert > 0 || (e.cover && e.cover.peek))) { e.alert = 4; e.lastX = p.x; e.lastY = p.y; e.lastZ = p.z; e.lastSeen = e.clock; }
    else { sees = false; e.alert = Math.max(0, e.alert - dt); }
    if (brain.ignore) e.alert = 0;
    if (!sees) goal = brain.goal(e); // (which searches where it last saw you: e.lastX/Y/Z, e.lastSeen)
  }
  // Genius, not seeing you: it goes by where it thinks you are (brain.know: where it last saw or
  // heard you, or was told), never where you really are. (Others in Duel just know.)
  if (!sees && csLevel(e) === 3 && brain && brain.know) {
    const k = brain.know(e);
    if (k) { p = k; dx = p.x - e.x; dz = p.z - e.z; dist = Math.hypot(dx, dz) || 1e-6; toPlayer = csAngle(Math.atan2(dx, -dz) - e.yaw); chest = [p.x, p.y + (p.eyeH || CS_EYE) - 0.4, p.z]; }
  }
  e.seen = sees ? e.seen + dt : 0;
  // Its tag (see CS_TAGS) and how hurt it is change how close it fights and when it takes cover.
  const lvl = csLevel(e), hurt = e.max ? Math.max(0, 1 - e.hp / e.max) : 0;
  // Skilled and up: a safe bot fights like an aggressive one while it's healthy (under 30% hurt).
  const tag = lvl && e.tag === 'safe' && hurt < 0.3 ? 'aggressive' : e.tag;
  const careful = tag === 'safe' && hurt > (lvl ? 0.3 : 0.25), fleeing = tag === 'safe' && hurt > 0.5;
  let near = tag === 'aggressive' ? K.near * (lvl ? 0.5 : 0.6) : careful ? K.far * 0.85 : K.near;
  let far = tag === 'aggressive' ? K.far * (lvl ? 0.65 : 0.75) : careful ? K.far + 4 : tag === 'lurker' ? Infinity : K.far; // (lurker: doesn't push in; skilled aggressive: closer still)
  if (lvl === 3 && e.gRange && !careful) { near = Math.max(2, e.gRange - 3); far = e.gRange + 4; } // (genius: keeps to the range that suits it against you)
  // Genius timing (e.gTiming, set by the screen): in close while its target is weak (reloading,
  // hurt, just used its ability), and back while it's the weak one (reloading, losing).
  if (lvl === 3 && e.gTiming === 'push' && !fleeing) { near = 2; far = Math.min(far, 8); }
  else if (lvl === 3 && e.gTiming === 'back') { near = Math.max(near, K.far * 0.85); far = Math.max(far, K.far + 4); }
  if (lvl === 3 && e.gSneak && sees) { near = 2; far = 5; } // (genius, unnoticed, your back turned: creeping in close before it throws)
  const quiet = lvl === 3 && !!(e.gSneak || e.gQuiet); // (sneaking up, or getting round to flank: no throws, no dodges, nothing to give it away)
  // Under fire: off to cover (see csFindCover), staying there a moment after the shots stop, then
  // back to the fight (and, being nearer, on to the next cover when shot at again).
  if (e.underFire) e.underFire = e.underFire > 0 ? Math.max(0, e.underFire - dt) : Math.min(0, e.underFire + dt); // (below 0: chose to stand and fight, for that long)
  if (e.coverIn > 0) e.coverIn -= dt;
  if (e.cover) {
    const c = e.cover, there = Math.hypot(c.x - e.x, c.z - e.z) < 0.45;
    c.t += dt; if (there) c.held += dt;
    // With a peek spot: hidden a moment (longer the more hurt), then a step out to shoot (long
    // enough to see you and throw), and back.
    if (c.peek && (there || c.ph === 'peek')) {
      c.phT = (c.phT ?? 0.6 + Math.random() * 0.6) - dt;
      if (lvl === 3 && c.ph === 'peek' && e.shotT > 0.3) c.shotOut = true; // (shot at as it peeked: you're watching that spot)
      if (c.phT <= 0) {
        c.ph = c.ph === 'peek' ? 'hide' : 'peek';
        if (lvl !== 3) c.phT = c.ph === 'peek' ? K.react + 0.8 + Math.random() * 0.5 : 0.8 + hurt * 1.2 + Math.random() * 0.8;
        else if (c.ph === 'hide') c.phT = 0.5 + hurt * 1.2 + Math.random() * 1.8 + (c.shotOut ? 0.8 : 0); // (genius: never the same wait twice)
        else {
          // Genius: out the other side now and then (always, if it was shot at last time), and
          // sometimes only a quick look, back before you can line up on it (a fake: no throw).
          const other = (c.peeks || []).filter(q => q !== c.peek);
          if (other.length && (c.shotOut || Math.random() < 0.55)) c.peek = other[Math.floor(Math.random() * other.length)];
          c.fake = !c.shotOut && Math.random() < 0.25; c.shotOut = false;
          c.phT = c.fake ? 0.3 + Math.random() * 0.15 : K.react + 0.6 + Math.random() * 0.9;
        }
      }
    }
    if ((e.underFire <= 0 && c.held >= c.stay && !(fleeing && sees)) || c.t > (c.peek ? 18 : fleeing ? 10 : 6)) { e.cover = null; e.coverIn = CS_COVER.again[0] + Math.random() * (CS_COVER.again[1] - CS_COVER.again[0]); }
  } else if (((e.underFire > 0 && e.fireFrom && (lvl === 3 && e.gTiming === 'push' ? false : lvl === 3 && e.gTiming === 'back' ? true : lvl === 3 && e.gCover != null ? e.gCover > 0.5 || hurt > 0.7 : !(tag === 'aggressive' && hurt < 0.7))) || (fleeing && sees)) && !(e.coverIn > 0)) {
    // (genius: takes cover when shot at if cover suits it against you, and fights in the open if
    // not; never while pushing a weak target, always while backing off)
    // (aggressive: only when badly hurt; safe below half: whenever it's seen, back out of the fight)
    const from = e.underFire > 0 && e.fireFrom ? e.fireFrom : [p.x, p.y + 1.5, p.z];
    // (Hurt: cover it can peek out of to shoot back, if there's any near; else any cover.)
    const c = (hurt > 0.4 && csFindCover(e, from, p, solids, fleeing, true, lvl === 3)) || csFindCover(e, from, p, solids, fleeing, false, lvl === 3);
    if (c) e.cover = { ...c, t: 0, held: 0, hold: true, cover: true, stay: c.peek ? 8 : (CS_COVER.hold[0] + Math.random() * (CS_COVER.hold[1] - CS_COVER.hold[0])) * (fleeing ? 4 : 1) }; // (hold: stand still there)
    else e.coverIn = 1; // (none near: fight on, and look again soon)
  }
  // Genius: at its cover spot (not stepping out to peek), it crouches down behind it; it stands
  // to move, and to peek out and throw.
  {
    const c = e.cover, down = lvl === 3 && c && c.ph !== 'peek' && Math.hypot(c.x - e.x, c.z - e.z) < 0.45 && e.ground !== false;
    e.low = Math.max(0, Math.min(1, (e.low || 0) + (down ? 6 : -6) * dt));
  }
  // Skilled and up: reloading where it can be seen, it steps behind cover until it's done.
  // (Genius: backing off, it does so too.)
  const backing = lvl === 3 && e.gTiming === 'back';
  if (lvl && !e.cover && sees && (e.reloadUntil > e.clock + 0.5 || backing) && !(e.coverIn > 0)) {
    const c = (backing && hurt > 0.4 && csFindCover(e, [p.x, p.y + 1.5, p.z], p, solids, hurt > 0.5, true, true)) || csFindCover(e, [p.x, p.y + 1.5, p.z], p, solids, backing && hurt > 0.5, false, lvl === 3);
    if (c) e.cover = { ...c, t: 0, held: 0, hold: true, cover: true, stay: Math.max(e.reloadUntil - e.clock, backing ? 2 : 0) };
    else e.coverIn = 1;
  }
  // Genius: you turned its way before it was close (e.gDuck, from the screen): into cover a
  // moment, to wait for you to look away again.
  if (lvl === 3 && e.gDuck) {
    e.gDuck = false;
    const c = !e.cover && csFindCover(e, [p.x, p.y + 1.5, p.z], p, solids, false, true, true);
    if (c) e.cover = { ...c, t: 0, held: 0, hold: true, cover: true, stay: 1.5 + Math.random() };
  }
  // Expert: in a fight, now and then it heads for a higher spot near it with a view of its target.
  if (lvl >= 2 && brain && brain.perch && sees && !e.cover && !goal && !(lvl === 3 && e.gHigh != null && e.gHigh < 0.35)) { // (genius: only if high ground suits it)
    if (!e.perch || e.clock > e.perch.until || (Math.hypot(e.perch.x - e.x, e.perch.z - e.z) < 0.8 && Math.abs(e.perch.y - e.y) < 0.6)) {
      const done = e.perch && e.clock <= e.perch.until; // (got there: it fights from it for a while)
      e.perch = done ? { ...e.perch, x: e.x, y: e.y, z: e.z, until: e.clock + 4 + Math.random() * 3, held: true }
        : e.clock > (e.perchNext || 0) ? brain.perch(e, p) : null;
      if (!done) e.perchNext = e.clock + (lvl === 3 && e.gHigh > 0.65 ? 2 + Math.random() * 2 : 5 + Math.random() * 4);
    }
    if (e.perch && !e.perch.held) goal = e.perch;
  }
  if (e.cover) goal = e.cover.ph === 'peek' ? { ...e.cover.peek, hold: true, cover: true } : e.cover;
  else if (lvl === 3 && e.gQuiet && e.gFlank) goal = { x: e.gFlank.x, y: e.gFlank.y ?? e.y, z: e.gFlank.z }; // (round to its side, unseen, before the crossfire)
  // Healing Whirls (everyone in one heals, either side): it would rather be in one than not, and
  // the more hurt it is, the farther it goes for one (up to 28 m, if the whirl lasts till it gets
  // there), and from half health down, before taking cover. In one, it stays in (nearer the
  // middle the more hurt it is): see where it walks, below.
  const HR = CS_CB.heal.radius, seek = tag === 'safe' ? 4 + 40 * hurt : tag === 'aggressive' ? (hurt > 0.6 ? 24 * hurt : 0) : 4 + 24 * hurt;
  let whirl = null, whirlIn = false;
  for (const st of solids.storms || []) {
    if (!st.heal || Math.abs(st.y - e.y) > 2) continue;
    const off = Math.hypot(st.x - e.x, st.z - e.z);
    if (off < HR - 0.3) { whirl = st; whirlIn = true; break; }
    if (off < seek && off / CS_WALK < st.left - 0.5 && (!whirl || off < Math.hypot(whirl.x - e.x, whirl.z - e.z))) whirl = st;
  }
  if (whirl && (!e.cover || hurt > 0.5 || tag === 'safe')) {
    if (!whirlIn) goal = { x: whirl.x, y: whirl.y, z: whirl.z, hold: true };
    else if (hurt > 0 && goal && !goal.cover) goal = null; // (no wandering off to search: it fights from in here)
  }

  // Where it heads: its goal when it isn't fighting; on a big map, you too when it sees you but
  // you're out of range or on another level. brain.route finds the way there (around walls, up
  // and down levels): the next spot to walk to. Otherwise (and in Duel) it walks straight.
  const px = dx / dist, pz = dz / dist; // toward you
  const chase = goal || (brain && sees && ((dist > far && !careful) || (Math.abs(p.y - e.y) > 1.5 && tag !== 'lurker' && !careful)) ? { x: p.x, y: p.y, z: p.z } : null);
  e.leapTo = null; // (set by its route at the edge before a jump)
  const via = chase ? (brain && brain.route ? brain.route(e, chase) : chase) : p;
  const sDist = Math.hypot(via.x - e.x, via.z - e.z) || 1e-6;
  const tx = (via.x - e.x) / sDist, tz = (via.z - e.z) / sDist; // the way it walks to get there
  // Point: at you when it sees you, else the way it's walking.
  // (Genius, having lost you: facing where you'll show up again, as it waits or closes in.)
  const preAim = lvl === 3 && !sees && !!(brain && brain.know) && e.lastSeen !== undefined && e.clock - e.lastSeen < 10 && !(e.detour > 0) && (!!e.cover || !!(goal && goal.hold) || dist < 16);
  const aimOut = sees || preAim || (e.cover && e.cover.peek && !(e.detour > 0)); // (in cover it peeks out of: facing you, ready to step out and throw)
  const diff = csAngle(Math.atan2(aimOut ? px : tx, -(aimOut ? pz : tz)) - e.yaw);
  e.yaw = csAngle(e.yaw + Math.max(-CS_ENEMY.turn * dt, Math.min(CS_ENEMY.turn * dt, diff)));

  // Walk: in when far or out of sight, back when close, side to side in between. When stuck
  // on something, sidestep for a moment (alternating sides).
  let mx, mz;
  if (e.detour > 0) {
    e.detour -= dt;
    mx = -tz * e.detourSide + tx * 0.3; mz = tx * e.detourSide + tz * 0.3;
  } else if (goal) {
    const there = Math.hypot(goal.x - e.x, goal.z - e.z) < (goal.cover ? 0.3 : goal.hold ? 0.8 : 1.2) && Math.abs((goal.y ?? e.y) - e.y) < 1.2;
    if (there) { mx = 0; mz = 0; } else { mx = tx; mz = tz; }
  } else if (!sees || chase || dist > far) { mx = tx; mz = tz; }
  else if (dist < near) { mx = -px * 0.7; mz = -pz * 0.7; }
  else if (lvl === 3 && e.gFlank && Math.hypot(e.gFlank.x - e.x, e.gFlank.z - e.z) > 2.5) { // (genius with teammates: round to its own side of the target, still strafing a little)
    const fx = e.gFlank.x - e.x, fz = e.gFlank.z - e.z, fl = Math.hypot(fx, fz), side = Math.sin(e.clock * 0.9) * 0.35;
    mx = fx / fl * 0.85 - pz * side; mz = fz / fl * 0.85 + px * side;
  } else { const side = Math.sin(e.clock * 0.9) * (tag === 'lurker' ? 0.25 : 0.6); mx = -pz * side; mz = px * side; }
  // Dodge: now and then (sooner after being hit) it jumps and runs to one side.
  e.dodgeIn -= dt;
  const pace = CS_WALK * (csSize(e) > 1 ? CS_JUG.speed : 1); // (a juggernaut is slower)
  // Genius: each dodge in the style you miss it most in (see e.gStyle): a slide jump, a plain
  // jump, a quick walk the other way, a moment standing still, or its movement ability.
  let style = lvl === 3 ? csPickStyle(e.gStyle) : lvl === 2 ? 'slide' : 'jump';
  if (style === 'ability' && (!e.ability || e.abCool > 0 || e.ability === 'double')) style = e.ability === 'double' ? 'jump' : 'slide';
  const peeking = !!(e.cover && e.cover.peek); // (fighting from cover: no dodging out of it)
  if (sees && !quiet && e.ground && e.dodgeIn <= 0 && !peeking && (style === 'walk' || style === 'still' || style === 'ability')) {
    e.dodgeSide = -(e.dodgeSide || 1);
    e.dodgeIn = 0.6 + Math.random() * 0.5;
    if (style === 'walk') e.walkT = 0.8; else if (style === 'still') e.stillT = 0.6; else e.wantAbility = true;
  } else if (sees && !quiet && e.ground && e.dodgeIn <= 0 && !peeking && csJump(e)) {
    e.dodgeSide = lvl >= 2 ? -(e.dodgeSide || 1) : Math.random() < 0.5 ? 1 : -1; // (expert: side to side)
    e.dodgeT = 2 * CS_JUMP / CS_GRAVITY; // as long as the jump lasts
    e.dodgeIn = lvl === 3 ? 0.6 + Math.random() * 0.5 : lvl === 2 ? 0.9 + Math.random() * 0.8 : 3 + Math.random() * 3.5; // (genius: more still)
    // Expert: each one a slide jump, fast to the side (a little in or out, to keep its range).
    if (style === 'slide') {
      const inOut = dist > far ? 0.35 : dist < near ? -0.35 : 0, sx = -pz * e.dodgeSide + px * inOut, sz = px * e.dodgeSide + pz * inOut, sl = Math.hypot(sx, sz) || 1;
      e.boost = { vx: sx / sl * CS_EXPERT_SLIDE, vz: sz / sl * CS_EXPERT_SLIDE, t: 0, dur: 1.1, hold: 0.35 };
    }
  }
  // Expert, on its way somewhere (not fighting): slide jumps down any clear straight stretch.
  if (e.walkT > 0) { e.walkT -= dt; mx = -pz * e.dodgeSide; mz = px * e.dodgeSide; } // (genius: a quick walk to the side)
  if (e.stillT > 0) { e.stillT -= dt; mx = 0; mz = 0; } // (genius: standing still a moment)
  if (lvl >= 2 && !sees && e.ground && !e.boost && !e.dash && e.dodgeT <= 0 && (mx || mz) && e.clock > (e.travelNext || 0)) {
    const ml = Math.hypot(mx, mz), ux = mx / ml, uz = mz / ml;
    if (csRay([e.x, e.y + 0.5, e.z], [ux, 0, uz], blockers).t > 6 && Math.hypot(via.x - e.x, via.z - e.z) > 3 && csJump(e)) {
      e.boost = { vx: ux * CS_EXPERT_SLIDE * 0.9, vz: uz * CS_EXPERT_SLIDE * 0.9, t: 0, dur: 0.8, hold: 0.25 };
      e.travelNext = e.clock + (lvl === 3 ? 0.7 : 0.9) + Math.random() * 0.4;
    }
  }
  if (e.dodgeT > 0) {
    e.dodgeT -= dt;
    mx = -pz * e.dodgeSide; mz = px * e.dodgeSide;
  }
  // Genius: out of where your Card Burst or Card Hurricane is coming down (e.gEvade, from the
  // screen: one it saw you throw), or is.
  if (lvl === 3 && e.gEvade) {
    const v = e.gEvade, ox = e.x - v.x, oz = e.z - v.z, o = Math.hypot(ox, oz);
    if ((v.t -= dt) <= 0 || o > v.r) e.gEvade = o > v.r && v.t > 0 ? v : null;
    else { const ux = o > 0.1 ? ox / o : -pz, uz = o > 0.1 ? oz / o : px; mx = ux; mz = uz; if (o < v.r * 0.6 && v.t < 0.9) e.wantAbility = true; }
  }
  // In a Healing Whirl and hurt: it keeps within it (strafing, backing off, dodging), pulled back
  // toward the middle when near its edge; the more hurt, the nearer the middle.
  if (whirlIn && hurt > 0 && !(e.cover && hurt <= 0.5)) {
    const ox = e.x - whirl.x, oz = e.z - whirl.z, o = Math.hypot(ox, oz) || 1e-6, ux = ox / o, uz = oz / o;
    const keep = HR * (0.85 - 0.45 * hurt);
    if (o > keep * 0.6) { const out = mx * ux + mz * uz; if (out > 0) { mx -= ux * out; mz -= uz * out; } }
    if (o > keep) { mx -= ux * 0.6; mz -= uz * 0.6; }
  }
  // A jump on its route (Orbwars' rocks), at the edge: a plain one, or with its movement ability as
  // the route says (waiting there for the ability to be ready), then steering for the far side
  // all the way. (No more than a player could do with the same ability.)
  const LT = e.leapTo;
  if (LT && e.ground && !e.leap && !e.dash) {
    const lx = LT.x - e.x, lz = LT.z - e.z, ld = Math.hypot(lx, lz) || 1, dh = LT.y - e.y;
    let go = false;
    if (LT.kind === 'jump' || LT.kind === 'double') go = csJump(e);
    else if (LT.kind === 'dash') go = e.abCool === 0 && csJump(e);
    else if (LT.kind === 'magic' && e.abCool === 0) {
      const vy = Math.min(18, Math.sqrt(2 * CS_GRAVITY * (Math.max(0, dh) + 1.1))), T = (vy + Math.sqrt(Math.max(0, vy * vy - 2 * CS_GRAVITY * dh))) / CS_GRAVITY, hs = ld / T * 0.75;
      e.vy = vy; e.ground = false;
      e.boost = { vx: lx / ld * hs, vz: lz / ld * hs, t: 0, dur: T + 0.2, hold: T };
      e.magicAt = [e.x, e.y + 0.1, e.z]; e.abCool = 3.5 + Math.random() * 1.5; e.abAt = e.clock;
      go = true;
    }
    if (go) { e.leap = { ...LT, t: 0, dashed: false }; e.dodgeT = 0; e.detour = 0; e.walkT = 0; e.stillT = 0; if (LT.kind !== 'magic') e.boost = null; }
    else { mx = 0; mz = 0; } // (waiting at the edge for its ability)
  }
  if (e.leap) {
    const lv = e.leap, lx = lv.x - e.x, lz = lv.z - e.z, ld = Math.hypot(lx, lz);
    lv.t += dt;
    if ((e.ground && lv.t > 0.15) || lv.t > 3) e.leap = null;
    else {
      const k = lv.kind === 'double' ? CS_DOUBLE_FAST : 1; // (Double Jump: 20% faster, as you are)
      mx = ld > 0.25 ? lx / ld * k : 0; mz = ld > 0.25 ? lz / ld * k : 0;
      if (lv.kind === 'double' && !e.usedDouble && e.vy < 1) { e.vy = CS_DOUBLE_JUMP; e.usedDouble = true; }
      if (lv.kind === 'dash' && !lv.dashed && e.vy < 2.5) {
        lv.dashed = true;
        const up = Math.max(0, lv.y + 0.9 - e.y), vl = Math.hypot(lx, up, lz) || 1;
        e.dash = { x: lx / vl, z: lz / vl, y: up / vl, t: 0 }; e.abCool = 2.5 + Math.random(); e.abAt = e.clock;
      }
      if (ld < 1.5 && e.boost && !e.dash) e.boost = null; // (over the far side: no flying past it)
    }
  }
  // It moves with the player's physics: speeds (sideways a bit slower), gravity and jumps.
  if (!e.leap) { const fx = Math.sin(e.yaw), fz = -Math.cos(e.yaw), along = mx * fx + mz * fz;
    mx = fx * along + (mx - fx * along) * CS_STRAFE; mz = fz * along + (mz - fz * along) * CS_STRAFE; }
  let vx = mx * pace, vz = mz * pace;
  // Its movement ability, if it has one:
  //   Double Jump: a second jump at the top of a dodge jump (to the other side), or to get over
  //     something it's stuck on.
  //   Dash: sideways to dodge when hit (now and then otherwise), or at you when you're out of range.
  //   Magic Jump: a card burst at its feet throws it sideways or at you, or over what it's stuck on.
  // (Only it is moved; magicAt tells the screen where to show the burst.)
  if (e.ability) {
    e.abCool = Math.max(0, e.abCool - dt);
    if (e.ground) { e.usedDouble = false; e.climb = false; }
    const stuck = e.ground && e.stuckT > 0.25, leaping = !!e.leap || !!e.leapTo; // (a jump on its route uses its ability its own way)
    if (e.ability === 'double') {
      if (stuck && !leaping) { csJump(e); e.climb = true; }
      if (!leaping && !e.ground && !e.usedDouble && (e.vy < 1 || (lvl === 3 && e.shotT > 0 && e.vy < 4)) && (e.dodgeT > 0 || e.climb || (lvl === 3 && e.shotT > 0 && sees) || (lvl >= 2 && goal && (goal.y ?? e.y) > e.y + 0.8))) {
        e.vy = CS_DOUBLE_JUMP; e.usedDouble = true;
        if (e.dodgeT > 0) {
          e.dodgeSide = -e.dodgeSide; e.dodgeT = 2 * CS_JUMP / CS_GRAVITY;
          if (lvl >= 2 && e.boost) { const sp = Math.hypot(e.boost.vx, e.boost.vz); e.boost = { vx: -pz * e.dodgeSide * sp, vz: px * e.dodgeSide * sp, t: 0, dur: 1.1, hold: 0.35 }; } // (expert: the slide jump's speed, turned the other way)
        }
      }
    } else if (!leaping && e.abCool === 0 && !e.dash && (stuck || e.wantAbility || (lvl === 3 && sees && e.shotT > 0) || (sees && !quiet && (e.flinch || dist > far + 3 || Math.random() < dt * (lvl === 3 ? 1.8 : lvl === 2 ? 1.2 : 0.25))) || (lvl >= 2 && !sees && e.ground && Math.hypot(via.x - e.x, via.z - e.z) > 6 && Math.random() < dt * 0.8))) {
      // (expert: far more often in a fight, and to get places faster)
      const side = Math.random() < 0.5 ? 1 : -1;
      const toward = stuck || (!sees && !e.gEvade) || (sees && dist > far + 3 && !e.flinch && !e.gEvade);
      let dx1 = toward ? tx : -pz * side, dz1 = toward ? tz : px * side;
      if (lvl === 3 && e.gEvade && !stuck) { const ox = e.x - e.gEvade.x, oz = e.z - e.gEvade.z, ol = Math.hypot(ox, oz) || 1; dx1 = ox / ol; dz1 = oz / ol; } // (out of the blast)
      // (Genius, shots coming: across their line, away from the shooter's aim.)
      if (lvl === 3 && e.shotT > 0 && e.shotFrom && !stuck) { const sx = e.x - e.shotFrom[0], sz = e.z - e.shotFrom[2], sl = Math.hypot(sx, sz) || 1; dx1 = -sz / sl * side; dz1 = sx / sl * side; }
      const quick = lvl === 3 ? 0.5 : lvl === 2 ? 0.6 : 1; // (expert, genius: its ability back sooner)
      e.wantAbility = false; e.abAt = e.clock; // (when it last used it: Genius notes how you do against it then)
      if (e.ability === 'dash' && !stuck) {
        e.dash = { x: dx1, z: dz1, t: 0 };
        e.abCool = (2.5 + Math.random()) * quick;
      } else if (e.ability === 'magic' && e.ground) {
        e.vy = 12; e.ground = false;
        e.boost = { vx: dx1 * 13, vz: dz1 * 13, t: 0, dur: 1 };
        e.magicAt = [e.x, e.y + 0.1, e.z];
        e.abCool = (3.5 + Math.random() * 1.5) * quick;
      }
      e.flinch = false;
    }
  }
  {
    if (e.dash) {
      e.dash.t += dt;
      vx = e.dash.x * CS_DASH_SPEED; vz = e.dash.z * CS_DASH_SPEED;
      if (e.dash.y) e.vy = e.dash.y * CS_DASH_SPEED; // (a dash up, on a jump on its route)
      if (e.dash.t >= CS_DASH_S) { e.boost = { vx: vx * 0.45, vz: vz * 0.45, t: 0, dur: 0.3 }; e.dash = null; }
    } else if (e.boost) { // (a fling, a slide jump's speed: fading, after holding a moment if it does)
      e.boost.t += dt * (e.ground && e.boost.t > 0.08 ? 2.5 : 1);
      const hold = e.boost.hold || 0, left = Math.max(0, 1 - Math.max(0, e.boost.t - hold) / (e.boost.dur - hold)), fade = left * left;
      vx += e.boost.vx * fade; vz += e.boost.vz * fade;
      if (left <= 0) e.boost = null;
    }
  }
  // Orbwars: it never walks (or dodges, or slides) off an edge into the sky, but for a jump on its
  // route; a shove (a Card Burst) still can put it over.
  const vl = Math.hypot(vx, vz);
  if (solids.void && vl > 0.01 && !e.leap && !(e.boost && e.boost.shove) && !csFloorUnder(solids, e.x + vx / vl * 0.5, e.y, e.z + vz / vl * 0.5) && csFloorUnder(solids, e.x, e.y, e.z)) {
    vx = 0; vz = 0; e.boost = null; e.dash = null; e.dodgeT = 0;
    if (e.route && !e.leapTo) e.route.again = true;
  }
  const step = pace * dt;
  // (It takes a ladder only when walking forward into it: not while backing away from you.)
  const forward = (vx * Math.sin(e.yaw) - vz * Math.cos(e.yaw)) / (Math.hypot(vx, vz) || 1) > 0.5;
  const moved = csStep(e, blockers, vx, vz, dt, forward ? solids.ladders : null);
  const wanted = Math.hypot(mx, mz) * step;
  e.stride += moved * 3.2;
  e.legs += ((e.ground && moved > wanted * 0.3 && wanted > 1e-4 ? 1 : 0) - e.legs) * Math.min(1, dt * 8); // how much the legs swing
  if (e.ground && wanted > 1e-4 && moved < wanted * 0.3 && e.detour <= 0) {
    e.stuckT += dt;
    if (e.stuckT > 0.35) { e.detour = 1.1; e.detourSide = -e.detourSide; e.stuckT = 0; if (e.route) e.route.again = true; }
  } else e.stuckT = 0;

  // Its combat boost: once it has been fighting you for a moment, facing you, when it suits the
  // boost (Spread Hand up close, Smoke Shuffle when hurt...); then again after the cooldown. The
  // screen carries it out (e.cbUse); cbT is a gold flash as it does.
  if (e.cbT > 0) e.cbT = Math.max(0, e.cbT - dt);
  e.cbCool -= dt;
  if (e.shotT > 0) e.shotT -= dt;
  // Genius with Card Wall: shots coming its way (e.shotFrom, set by the screen), it blocks them.
  if (lvl === 3 && e.combat === 'wall' && e.cbCool <= 0 && e.shotT > 0 && e.shotFrom && e.clock > 1) {
    e.cbUse = { id: 'wall', eye, chest, feet: [p.x, p.y, p.z], vel: [0, 0, 0], from: csHandAt(e), block: e.shotFrom.slice() };
    e.cbCool = CS_GENIUS_WALL.cool + Math.random() * 2;
    e.cbT = 0.5; e.shotT = 0;
    e.cover = { x: e.x, y: e.y, z: e.z, t: 0, held: 0, hold: true, cover: true, stay: CS_GENIUS_WALL.hold }; // (behind it, a moment)
  }
  // Genius: each boost when it does the most (e.gSense, from the screen: whether its target is
  // reloading, standing still, aiming at it):
  //   Smoke Shuffle to break your aim when it's hurt and shot at, or reloading in view;
  //   Glare as you peek out (just seen) or line up on it; Healing Whirl in cover, or when badly
  //   hurt; Spread Hand up close while you reload; Card Burst, Card Hurricane and Sticky Ace where
  //   you'll be (or onto you behind cover, or standing still); Card Radar soon after losing you.
  //   (Card Wall: above.)
  if (lvl === 3 && !quiet && e.combat && e.combat !== 'wall' && e.cbCool <= 0 && e.clock > 1 && !e.cbUse) {
    const G = e.gSense || {}, facing = Math.abs(toPlayer) < 0.35, inCover = e.cover && Math.hypot(e.cover.x - e.x, e.cover.z - e.z) < 0.6;
    const lob = dist > 5 && dist < 26 && (sees ? facing && (G.still || G.reload || dist < 12) : !(brain && brain.ignore) && dist < 20 && e.clock - (e.lastSeen ?? -99) < 3); // (unseen: behind cover, just now)
    const use = {
      smoke: hurt > 0.4 && (e.shotT > 0 || (sees && e.reloadUntil > e.clock + 0.8)),
      glare: sees && facing && dist > 4 && dist < 22 && (e.seen < 0.6 || G.aimed),
      heal: (hurt > 0.4 && (inCover || !sees)) || hurt > 0.7,
      spread: sees && facing && dist < 10 && (G.reload || dist < 6),
      burst: lob, hurricane: lob,
      sticky: sees && facing && dist < 22 && (G.still || dist < 10),
      radar: !sees && !(brain && brain.ignore) && e.clock - (e.lastSeen ?? -99) > 2 && e.clock > 3,
    }[e.combat];
    if (use) {
      const lead = G.still ? 0 : 0.7; // (lobbed: where you'll be)
      const feet = e.combat === 'heal' ? [e.x, e.y, e.z] : [p.x + (p.vx || 0) * lead, p.y, p.z + (p.vz || 0) * lead];
      e.cbUse = { id: e.combat, eye, chest, feet, vel: [p.vx || 0, 0, p.vz || 0], from: e.combat === 'radar' ? eye : csHandAt(e) };
      e.cbCool = csCombat(e.combat).cooldown + Math.random() * 2;
      e.cbT = 0.5;
    }
  }
  if (lvl !== 3 && e.combat && sees && e.seen >= K.react + 0.4 && e.cbCool <= 0 && Math.abs(toPlayer) < 0.35) {
    const suits = {
      spread: dist < 12, burst: dist > 5 && dist < 26, hurricane: dist > 5 && dist < 26, smoke: e.hp < e.max * 0.7,
      wall: dist > 7, glare: dist > 4 && dist < 22, sticky: dist < 24, radar: false, heal: false, // (Card Radar and Healing Whirl: see below)
    }[e.combat];
    if (suits) {
      e.cbUse = { id: e.combat, eye, chest, feet: [p.x, p.y, p.z], vel: [p.vx || 0, 0, p.vz || 0], from: csHandAt(e) };
      e.cbCool = csCombat(e.combat).cooldown + Math.random() * 4;
      e.cbT = 0.5;
    }
  }

  // Healing Whirl: at its own feet when it's hurt (seeing you or not).
  if (lvl !== 3 && e.combat === 'heal' && e.hp < e.max * 0.6 && e.cbCool <= 0 && e.clock > 2) {
    e.cbUse = { id: 'heal', eye, chest, feet: [e.x, e.y, e.z], vel: [0, 0, 0], from: csHandAt(e) };
    e.cbCool = csCombat('heal').cooldown + Math.random() * 4;
    e.cbT = 0.5;
  }
  // Card Radar: used the other way round, when it has lost track of you for a while (to find you).
  if (lvl !== 3 && e.combat === 'radar' && !sees && !(brain && brain.ignore) && e.cbCool <= 0 && e.clock - (e.lastSeen ?? -99) > 4 && e.clock > 3) {
    e.cbUse = { id: 'radar', eye, chest, feet: [p.x, p.y, p.z], vel: [0, 0, 0], from: eye };
    e.cbCool = csCombat('radar').cooldown + Math.random() * 4;
    e.cbT = 0.5;
  }

  // Throw: once it has seen you for a moment and is facing you.
  e.cool -= dt;
  if (quiet || (lvl === 3 && e.cover && e.cover.fake && e.cover.ph === 'peek')) return null; // (genius: holding fire, or only a quick look)
  if (!sees || e.seen < K.react || Math.abs(toPlayer) > 0.2 || e.cool > 0) return null;
  e.cool = K.interval * (1 + Math.random() * 0.25) / (csHas(e, 'hands') ? CS_PW.fire : 1); // (Fast Hands: faster)
  e.ammo = (e.ammo ?? K.ammo) - 1;
  if (e.ammo <= 0) { e.ammo = K.ammo; e.cool = K.reload * (csHas(e, 'hands') ? CS_PW.reload : 1) + Math.random() * 0.3; e.reloadUntil = e.clock + e.cool; } // out: a reload before the next (Fast Hands: shorter)
  // Aimed at your chest, a little ahead of you if you're moving (part of the way you'd get while
  // the card flies), so a card isn't dodged just by walking.
  const big = csSize(e) > 1; // (a juggernaut aims better: tighter, and leading you more)
  const fly = Math.hypot(chest[0] - eye[0], chest[1] - eye[1], chest[2] - eye[2]) / (K.speed || 70) * (big ? 0.75 : CS_LEVEL.lead[lvl]); // (better the higher its difficulty)
  let aim = [chest[0] + (p.vx || 0) * fly, chest[1], chest[2] + (p.vz || 0) * fly];
  // Genius, at you: where you'll be, from your habits (e.gLead: how long you keep strafing one
  // way before turning back, and how often you jump when shot at), the whole flight ahead.
  const L = lvl === 3 && !big ? e.gLead : null;
  if (L) {
    const T = fly / CS_LEVEL.lead[lvl], turn = Math.max(0, L.run - L.since), t1 = Math.min(T, turn), t2 = T - t1; // (t2: after you turn back)
    aim = [chest[0] + (p.vx || 0) * (t1 - t2 * 0.8), chest[1], chest[2] + (p.vz || 0) * (t1 - t2 * 0.8)];
    const rise = t => Math.max(0, CS_JUMP * t - 0.5 * CS_GRAVITY * t * t);
    if (!p.ground) aim[1] = Math.max(L.floor + (chest[1] - p.y), chest[1] + (p.vy || 0) * T - 0.5 * CS_GRAVITY * T * T); // (in the air: where the arc takes you)
    else if (L.jump > 0.45) aim[1] += rise(T) * L.jump;                                                              // (you jump when shot at)
  }
  const f = CS_VEC.norm(CS_VEC.add(aim, eye, -1));
  const right = CS_VEC.norm(CS_VEC.cross(f, [0, 1, 0])), up = CS_VEC.cross(right, f);
  const a = Math.random() * Math.PI * 2, r = K.spread * CS_SPREAD_K * (big ? CS_JUG.aim : 1) * CS_LEVEL.spread[lvl] * Math.sqrt(Math.random()); // (CS_SPREAD_K: every weapon, theirs too)
  const dir = CS_VEC.norm(CS_VEC.add(CS_VEC.add(f, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a))));
  return { eye, dir, damage: K.damage, sharp: csHas(e, 'sharp'), look: K.look, speed: K.speed, from: csHandAt(e) };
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
uniform vec3 uEye; uniform vec3 uAccent; uniform vec3 uCard; uniform float uDim;
varying vec3 vPos; varying vec3 vNrm; varying vec3 vCol; varying vec2 vUv; varying float vKind;
float line(float v, float w) { float d = abs(fract(v) - 0.5); return smoothstep(0.5 - w, 0.5, d); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43.7585); }
// Bricks w long and h high, every other row shifted half a brick: how much mortar (x) and a
// number for the brick (y, to vary its shade).
vec2 bricks(vec2 q, float w, float h) {
  vec2 b = vec2(q.x / w, q.y / h);
  b.x += 0.5 * mod(floor(b.y), 2.0);
  return vec2(max(line(b.x, 0.05), line(b.y, 0.09)), hash(floor(b)));
}
void main() {
  vec3 c = vCol;
  if (vKind > 8.5 && vKind < 9.5) {
    // A spawn room's barrier: see-through, in its team's color, with a faint grid (every half
    // meter) and a brighter band at the bottom, so it reads as a wall you can see through.
    float grid = max(line(vUv.x * 2.0, 0.05), line(vUv.y * 2.0, 0.05));
    float foot = 1.0 - smoothstep(0.0, 0.35, vUv.y);
    gl_FragColor = vec4(mix(c, vec3(1.0), 0.35 * grid + 0.3 * foot), 0.22 + 0.4 * grid + 0.35 * foot);
    return;
  }
  if (vKind > 9.5 && vKind < 11.5) {
    // Smoke Shuffle's card dust (10) and the ground under a Card Hurricane (11): see-through, in
    // the thrower's color (uCard).
    float edge = max(line(vUv.x, 0.06), line(vUv.y, 0.06));
    gl_FragColor = vKind < 10.5 ? vec4(mix(uCard, vec3(1.0), 0.1 * edge), 0.4) : vec4(mix(uCard, vec3(1.0), 0.3), 0.18 + 0.3 * edge);
    return;
  }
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
    // Walls and pillars: faint bands every block (1.5 m).
    c = c * (1.0 - 0.1 * line(vPos.y / 1.5, 0.014));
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
  } else if (vKind > 5.5 && vKind < 6.5 || vKind > 6.5 && vKind < 7.5 && vNrm.y < 0.5) {
    // Castle stone (and the earth's sides and undersides, in the tunnels): bricks on the sides,
    // flagstones on top.
    vec3 n = abs(vNrm);
    vec2 b = n.y > 0.5 ? bricks(vPos.xz, 1.4, 1.0) : bricks(n.x > 0.5 ? vPos.zy : vPos.xy, 1.0, 0.5);
    vec3 base = vKind < 6.5 ? c : vec3(0.36, 0.33, 0.31);
    c = mix(base * (0.88 + 0.18 * b.y), base * 0.62, b.x);
  } else if (vKind > 6.5 && vKind < 7.5) {
    // Grass, in patches of slightly different shades.
    c *= 0.9 + 0.07 * hash(floor(vPos.xz * 0.5)) + 0.07 * hash(floor(vPos.xz * 1.7));
  } else if (vKind > 11.5 && vKind < 12.5) {
    // Duel's blocks: gray, with a faint grid every half meter and a seam where blocks meet (every
    // 1.5 m, CS_BLOCK: the map is built on that grid).
    vec3 n = abs(vNrm);
    vec2 q = n.y > 0.5 ? vPos.xz : n.x > 0.5 ? vPos.zy : vPos.xy;
    float grid = max(line(q.x * 2.0, 0.04), line(q.y * 2.0, 0.04));
    float seam = max(line(q.x / 1.5, 0.018), line(q.y / 1.5, 0.018));
    c = mix(c, c * 0.84, grid);
    c = mix(c, c * 0.55, seam);
  } else if (vKind > 12.5 && vKind < 13.5) {
    // Cloth in the wearer's side's color (uCard), shaded by the vertex color.
    c = uCard * c;
  } else if (vKind > 7.5 && vKind < 8.5) {
    // Wood: planks.
    c *= 0.9 + 0.14 * hash(vec2(floor(vUv.x * 2.0), 3.0));
    c = mix(c, c * 0.6, line(vUv.x * 2.0, 0.05));
  } else if (vKind > 13.5 && vKind < 14.5) {
    // Glowing (Orbwars' orbs, and its magic and arcane floors): lit from within, not by the sun,
    // brightest at each face's edges.
    vec2 m = min(vUv, vec2(1.0) - vUv);
    float rim = 1.0 - smoothstep(0.0, 0.2, min(m.x, m.y));
    gl_FragColor = vec4(mix(c, vec3(1.0), 0.18 + 0.4 * rim), 1.0);
    return;
  } else if (vKind > 14.5 && vKind < 15.5) {
    // Rock (Orbwars' floating islands): rough and blotchy.
    vec3 q = floor(vPos * 0.8);
    c *= 0.8 + 0.12 * hash(q.xz + q.y * 7.1) + 0.1 * hash(floor(vPos.xz * 2.1 + vPos.y * 1.7));
  }
  vec3 sun = normalize(vec3(0.45, 0.85, 0.3));
  float light = 0.55 + 0.45 * max(dot(normalize(vNrm), sun), 0.0);
  c *= light;
  // Below uDim (the tunnels, on the castle map) it's darker. (No fog: far things stay clear.)
  c *= 1.0 - 0.4 * (1.0 - smoothstep(uDim - 0.8, uDim + 0.3, vPos.y));
  gl_FragColor = vec4(c, 1.0);
}`;

const CS_SEE_THROUGH = new Set(['barrier', 'puff', 'disc']); // meshes drawn see-through (see csGl's draw)
// `dim`: the height below which things are drawn darker (the tunnels; far below for no tunnels).
function csGl(canvas, meshes, accent, { dim = -100 } = {}) {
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
  gl.uniform3fv(u('uAccent'), accent);
  gl.uniform1f(u('uDim'), dim);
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
      // See-through things (the spawn rooms' barriers) last, blended over the rest, from both sides.
      for (const [name, model, cardColor] of items) if (!CS_SEE_THROUGH.has(name)) drawMesh(gpu[name], model, cardColor);
      const clear = items.filter(([name]) => CS_SEE_THROUGH.has(name));
      if (clear.length) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false); gl.disable(gl.CULL_FACE);
        for (const [name, model, cardColor] of clear) drawMesh(gpu[name], model, cardColor);
        gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
      }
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

// The hands on screen: blocky pixel-art arms (a sleeve in the class color, a white glove block at
// the end) coming up from the bottom of the screen, holding cards in front of them. The cards are
// pixel art given depth by running each card's bottom edge pixels on down (shaded darker, a
// little darker every other row, like the edges of stacked cards). A deck's depth is how many
// cards are left (setDeck); `held` is the cards of the next throw (one, two fanned, or a stack
// run that deep), shown or not (show, throwHeld). Both for the SMG's half decks.
// Drawn small, in art pixels, and scaled up crisp. anchor('top') is the deck's top card, where
// cards fly off; anchor('held') where they land.
const CS_HAND_W = 30, CS_HAND_H = 72, CS_DECK_DEPTH = 10; // (art pixels; a full deck's depth)
function csHandArt(accentHex, { deck = false, held = 0, fan = false } = {}) {
  const W = CS_HAND_W, H = CS_HAND_H, CW = CS_CARD_W, CH = CS_CARD_H;
  const canvas = (w = W, hgt = H) => { const c = document.createElement('canvas'); c.width = w; c.height = hgt; return c; };
  // One card back, and the colors of its bottom edge: the white border row (what runs down for
  // depth) and the dark outline under it (which closes it off at the bottom).
  const face = canvas(CW, CH);
  csPaintCardBack(face.getContext('2d'), 0, 0, accentHex);
  const edge = face.getContext('2d').getImageData(0, CH - 2, CW, 1).data, rim = face.getContext('2d').getImageData(0, CH - 1, CW, 1).data;
  // A card at (x, y) with `depth` rows of its edge under it.
  const card = (ctx, x, y, depth) => {
    if (depth > 0) {
      const img = ctx.createImageData(CW, depth);
      for (let r = 0; r < depth; r++) {
        const last = r === depth - 1, src = last ? rim : edge, k = last ? 1 : r % 2 ? 0.66 : 0.8; // (card edges in two grays, the outline last)
        for (let i = 0; i < CW; i++) {
          const o = (r * CW + i) * 4;
          img.data[o] = src[i * 4] * k; img.data[o + 1] = src[i * 4 + 1] * k; img.data[o + 2] = src[i * 4 + 2] * k; img.data[o + 3] = src[i * 4 + 3];
        }
      }
      const tmp = canvas(CW, depth); tmp.getContext('2d').putImageData(img, 0, 0);
      ctx.drawImage(tmp, x, y + CH);
    }
    ctx.drawImage(face, x, y);
  };
  // The caught cards: one (a sliver of depth), two (fanned: the back one up and right), or a
  // stack (one card run as deep as the stack).
  const pile = (ctx, x, y, n) => {
    if (n === 2) { card(ctx, x + 3, y - 3, 1); card(ctx, x, y, 1); }
    else card(ctx, x, y, n > 2 ? n : 1);
  };
  const [dx, dy] = deck ? (held ? [1, 10] : [4, 6]) : [0, 0]; // the deck's top card
  const [hx, hy] = deck ? [7, 3] : [4, 7];                    // the caught cards' (with a deck: up and right of it)
  const holdY = deck ? dy + CH - 6 : hy + CH - 6;             // where the hand reaches up to, behind the cards
  const armC = canvas(), deckC = canvas(), heldC = canvas();
  if (held && !fan) pile(heldC.getContext('2d'), hx, hy, held);
  // Fanned (the shotgun's and burst rifle's): each caught card its own, turned about the bottom
  // middle, spread out from the middle (the front card is the last).
  const spreadDeg = Math.min(64, 9 * (held - 1)), angle = i => (held > 1 ? -spreadDeg / 2 + i * spreadDeg / (held - 1) : 0);
  const fanEl = document.createElement('div'), fanCards = [];
  fanEl.className = 'cs-fan';
  const fanCard = () => {
    const c = canvas(CW, CH + 1); card(c.getContext('2d'), 0, 0, 1);
    Object.assign(c.style, { left: `${hx / W * 100}%`, top: `${hy / H * 100}%`, width: `${CW / W * 100}%`, height: `${(CH + 1) / H * 100}%` });
    return c;
  };
  if (fan) for (let i = 0; i < held; i++) { const c = fanCard(); c.style.transform = `rotate(${angle(i)}deg)`; fanCards.push(c); fanEl.append(c); }
  // The arm, behind the cards: a white glove block, then the sleeve (a lighter cuff row at its top),
  // each lit on the left and shaded on the right.
  {
    const g = armC.getContext('2d'), x0 = 8, w = 14, gloveEnd = holdY + 16;
    const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${((n >> 16) & 255) * k | 0}, ${((n >> 8) & 255) * k | 0}, ${(n & 255) * k | 0})`; };
    g.fillStyle = '#f1eef0'; g.fillRect(x0, holdY, w, gloveEnd - holdY);
    g.fillStyle = '#ffffff'; g.fillRect(x0, holdY, 2, gloveEnd - holdY);
    g.fillStyle = '#d3cbd0'; g.fillRect(x0 + w - 3, holdY, 3, gloveEnd - holdY);
    g.fillStyle = accentHex; g.fillRect(x0, gloveEnd, w, H - gloveEnd);
    g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(x0, gloveEnd, w, 2); g.fillRect(x0, gloveEnd, 2, H - gloveEnd);
    g.fillStyle = shade(accentHex, 0.7); g.fillRect(x0 + w - 3, gloveEnd, 3, H - gloveEnd);
  }
  const el = document.createElement('div');
  el.className = 'cs-hand cs-glove';
  el.style.setProperty('--deck-ratio', `${W} / ${H}`);
  const anchor = (x, y, w, hgt) => {
    const a = document.createElement('div');
    a.className = 'cs-anchor';
    Object.assign(a.style, { left: `${x / W * 100}%`, top: `${y / H * 100}%`, width: `${w / W * 100}%`, height: `${hgt / H * 100}%` });
    return a;
  };
  // (the caught cards' anchor covers all of them: the same size as heldCopy)
  const lift = held === 2 && !fan ? 3 : 0, heldW = CW + lift, heldH = CH + (held > 2 ? held : 1) + lift;
  const topA = anchor(dx, dy, CW, CH), heldA = anchor(hx, hy - lift, heldW, heldH);
  el.append(armC, deckC, heldC, fanEl, topA, heldA);
  let depth = null, shown = !!held, vis = fan ? held : 0; // (vis: how many of a fan are still in hand)
  const setFan = n => { vis = n; fanCards.forEach((c, i) => { c.getAnimations().forEach(a => a.cancel()); c.style.visibility = i < n ? '' : 'hidden'; }); };
  // A copy of fanned card i flicking off up and away (the card itself is hidden at once).
  const flickFan = i => {
    if (still()) return;
    const c = fanCard(); c.className = 'cs-fan-flick'; fanEl.append(c);
    c.animate([{ transform: `rotate(${angle(i)}deg)`, opacity: 1 }, { transform: `translate(-30%, -90%) rotate(${angle(i) - 30}deg) scale(0.5)`, opacity: 0 }],
      { duration: 160, easing: 'steps(4, end)' }).onfinish = () => c.remove();
  };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    el, held,
    // n of max cards left in this deck: from a full deck's depth down to a single card, then none.
    setDeck(n, max) {
      if (!deck) return;
      const dd = n <= 0 ? -1 : Math.max(1, Math.round(CS_DECK_DEPTH * Math.min(1, n / max)));
      if (dd === depth) return;
      depth = dd;
      const ctx = deckC.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      if (dd > 0) card(ctx, dx, dy, dd);
    },
    anchor: which => (which === 'top' ? topA : heldA),
    // The caught cards: shown (they've landed) or not (thrown, the next still on its way).
    show(on) { if (!held) return; shown = on; if (fan) setFan(on ? held : 0); else heldC.style.visibility = on ? '' : 'hidden'; },
    // A fan coming into the hand: 'pop' (the cards pop up from below, fanning out from the middle
    // outward: the shotgun's) or 'spread' (they came over as a stack, and spread into a fan: the
    // burst rifle's).
    fanIn(how) {
      if (!fan) { this.show(true); return; }
      shown = true; setFan(held);
      if (still()) return;
      fanCards.forEach((c, i) => {
        const from = how === 'pop' ? 'translateY(85%) rotate(0deg) scale(0.9)' : 'rotate(0deg)';
        const delay = how === 'pop' ? Math.abs(i - (held - 1) / 2) * 28 : 0;
        c.animate([{ transform: from, opacity: how === 'pop' ? 0 : 1 }, { transform: `rotate(${angle(i)}deg)`, opacity: 1 }],
          { duration: how === 'pop' ? 150 : 130, delay, easing: 'ease-out', fill: 'backwards' });
      });
    },
    // One card off the front of a fan (a burst's next).
    throwOne() {
      if (!fan || vis <= 0) return;
      const i = vis - 1;
      fanCards[i].getAnimations().forEach(a => a.cancel());
      fanCards[i].style.visibility = 'hidden'; vis = i;
      if (!vis) shown = false;
      flickFan(i);
    },
    // Throwing them: they flick off up and away.
    throwHeld() {
      if (!held || !shown) return;
      if (fan) { const n = vis; setFan(0); shown = false; for (let i = 0; i < n; i++) flickFan(i); return; }
      this.show(false);
      if (still()) return;
      const c = canvas(); c.getContext('2d').drawImage(heldC, 0, 0); c.className = 'cs-flick';
      el.append(c);
      c.animate([{ transform: 'translate(0, 0) rotate(0) scale(1)', opacity: 1 }, { transform: 'translate(-30%, -60%) rotate(-28deg) scale(0.45)', opacity: 0 }],
        { duration: 180, easing: 'steps(4, end)' }).onfinish = () => c.remove();
    },
    // A copy of the caught cards, to fly in (the same size as anchor('held')).
    heldCopy() { const c = canvas(heldW, heldH); pile(c.getContext('2d'), 0, lift, held || 1); return c; },
  };
}

// A kill streak's color: white at the start, warming through yellow and orange to red by 20, in
// small steps (a little redder each kill).
function csStreakColor(n) {
  const stops = [[255, 250, 250], [255, 226, 77], [255, 140, 26], [232, 38, 30]];
  const t = Math.max(0, Math.min(1, (n - 1) / 19)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(t)), k = t - i;
  const c = stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * k));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

// =====================================================================
// Sound: made in code with Web Audio (nothing to download, works offline)
// =====================================================================
// A throw: a heavy card throw: a whoosh of air through a band falling in pitch, a sharp snap as
// the card leaves, and a low thump under it for weight (`heavy` scales that: more for the
// sniper's stack, less for the SMG's single cards). A hit: a deep thud with the classic hit marker
// tick on top, and a bright ding as well for a headshot. Being hit: a duller, muffled thud. Each
// varies a little in pitch so a burst doesn't drone. Others' throws come quieter with distance
// and panned to where they are (`level`, `pan`: -1 left to 1 right). Nothing plays at volume 0.
const CS_SFX = (() => {
  let ac = null, out = null, noise = null, vol = 0.6, lastHit = -1;
  const ready = () => {
    if (vol <= 0) return false;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ac = new AC();
      const comp = ac.createDynamicsCompressor(); // (so a burst of hits doesn't clip)
      comp.threshold.value = -14; comp.ratio.value = 6;
      out = ac.createGain(); out.gain.value = vol;
      out.connect(comp); comp.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const ch = noise.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac.state !== 'closed';
  };
  // Where a sound goes: a gain (its envelope), panned, into the output.
  const voice = (t, attack, peak, decay, pan = 0) => {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    if (pan && ac.createStereoPanner) { const pn = ac.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(pn); pn.connect(out); } else g.connect(out);
    return g;
  };
  const hiss = (t, dur, filter, f0, f1, q, into) => { // noise through a filter sweeping f0 to f1
    const src = ac.createBufferSource(), f = ac.createBiquadFilter();
    src.buffer = noise; src.loop = true;
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    src.connect(f); f.connect(into);
    src.start(t, Math.random() * 0.8); src.stop(t + dur + 0.02);
  };
  const tone = (t, dur, type, f0, f1, into) => { // an oscillator gliding f0 to f1
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(into); o.start(t); o.stop(t + dur + 0.02);
  };
  const vary = () => 0.92 + Math.random() * 0.16;
  return {
    volume(v) { vol = Math.max(0, Math.min(1, v)); if (out) out.gain.value = vol; },
    throw(level = 1, pan = 0, heavy = 1) {
      if (level <= 0.01 || !ready()) return;
      const t = ac.currentTime, k = vary();
      hiss(t, 0.16, 'bandpass', 3400 * k, 650 * k, 1.3, voice(t, 0.012, 2.4 * level, 0.15, pan));       // whoosh
      hiss(t, 0.03, 'highpass', 2600, 2600, 0.7, voice(t, 0.001, 1.8 * level, 0.028, pan));              // snap
      tone(t, 0.11, 'sine', 160 * k / Math.sqrt(heavy), 52, voice(t, 0.004, 1.3 * level * heavy, 0.1, pan)); // thump
      // The sniper's (heavy past 1.5): louder and heavier, with a long fade: a deep boom, a slower
      // whoosh, a crack on top, and a low rumble trailing off.
      const big = Math.min(1, Math.max(0, (heavy - 1.5) / 0.7));
      if (big > 0) {
        tone(t, 0.55, 'sine', 110 * k, 30, voice(t, 0.006, 2.6 * level * big, 0.6, pan));                 // boom
        tone(t, 0.3, 'triangle', 70 * k, 38, voice(t, 0.01, 0.9 * level * big, 0.35, pan));               //   its body
        hiss(t, 0.45, 'bandpass', 1800 * k, 260, 0.9, voice(t, 0.02, 1.8 * level * big, 0.45, pan));     // slower whoosh
        hiss(t, 0.04, 'highpass', 1800, 1800, 0.8, voice(t, 0.001, 1.6 * level * big, 0.05, pan));        // crack
        hiss(t + 0.05, 0.9, 'lowpass', 500, 90, 0.7, voice(t + 0.05, 0.08, 1.4 * level * big, 0.85, pan)); // rumble, trailing off
      }
    },
    hit(head = false) {
      if (!ready()) return;
      const t = ac.currentTime;
      if (t - lastHit < 0.035) return; // (one at a time in a spray)
      lastHit = t;
      const k = vary();
      tone(t, 0.15, 'sine', 170 * k, 46, voice(t, 0.003, 2.6, 0.17));             // thud
      hiss(t, 0.07, 'lowpass', 1100, 300, 0.8, voice(t, 0.002, 1.4, 0.06));       //   and its knock
      const tick = ac.createBiquadFilter(); tick.type = 'bandpass'; tick.frequency.value = 3000; tick.Q.value = 3; tick.connect(voice(t, 0.001, 1.1, 0.045));
      tone(t, 0.05, 'square', 2300, 2150, tick);                                    // the hit marker tick
      hiss(t, 0.02, 'highpass', 4500, 4500, 0.7, voice(t, 0.001, 0.7, 0.016));
      if (head) {                                                                   // headshot: a ding
        tone(t, 0.3, 'triangle', 3300, 3250, voice(t + 0.01, 0.003, 0.45, 0.26));
        tone(t, 0.2, 'sine', 4950, 4900, voice(t + 0.01, 0.003, 0.16, 0.18));
      }
    },
    hurt() {
      if (!ready()) return;
      const t = ac.currentTime, k = vary();
      tone(t, 0.2, 'sine', 95 * k, 38, voice(t, 0.004, 1.8, 0.2));
      hiss(t, 0.18, 'lowpass', 420, 160, 0.9, voice(t, 0.004, 2.2, 0.16));
    },
    // A knockout you made: a brass fanfare, like trumpets welcoming a king, growing with your
    // streak (1 to 5) and a step higher in key each time. Each is a quick "da-da-da" on the root
    // into longer notes and a held top note; from the second, more trumpets join in harmony on it;
    // from the third, timpani; from the fourth, low brass under it and a timpani roll into it; the
    // fifth, the full royal fanfare with a cymbal crash and a shimmer. Grander, not much louder.
    // (Starts just after the hit's thud.)
    kill(n = 1) {
      if (!ready()) return;
      n = Math.max(1, Math.min(5, Math.round(n)));
      const t0 = ac.currentTime + 0.05, root = 392 * Math.pow(2, (n - 1) * 2 / 12); // (G4, rising)
      const f = st => root * Math.pow(2, st / 12);
      // A trumpet: two buzzy saws a hair apart, scooping up into the note, through a filter that
      // opens bright at the attack (the brassy blat) and settles; vibrato on long notes.
      const brass = (t, fr, dur, peak, dark = 1) => {
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.025);
        g.gain.setTargetAtTime(peak * 0.78, t + 0.03, 0.09);
        g.gain.setTargetAtTime(0.0001, t + dur, 0.06);
        g.connect(out);
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.4;
        lp.frequency.setValueAtTime(fr * 1.5, t);
        lp.frequency.exponentialRampToValueAtTime(Math.min(10000, fr * 8 / dark), t + 0.05);
        lp.frequency.exponentialRampToValueAtTime(Math.min(9000, fr * 4.5 / dark), t + 0.22);
        lp.connect(g);
        const end = t + dur + 0.4;
        let lfo = null;
        if (dur > 0.25) {
          lfo = ac.createOscillator(); lfo.frequency.value = 5.6;
          const depth = ac.createGain(); depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(fr * 0.007, t + 0.3);
          lfo.connect(depth); lfo.start(t); lfo.stop(end);
          lfo.depth = depth;
        }
        for (const cents of [-6, 6]) {
          const o = ac.createOscillator(); o.type = 'sawtooth'; o.detune.value = cents;
          o.frequency.setValueAtTime(fr * 0.96, t); o.frequency.exponentialRampToValueAtTime(fr, t + 0.035);
          if (lfo) lfo.depth.connect(o.frequency);
          o.connect(lp); o.start(t); o.stop(end);
        }
      };
      const timp = (t, fr, peak) => { // a timpani hit: a deep drum tone and its thump
        tone(t, 0.7, 'sine', fr * 1.04, fr, voice(t, 0.004, peak, 0.7));
        hiss(t, 0.08, 'lowpass', 500, 160, 0.8, voice(t, 0.002, peak * 0.6, 0.08));
      };
      // The tune: [semitones over the root, beats], the last held.
      const tunes = [
        [[0, 0.09], [0, 0.09], [0, 0.09], [7, 0.4]],
        [[0, 0.09], [0, 0.09], [0, 0.09], [4, 0.16], [7, 0.5]],
        [[0, 0.09], [0, 0.09], [0, 0.09], [7, 0.16], [4, 0.16], [12, 0.6]],
        [[0, 0.09], [0, 0.09], [0, 0.09], [7, 0.2], [0, 0.09], [7, 0.09], [12, 0.72]],
        [[0, 0.085], [0, 0.085], [0, 0.085], [7, 0.2], [0, 0.085], [0, 0.085], [7, 0.085], [12, 0.85]],
      ];
      const tune = tunes[n - 1], lead = 0.2 * (1 - 0.07 * (n - 1));
      let t = t0;
      tune.forEach(([st, beat], i) => {
        const last = i === tune.length - 1;
        brass(t, f(st), last ? beat : beat * 0.82, lead);
        if (n === 5 && !last && st) brass(t, f(st - 3), beat * 0.82, lead * 0.5); // (the fifth's: a second trumpet under the tune)
        if (last) {
          // The held note: trumpets in harmony on it (chord tones under it), low brass, drums.
          [0, 4, 7, 12, 16].filter(c => c < st).slice(-Math.min(3, n - 1)).forEach(c => brass(t, f(c), beat, lead * 0.55));
          if (n >= 4) { brass(t, f(-12), beat, lead * 0.7, 2.2); brass(t, f(-5), beat, lead * 0.45, 2); }
          if (n >= 4) for (let k = 0; k < 6; k++) timp(t - 0.3 + k * 0.05, root / 4, 0.12 + k * 0.03); // (a roll into it)
          if (n >= 3) timp(t, root / 4, 0.55);
          if (n === 5) {
            tone(t, 0.6, 'sine', 110, 42, voice(t, 0.004, 0.5, 0.6));                     // the boom
            hiss(t, 1.0, 'highpass', 5500, 7000, 0.7, voice(t, 0.004, 0.18, 1.0));        // cymbal crash
            for (let k = 0; k < 10; k++) {                                                 // shimmer
              const ts = t + 0.1 + k * 0.06, sf = f(k % 2 ? 28 : 24);
              tone(ts, 0.08, 'sine', sf, sf, voice(ts, 0.004, 0.05 * (1 - k / 12), 0.08));
            }
          }
        }
        t += beat;
      });
    },
  };
})();

// =====================================================================
// Settings: look sensitivity and the crosshair (kept on this device)
// =====================================================================

const CS_SETTINGS_KEY = 'carduretor_shooter_settings';
// Kill effects (what plays where an enemy, or the dummy, you knock out stood) are cosmetics:
// KILL_EFFECTS in cardency.js, bought with the playing class's Cardency in the Cosmetics menu.
// csRender's killFx draws each.
const CS_DEFAULTS = {
  sens: 1,          // look sensitivity (times the normal speed)
  scopedSens: 1,    // extra factor while zoomed in
  invert: false,    // up/down reversed
  volume: 0.6,      // sound volume, 0 (off) to 1 (see CS_SFX)
  ch: { style: 'cross', color: '#FFFAFA', size: 10, thick: 2, gap: 3, dot: false, outline: true, opacity: 1, dynamic: true },
  answer: 'choice', // how you answer flash cards in every game: 'choice' = pick from 4, 'flip' = flip it and say if you got it
  // Card Stealer, used when a game starts: cards to answer per stack, and whether enemies can take
  // back a stolen stack. (Its `answer` is from before Answer by moved to Settings: see `answer`.)
  stealer: { need: 5, answer: 'choice', retake: false, enemies: 5 },
  capture: { minutes: 3, need: 3, answer: 'choice', enemies: 5 },
  tdm: { lives: 20, allies: 4, enemies: 5 },
  duel: { allies: 0, enemies: 1, wins: 1 }, // Duel: your teammates, the enemies, and rounds to win (first to)
  // Juggernaut: who is it ('player' or 'bot'), how many are on the regular team (you included when
  // you're on it), the juggernaut's teammates, and rounds to win.
  jug: { who: 'bot', team: 3, mates: 0, wins: 1 },
  orb: { teams: 4, size: 2, need: 3 }, // Orbwars: how many teams (4 or 8), players on each (1 to 4), right answers to break an orb (a wrong one counts half)
  adv: {},         // advanced bot settings, by game (see CS_BOT_PICKS)
  keys: null,       // keybinds: { action: [key, key] } (see CS_BINDS); null = the defaults
};
// Keybinds: each action has two keys (event.code; '' = none), changed in Settings. Esc, the
// mouse buttons, and 1–4 and F on a flash card stay as they are.
const CS_BINDS = [
  { id: 'f', name: 'Move forward', keys: ['KeyW', 'ArrowUp'] },
  { id: 'b', name: 'Move back', keys: ['KeyS', 'ArrowDown'] },
  { id: 'l', name: 'Move left', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'r', name: 'Move right', keys: ['KeyD', 'ArrowRight'] },
  { id: 'jump', name: 'Jump', keys: ['Space', ''] },
  { id: 'crouch', name: 'Slide or crouch', keys: ['KeyC', ''] },
  { id: 'ability', name: 'Movement ability', keys: ['ShiftLeft', 'KeyQ'] },
  { id: 'combat', name: 'Combat boost', keys: ['KeyF', ''] },
  { id: 'aim', name: 'Aim down sights (hold)', keys: ['KeyV', ''] },
  { id: 'reload', name: 'Reload', keys: ['KeyR', ''] },
  { id: 'steal', name: 'Take a card (at a stack or flag)', keys: ['KeyE', ''] },
  { id: 'loadout', name: 'Loadout', keys: ['KeyM', ''] },
  { id: 'players', name: 'Player list (hold)', keys: ['Tab', ''] },
];
const csDefaultKeys = () => Object.fromEntries(CS_BINDS.map(b => [b.id, [...b.keys]]));
// The keys in use: the saved ones, with any action missing from them at its default.
function csKeys(st) {
  const out = csDefaultKeys();
  for (const b of CS_BINDS) {
    const k = st.keys && st.keys[b.id];
    if (Array.isArray(k) && k.length === 2) out[b.id] = k.map(c => typeof c === 'string' ? c : '');
  }
  return out;
}
// The right-hand Shift, Ctrl and Alt count as the left ones.
const csKeyCode = code => code.replace(/^(Shift|Control|Alt)Right$/, '$1Left');
function csKeyLabel(code) {
  if (!code) return '';
  const named = { Space: 'Space', ShiftLeft: 'Shift', ControlLeft: 'Ctrl', AltLeft: 'Alt', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', CapsLock: 'Caps Lock', Tab: 'Tab', Enter: 'Enter', Backspace: 'Backspace' };
  if (named[code]) return named[code];
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(.+)$/.exec(code))) return `Num ${m[1]}`;
  return code;
}
const CS_CH_COLORS = ['#FFFAFA', '#4ade80', '#facc15', '#22d3ee', '#f472b6', '#ef4444'];

function csLoadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(CS_SETTINGS_KEY)) || {}; } catch {}
  return { ...CS_DEFAULTS, ...saved, ch: { ...CS_DEFAULTS.ch, ...(saved.ch || {}) }, stealer: { ...CS_DEFAULTS.stealer, ...(saved.stealer || {}) }, capture: { ...CS_DEFAULTS.capture, ...(saved.capture || {}) }, tdm: { ...CS_DEFAULTS.tdm, ...(saved.tdm || {}) }, duel: { ...CS_DEFAULTS.duel, ...(saved.duel || {}) }, jug: { ...CS_DEFAULTS.jug, ...(saved.jug || {}) }, orb: { ...CS_DEFAULTS.orb, ...(saved.orb || {}) }, adv: saved.adv || {}, keys: saved.keys || null,
    answer: saved.answer === 'flip' || saved.answer === 'choice' ? saved.answer : saved.stealer && saved.stealer.answer === 'flip' ? 'flip' : 'choice' }; // (kept before this in Card Stealer's rules)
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

const CS_MOUSE_SPEED = 0.0024; // radians per pixel at sensitivity 1
const CS_TOUCH_SPEED = 0.006;
const CS_FOV = 75;
// m/s, for the card you see fly. Only a picture: the hit is an instant, invisible shot, counted
// the moment the card is thrown (by you or an enemy); the card just shows where it went.
const CS_CARD_SPEED = 150; // m/s your thrown cards fly at (the sniper's twice that): just the look, the hit lands at once
const CS_STUCK_S = 4;          // how long a card stays stuck where it landed
const CS_DMG_MS = 1100;

// Duel: where side `team` ('player' or 'enemy') stands at the start of a round: the i-th of its
// fighters, in a row across its end of the arena (the middle first, then either side).
function csDuelSpot(team, i) {
  const base = team === 'enemy' ? CS_FIGHT_ENEMY : CS_FIGHT_PLAYER;
  return { x: base.x + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 3.5, z: base.z, yaw: base.yaw };
}

// Juggernaut: make bot e the juggernaut (bigger, with CS_JUG.hp times its health; slower).
function csMakeJug(e) {
  e.size = CS_JUG.size; e.jug = true;
  e.max = e.hp = e.max * CS_JUG.hp;
  return e;
}

// A fresh round of `mode` (null = nothing started yet, shown behind the main menu). `rules` are
// that game's settings (Card Stealer's, Duel's...), kept for the whole game.
function csModeState(mode, rules = CS_DEFAULTS.stealer) {
  const stealer = mode === 'stealer' || mode === 'capture' || mode === 'tdm'; // (the castle modes)
  // Each side's bots get their tags (see CS_TAGS) dealt out together, so there's a mix.
  const nCastle = Math.max(1, Math.min(10, Math.round(rules.enemies) || 5)), castleTags = csDealTags(nCastle, nCastle > 1);
  const orbAt = mode === 'orb' ? csOrbLayout(rules.teams === 8 ? 8 : 4).bases[0].spawns[0] : null; // (Orbwars: your base)
  const at = orbAt ? orbAt : mode === 'fight' ? CS_FIGHT_PLAYER : stealer ? { ...CS_STEALER.player[0], yaw: Math.atan2(-CS_STEALER.player[0].x, CS_STEALER.player[0].z) } : { ...CS_START, yaw: 0 };
  return {
    mode, player: { x: at.x, y: at.y || 0, z: at.z, vy: 0, ground: true, team: 'player' }, yaw: at.yaw, pitch: 0,
    dummy: csNewDummy(), enemy: mode === 'fight' ? csNewEnemy() : null,
    myHp: CS_PLAYER_HP, over: null, endShown: false, fightTime: 0,
    started: false, // set by Fight on the class menu: the round runs from then on
    // Orbwars: your teammates (team 'player'), the other teams' bots (team 'o1', 'o2'...; side: the
    // team's number, yours 0), and each team's orb (hurt: how far it's broken, 0 to 1). Everyone
    // starts with Speed Dealer (the SMG) and nothing else.
    ...(mode === 'orb' ? (() => {
      const teams = rules.teams === 8 ? 8 : 4, size = Math.max(1, Math.min(4, Math.round(rules.size) || 2)), Lay = csOrbLayout(teams);
      const pw = Lay.bases.map(() => []); // (each team's powers: one list, shared by everyone on it)
      const bot = (side, i) => { const at = Lay.bases[side].spawns[i % 4]; return Object.assign(csNewEnemy({ ...at }, 'speed', null, null, null, null), { team: side ? `o${side}` : 'player', side, powers: pw[side] }); };
      return {
        rules: { teams, size, need: rules.need === 5 ? 5 : 3 },
        allies: [...Array(size - 1)].map((_, i) => bot(0, i + 1)),
        enemies: Lay.bases.slice(1).flatMap(b => [...Array(size)].map((_, i) => bot(b.team, i))),
        chests: Lay.bases.map(b => { const c = b.L(5.7, 2), f = b.L(4.1, 2); return { chest: true, side: b.team, x: c.x, y: Lay.Y, z: c.z, front: { x: f.x, y: Lay.Y, z: f.z, hold: true }, magic: 0, arcane: 0, attackedAt: -99 }; }),
        orbs: Lay.bases.map(b => { const f = b.L(0, -1.6); return { side: b.team, x: b.orb.x, y: b.orb.y, z: b.orb.z, front: { x: f.x, y: Lay.Y, z: f.z }, hurt: 0, alive: true, count: 0, attackedAt: -99, shield: 0 }; }),
        outOrder: [], downT: 0, downCards: null, knockouts: 0, kills: 0, right: 0, wrong: 0, warmCards: null, quizAt: null, quizCard: null, magic: 0, arcane: 0, powers: pw[0], pools: Lay.bases.map(() => 0), arcPool: 0,
        teamStyle: Lay.bases.map(() => CS_ORB_STYLES[Math.floor(Math.random() * CS_ORB_STYLES.length)]), // (each team's bots' play style)
      };
    })() : {}),
    ...(stealer ? {
      rules: { ...rules },
      enemies: CS_STEALER.enemies.slice(0, nCastle).map((e, i) => csNewEnemy({ ...e, yaw: Math.atan2(-e.x, e.z) }, csRandomEnemyClass(), csRandomEnemyAbility(), undefined, undefined, castleTags[i])),
      // The stacks (Card Stealer) or flags (Capture the Card): count = cards you've answered right
      // there; retake / take = how long enemies have stood at it to take it.
      stacks: (mode === 'capture' ? CS_CAPTURE.flags : mode === 'tdm' ? [] : CS_STEALER.stacks).map(s => ({ x: s.x, y: s.y, z: s.z, where: s.where, count: 0, owner: null, retake: 0, take: 0 })),
      ...(mode === 'capture' ? { score: { player: 0, enemy: 0 }, timeLeft: (rules.minutes || 3) * 60 } : {}),
      // Team Deathmatch: your teammates, and each team's lives left.
      ...(mode === 'tdm' ? {
        allies: ((tags) => CS_TDM_ALLY_SPOTS.slice(0, Math.max(0, Math.min(9, Math.round(rules.allies ?? 4)))).map((a, i) => ({ ...csNewEnemy({ ...a, yaw: Math.atan2(-a.x, a.z) }, csRandomEnemyClass(), csRandomEnemyAbility(), undefined, undefined, tags[i]), team: 'player', role: 'hunt' })))(csDealTags(9)), // (you're their teammate: support is fine)
        lives: { player: rules.lives || 20, enemy: rules.lives || 20 }, kills: 0,
      } : { allies: [] }),
      downT: 0, downCards: null, warmCards: null, quizAt: null, quizCard: null, knockouts: 0, right: 0, wrong: 0,
      packs: [], // health packs on the ground: { x, y, z, born (game seconds) }
    } : {}),
    // Duel: the enemies (d.enemy is the first) and your teammates, rounds won by each side
    // (first to rules.wins), and the round's number. A knocked out fighter sits out the round.
    ...(mode === 'fight' ? (() => {
      // Juggernaut (rules.jug: who it is) is a duel whose one side is the juggernaut and up to 5
      // teammates of its own; the other side, the regular team, has up to 6.
      const J = rules.jug === 'player' || rules.jug === 'bot' ? rules.jug : null;
      const team = Math.max(1, Math.min(6, Math.round(rules.team) || 3)), mates = Math.max(0, Math.min(5, Math.round(rules.mates) || 0));
      const n = J === 'player' ? team : J === 'bot' ? 1 + mates : Math.max(1, Math.min(5, Math.round(rules.enemies) || 1));
      const m = J === 'player' ? mates : J === 'bot' ? team - 1 : Math.max(0, Math.min(4, Math.round(rules.allies) || 0));
      const eTags = csDealTags(n, n > 1), aTags = csDealTags(m); // (an enemy alone has no teammates to support; yours have you)
      if (J === 'bot') eTags[0] = 'aggressive'; // (the juggernaut comes for you)
      const enemies = [...Array(n)].map((_, i) => csNewEnemy(csDuelSpot('enemy', i), undefined, undefined, undefined, undefined, eTags[i]));
      if (J === 'bot') csMakeJug(enemies[0]);
      return {
        ...(J === 'player' ? { player: { ...CS_FIGHT_PLAYER, y: 0, vy: 0, ground: true, team: 'player', size: CS_JUG.size }, myHp: CS_PLAYER_HP * CS_JUG.hp } : {}),
        rules: { allies: m, enemies: n, wins: Math.max(1, Math.round(rules.wins) || 1), jug: J }, enemies, enemy: enemies[0],
        allies: [...Array(m)].map((_, i) => ({ ...csNewEnemy(csDuelSpot('player', i + 1), undefined, undefined, undefined, undefined, aTags[i]), team: 'player' })),
        score: { player: 0, enemy: 0 }, round: 1, roundGap: 0, roundCards: null, pickT: 0, kills: 0, knockouts: 0, downT: 0,
      };
    })() : {}),
  };
}

// The game running in each round's data, so a redrawn screen (the app redraws the whole page
// after a sync, say) gets the same game back instead of a new one: see the end of csRender.
const CS_LIVE = new WeakMap();

function csRender(box, api) {
  // Already running (the screen was only redrawn): move it into the new screen, as it was.
  const live = CS_LIVE.get(api.data);
  if (live && live.take(box)) return;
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
    let savedCombat = null, savedPower = null;
    try { savedCombat = localStorage.getItem(CS_COMBAT_KEY); savedPower = localStorage.getItem(CS_POWER_KEY); } catch {}
    Object.assign(d, csModeState(null), { klass: csClass(saved).id, ability: csAbility(savedAbility).id, combat: csCombat(savedCombat).id, power: csPower(savedPower).id, menu: 'main' });
  }
  const p = d.player;
  const fight = d.mode === 'fight';
  const capture = d.mode === 'capture';          // Capture the Card
  const tdm = d.mode === 'tdm';                  // Team Deathmatch
  const stealer = d.mode === 'stealer';           // Card Stealer
  const castle = stealer || capture || tdm;       // (all on the castle map)
  const orb = d.mode === 'orb';                  // Orbwars (on its floating islands)
  const allies = tdm || fight || orb ? d.allies || [] : []; // your teammates (Team Deathmatch, Duel, Orbwars)
  const foes = fight ? d.enemies || [d.enemy] : castle || orb ? d.enemies : []; // the enemies in this round (Orbwars: every other team's)
  const thing = capture ? 'flag' : 'stack';       // what you take with flash cards
  const playClass = mainClass(api.cards);        // whose Cardency buys cosmetics (and whose they are)
  const settings = csLoadSettings();
  CS_SFX.volume(settings.volume);
  // Keybinds: which action a key does, and how to name an action's keys in hints.
  let binds = csKeys(settings);
  const actOf = code => { code = csKeyCode(code); for (const id in binds) if (binds[id].includes(code)) return id; return null; };
  const keyName = (id, joiner = ' or ') => {
    if (coarse) return { combat: 'Boost button', ability: 'Ability button', jump: 'Jump', aim: 'Aim', reload: 'Reload', crouch: 'Slide' }[id] || '';
    const ks = binds[id].filter(Boolean).map(csKeyLabel);
    return ks.length ? ks.join(joiner) : 'no key';
  };
  const moveKeys = () => ['f', 'l', 'b', 'r'].map(id => binds[id][0]).join('') === 'KeyWKeyAKeySKeyD' ? 'WASD' : ['f', 'l', 'b', 'r'].map(id => csKeyLabel(binds[id][0]) || '?').join('');

  // ---- the view and its overlays ----
  const canvas = h('canvas', { className: 'cs-canvas', tabIndex: 0, 'aria-label': 'Card Shooter arena' });
  // (On a computer it's never shown: the game just takes the mouse when play starts.)
  const help = h('div', { className: 'cs-help', hidden: !coarse }, coarse
    ? [h('strong', {}, 'Tap to start'), h('span', {}, 'Drag on the left to move, drag on the right to look, tap the deck to throw, Aim to aim down sights, Jump to jump, Slide to slide, Ability for your movement ability, Boost for your combat boost, Reload to reload.' + (castle ? ' Walk into a ladder to climb it.' + (tdm ? '' : ` At a ${capture ? 'flag, tap Capture' : 'card stack, tap Steal'}.`) : ''))]
    : [h('strong', {}, 'Click to play'), h('span', {}, `Click to throw, hold right click or ${keyName('aim')} to aim down sights (Heavy Handed: its scope). ${moveKeys()} to move, mouse to look, ${keyName('jump')} to jump, ${keyName('crouch')} to slide (or crouch), ${keyName('ability')} for your movement ability, ${keyName('combat')} for your combat boost, ${keyName('reload')} to reload, ${keyName('loadout')} for your loadout, Esc for the menu. (Change keys in Settings.)` + (castle ? ' Walk into a ladder to climb it.' + (tdm ? '' : ` At a ${capture ? 'flag' : 'card stack'}, ${keyName('steal')} takes a card; answer with 1–4 (flip with F).`) : ''))]);
  const stickBase = h('div', { className: 'cs-stick', hidden: true }, h('div', { className: 'cs-knob' }));
  const jumpBtn = h('button', { type: 'button', className: 'cs-jump cs-round', hidden: !coarse, 'aria-label': 'Jump' }, 'Jump');
  const scopeBtn = h('button', { type: 'button', className: 'cs-scope-btn cs-round', hidden: true, 'aria-pressed': 'false' }, 'Scope');
  const slideBtn = h('button', { type: 'button', className: 'cs-slide-btn cs-round', hidden: !coarse, 'aria-label': 'Slide or crouch' }, 'Slide');
  const abilityBtn = h('button', { type: 'button', className: 'cs-ability-btn cs-round', hidden: true });
  const combatBtn = h('button', { type: 'button', className: 'cs-combat-btn cs-round', hidden: true }, 'Boost');
  // Your combat boost and its cooldown.
  const combatHud = h('div', { className: 'cs-ability cs-combat' },
    h('span', { className: 'cs-ability-name' }), h('span', { className: 'cs-ability-key' }), h('div', { className: 'cs-ability-bar' }, h('div', {})));
  // Your movement ability and its cooldown, bottom left.
  const abilityHud = h('div', { className: 'cs-ability' },
    h('span', { className: 'cs-ability-name' }), h('span', { className: 'cs-ability-key' }), h('div', { className: 'cs-ability-bar' }, h('div', {})));
  const menuBtn = h('button', { type: 'button', className: 'cs-menu-btn small secondary' }, 'Menu');
  const classBtn = h('button', { type: 'button', className: 'cs-class-btn small secondary', title: 'Class' });
  const settingsBtn = h('button', { type: 'button', className: 'cs-settings-btn small secondary', 'aria-label': 'Settings', title: 'Settings' }, icon('gear'));
  const crosshair = csCrosshairEl();
  // The hit marker: four short diagonal lines around the middle (an x with its center cut out),
  // flashed behind the crosshair when a card hits; red for a headshot.
  const hitMark = h('div', { className: 'cs-hitmark', hidden: true }, ...[0, 1, 2, 3].map(i => h('span', { className: `hm-${i}` })));
  const scope = h('div', { className: 'cs-scope', hidden: true, 'aria-hidden': 'true' }, h('div', { className: 'cs-scope-lens' }));
  const reload = h('div', { className: 'cs-reload', hidden: true }, h('div', {}));
  const hp = h('div', { className: 'cs-hp', hidden: true }, h('div', { className: 'cs-hp-fill' }));
  // Fight: your health (bottom left) and a red flash when you're hit.
  const myHp = h('div', { className: 'cs-me', hidden: !fight && !castle && !orb }, // (your health, bottom left)
    h('span', { className: 'cs-me-label' }, csSize(p) > 1 ? 'Juggernaut' : 'You'),
    h('div', { className: 'cs-me-cards' }), // (a row of cards: see showMyCards)
    h('span', { className: 'cs-me-num' }));
  const hurt = h('div', { className: 'cs-hurt', 'aria-hidden': 'true' });
  const healFlash = h('div', { className: 'cs-heal', 'aria-hidden': 'true' });
  const killVig = h('div', { className: 'cs-kill-vig', 'aria-hidden': 'true' }); // a golden glow round the edges when you get a kill (see killFx)
  const combatFlash = h('div', { className: 'cs-combat-flash', 'aria-hidden': 'true' }); // a flash as you use your combat boost
  const glareEl = h('div', { className: 'cs-glare', 'aria-hidden': 'true' }); // an enemy's Glare going off where you can see it
  const dashLines = h('div', { className: 'cs-dash-lines', 'aria-hidden': 'true' }); // speed lines round the edges while you dash
  // The held deck(s): set by dressHands for the class (the SMG holds a half deck in each hand).
  let hand = null, handL = null;
  // Spectating (Duel, Team Deathmatch): knocked out while a teammate is still up, the camera
  // follows one of them from behind (click or tap for the next); see specView.
  let watch = null, specYaw = 0;
  let burstLeft = 0, burstT = 0; // a burst rifle's burst under way: the cards still to go, and the time to the next (see burstShot)
  const handBox = h('div', { className: 'cs-hand-box' + (coarse ? ' tap' : ''), role: coarse ? 'button' : null, 'aria-label': coarse ? 'Throw a card' : null });
  const handBoxL = h('div', { className: 'cs-hand-box left' + (coarse ? ' phone' : '') });
  const flyLayer = h('div', { className: 'cs-fly-layer', 'aria-hidden': 'true' }); // (cards flying from a deck to a hand)
  // Cards left before a reload, bottom right (and a Reload button on phones).
  const ammoHud = h('div', { className: 'cs-ammo' }, h('b', {}), h('span', {}));
  const magicHud = h('div', { className: 'cs-magic', hidden: !orb, title: 'Magic: gather it in any base’s magic room, and spend it there' }, h('b', {}), h('span', {}, ' magic')); // (Orbwars)
  const arcaneHud = h('div', { className: 'cs-magic cs-arcane', hidden: !orb, title: 'Arcane magic: gather it in the arcane room in the middle, spend it on powers in a magic room. Knocked out, whoever did it takes it' }, h('b', {}), h('span', {}, ' arcane'));
  const reloadBtn = h('button', { type: 'button', className: 'cs-reload-btn cs-round', hidden: true }, 'Reload');
  const menu = h('div', { className: 'cs-menu', hidden: true });
  // Health bars over the enemies (Fight and Card Stealer) or over the dummy (Test).
  const bars = foes.length ? foes.map((e, i) => i === 0 ? hp : h('div', { className: 'cs-hp', hidden: true }, h('div', { className: 'cs-hp-fill' }))) : [hp];
  const allyBars = allies.map(() => h('div', { className: 'cs-hp ally', hidden: true }, h('div', { className: 'cs-hp-fill' }))); // (your teammates', in your color)
  // Card Stealer: the stacks' labels, how many are yours, the prompt at a stack, the flash card,
  // news ("Stack stolen!"), and the knocked out screen.
  const tags = castle ? d.stacks.map(() => h('div', { className: 'cs-stack-tag', hidden: true },
    h('span', { className: 'cs-tag-text' }), h('div', { className: 'cs-tag-bar' }, h('div', {})))) : [];
  const jugGame = fight && !!(d.rules && d.rules.jug); // Juggernaut (a kind of duel)
  const duelHud = fight && d.rules && (jugGame || d.rules.allies || d.rules.enemies > 1 || d.rules.wins > 1); // (a plain one on one shows none)
  const stealHud = h('div', { className: 'cs-steal-hud', hidden: !castle && !duelHud && !orb });
  // Orbwars: a label over each orb (seen through walls): whose it is, how far, how broken.
  const poolTags = orb ? d.orbs.map(() => h('div', { className: 'cs-stack-tag cs-orb-tag cs-pool-tag', hidden: true }, h('span', { className: 'cs-tag-text' }))) : [];
  const orbBoard = h('div', { className: 'cs-orb-board', hidden: !orb, 'aria-label': 'Orbs' }); // (Orbwars: the scoreboard, right middle)
  const arcPoolTag = h('div', { className: 'cs-stack-tag cs-orb-tag cs-arcpool-tag', hidden: true }, h('span', { className: 'cs-tag-text' }));
  const chestTags = orb ? d.chests.map(() => h('div', { className: 'cs-stack-tag cs-orb-tag cs-chest-tag', hidden: true }, h('span', { className: 'cs-tag-text' }))) : [];
  const orbTags = orb ? d.orbs.map(() => h('div', { className: 'cs-stack-tag cs-orb-tag', hidden: true },
    h('span', { className: 'cs-tag-text' }), h('div', { className: 'cs-tag-bar' }, h('div', {})))) : [];
  // Your kill streak (knockouts since you were last knocked out), top right under the mode's
  // readout, in its color (see csStreakColor); and its number, big, at 3 and every 5th.
  const streakHud = h('div', { className: 'cs-streak', hidden: !fight && !castle }, h('span', {}, 'Streak'), h('strong', {}, '0'));
  const streakBig = h('div', { className: 'cs-streak-pop', 'aria-live': 'polite' });
  // (Once shown it's put away: an animation still on the page plays again whenever the game is
  // moved into a redrawn screen, which showed old streaks at the start of rounds.)
  streakBig.addEventListener('animationend', () => { streakBig.classList.remove('on'); streakBig.replaceChildren(); });
  const streakPop = () => {
    const n = d.streak;
    if (n < 3 || (n !== 3 && n % 5)) return;
    streakBig.replaceChildren(h('strong', {}, String(n)), h('span', {}, 'kill streak'));
    streakBig.style.setProperty('--streak-c', csStreakColor(n));
    streakBig.classList.remove('on'); void streakBig.offsetWidth; streakBig.classList.add('on');
  };
  // The player list (hold Tab): everyone in the game, your team first, with their team, health
  // (or how long until they're back), knockouts and times knocked out, and each bot's level.
  const roster = h('div', { className: 'cs-roster', hidden: true, role: 'status', 'aria-label': 'Players' });
  let rosterHeld = false;
  const drawRoster = () => {
    const level = e => (CS_DIFFS.find(x => x[0] === e.diff) || CS_DIFFS[0])[1];
    const downText = (left, gone) => (gone ? 'Out' : left > 1e8 || fight ? 'Out this round' : `Back in ${Math.max(1, Math.ceil(left))} s`); // (gone: Orbwars, its orb broken)
    const botRow = (e, i, mine) => ({
      name: `Bot ${i + 1}`, level: level(e), mine, jug: !!e.jug, hp: e.hp, max: e.max, side: orb ? e.side : null,
      down: e.state === 'up' ? null : downText(CS_STEALER.enemyBack - (e.downFor || 0), orb && e.backOk === false), kills: e.kills || 0, outs: e.outs || 0,
    });
    const rows = [
      { name: 'You', you: true, mine: true, jug: csSize(p) > 1, hp: Math.max(0, Math.round(d.myHp)), max: maxHp(), down: d.downT > 0 ? downText(d.downT, orb && d.downT > 1e8) : null, kills: d.kills || 0, outs: d.knockouts || 0 },
      ...allies.map((a, i) => botRow(a, i, true)),
      ...(orb ? [...foes].sort((a, b) => a.side - b.side) : foes).map((e, i) => botRow(e, allies.length + i, false)),
    ];
    const key = JSON.stringify(rows);
    if (roster.dataset.v === key) return;
    roster.dataset.v = key;
    const cell = (cls, ...kids) => h('span', { className: cls }, ...kids);
    roster.replaceChildren(
      h('div', { className: 'cs-ro-row cs-ro-head' }, cell('cs-ro-name', 'Player'), cell('cs-ro-team', 'Team'), cell('cs-ro-hp', 'Health'),
        h('span', { className: 'cs-ro-n', title: 'Knockouts' }, 'KOs'), h('span', { className: 'cs-ro-n', title: 'Times knocked out' }, 'Downs')),
      ...rows.map(r => {
        const pct = r.down ? 0 : Math.max(0, Math.min(1, r.hp / (r.max || 1)));
        return h('div', { className: `cs-ro-row ${r.mine ? 'mine' : 'theirs'}${r.you ? ' you' : ''}${r.down ? ' down' : ''}${r.side != null ? ' team' : ''}`, style: r.side != null ? `--team: rgb(${CS_ORB.colors[r.side].map(v => Math.round(v * 255)).join(',')})` : '' },
          cell('cs-ro-name', h('b', {}, r.name), r.level ? h('small', {}, r.level) : null, r.jug ? h('small', { className: 'cs-ro-jug' }, 'Juggernaut') : null),
          cell('cs-ro-team', r.mine ? 'Your team' : r.side != null ? CS_ORB.names[r.side] : 'Enemy', orb && r.side != null && d.teamStyle ? h('small', { className: 'cs-ro-style' }, d.teamStyle[r.side] + (d.teamBuilding && d.teamBuilding[r.side] ? ', building up' : '')) : null),
          r.down ? cell('cs-ro-hp cs-ro-out', r.down)
            : cell('cs-ro-hp', h('span', { className: 'cs-ro-bar' }, h('i', { style: `width:${(pct * 100).toFixed(1)}%` })), h('span', { className: 'cs-ro-num' }, String(Math.round(r.hp)))),
          cell('cs-ro-n', String(r.kills)), cell('cs-ro-n', String(r.outs)));
      }));
  };
  const prompt = h('div', { className: 'cs-prompt', hidden: true });
  // In your spawn room (the safe area, where you come back): a reminder you can change your
  // loadout there ("[M] Loadout"; on phones, a button that opens it).
  const loadoutHint = coarse
    ? h('button', { type: 'button', className: 'cs-loadout-hint', hidden: true, onclick: () => { if (d.mode && !d.over && !d.menu) openMenu('class'); } }, 'Loadout')
    : h('div', { className: 'cs-loadout-hint', hidden: true });
  const stealBtn = h('button', { type: 'button', className: 'cs-steal-btn cs-round', hidden: true }, capture ? 'Capture' : 'Steal');
  const quizBox = h('div', { className: 'cs-quiz', hidden: true, role: 'dialog', 'aria-label': 'Flash card' });
  const banner = h('div', { className: 'cs-banner', hidden: true, role: 'status' });
  const downBox = h('div', { className: 'cs-down', hidden: true }, h('strong', {}, 'Knocked out'), h('span', {}));
  // Spectating: who you're watching, their health, and how many enemies are still up.
  const spectBox = h('div', { className: 'cs-spect', hidden: true, 'aria-live': 'polite' },
    h('div', { className: 'cs-spect-who' }), h('div', { className: 'cs-spect-bar' }, h('div', {})), h('div', { className: 'cs-spect-sub' }));
  const wrap = h('div', { className: 'cs-wrap' },
    canvas, hurt, healFlash, killVig, combatFlash, glareEl, dashLines, scope, hitMark, crosshair, ...bars.slice(1), ...allyBars, ...tags, ...orbTags, ...chestTags, ...poolTags, arcPoolTag, orbBoard,
    reload, hp, myHp, abilityHud, combatHud, handBoxL, handBox, flyLayer, ammoHud, magicHud, arcaneHud, reloadBtn, stickBase, jumpBtn, slideBtn, abilityBtn, combatBtn, scopeBtn, stealBtn, help,
    h('div', { className: 'cs-top-right' }, stealHud, streakHud), streakBig, roster, prompt, loadoutHint, banner, downBox, spectBox, quizBox,
    h('div', { className: 'cs-top-left' }, menuBtn, classBtn, settingsBtn), menu,
  );
  box.append(wrap);
  csStyleCrosshair(crosshair, settings.ch);

  const solids = csWorld(accent, { dummy: !fight && !castle && !orb, mode: d.mode, rules: d.rules });
  const enemyColor = csEnemyColor(accent); // the enemies' cards
  const barriers = solids.filter(b => b.pass); // (the spawn rooms' doors)
  let gfx = null;
  try {
    gfx = csGl(canvas, {
      world: csMesh(solids.concat(solids.deco || []), { floor: solids.void ? false : solids.size, floorColor: solids.floor && solids.floor.color, floorKind: solids.floor && solids.floor.kind }),
      flag: csMesh(CS_FLAG_PARTS, { bottoms: true }),
      stack: csMesh(CS_STACK_PARTS),
      pack: csMesh(CS_PACK_PARTS, { bottoms: true }),
      dummy: csMesh(CS_DUMMY_PARTS, { bottoms: true }),
      ...(orb ? Object.fromEntries(CS_ORB.colors.map((c, k) => [`orb${k}`, csMesh(CS_ORB_GEM.map(([x0, y0, z0, x1, y1, z1]) => ({ x0, y0, z0, x1, y1, z1, color: c, kind: 14 })), { bottoms: true })])) : {}),
      enemy: csMesh(CS_ENEMY_PARTS, { bottoms: true }),
      leg: csMesh(CS_LEG_PARTS, { bottoms: true }),
      arm: csMesh(CS_ARM_PARTS, { bottoms: true }),
      card: csMesh(CS_CARD_PARTS, { bottoms: true }),
      card2: csMesh(CS_CARD2_PARTS, { bottoms: true }),
      brick: csMesh(CS_BRICK_PARTS, { bottoms: true }),
      // Combat boosts: a Card Wall (a giant card, scaled to size), Smoke Shuffle's dust and a
      // Card Hurricane's ground (both see-through), each a unit box from y 0 to 1.
      slab: csMesh([{ x0: -0.5, y0: 0, z0: -0.5, x1: 0.5, y1: 1, z1: 0.5, color: [1, 1, 1], kind: 4 }], { bottoms: true }),
      puff: csMesh([{ x0: -0.5, y0: 0, z0: -0.5, x1: 0.5, y1: 1, z1: 0.5, color: [1, 1, 1], kind: 10 }], { bottoms: true }),
      disc: csMesh([{ x0: -0.5, y0: 0, z0: -0.5, x1: 0.5, y1: 1, z1: 0.5, color: [1, 1, 1], kind: 11 }], { bottoms: true }),
      // The spawn rooms' barriers, see-through in their team's color (kind 9).
      barrier: csMesh(barriers.map(b => ({ ...b, hidden: false, kind: 9, color: b.pass === 'player' ? accent : enemyColor })), { bottoms: true }),
    }, accent, { dim: castle ? CS_STEALER.roof : -100 });
  } catch (err) { console.error(err); }
  if (!gfx) {
    wrap.replaceChildren(h('p', { className: 'hint' }, 'Card Shooter needs WebGL, which this browser has turned off or doesn\'t support.'));
    return;
  }

  const keys = new Set();
  let jumpBuffer = 0; // a jump press waiting (briefly) for a chance to jump
  let crouchPressed = false; // C was pressed (handled on the next frame)
  let abilityPressed = false; // Shift / Q / the Ability button (handled on the next frame)
  let combatPressed = false;  // F / the Boost button
  let combatCool = 0; // the combat boost's cooldown left
  const maxHp = () => (CS_PLAYER_HP + (csHas(d, 'thick') ? CS_PW.thick : 0)) * (csSize(p) > 1 ? CS_JUG.hp : 1); // (Thick Deck; Juggernaut: many times that)
  // Your health as a ribbon spread of cards, CS_HP_CARD health each (10 at 150): green while any of its
  // share is left, gray once it's gone. A card that changes flips over, turning to its new color
  // halfway, when it's edge on.
  const CS_HP_CARD = 15;
  let hpCards = [];
  const showMyCards = () => {
    const per = CS_HP_CARD * (csSize(p) > 1 ? CS_JUG.hp : 1); // (Juggernaut: the same row, each card worth more)
    const n = Math.ceil(maxHp() / per), on = i => d.myHp > i * per;
    if (hpCards.length !== n) { // (first, or Thick Deck put on or taken off)
      hpCards = [...Array(n)].map((_, i) => Object.assign(h('span', { className: 'cs-hp-card' + (on(i) ? ' on' : '') }), { on: on(i) }));
      myHp.querySelector('.cs-me-cards').replaceChildren(...hpCards);
    }
    hpCards.forEach((c, i) => {
      if (on(i) === c.on) return;
      c.on = on(i);
      c.classList.remove('flip'); void c.offsetWidth; c.classList.add('flip');
      clearTimeout(c.swap);
      c.swap = setTimeout(() => c.classList.toggle('on', c.on), 120);
    });
  };
  const reloadTime = () => klass().reload * (csHas(d, 'hands') ? CS_PW.reload : 1); // (Fast Hands)
  const fireK = () => (csHas(d, 'hands') ? 1 / CS_PW.fire : 1); // (Fast Hands: the waits between throws are shorter)
  let abilityCool = 0;        // seconds until Dash or Magic Jump can be used again
  const magics = [];          // Magic Jump cards in flight: { from, to, t, dur, boom }
  const booms = [];           // their bursts, drawn over the view: { el, at, born }
  let firing = false, cooldown = 0, bob = 0;
  let spare = 0; // how far past the end of the last wait this frame went: taken off the next, so held-down throws keep their rate at any frame rate
  let ammo = 0, reloadT = 0, leftNext = false; // throws left; seconds of reloading left; the SMG's next hand
  // What the Genius enemies know of you, as a team (see gFrame): your cards they've counted since
  // your last reload, a reload they heard or saw (or worked out), your ability they saw you use,
  // your health as far as they can tell, you knocked out, you at one of their stacks or flags.
  // (by: the ones who saw or heard it themselves; the rest know a callout later, G_CALL.)
  const gI = { shots: 0, lastShot: -99, reload: null, ab: null, hp: null, hpWas: null, down: null, atStack: null, step: 0 };
  let reloadTotal = 1, reloadSwapped = false; // (how long this reload is; whether the new deck is in hand yet)
  const pv = { x: 0, z: 0, px: 0, pz: 0, step: 0 }; // your speed (smoothed), for the enemies' guesses
  let rolesIn = 0; // seconds till the enemies' roles are looked at again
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
  let freeing = false;  // the game itself is letting go of the mouse (a menu or a flash card)
  const freeMouse = () => { if (document.pointerLockElement === canvas) { freeing = true; document.exitPointerLock(); } };
  let endAt = 0; // when the end-of-fight screen shows (a moment after someone falls)
  const klass = () => csClass(d.klass);

  // How wide the aim is right now, in radians.
  const moving = () => Math.hypot((keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) + stick.dx, (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) - stick.dy) > 0.05;
  let lastThrowAt = -99; // when you last threw a card (game seconds)
  const steady = () => now - lastThrowAt >= CS_STEADY_S; // (the next card goes dead on the crosshair)
  const spreadNow = () => {
    const k = klass();
    let s = k.scope && zoom > 0.95 ? 0 : (k.spread + bloom) * (1 - CS_ADS_TIGHT * zoom); // (aiming down sights tightens it)
    if (!p.ground) s += CS_AIR_SPREAD;
    else if (moving()) s += zoom > 0.95 ? CS_MOVE_SPREAD * 0.5 : CS_MOVE_SPREAD;
    return s * CS_SPREAD_K * (csSize(p) > 1 ? CS_JUG.aim : 1); // (Juggernaut: tighter)
  };
  const zoomOf = k => k.scope || k.ads || 1; // how far in aiming down sights (or the scope) zooms
  const fov = () => CS_FOV / (1 + (zoomOf(klass()) - 1) * zoom);

  // ---- menus: main, class, settings, and the end of a fight ----
  const showClassBtn = () => { classBtn.textContent = klass().name; };
  // Start Test or Fight: a fresh round in that arena, then pick a class.
  const startMode = mode => {
    retired = true; // this screen's loop stops now (the new one may take a moment to appear)
    // Orbwars: everyone starts with Speed Dealer and nothing else (your own loadout is put back after).
    if (mode === 'orb') { if (!d.keptLoadout) d.keptLoadout = { klass: d.klass, ability: d.ability, combat: d.combat, power: d.power }; Object.assign(d, { klass: 'speed', ability: null, combat: null, power: null }); }
    else if (d.keptLoadout) { Object.assign(d, d.keptLoadout); d.keptLoadout = null; }
    if (mode !== 'orb') d.powers = null; // (Orbwars' bought powers stay in Orbwars)
    if (mode === 'jug') Object.assign(d, csModeState('fight', { ...settings.jug, jug: settings.jug.who }), { menu: 'class' }); // (Juggernaut: a kind of duel)
    else Object.assign(d, csModeState(mode, mode === 'capture' ? settings.capture : mode === 'tdm' ? settings.tdm : mode === 'fight' ? settings.duel : mode === 'orb' ? settings.orb : settings.stealer), { menu: 'class' });
    const adv = settings.adv && settings.adv[mode];
    d.botRules = adv && (adv.enemy || adv.ally || (adv.bots && Object.keys(adv.bots).length)) ? JSON.parse(JSON.stringify(adv)) : null; // (the game's advanced bot settings, kept for the game)
    if (d.botRules && mode === 'orb') { // (Orbwars: each bot's difficulty and what it may buy; it starts with the SMG all the same)
      const fit = (e, r) => { if (r) { e.diff = r.diff || 'simple'; e.allow = r; } };
      (d.enemies || []).forEach((e, i) => fit(e, csBotRules(d.botRules, 'enemy', i))); (d.allies || []).forEach((a, i) => fit(a, csBotRules(d.botRules, 'ally', i)));
    } else if (d.botRules) { (d.enemies || []).forEach((e, i) => csFitBot(e, csBotRules(d.botRules, 'enemy', i))); (d.allies || []).forEach((a, i) => csFitBot(a, csBotRules(d.botRules, 'ally', i))); }
    refill();
    api.rerender(); // rebuilds the screen (the arena differs: Fight has no dummy)
  };
  // Duel: the next round. Everyone back at their end of the arena, at full health, with what
  // was left lying about (boosts, walls, cards in the air) cleared away.
  const nextDuelRound = () => {
    d.round++; d.roundGap = 0; d.downT = 0;
    const at = csDuelSpot('player', 0);
    Object.assign(p, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, vy: 0, ground: true, slide: null, crouch: false, boost: null, dash: null });
    d.yaw = at.yaw; d.pitch = 0; d.myHp = maxHp();
    gI.hp = null; gI.hpWas = null; gI.down = null; gI.ab = null; // (everyone back, full)
    foes.forEach((e, i) => { Object.assign(e, csNewEnemy(csDuelSpot('enemy', i), e.klass, e.ability, e.combat, e.power, e.tag)); if (e.jug) csMakeJug(e); });
    allies.forEach((a, i) => Object.assign(a, csNewEnemy(csDuelSpot('player', i + 1), a.klass, a.ability, a.combat, a.power, a.tag), { team: 'player' }));
    thrown.length = 0; storms.length = 0; clouds.length = 0;
    for (const w of walls) { const i = solids.indexOf(w); if (i >= 0) solids.splice(i, 1); }
    walls.length = 0;
    for (let i = cards.length - 1; i >= 0; i--) if (!cards[i].stuck) cards.splice(i, 1);
    refill(); abilityCool = 0; combatCool = 0;
    news(`Round ${d.round}: ${d.score.player} : ${d.score.enemy}`, '');
  };
  // Advanced bot settings (see CS_BOT_PICKS): for which game, the setup screen to go back to, the
  // side shown, and the bot being set on its own (null: the side's).
  let advFor = null, advBack = null, advSide = 'enemy', advBot = null;
  const openAdv = (key, back) => { advFor = key; advBack = back; advSide = 'enemy'; advBot = null; openMenu('adv'); };
  // The bots a game will have, as its setup stands: [{ side, i, label }].
  const advBots = key => {
    const S = settings, out = [], cl = (v, lo, hi, dflt) => Math.max(lo, Math.min(hi, Math.round(v ?? dflt)));
    const add = (side, n, label) => { for (let i = 0; i < n; i++) out.push({ side, i, label: label(i) }); };
    const enemyN = i => `Enemy ${i + 1}`, allyN = i => `Teammate ${i + 1}`;
    if (key === 'fight') { add('enemy', cl(S.duel.enemies, 1, 5, 1), enemyN); add('ally', cl(S.duel.allies, 0, 4, 0), allyN); }
    else if (key === 'jug') {
      const J = S.jug, team = cl(J.team, 1, 6, 3), mates = cl(J.mates, 0, 5, 0);
      if (J.who === 'player') { add('enemy', team, enemyN); add('ally', mates, allyN); }
      else { add('enemy', 1 + mates, i => (i ? `Juggernaut’s teammate ${i}` : 'Juggernaut')); add('ally', team - 1, allyN); }
    } else if (key === 'tdm') { add('enemy', cl(S.tdm.enemies, 1, 10, 5), enemyN); add('ally', cl(S.tdm.allies, 0, 9, 4), allyN); }
    else if (key === 'orb') { // (Orbwars: every other team's bots, by team; your teammates)
      const teams = S.orb.teams === 8 ? 8 : 4, size = cl(S.orb.size, 1, 4, 2);
      add('enemy', (teams - 1) * size, i => `${CS_ORB.names[1 + Math.floor(i / size)]} ${i % size + 1}`); add('ally', size - 1, allyN);
    }
    else add('enemy', cl(S[key].enemies, 1, 10, 5), enemyN);
    return out;
  };
  // When you can change your loadout: before a game starts and in Test; in Duel and Juggernaut,
  // between rounds or knocked out; on the castle, knocked out (waiting to come back) or in your
  // spawn room.
  const inSpawnRoom = () => { const [x0, z0, x1, z1] = CS_STEALER.rooms[0]; return p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1; };
  const canLoadout = () => !d.mode || d.mode === 'test' || !d.started || d.downT > 0
    || (fight && (d.pickT > 0 || d.roundGap > 0 || !!d.roundCards))
    || (castle && inSpawnRoom());
  const loadoutLocked = () => { news(fight ? 'Change your loadout between rounds' : 'Change your loadout in your spawn room or while you wait to come back', ''); };
  const openMenu = which => {
    stopRebind(); // (a key change waiting in Settings is dropped)
    if (d.menu === 'warmup') { if (quiz) closeQuiz(); d.warmCards = null; } // (leaving the cards before a round: they start over)
    if (!which && (!d.mode || d.over)) which = d.over ? 'end' : 'main'; // nothing to go back to
    else if (!which && !d.started) which = 'class'; // the round starts with Fight
    d.menu = which || null;
    menu.hidden = !which;
    help.hidden = !coarse || !!which || document.pointerLockElement === canvas; // (a computer never shows it)
    if (which) {
      firing = false;
      scoped = false;
      keys.clear();
      freeMouse();
    }
    menu.dataset.menu = which || '';
    const item = (label, note, run, extra = {}) => h('button', { type: 'button', className: 'cs-mode', onclick: run, ...extra },
      h('span', { className: 'cs-mode-name' }, label), h('span', { className: 'cs-mode-note' }, note));
    if (which === 'main') {
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Card Shooter'),
        h('div', { className: 'cs-modes' },
          d.mode && !d.over && d.started ? item('Resume', `Back to ${d.mode === 'fight' ? (d.rules && d.rules.jug ? 'Juggernaut' : 'the duel') : d.mode === 'stealer' ? 'Card Stealer' : d.mode === 'capture' ? 'Capture the Card' : d.mode === 'tdm' ? 'Team Deathmatch' : d.mode === 'orb' ? 'Orbwars' : 'testing'}.`, () => openMenu(null), { 'data-mode': 'resume' }) : null,
          item('Test', 'Practice in the arena with a target dummy.', () => startMode('test'), { 'data-mode': 'test' }),
          item('Play', 'A duel, Card Stealer, Capture the Card, Team Deathmatch, Juggernaut, or Orbwars.', () => openMenu('play'), { 'data-mode': 'play' }),
          item('How to move', 'Jumping, sliding and dodging.', () => openMenu('moves'), { 'data-mode': 'moves' }),
          item('Settings', 'Look sensitivity and the crosshair.', () => openMenu('settings'), { 'data-mode': 'settings' }),
          item('Cosmetics', `Kill effects, bought with ${playClass}'s Cardency.`, () => openMenu('cosmetics'), { 'data-mode': 'cosmetics' }),
          item('Exit', 'Leave Card Shooter.', () => { retired = true; leaveGame(); }, { 'data-mode': 'exit' })),
      );
      const first = menu.querySelector('.cs-mode');
      if (first) first.focus({ preventScroll: true });
    } else if (which === 'play') {
      // Play: the games against enemies.
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Play'),
        h('div', { className: 'cs-modes' },
          item('Duel', 'Face the enemy (or enemies, with teammates of your own) from the other side of the arena, over one round or more.', () => openMenu('fight-setup'), { 'data-mode': 'fight' }),
          item('Card Stealer', 'Steal 3 card stacks from a castle (on the ground, in the tunnels and up on the walls) by answering your flash cards at them, past roaming enemies.', () => openMenu('stealer-setup'), { 'data-mode': 'stealer' }),
          item('Capture the Card', 'Capture flags made of cards around the castle by answering your flash cards at them; enemies capture them too. A timed game: holding flags scores points, and the most points wins.', () => openMenu('capture-setup'), { 'data-mode': 'capture' }),
          item('Team Deathmatch', 'You and AI teammates against the enemies. Each team has the same number of lives and every knockout costs one: the last team with lives left wins.', () => openMenu('tdm-setup'), { 'data-mode': 'tdm' }),
          item('Orbwars', 'Teams on floating islands, each guarding its orb: you come back after a knockout until your orb is destroyed. Gather magic in your base to buy weapons and abilities; the last team standing wins. (Being built: no shopping yet.)', () => openMenu('orb-setup'), { 'data-mode': 'orb' }),
          item('Juggernaut', 'One giant, three times as big with thirty times the health and better aim, slower but hard to bring down, against a regular team on the Duel arena. Be the juggernaut, or team up to take one down.', () => openMenu('jug-setup'), { 'data-mode': 'jug' })),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('main') }, 'Back')),
      );
      menu.querySelector('.cs-mode').focus({ preventScroll: true });
    } else if (which === 'stealer-setup' || which === 'capture-setup') {
      // Card Stealer's or Capture the Card's rules, set before the game starts (kept for next time).
      const cap = which === 'capture-setup', sr = cap ? settings.capture : settings.stealer;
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
        h('h3', { className: 'cs-title' }, cap ? 'Capture the Card' : 'Card Stealer'),
        h('p', { className: 'cs-end-note' }, cap
          ? `Capture the ${CS_CAPTURE.flags.length} flags around the castle: at a flag, answer flash cards right to take it (they don’t have to be in a row). Enemies capture flags by standing at them. Every second, each side scores a point for each flag it holds; the most points when time runs out wins.`
          : 'Steal all 3 card stacks to win. At a stack, answer flash cards right to take it (they don’t have to be in a row). Enemies roam the castle, and everyone comes back after a knockout.'),
        h('div', { className: 'cs-stealer-set' },
          cap ? choice('Length', [[3, '3 minutes'], [5, '5 minutes']], () => sr.minutes, v => { sr.minutes = v; }) : null,
          cap ? choice('Cards per flag', [[3, '3'], [5, '5']], () => sr.need, v => { sr.need = v; })
            : choice('Cards per stack', [[5, '5'], [10, '10']], () => sr.need, v => { sr.need = v; }),
          choice('Answer by', [['choice', 'Multiple choice'], ['flip', 'Flip the card']], () => settings.answer, v => { settings.answer = v; }), // (the same as in Settings)
          cap ? null : choice('Knocked out', [[false, 'Keep everything'], [true, 'Enemies can retake']], () => sr.retake, v => { sr.retake = v; }),
          (() => { // how many enemies, 1 to 10
            const out = h('output', {}, String(sr.enemies));
            const input = h('input', {
              type: 'range', min: 1, max: 10, step: 1, value: sr.enemies, className: 'cs-enemy-count', 'aria-label': 'Enemies',
              oninput: () => { sr.enemies = Number(input.value); out.textContent = String(sr.enemies); csSaveSettings(settings); },
            });
            return h('label', { className: 'cs-set-row cs-count-row' }, h('span', {}, 'Enemies'), input, out);
          })()),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('play') }, 'Back'),
          h('button', { type: 'button', className: 'secondary cs-adv-btn', onclick: () => openAdv(cap ? 'capture' : 'stealer', which) }, 'Advanced'),
          h('button', { type: 'button', className: 'primary cs-continue', onclick: () => startMode(cap ? 'capture' : 'stealer') }, 'Continue')),
      );
      menu.querySelector('.cs-continue').focus({ preventScroll: true });
    } else if (which === 'cosmetics') {
      // Kill effects, bought with the class's Cardency (its cards are the ones being played).
      const owned = Cardency.owned(playClass), wallet = Cardency.balance(playClass), using = Cardency.killEffectOf(playClass);
      const row = fx => {
        const have = owned.has(fx.id), short = fx.price - wallet;
        let action;
        if (fx.id === using) action = h('span', { className: 'cs-cos-using' }, 'Using');
        else if (have) action = h('button', { type: 'button', className: 'small', onclick: () => { Cardency.choose(playClass, fx.id); openMenu('cosmetics'); } }, 'Use');
        else {
          action = h('button', { type: 'button', className: 'small cs-cos-buy', disabled: short > 0 }, 'Buy ', Cardency.coin(), ` ${fx.price.toLocaleString()}`);
          action.onclick = () => { // (a second tap buys: no slip of the finger)
            if (action.dataset.sure) { if (Cardency.buy(playClass, fx.id)) news(`${fx.name} bought`, 'good'); openMenu('cosmetics'); return; }
            action.dataset.sure = '1'; action.replaceChildren(`Buy for ${fx.price.toLocaleString()}?`);
            setTimeout(() => { if (action.isConnected) { delete action.dataset.sure; action.replaceChildren('Buy ', Cardency.coin(), ` ${fx.price.toLocaleString()}`); } }, 3000);
          };
        }
        return h('li', { className: 'cs-cos' + (fx.id === using ? ' using' : ''), 'data-fx': fx.id },
          h('div', { className: 'cs-cos-info' },
            h('span', { className: 'cs-cos-name' }, fx.name),
            h('span', { className: 'cs-cos-note' }, !have && short > 0 ? `${fx.note} ${short.toLocaleString()} more Cardency to go.` : fx.note)),
          h('div', { className: 'cs-cos-actions' },
            h('button', { type: 'button', className: 'small secondary cs-cos-preview', onclick: () => previewFx(fx.id) }, 'Preview'),
            action));
      };
      menu.replaceChildren(
        h('div', { className: 'cs-cos-head' }, h('h3', {}, 'Kill effects'), Cardency.badge(playClass)),
        h('p', { className: 'cs-end-note' }, `What plays where an enemy you knock out stood. Bought with ${playClass}'s Cardency: study its cards (or win games with them) to earn more.`),
        h('ul', { className: 'cs-cos-list' }, KILL_EFFECTS.map(row)),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => openMenu('main') }, 'Back')),
      );
      menu.querySelector('.cs-menu-actions button').focus({ preventScroll: true });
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
    } else if (which === 'fight-setup') {
      // Duel's rules (kept for next time): how many on each side, and rounds to win.
      const sr = settings.duel;
      const choice = (label, opts, get, set) => h('div', { className: 'cs-set-row' }, h('span', {}, label),
        h('div', { className: 'cs-seg' }, opts.map(([v, text]) => h('button', {
          type: 'button', className: 'cs-seg-btn', 'aria-pressed': String(get() === v),
          onclick: e => { set(v); csSaveSettings(settings); e.currentTarget.parentElement.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === v))); },
        }, text))));
      const slider = (label, key, min, max, show = v => String(v)) => {
        const out = h('output', {}, show(sr[key]));
        const input = h('input', {
          type: 'range', min, max, step: 1, value: sr[key], className: `cs-${key}-count`, 'aria-label': label,
          oninput: () => { sr[key] = Number(input.value); out.textContent = show(sr[key]); csSaveSettings(settings); },
        });
        return h('label', { className: 'cs-set-row cs-count-row' }, h('span', {}, label), input, out);
      };
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Duel'),
        h('p', { className: 'cs-end-note' }, 'Your team against the enemies, from opposite ends of the arena. A round ends when one side is all knocked out (if you’re knocked out, your teammates fight on); the first side to win the set number of rounds wins the duel.'),
        h('div', { className: 'cs-stealer-set' },
          slider('Your team', 'allies', 0, 4, v => v ? `You + ${v}` : 'Just you'),
          slider('Enemies', 'enemies', 1, 5),
          choice('First to', [[1, '1'], [2, '2'], [3, '3'], [5, '5']], () => sr.wins, v => { sr.wins = v; })),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('play') }, 'Back'),
          h('button', { type: 'button', className: 'secondary cs-adv-btn', onclick: () => openAdv('fight', 'fight-setup') }, 'Advanced'),
          h('button', { type: 'button', className: 'primary cs-continue', onclick: () => startMode('fight') }, 'Continue')),
      );
      menu.querySelector('.cs-continue').focus({ preventScroll: true });
    } else if (which === 'jug-setup') {
      // Juggernaut's rules (kept for next time): who it is, each side's size, rounds to win.
      const sr = settings.jug;
      const choice = (label, opts, get, set) => h('div', { className: 'cs-set-row' }, h('span', {}, label),
        h('div', { className: 'cs-seg' }, opts.map(([v, text]) => h('button', {
          type: 'button', className: 'cs-seg-btn', 'aria-pressed': String(get() === v),
          onclick: e => { set(v); csSaveSettings(settings); e.currentTarget.parentElement.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === v))); },
        }, text))));
      const slider = (label, key, min, max, show = v => String(v)) => {
        const out = h('output', {}, show(sr[key]));
        const input = h('input', {
          type: 'range', min, max, step: 1, value: sr[key], className: `cs-${key}-count`, 'aria-label': label,
          oninput: () => { sr[key] = Number(input.value); out.textContent = show(sr[key]); csSaveSettings(settings); },
        });
        return h('label', { className: 'cs-set-row cs-count-row' }, h('span', {}, label), input, out);
      };
      // The two team sliders: yours on top, the bots' team under it. You as the juggernaut: your
      // team is the juggernaut's teammates and the opponents are the regular team; a bot as it: the
      // other way round.
      const teams = h('div', { className: 'cs-jug-teams' });
      const redraw = () => teams.replaceChildren(...(sr.who === 'player'
        ? [slider('Your team', 'mates', 0, 5, v => (v ? `You + ${v}` : 'Just you')), slider('Opponent’s team', 'team', 1, 6)]
        : [slider('Your team', 'team', 1, 6, v => (v > 1 ? `You + ${v - 1}` : 'Just you')), slider('Juggernaut’s teammates', 'mates', 0, 5, v => (v ? String(v) : 'None'))]));
      redraw();
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Juggernaut'),
        h('p', { className: 'cs-end-note' }, `The juggernaut is ${CS_JUG.size} times as big, with ${CS_JUG.hp} times the health and better aim, but slower; the regular team has to bring it down. A round ends when one side is all knocked out; the first side to win the set number of rounds wins.`),
        h('div', { className: 'cs-stealer-set' },
          choice('Juggernaut', [['player', 'You'], ['bot', 'A bot']], () => sr.who, v => { sr.who = v; redraw(); }),
          teams,
          choice('First to', [[1, '1'], [2, '2'], [3, '3'], [5, '5']], () => sr.wins, v => { sr.wins = v; })),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('play') }, 'Back'),
          h('button', { type: 'button', className: 'secondary cs-adv-btn', onclick: () => openAdv('jug', 'jug-setup') }, 'Advanced'),
          h('button', { type: 'button', className: 'primary cs-continue', onclick: () => startMode('jug') }, 'Continue')),
      );
      menu.querySelector('.cs-continue').focus({ preventScroll: true });
    } else if (which === 'adv') {
      // Advanced: what each side's bots may use and their difficulty, and any bot on its own.
      const key = advFor, names = { fight: 'Duel', jug: 'Juggernaut', tdm: 'Team Deathmatch', stealer: 'Card Stealer', capture: 'Capture the Card', orb: 'Orbwars' };
      const hasAllies = key !== 'stealer' && key !== 'capture';
      const store = () => (settings.adv[key] = settings.adv[key] || {});
      const sideCfg = side => store()[side] || csBotCfg();
      const botKey = b => `${b.side}-${b.i}`;
      const own = b => store().bots && store().bots[botKey(b)];
      const save = () => csSaveSettings(settings);
      const draw = focusKey => {
        const bots = advBots(key).filter(b => b.side === advSide);
        const bot = advBot, ownCfg = bot && own(bot), cfg = bot ? ownCfg || sideCfg(bot.side) : sideCfg(advSide), locked = bot && !ownCfg;
        const edit = fn => { // (changing a side's starts it from all allowed; a bot's must be its own)
          const st = store();
          if (bot) { if (!ownCfg) return; fn(ownCfg); } else { st[advSide] = st[advSide] || csBotCfg(); fn(st[advSide]); }
          save();
        };
        const seg = (label, opts, isOn, pick, k, multi = false) => h('div', { className: 'cs-set-row cs-adv-row' }, h('span', {}, label),
          h('div', { className: 'cs-seg', role: multi ? 'group' : undefined, 'aria-label': label }, opts.map(([v, text]) => h('button', {
            type: 'button', className: 'cs-seg-btn', 'aria-pressed': String(isOn(v)), disabled: !!locked, 'data-k': `${k}:${v}`,
            onclick: () => { pick(v); draw(`${k}:${v}`); },
          }, text))));
        const tabs = hasAllies && !bot ? h('div', { className: 'cs-seg cs-adv-tabs', role: 'tablist' }, [['enemy', 'Enemies'], ['ally', 'Teammates']].map(([v, text]) => h('button', {
          type: 'button', className: 'cs-seg-btn', role: 'tab', 'aria-selected': String(advSide === v), 'aria-pressed': String(advSide === v), 'data-k': `tab:${v}`,
          onclick: () => { advSide = v; draw(`tab:${v}`); },
        }, text))) : null;
        const panel = h('div', { className: 'cs-stealer-set cs-adv-panel' },
          bot ? h('div', { className: 'cs-set-row cs-adv-row' }, h('span', {}, 'Settings'), h('div', { className: 'cs-seg' }, [['side', bot.side === 'ally' ? 'Same as teammates' : 'Same as enemies'], ['own', 'Its own']].map(([v, text]) => h('button', {
            type: 'button', className: 'cs-seg-btn', 'aria-pressed': String(v === 'own' ? !!ownCfg : !ownCfg), 'data-k': `own:${v}`,
            onclick: () => {
              const st = store();
              st.bots = st.bots || {};
              if (v === 'own' && !ownCfg) st.bots[botKey(bot)] = JSON.parse(JSON.stringify(sideCfg(bot.side)));
              if (v === 'side') delete st.bots[botKey(bot)];
              save(); draw(`own:${v}`);
            },
          }, text)))) : null,
          seg('Difficulty', CS_DIFFS, v => cfg.diff === v, v => edit(c => { c.diff = v; }), 'diff'),
          h('p', { className: 'cs-adv-note' }, { simple: 'Simple: as bots have always played.', skilled: 'Skilled: aims 20% better, plays its style smarter, and reloads behind cover.', expert: 'Expert: all that, aims 40% better, and moves far better: slide jumps, its ability all the time, high ground.', genius: 'Genius: an expert that aims 50% better and moves even more, and learns how you play: it moves the ways you miss it most, keeps to the range, height and cover you do worst against, and comes back with the loadout that counters yours. It remembers between games. It never cheats: it only knows what it sees, hears (your throws, footsteps and reloads) or its teammates call out.' }[cfg.diff] || ''),
          ...CS_BOT_PICKS.map(c => seg(c.label, c.opts, v => cfg[c.key].includes(v), v => edit(x => {
            const on = x[c.key].includes(v);
            if (on && x[c.key].length === 1) return; // (always one left)
            x[c.key] = on ? x[c.key].filter(y => y !== v) : c.opts.map(o => o[0]).filter(y => y === v || x[c.key].includes(y));
          }), c.key, true)));
        const list = bot ? null : bots.length ? h('div', { className: 'cs-adv-bots' },
          h('h4', {}, 'Each bot'),
          ...bots.map(b => h('button', { type: 'button', className: 'cs-adv-bot', 'data-k': `bot:${botKey(b)}`, onclick: () => { advBot = b; draw(); } },
            h('span', {}, b.label), h('span', { className: 'cs-adv-bot-tag' }, own(b) ? 'Its own' : 'Same as side')))) : h('p', { className: 'cs-adv-note' }, 'No teammates in this game as it’s set up.');
        menu.replaceChildren(...[
          h('h3', { className: 'cs-title' }, bot ? `${bot.label}` : `Advanced: ${names[key]}`),
          h('p', { className: 'cs-end-note' }, bot ? 'Set this bot apart, or let it follow its side.' : key === 'orb' ? 'What each side’s bots may buy (they start with the SMG, like you), and how well they play. Enemies are every other team’s bots. Open a bot to set it on its own.' : 'What each side’s bots can use, and how well they play. Open a bot to set it on its own.'),
          tabs, panel, list,
          bot ? null : h('button', { type: 'button', className: 'secondary cs-adv-forget', 'data-k': 'forget', onclick: e => {
            try { localStorage.removeItem(CS_GENIUS_KEY); } catch {}
            e.currentTarget.textContent = 'Genius has forgotten how you play';
            e.currentTarget.disabled = true;
          } }, 'Make Genius bots forget how you play'),
          h('div', { className: 'cs-menu-actions' },
            h('button', { type: 'button', className: 'secondary', 'data-k': 'back', onclick: () => { if (advBot) { advBot = null; draw(); } else openMenu(advBack); } }, 'Back'),
            h('button', { type: 'button', className: 'secondary', 'data-k': 'reset', onclick: () => {
              const st = store();
              if (bot) { if (st.bots) delete st.bots[botKey(bot)]; } else delete st[advSide];
              save(); draw('reset');
            } }, bot ? 'Use side settings' : 'Reset side')),
        ].filter(Boolean));
        const f = focusKey && menu.querySelector(`[data-k="${focusKey}"]`);
        (f && !f.disabled ? f : menu.querySelector('button')).focus({ preventScroll: true });
      };
      draw();
    } else if (which === 'orb-setup') {
      // Orbwars' rules (kept for next time): how many teams, and players on each.
      const sr = settings.orb;
      const choice = (label, opts, get, set) => h('div', { className: 'cs-set-row' }, h('span', {}, label),
        h('div', { className: 'cs-seg' }, opts.map(([v, text]) => h('button', {
          type: 'button', className: 'cs-seg-btn', 'aria-pressed': String(get() === v),
          onclick: e => { set(v); csSaveSettings(settings); e.currentTarget.parentElement.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === v))); },
        }, text))));
      const out = h('output', {}, sr.size > 1 ? `You + ${sr.size - 1}` : 'Just you');
      const input = h('input', {
        type: 'range', min: 1, max: 4, step: 1, value: sr.size, className: 'cs-size-count', 'aria-label': 'Players per team',
        oninput: () => { sr.size = Number(input.value); out.textContent = sr.size > 1 ? `You + ${sr.size - 1}` : 'Just you'; csSaveSettings(settings); },
      });
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Orbwars'),
        h('p', { className: 'cs-end-note' }, 'Every team has a base on its own floating island, with an orb to guard. While your orb stands you come back after a knockout; once it’s destroyed you don’t. Falling off the islands knocks you out. Gather magic in your base’s magic room to buy weapons, movement abilities and combat boosts, and arcane magic in the middle to buy powers. Break another team’s orb by answering flash cards at it. The last team standing wins.'),
        h('p', { className: 'cs-end-note cs-orb-wip' }, 'Being built: no magic or shopping yet, so everyone has only Speed Dealer (the SMG). Break an orb by answering flash cards at it; bots break one by standing at it.'),
        h('div', { className: 'cs-stealer-set' },
          choice('Teams', [[4, '4'], [8, '8']], () => sr.teams, v => { sr.teams = v; }),
          choice('Right answers to break an orb (wrong ones count half)', [[3, '3'], [5, '5']], () => sr.need, v => { sr.need = v; }),
          h('label', { className: 'cs-set-row cs-count-row' }, h('span', {}, 'Players per team'), input, out)),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('play') }, 'Back'),
          h('button', { type: 'button', className: 'secondary cs-adv-btn', onclick: () => openAdv('orb', 'orb-setup') }, 'Advanced'),
          h('button', { type: 'button', className: 'primary cs-continue', onclick: () => startMode('orb') }, 'Continue')),
      );
      menu.querySelector('.cs-continue').focus({ preventScroll: true });
    } else if (which === 'tdm-setup') {
      // Team Deathmatch's rules (kept for next time).
      const sr = settings.tdm;
      const choice = (label, opts, get, set) => h('div', { className: 'cs-set-row' }, h('span', {}, label),
        h('div', { className: 'cs-seg' }, opts.map(([v, text]) => h('button', {
          type: 'button', className: 'cs-seg-btn', 'aria-pressed': String(get() === v),
          onclick: e => { set(v); csSaveSettings(settings); e.currentTarget.parentElement.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === v))); },
        }, text))));
      const slider = (label, key, min, max) => {
        const out = h('output', {}, String(sr[key]));
        const input = h('input', {
          type: 'range', min, max, step: 1, value: sr[key], className: `cs-${key}-count`, 'aria-label': label,
          oninput: () => { sr[key] = Number(input.value); out.textContent = String(sr[key]); csSaveSettings(settings); },
        });
        return h('label', { className: 'cs-set-row cs-count-row' }, h('span', {}, label), input, out);
      };
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Team Deathmatch'),
        h('p', { className: 'cs-end-note' }, 'You and your AI teammates (in your color) against the enemies, on the castle. Each team has the same number of lives: every knockout, yours or a teammate’s or an enemy’s, costs that team one. The last team with lives left wins.'),
        h('div', { className: 'cs-stealer-set' },
          choice('Lives per team', [[10, '10'], [20, '20'], [30, '30']], () => sr.lives, v => { sr.lives = v; }),
          slider('Teammates', 'allies', 0, 9),
          slider('Enemies', 'enemies', 1, 10)),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'secondary', onclick: () => openMenu('play') }, 'Back'),
          h('button', { type: 'button', className: 'secondary cs-adv-btn', onclick: () => openAdv('tdm', 'tdm-setup') }, 'Advanced'),
          h('button', { type: 'button', className: 'primary cs-continue', onclick: () => startMode('tdm') }, 'Continue')),
      );
      menu.querySelector('.cs-continue').focus({ preventScroll: true });
    } else if (which === 'end' && orb) {
      d.endShown = true;
      const nth = n => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, d.over === 'win' ? 'Your team wins!' : `Your team is out: ${nth(d.place || d.orbs.length)} of ${d.orbs.length}`),
        h('p', { className: 'cs-end-note cs-final-score' }, `Orbs broken: ${d.orbs.filter(o => !o.alive).length} of ${d.orbs.length}${d.orbs[0].alive ? ' · yours still standing' : ''}`),
        h('p', { className: 'cs-end-note' }, `You knocked out ${d.kills === 1 ? '1 player' : `${d.kills || 0} players`} in ${Math.round(d.fightTime)} seconds, and were knocked out ${d.knockouts === 1 ? 'once' : !d.knockouts ? 'no times' : `${d.knockouts} times`}.`),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => startMode('orb') }, 'Play again'),
          h('button', { type: 'button', onclick: () => openMenu('main') }, 'Main menu')),
      );
      menu.querySelector('button').focus({ preventScroll: true });
    } else if (which === 'end' && tdm) {
      d.endShown = true;
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, d.over === 'win' ? 'Your team wins!' : 'The enemies win'),
        h('p', { className: 'cs-end-note cs-final-score' }, `Lives left: your team ${d.lives.player} · ${d.lives.enemy} enemies`),
        h('p', { className: 'cs-end-note' }, `You knocked out ${d.kills === 1 ? '1 enemy' : `${d.kills} enemies`}, and were knocked out ${d.knockouts === 1 ? 'once' : d.knockouts === 0 ? 'no times' : `${d.knockouts} times`}.`),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => startMode('tdm') }, 'Play again'),
          h('button', { type: 'button', onclick: () => openMenu('main') }, 'Main menu')),
      );
      menu.querySelector('button').focus({ preventScroll: true });
    } else if (which === 'end' && capture) {
      d.endShown = true;
      const me = Math.floor(d.score.player), them = Math.floor(d.score.enemy);
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, d.over === 'win' ? 'You win!' : d.over === 'lose' ? 'The enemies win' : 'A draw'),
        h('p', { className: 'cs-end-note cs-final-score' }, `You ${me} · ${them} Enemies`),
        h('p', { className: 'cs-end-note' }, `${d.right} of ${d.right + d.wrong} cards right. Knocked out ${d.knockouts === 1 ? 'once' : d.knockouts === 0 ? 'no times' : `${d.knockouts} times`}.`),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => startMode('capture') }, 'Play again'),
          h('button', { type: 'button', onclick: () => openMenu('main') }, 'Main menu')),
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
      const R = d.rules || { allies: 0, enemies: 1, wins: 1 }; let plain = !R.allies && R.enemies === 1 && R.wins === 1; // (a plain one on one, one round)
      const sc = d.score || { player: 0, enemy: 0 };
      const J = R.jug; // (Juggernaut)
      const title = J === 'player' ? (won ? 'The juggernaut wins!' : 'The juggernaut has fallen') : J === 'bot' ? (won ? 'The juggernaut is down!' : 'The juggernaut wins') : null;
      if (J) plain = false;
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, title || (plain ? (won ? 'You win!' : 'Knocked out') : won ? (R.allies ? 'Your team wins the duel!' : 'You win the duel!') : 'The enemies win the duel')),
        plain ? null : h('p', { className: 'cs-end-note cs-final-score' }, `Rounds: ${R.allies ? 'your team' : 'you'} ${sc.player} · ${sc.enemy} ${J === 'bot' ? (R.enemies === 1 ? 'the juggernaut' : 'the juggernaut’s team') : R.enemies === 1 ? 'enemy' : 'enemies'}`),
        h('p', { className: 'cs-end-note' }, plain ? (won
          ? `You beat the enemy in ${Math.round(d.fightTime)} seconds with ${d.myHp} health left.`
          : `The enemy had ${d.enemy.hp} of ${d.enemy.max} health left.`)
          : `You knocked out ${d.kills === 1 ? '1 enemy' : `${d.kills || 0} enemies`} in ${Math.round(d.fightTime)} seconds, and were knocked out ${d.knockouts === 1 ? 'once' : !d.knockouts ? 'no times' : `${d.knockouts} times`}.`),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => startMode(J ? 'jug' : 'fight') }, J ? 'Play again' : 'Duel again'),
          h('button', { type: 'button', onclick: () => openMenu('main') }, 'Main menu')),
      );
      menu.querySelector('button').focus({ preventScroll: true });
    } else if (which === 'class' && orb) {
      // Orbwars: nothing to choose yet; everyone starts the same.
      const go = h('button', { type: 'button', className: 'primary cs-fight', onclick: () => fightNow() }, d.started ? 'Back to the game' : 'Fight');
      menu.replaceChildren(h('div', { className: 'cs-loadout cs-orb-lo' },
        h('div', { className: 'cs-lo-head' }, h('span'), h('h3', {}, 'Orbwars loadout'), h('div', { className: 'cs-menu-actions' }, go)),
        h('p', { className: 'cs-class-hint' }, `Everyone starts with Speed Dealer (the SMG), no movement ability, no combat boost and no power. Stand in any base’s magic room (the glowing blue floor) to gather magic, and press ${keyName('steal')} there to shop. Knocked out, you lose what you bought, but keep your unspent magic. Powers cost arcane magic, gathered slowly in the purple arcane room in the middle and spent in a magic room: a power is your whole team’s, they stack and stay after a knockout, but unspent arcane goes to whoever knocks you out.`)));
      go.focus({ preventScroll: true });
    } else if (which === 'class') {
      const between = fight && d.pickT > 0; // (Duel: the few seconds before the next round)
      const info = h('p', { className: 'cs-loadout-info', 'aria-live': 'polite' }, klass().note); // (what the one pointed at does)
      const fightBtn = h('button', { type: 'button', className: 'primary cs-fight', onclick: () => fightNow() }, between ? 'Start now' : 'Fight');
      const box = h('div', { className: 'cs-loadout' }, ...[
        h('div', { className: 'cs-lo-head' },
          between ? h('div', { className: 'cs-round-timer', role: 'timer' }, `Round ${d.round} starts in `, h('b', {}, String(Math.ceil(d.pickT))), ' s') : h('span'),
          h('h3', {}, between ? 'Change your loadout' : 'Choose your loadout'),
          h('div', { className: 'cs-menu-actions' }, fightBtn)),
        h('p', { className: 'cs-class-hint' }, between ? 'The round starts when the time runs out, or now with Start now.' : 'A class, a movement ability, a combat boost and a power (always on). Point at one to see what it does.'),
        h('div', { className: 'cs-classes' }, CS_CLASSES.map(c => h('button', {
          type: 'button',
          className: 'cs-class' + (c.id === d.klass ? ' chosen' : ''),
          'data-class': c.id,
          onclick: () => pick(c.id),
        },
        h('span', { className: 'cs-class-name' }, c.name, h('span', { className: 'cs-kind' }, c.kind)),
        h('span', { className: 'cs-stat' }, h('span', {}, 'Shot cooldown'), h('strong', {}, `${c.interval < 1 ? c.interval.toFixed(2) : c.interval.toFixed(1)} s`)),
        h('span', { className: 'cs-stat' }, h('span', {}, 'Damage'), h('strong', {}, c.pellets || c.burst ? `${c.damage} × ${c.pellets || c.burst}` : String(c.damage))),
        h('span', { className: 'cs-stat' }, h('span', {}, 'Headshot'), h('strong', {}, String(c.head))),
        h('span', { className: 'cs-class-note' }, c.note)))),
        h('div', { className: 'cs-lo-row' },
        h('section', { className: 'cs-lo-col' },
        h('h4', { className: 'cs-ability-title' }, 'Movement ability'),
        h('div', { className: 'cs-abilities', role: 'group', 'aria-label': 'Movement ability' }, CS_ABILITIES.map(a => h('button', {
          type: 'button',
          className: 'cs-ability-opt',
          'data-ability': a.id,
          'aria-pressed': String(a.id === d.ability),
          onclick: () => pickAbility(a.id),
        },
        h('span', { className: 'cs-ability-opt-name' }, a.name),
        h('span', { className: 'cs-ability-opt-key' }, h('span', { className: 'cs-lo-key' }, `${abilityKeys(a)} · `), a.cooldown ? `${a.cooldown} s cooldown` : 'no cooldown'),
        h('span', { className: 'cs-class-note' }, a.note))))),
        h('section', { className: 'cs-lo-col cs-lo-wide' },
        h('h4', { className: 'cs-ability-title' }, 'Combat boost'),
        h('div', { className: 'cs-abilities cs-combats', role: 'group', 'aria-label': 'Combat boost' }, CS_COMBAT.map(a => h('button', {
          type: 'button',
          className: 'cs-ability-opt cs-combat-opt',
          'data-combat': a.id,
          'aria-pressed': String(a.id === d.combat),
          onclick: () => pickCombat(a.id),
        },
        h('span', { className: 'cs-ability-opt-name' }, a.name),
        h('span', { className: 'cs-ability-opt-key' }, h('span', { className: 'cs-lo-key' }, `${keyName('combat')} · `), a.toggle ? 'no cooldown' : `${a.cooldown} s cooldown`),
        h('span', { className: 'cs-class-note' }, a.note))))),
        h('section', { className: 'cs-lo-col' },
        h('h4', { className: 'cs-ability-title' }, 'Power'),
        h('div', { className: 'cs-abilities cs-powers', role: 'group', 'aria-label': 'Power' }, CS_POWERS.map(a => h('button', {
          type: 'button',
          className: 'cs-ability-opt cs-power-opt',
          'data-power': a.id,
          'aria-pressed': String(a.id === d.power),
          onclick: () => pickPower(a.id),
        },
        h('span', { className: 'cs-ability-opt-name' }, a.name),
        h('span', { className: 'cs-ability-opt-key' }, a.kind),
        h('span', { className: 'cs-class-note' }, a.note)))))),
        info,
      ].filter(Boolean));
      // Pointing at (or tabbing to) a choice shows what it does underneath; leaving shows the class's.
      const tell = e => { const b = e.target.closest && e.target.closest('.cs-class, .cs-ability-opt'); const n = b && b.querySelector('.cs-class-note'); info.textContent = n ? n.textContent : klass().note; };
      box.addEventListener('pointerover', tell); box.addEventListener('focusin', tell);
      box.addEventListener('pointerleave', () => { info.textContent = klass().note; });
      menu.replaceChildren(box);
      const chosen = menu.querySelector('.cs-class.chosen');
      if (chosen) chosen.focus({ preventScroll: true });
    } else if (which === 'settings') {
      renderSettings();
    } else {
      canvas.focus({ preventScroll: true });
      lockMouse(); // back to playing
    }
  };
  // How to use an ability, in words.
  const abilityKeys = a => a.id === 'double' ? `${keyName('jump')} in the air` : keyName('ability');
  const showAbility = () => {
    abilityHud.hidden = !d.ability; // (Orbwars: none until you buy one)
    const a = csAbility(d.ability);
    abilityHud.querySelector('.cs-ability-name').textContent = a.name;
    abilityHud.querySelector('.cs-ability-key').textContent = coarse ? '' : (a.id === 'double' ? `${keyName('jump')} ×2` : keyName('ability', ' / '));
    abilityBtn.textContent = a.id === 'magic' ? 'Magic' : a.name;
    abilityBtn.hidden = !coarse || a.id === 'double' || !d.ability;
  };
  const showCombat = () => {
    combatHud.hidden = !d.combat;
    const a = csCombat(d.combat);
    combatHud.querySelector('.cs-ability-name').textContent = a.name;
    combatHud.querySelector('.cs-ability-key').textContent = coarse ? '' : keyName('combat', ' / ');
    combatBtn.hidden = !coarse || !d.mode || !d.combat;
  };
  const pickPower = id => {
    const before = maxHp();
    d.power = id;
    try { localStorage.setItem(CS_POWER_KEY, id); } catch {}
    menu.querySelectorAll('.cs-power-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.power === id)));
    // Your health moves with your most (Thick Deck on: 100 more now, not only after coming back).
    if (d.myHp > 0) d.myHp = Math.max(1, Math.min(maxHp(), d.myHp + maxHp() - before));
  };
  const pickCombat = id => {
    d.combat = id;
    combatCool = 0;
    try { localStorage.setItem(CS_COMBAT_KEY, id); } catch {}
    menu.querySelectorAll('.cs-combat-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.combat === id)));
    showCombat();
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
    const same = id === d.klass;
    d.klass = id;
    cooldown = 0;
    bloom = 0;
    if (!same) { dressHands(); refill(); }
    try { localStorage.setItem(CS_CLASS_KEY, id); } catch {}
    showClassBtn();
    menu.querySelectorAll('.cs-class').forEach(b => b.classList.toggle('chosen', b.dataset.class === id));
  };
  // Cards you have to do (right or wrong) before a round starts, and before coming back after
  // a knockout. (Test is practice, so it has none.)
  const CS_WARMUP_CARDS = 10, CS_RESPAWN_CARDS = 3, CS_ROUND_CARDS = 3, CS_PICK_S = 5; // (cards to answer: before a game, to come back, between Duel rounds)
  const fightNow = () => {
    if (!d.started && d.mode !== 'test' && api.cards.length) {
      // The round waits behind the cards: the menu goes, but the game stays paused.
      // (Kept in the round's data: a sync redraws the screen, and the cards carry on where they were.)
      d.menu = 'warmup'; menu.hidden = true; menu.dataset.menu = '';
      d.warmCards = { need: CS_WARMUP_CARDS, left: CS_WARMUP_CARDS, label: 'Before the round', then: beginRound };
      openQuiz(null, d.warmCards);
      return;
    }
    beginRound();
  };
  const beginRound = () => {
    d.started = true; d.warmCards = null;
    if (!d.fightTime) d.myHp = maxHp(); // (a round that hasn't begun starts with the power's health)
    openMenu(null);
  };
  // While playing (no menu, no flash card) the mouse stays taken for looking. Browsers only
  // hand it over just after a click or key press, so this is tried whenever play resumes
  // (Fight, Resume, Done, a card closing) and on any key or click while playing without it.
  function lockMouse() {
    if (coarse || !canvas.requestPointerLock || document.pointerLockElement === canvas) return;
    if (d.menu || quiz || d.over || retired || !d.mode || !canvas.isConnected) return;
    try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {}
  }
  menuBtn.addEventListener('click', () => openMenu(d.menu === 'main' ? null : 'main'));
  classBtn.addEventListener('click', () => { if (d.menu !== 'class' && !canLoadout()) loadoutLocked(); else openMenu(d.menu === 'class' ? null : 'class'); });
  settingsBtn.addEventListener('click', () => openMenu(d.menu === 'settings' ? null : 'settings'));
  showClassBtn();
  showAbility();
  showCombat();

  // Settings' Keys section: click a key, then press the new one (Esc cancels, Backspace or
  // Delete clears it). A key taken from another action leaves that slot empty.
  let rebinding = null; // { id, slot, btn } while waiting for a key
  const stopRebind = () => {
    if (!rebinding) return;
    rebinding.btn.classList.remove('waiting');
    rebinding = null;
    window.removeEventListener('keydown', onRebindKey, true);
  };
  function onRebindKey(e) {
    if (!rebinding) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const { id, slot } = rebinding;
    if (e.code === 'Escape' || e.code === 'MetaLeft' || e.code === 'MetaRight' || !e.code) { stopRebind(); renderSettings(); return; }
    const code = e.code === 'Backspace' || e.code === 'Delete' ? '' : csKeyCode(e.code);
    if (code) for (const other in binds) binds[other] = binds[other].map(c => c === code ? '' : c);
    binds[id][slot] = code;
    settings.keys = JSON.parse(JSON.stringify(binds));
    csSaveSettings(settings);
    stopRebind();
    showAbility(); showCombat();
    renderSettings();
  }
  const keysSection = () => h('section', { className: 'cs-keys' },
    h('h4', {}, 'Keys'),
    h('p', { className: 'cs-class-hint' }, 'Click a key, then press the new one. Backspace clears it, Esc cancels.'),
    CS_BINDS.map(b => h('div', { className: 'cs-set-row cs-key-row' },
      h('span', {}, b.name),
      h('span', { className: 'cs-key-btns' }, [0, 1].map(slot => {
        const btn = h('button', {
          type: 'button', className: 'cs-key-btn' + (binds[b.id][slot] ? '' : ' empty'), 'data-bind': `${b.id}:${slot}`,
          'aria-label': `${b.name}, key ${slot + 1}: ${csKeyLabel(binds[b.id][slot]) || 'none'}. Click to change.`,
          onclick: () => {
            stopRebind();
            rebinding = { id: b.id, slot, btn };
            btn.classList.add('waiting'); btn.textContent = 'Press a key…';
            window.addEventListener('keydown', onRebindKey, true);
          },
        }, csKeyLabel(binds[b.id][slot]) || '—');
        return btn;
      })))));
  function renderSettings() {
    stopRebind();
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
          h('h4', {}, 'Flash cards'),
          (() => {
            const opts = [['choice', 'Multiple choice'], ['flip', 'Flip the card']];
            const note = h('p', { className: 'cs-adv-note cs-answer-note' });
            const tell = () => { note.textContent = st.answer === 'flip' ? 'Flip each card, then say whether you got it (on your honor). Used in every game.' : 'Pick the answer from 4 choices. Used in every game. (A set without enough different answers is flipped instead.)'; };
            const seg = h('div', { className: 'cs-seg', role: 'group', 'aria-label': 'Answer by' }, opts.map(([v, text]) => h('button', {
              type: 'button', className: 'cs-seg-btn cs-answer-btn', 'aria-pressed': String(st.answer === v), 'data-answer': v,
              onclick: () => { st.answer = v; seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.answer === v))); tell(); save(); },
            }, text)));
            tell();
            return h('div', {}, h('div', { className: 'cs-set-row' }, h('span', {}, 'Answer by'), seg), note);
          })(),
        ),
        h('section', {},
          h('h4', {}, 'Sound'),
          slider('Volume', () => st.volume, v => { st.volume = v; CS_SFX.volume(v); }, 0, 1, 0.05, v => (v ? `${Math.round(v * 100)}%` : 'Off')),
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
        coarse ? null : keysSection(),
      ),
      h('div', { className: 'cs-menu-actions' },
        h('button', { type: 'button', className: 'secondary', onclick: () => {
          Object.assign(settings, JSON.parse(JSON.stringify(CS_DEFAULTS)), { stealer: settings.stealer, capture: settings.capture, tdm: settings.tdm, jug: settings.jug, adv: settings.adv }); // (those games' rules live on their own screens)
          csSaveSettings(settings);
          binds = csKeys(settings); showAbility(); showCombat(); CS_SFX.volume(settings.volume);
          csStyleCrosshair(crosshair, settings.ch, 0);
          renderSettings();
        } }, 'Reset to defaults'),
        h('button', { type: 'button', className: 'primary', onclick: () => openMenu(d.mode && !d.over ? null : 'main') }, 'Done'),
      ),
    );
    save();
  }

  // ---- throwing ----
  // The hands (see csHandArt): the deck in your left, as deep as the throws you have left, and the
  // cards of your next throw in your right, a stack as deep as the damage it does (a card for each
  // 5: 3 for Poker Face up to 15 for the sniper). Each throw, the next come
  // off the top of the deck and fly across into your right hand. The SMG has a half deck in each
  // hand, each feeding the other: crossing streams.
  function dressHands() {
    const k = klass(), twin = k.look === 'twin', fan = k.look === 'fan';
    hand = csHandArt(accentHex, { deck: twin, held: twin ? 1 : fan ? k.pellets || k.burst : Math.max(3, Math.round(k.damage / 5)), fan }); // (the stack in your right hand: the deeper, the more a throw hits for; the shotgun's and burst rifle's fanned, a card each)
    handL = csHandArt(accentHex, { deck: true, held: twin ? 1 : 0 });
    handBox.replaceChildren(hand.el);
    handBoxL.replaceChildren(handL.el);
    handBox.classList.toggle('half', twin); handBoxL.classList.toggle('half', twin);
    flyLayer.replaceChildren();
    showHands();
  }
  // How full the deck(s) look: the throws left not already in a hand (with the new deck once the
  // hands are down, half way through a reload).
  const inHands = () => { const k = klass(); return k.look === 'twin' ? 2 : k.burst ? (burstLeft > 0 ? burstLeft : Math.min(k.burst, ammo)) : 1; }; // (a burst rifle's: the cards of the burst)
  const showHands = () => {
    if (!hand) return;
    const k = klass(), full = reloadT > 0 && reloadT < reloadTotal / 2;
    if (full && !reloadSwapped) { reloadSwapped = true; hand.show(true); handL.show(true); flyLayer.replaceChildren(); }
    const left = Math.max(0, (full ? k.ammo : ammo) - inHands()), max = Math.max(1, k.ammo - inHands());
    if (k.look === 'twin') { handL.setDeck(Math.ceil(left / 2), max / 2); hand.setDeck(Math.floor(left / 2), max / 2); }
    else handL.setDeck(left, max);
  };
  // A full deck, right away (a new class, a new round, coming back after a knockout).
  function refill() {
    ammo = klass().ammo; reloadT = 0; leftNext = false; burstLeft = 0;
    gI.shots = 0; gI.reload = null; // (a full deck: they know that much)
    handBox.classList.remove('reloading'); handBoxL.classList.remove('reloading');
    if (hand) { hand.show(true); handL.show(true); flyLayer.replaceChildren(); showHands(); }
  }
  // R (or Reload, or running out): the hands drop out of view and come back with a full deck.
  const startReload = () => {
    const k = klass();
    if (reloadT > 0 || ammo >= k.ammo || d.over || d.downT > 0) return;
    reloadT = reloadTotal = reloadTime(); reloadSwapped = false;
    gReloaded(); // (heard, or seen)
    for (const b of [handBox, handBoxL]) {
      b.style.setProperty('--reload-s', `${reloadT}s`);
      b.classList.remove('reloading'); void b.offsetWidth; b.classList.add('reloading');
    }
  };
  // A throw from a hand (your right; the SMG's left on its turn): the cards in it flick away, and
  // the next come off the top of the deck that feeds it (your left; the SMG's other hand) and fly
  // across into it, landing before the next throw. (A combat boost is thrown from your right too.)
  // The shotgun's and burst rifle's fans are thrown only by their own throws (`own`), not a boost.
  // The shotgun's next fan pops up from below in the hand; the burst rifle's next set flies over
  // from the deck and spreads into a fan.
  const flick = (left = false, own = false) => {
    const to = left ? handL : hand, from = left ? hand : handL;
    if (!to) return;
    const fan = klass().look === 'fan';
    if (fan && !own) return;
    to.throwHeld();
    showHands();
    if (klass().burst ? ammo <= 0 : ammo < inHands()) return; // (no throw left for this hand: a reload's next)
    if (klass().pellets) {
      if (wrap.classList.contains('zoomed') || matchMedia('(prefers-reduced-motion: reduce)').matches) { to.show(true); return; }
      setTimeout(() => { if (reloadT === 0 && hand === to) to.fanIn('pop'); }, Math.min(220, klass().interval * 400));
      return;
    }
    const a = from.anchor('top'), b = to.anchor('held'), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), rw = wrap.getBoundingClientRect();
    if (wrap.classList.contains('zoomed') || !rb.width || matchMedia('(prefers-reduced-motion: reduce)').matches) { to.show(true); return; }
    const k = klass(), card = to.heldCopy(), w = b.offsetWidth, hgt = b.offsetHeight;
    card.className = 'cs-fly';
    Object.assign(card.style, { width: `${w}px`, height: `${hgt}px` });
    flyLayer.append(card);
    const x0 = ra.left + ra.width / 2 - rw.left - w / 2, y0 = ra.top + ra.height / 2 - rw.top - hgt / 2;
    const x1 = rb.left + rb.width / 2 - rw.left - w / 2, y1 = rb.top + rb.height / 2 - rw.top - hgt / 2;
    const lift = Math.min(70, Math.hypot(x1 - x0, y1 - y0) * 0.3), spin = (x1 > x0 ? 1 : -1) * 20;
    const ms = Math.max(70, Math.min(k.burst ? 200 : 260, k.interval * 1000 * (k.look === 'twin' ? 1.6 : 0.85))); // (in before the next throw from that hand)
    card.animate([
      { transform: `translate(${x0}px, ${y0}px) rotate(${left ? -8 : 8}deg) scale(0.92)` },
      { transform: `translate(${(x0 + x1) / 2}px, ${(y0 + y1) / 2 - lift}px) rotate(${spin}deg) scale(1)`, offset: 0.5 },
      { transform: `translate(${x1}px, ${y1}px) rotate(${left ? 8 : -8}deg) scale(1)` },
    ], { duration: ms, easing: 'ease-in-out' }).onfinish = () => { card.remove(); if (reloadT === 0) { if (fan) to.fanIn('spread'); else to.show(true); } };
  };
  // The teammate you're watching (if you're down and one is up): the same one while it stays up,
  // else the next.
  const watched = () => {
    if (!(fight || tdm || orb) || !(d.downT > (orb ? 1e8 : 0)) || d.over) { watch = null; return null; } // (Orbwars: once you can't come back)
    if (!watch || watch.state !== 'up' || !allies.includes(watch)) {
      watch = allies.find(a => a.state === 'up') || null;
      if (watch) specYaw = watch.yaw;
    }
    return watch;
  };
  const nextWatch = () => {
    const up = allies.filter(a => a.state === 'up');
    if (!up.length) return;
    watch = up[(up.indexOf(watch) + 1) % up.length];
    specYaw = watch.yaw;
  };
  // The spectating camera: behind and a little above the teammate, turning with it (eased), and
  // pulled in so a wall behind it doesn't get in the way; looking just past it.
  const specView = (a, dt) => {
    const turnBy = Math.atan2(Math.sin(a.yaw - specYaw), Math.cos(a.yaw - specYaw));
    specYaw += turnBy * Math.min(1, dt * 5);
    const fw = [Math.sin(specYaw), 0, -Math.cos(specYaw)], head = [a.x, a.y + csEyeY(a), a.z];
    // (straight behind if there's room; else higher up, over it, wherever there's most room)
    let back = CS_VEC.norm([-fw[0], 0.42, -fw[2]]), dist = 0; // (straight behind, even if it's all blocked)
    for (const up of [0.42, 0.9, 1.6, 3]) {
      const dirB = CS_VEC.norm([-fw[0], up, -fw[2]]), room = Math.min(4, csRay(head, dirB, solids).t - 0.3);
      if (room > dist + 0.4) { back = dirB; dist = room; }
      if (dist >= 3) break;
    }
    dist = Math.max(0.6, dist);
    const ahead = dist < 2.5 ? 6 : 3; // (close in: look farther ahead, past it)
    const eye = CS_VEC.add(head, back, dist), look = [a.x + fw[0] * ahead, a.y + 1.3, a.z + fw[2] * ahead];
    return { eye, f: CS_VEC.norm(CS_VEC.add(look, eye, -1)) };
  };
  const view = () => {
    const pitch = d.pitch;
    const f = [Math.sin(d.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(d.yaw) * Math.cos(pitch)];
    const right = CS_VEC.norm(CS_VEC.cross(f, [0, 1, 0]));
    const up = CS_VEC.cross(right, f);
    return { eye: [p.x, p.y + (p.eyeH || CS_EYE), p.z], f, right, up };
  };
  // One card along `dir` (from the right hand, or the left on the SMG's turn): what it hits, and
  // the card you see fly there.
  const cast = (k, dir, left, { eye, f, right, up }) => {
    const hit = csRay(eye, dir, solids, throwTargets());
    const at = CS_VEC.add(eye, dir, hit.t);
    underFire(eye, dir, 'player', hit.t);
    const foe = typeof hit.what === 'number' ? foes[hit.what] : null;
    gShot(eye, dir, foe); // (Genius: notes what it was doing when you threw at it)
    if (hit.what === 'dummy' || foe) {
      const headshot = isHead(foe, eye, dir);
      const dmg = headshot ? k.head : k.damage;
      myHit(foe, csHas(d, 'sharp') ? csSharp(dmg, headshot) : dmg, dir, at, headshot); // (Sharp Eye: 20% more, headshots 30%)
    }
    // The card you see starts at the hand (or the middle when zoomed) and flies to where the hit landed.
    const ads = !k.scope && zoom > 0.5; // (aiming down sights: the hands are in nearer the middle)
    const from = k.scope && zoom > 0.5 ? CS_VEC.add(CS_VEC.add(eye, up, -0.15), f, 0.4)
      : CS_VEC.add(CS_VEC.add(CS_VEC.add(eye, right, (left ? -1 : 1) * (ads ? 0.1 : 0.28)), up, ads ? -0.2 : -0.26), f, 0.45);
    addCard(from, at, dir, foe ? 'enemy' : hit.what, CS_CARD_SPEED * (k.scope ? 2 : 1), d.yaw + (k.pellets ? (Math.random() - 0.5) * 0.6 : 0), null, k.look);
  };
  // The way a card goes: somewhere inside the spread cone around the crosshair (dead on for the
  // first card after a pause: see steady()).
  const aimDir = (k, v) => {
    const spread = steady() ? 0 : spreadNow(), a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
    return CS_VEC.norm(CS_VEC.add(CS_VEC.add(v.f, v.right, Math.tan(r * Math.cos(a))), v.up, Math.tan(r * Math.sin(a))));
  };
  // How loud and heavy a throw sounds: the sniper's loudest and heaviest, with a long fade; the
  // shotgun's a big, heavy blast; the semi-auto's next, then the rifle's, each with some of the
  // sniper's weight; a burst rifle's cards crisp; the SMG's light.
  const throwSound = (k, left) => {
    const [loud, heavy] = k.look === 'brick' ? [1.35, 2.2] : k.pellets ? [1.3, 1.85] : k.id === 'counter' ? [1.25, 1.95] : k.id === 'deliberate' ? [1.15, 1.75] : k.burst ? [1.05, 1.15] : k.look === 'double' ? [1, 1.2] : [1, 0.8];
    CS_SFX.throw(loud, left ? -0.25 : 0.25, heavy);
  };
  const burstShot = () => {
    const k = klass();
    ammo--; burstLeft--; burstT = k.gap * fireK();
    const v = view();
    cast(k, aimDir(k, v), false, v);
    lastThrowAt = now;
    bloom = Math.min(k.maxSpread - k.spread, bloom + k.bloom);
    noise(p, 24, 4); gThrown(24);
    hand.throwOne();
    throwSound(k, false);
    if (burstLeft <= 0) { burstLeft = 0; flick(false, true); if (ammo === 0) setTimeout(startReload, 250); }
    else showHands();
  };
  const throwCard = () => {
    const k = klass();
    if (reloadT > 0 || burstLeft > 0) return;
    if (ammo <= 0) { startReload(); return; }
    if (k.burst) { // a burst: its cards one after another (see burstShot), then the wait
      burstLeft = Math.min(k.burst, ammo);
      cooldown = Math.max(0, (k.interval + k.gap * (burstLeft - 1)) * fireK() - spare);
      burstShot();
      return;
    }
    cooldown = Math.max(0, k.interval * fireK() - spare); spare = 0;
    ammo--;
    const left = k.look === 'twin' && leftNext; // (the SMG takes turns between its hands)
    leftNext = k.look === 'twin' && !leftNext;
    const v = view(), dir = aimDir(k, v);
    lastThrowAt = now;
    if (k.pellets) { // the shotgun: its cards all at once, one down the middle and the rest fanned round it in the cone
      const right = CS_VEC.norm(CS_VEC.cross(dir, [0, 1, 0])), up = CS_VEC.cross(right, dir);
      for (let i = 0; i < k.pellets; i++) {
        const a = i / (k.pellets - 1) * Math.PI * 2 + Math.random() * 0.5, r = (i ? k.cone * (0.4 + 0.6 * Math.random()) : Math.random() * k.cone * 0.15) * CS_SPREAD_K;
        cast(k, CS_VEC.norm(CS_VEC.add(CS_VEC.add(dir, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a)))), false, v);
      }
    } else cast(k, dir, left, v);
    bloom = Math.min(k.maxSpread - k.spread, bloom + k.bloom);
    noise(p, k.scope ? 32 : k.pellets ? 28 : 24, 4); gThrown(k.scope ? 32 : k.pellets ? 28 : 24); // enemies nearby hear the throw (Genius: counting your cards)
    flick(left, true);
    throwSound(k, left);
    if (ammo === 0) setTimeout(startReload, Math.min(250, k.interval * 1000)); // out: reload on its own
  };
  // Does a card along `dir` from `eye` go through the head of `foe` (null: the dummy)?
  const isHead = (foe, eye, dir) => {
    const head = foe ? csFoeHead(foe) : csPlace([CS_DUMMY_HEAD], CS_DUMMY_AT.x, 0, CS_DUMMY_AT.z)[0];
    return csRayBox(eye, dir, head) < Infinity;
  };
  // Something of yours (a card, a boost) hits `foe` (null: the dummy) for `dmg` at `at`: the
  // damage number and hit marker, Card Shark's healing, a kill. Returns the damage dealt.
  const myHit = (foe, dmg, dir, at, headshot = false) => {
    if (foe && guarded(foe, 'me')) return 0; // (it was just hit by someone else)
    if (foe) gHit(foe, Math.min(dmg, foe.hp), true);
    if (foe) {
      if (foe.dodgeIn > 0.4 && Math.random() < 0.35) foe.dodgeIn = 0.15 + Math.random() * 0.25; // flinch into a dodge
      foe.alert = 4; foe.lastX = p.x; foe.lastY = p.y; foe.lastZ = p.z; foe.lastSeen = foe.clock; // now it's after you
      foe.flinch = true; // (a dash or magic jump away, if it has one ready)
      foe.gEng = now; // (Genius: in a fight now: no sneaking up)
    }
    const dealt = foe ? csHitFoe(foe, dmg, dir) : csHitDummy(d.dummy, dmg, dir);
    if (dealt && foe) { foe.lastBy = 'me'; foe.lastByAt = now; }
    if (dealt) { damageNumber(dealt, at, dmg >= 100, headshot); showHit(headshot); markHit(at, headshot); CS_SFX.hit(headshot); }
    if (dealt && foe && csHas(d, 'shark') && (fight || castle || orb) && !(d.downT > 0)) d.myHp = Math.min(maxHp(), d.myHp + Math.max(1, Math.round(dealt * 0.15))); // (Card Shark: lifesteal)
    const target = foe || d.dummy;
    if (dealt && target.hp === 0) { killFx(foe ? [foe.x, foe.y, foe.z] : [CS_DUMMY_AT.x, 0, CS_DUMMY_AT.z], dir); if (foe) { foe.outs = (foe.outs || 0) + 1; d.kills = (d.kills || 0) + 1; d.streak = (d.streak || 0) + 1; CS_SFX.kill((d.streak - 1) % 5 + 1); streakPop(); } } // (the streak's sound builds to the fifth, then starts over)
    return dealt;
  };
  // A card you can see, flying from `from` to `at` (where the ray along `dir` hit `what`).
  // It sticks in walls, crates and the floor for a while; one that hit someone disappears.
  const addCard = (from, at, dir, what, speed, yaw, color, look = 'single') => {
    const dist = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    const to = what ? CS_VEC.add(at, dir, what === 'floor' ? 0 : -0.04) : at; // poke out of a surface
    if (what === 'floor') to[1] = 0.004;
    cards.push({ from, to, t: 0, dur: Math.max(0.02, dist / speed), spin: 0, yaw, color, stuck: false, sticks: what === 'solid' || what === 'floor',
      look, pitch: Math.asin(Math.max(-1, Math.min(1, dir[1]))) });
    if (cards.length > 240) { // too many: the oldest stuck one goes (else the oldest)
      const i = cards.findIndex(c => c.stuck);
      cards.splice(i >= 0 ? i : 0, 1);
    }
  };
  // An enemy throws. A hit costs you health and flashes the view red (an open flash card stays).
  // An enemy throws: its card flies (at shot.speed) toward where it aimed, and hurts you only if
  // it reaches you on the way (see the cards loop), so you can dodge it. It sticks where it lands.
  // Shots flying past (or into) the other side's bots put them under fire: most go for cover
  // (see csFindCover in csStepEnemy). `team` is the shooter's side; `len` how far the card goes.
  const underFire = (eye, dir, team, len) => {
    for (const b of allies.concat(foes)) {
      if (!b || b.state !== 'up' || b.team === team) continue;
      const v = [b.x - eye[0], b.y + 1.2 - eye[1], b.z - eye[2]], t = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2];
      if (t < 0 || t > len + 2.5 || t > 45) continue;
      const off = Math.hypot(v[0] - dir[0] * t, v[1] - dir[1] * t, v[2] - dir[2] * t);
      if (off > 2.5) continue;
      b.shotFrom = eye.slice(); b.shotT = 0.5; // (for a genius's Card Wall: shots coming its way)
      if (!(b.underFire > 0) && Math.random() > CS_COVER.chance) { b.underFire = -0.6; continue; } // (this one stands and fights, for a moment)
      if (b.underFire < 0) continue;
      b.underFire = CS_COVER.fire; b.fireFrom = eye.slice();
    }
  };
  const enemyThrow = (shot, e) => {
    gShotNear(e, shot); e.gEng = now; // (Genius: do you jump when shot at? And it's in a fight now)
    if (now - (e.sfxAt || -1) > 0.03) { // (heard: quieter with distance, from its side; nothing past 50 m; a spread of cards once)
      e.sfxAt = now;
      const dx = e.x - p.x, dz = e.z - p.z, far = Math.hypot(dx, dz, e.y - p.y);
      const level = Math.pow(Math.max(0, 1 - far / 50), 2) * 0.75;
      if (level > 0.02) CS_SFX.throw(level * (shot.look === 'brick' ? 1.3 : 1), (dx * Math.cos(d.yaw) + dz * Math.sin(d.yaw)) / (Math.hypot(dx, dz) || 1), shot.look === 'brick' ? 2.2 : 1);
    }
    const hit = csRay(shot.eye, shot.dir, solids);
    const at = CS_VEC.add(shot.eye, shot.dir, hit.t);
    const mine = e.team === 'player'; // (a teammate's card, Team Deathmatch)
    if (tdm || fight) underFire(shot.eye, shot.dir, e.team, hit.t);
    addCard(shot.from, at, shot.dir, hit.what, shot.speed || 40, Math.atan2(shot.dir[0], -shot.dir[2]), orb ? CS_ORB.colors[e.side] : mine ? accent : enemyColor, shot.look);
    cards[cards.length - 1].foe = { eye: shot.eye, dir: shot.dir, end: hit.t, s: 0, damage: shot.damage, sharp: shot.sharp, team: e.team, by: e };
  };
  // The hurt window (CS_HURT_GUARD): true when a hit on `who` from `by` is to be ignored.
  const lastHurt = new Map(); // who -> { at, by } of the last hit that counted
  const guarded = (who, by) => {
    const g = lastHurt.get(who);
    if (g && now - g.at < CS_HURT_GUARD && g.by !== by) return true;
    lastHurt.set(who, { at: now, by });
    return false;
  };
  // The player list's counts: bot `who` knocked out by `by` (a bot; your own are counted in myHit).
  const knockedBy = (who, by) => {
    who.outs = (who.outs || 0) + 1;
    if (by && typeof by === 'object') by.kills = (by.kills || 0) + 1;
  };
  let lastHitBy = null; // the last bot to hurt you (gets the knockout when you go down)
  const myKnockout = () => { if (lastHitBy) lastHitBy.kills = (lastHitBy.kills || 0) + 1; lastHitBy = null; };
  const hurtMe = (damage, by = null) => {
    if (guarded('me', by)) return false;
    if (by && typeof by === 'object') lastHitBy = by;
    if (by && typeof by === 'object') gHit(by, Math.min(damage, d.myHp), false);
    d.myHp = Math.max(0, d.myHp - damage);
    CS_SFX.hurt();
    hurt.classList.remove('on');
    void hurt.offsetWidth; // restart the flash
    hurt.classList.add('on');
    return true;
  };
  // A press throws right away (so a quick tap counts); automatic classes keep throwing while held.
  const startFiring = () => {
    if (d.over || retired || d.downT > 0) return;
    firing = true;
    if (ammo <= 0) startReload();
    else if (cooldown === 0) throwCard();
  };

  // ---- movement abilities ----
  // What a card can hit besides the world: the dummy, or the enemies that are up.
  const throwTargets = () => {
    const targets = [];
    if (!foes.length && !orb && d.dummy.state === 'up') targets.push({ id: 'dummy', boxes: csPlace(CS_DUMMY_HITBOXES, CS_DUMMY_AT.x, 0, CS_DUMMY_AT.z) });
    foes.forEach((e, i) => { if (e.state === 'up') targets.push({ id: i, boxes: csFoeHitboxes(e) }); });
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
  // The look of a burst: a flash and gold card shards flying out.
  // (look: a class for the flash, as for a combat boost's: 'glare' or 'dust'; reach: how far the shards fly)
  const burstFx = (at, color = [1, 0.78, 0.25], look = '', reach = 1.4) => {
    const el = h('div', { className: 'cs-boom' + (look ? ` ${look}` : '') });
    wrap.append(el);
    booms.push({ el, at, born: now });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      addCard(at, CS_VEC.add(at, [Math.cos(a) * reach, 0.6 + (i % 3) * 0.3, Math.sin(a) * reach]), [0, 1, 0], null, 9, a, color);
    }
  };
  const burst = at => {
    burstFx(at);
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

  // ---- combat boosts ----
  // Anyone's: you (by 'me'), your teammates and the enemies (by: the one that used it). Each side
  // ('player': you and your teammates; 'enemy') hurts only the other.
  const thrown = [];      // boosts in the air (or stuck, waiting to go off): { id, pos, vel, grav, team, by, color, age, life, ... }
  const clouds = solids.clouds = []; // Smoke Shuffle: { x, y, z, r, left, bits } (csStepEnemy can't see through them)
  const storms = solids.storms = []; // Card Hurricanes (and Healing Whirls): { x, y, z, left, tick, spin, team, by, color, heal } (csStepEnemy looks for Healing Whirls)
  const walls = [];       // Card Walls: boxes in `solids` while they stand ({ left, ... })
  const colorOf = by => by === 'me' || (by && by.team === 'player') ? accent : enemyColor;
  // Who a side's boosts can hurt: { ref, kind ('me', 'foe' or 'dummy'), center, boxes }.
  // (Each side is a team name: 'player' for you and your teammates, 'enemy' for the enemies, and
  // in Orbwars 'o1', 'o2'... for each other team. targetsOf(team): everyone not on it.)
  const allBodies = () => {
    const out = [];
    const body = (e, kind) => ({ ref: e, kind, team: e.team, center: [e.x, e.y + 1, e.z], boxes: csFoeHitboxes(e) });
    if (!(d.downT > 0)) out.push({ ref: p, kind: 'me', team: 'player', center: [p.x, p.y + 1, p.z], boxes: csPlayerBox(p, p.crouch || !!p.slide) });
    for (const e of allies.concat(foes)) if (e.state === 'up') out.push(body(e, 'foe'));
    return out;
  };
  const targetsOf = team => {
    const out = allBodies().filter(t => t.team !== team);
    if (team === 'player' && !foes.length && !orb && d.dummy.state === 'up') out.push({ ref: d.dummy, kind: 'dummy', center: [CS_DUMMY_AT.x, 1, CS_DUMMY_AT.z], boxes: csPlace(CS_DUMMY_HITBOXES, CS_DUMMY_AT.x, 0, CS_DUMMY_AT.z) });
    return out;
  };
  const sideOf = team => allBodies().filter(t => t.team === team); // (everyone on it)
  // A boost of `by`'s hits target t (from targetsOf) for dmg, pushed along dir.
  const hitBody = (t, dmg, dir, by, at = t.center) => {
    if (by === 'me' ? csHas(d, 'sharp') : csHas(by, 'sharp')) dmg = csSharp(dmg, false); // (Sharp Eye: boosts too)
    if (t.kind === 'me') {
      if (hurtMe(dmg, by) && by && csHas(by, 'shark') && by.state === 'up') by.hp = Math.min(by.max, by.hp + Math.max(1, Math.round(dmg * 0.15)));
      return;
    }
    if (by === 'me') { myHit(t.kind === 'dummy' ? null : t.ref, dmg, dir, at); return; }
    if (guarded(t.ref, by)) return;
    const dealt = csHitFoe(t.ref, dmg, dir); // (a teammate's or an enemy's)
    if (dealt) { t.ref.lastBy = by; t.ref.lastByAt = now; } // (Orbwars: whose knockout it is if it falls off)
    if (dealt && t.ref.hp === 0) knockedBy(t.ref, by);
    if (dealt && csHas(by, 'shark') && by.state === 'up') by.hp = Math.min(by.max, by.hp + Math.max(1, Math.round(dealt * 0.15)));
    Object.assign(t.ref, { alert: 4, lastX: by.x, lastY: by.y, lastZ: by.z, lastSeen: t.ref.clock, flinch: true });
  };
  // Nothing solid between a and b (a body's middle): up to its edge, as the dummy stands in a solid post.
  const clearTo = (a, b) => csRay(a, CS_VEC.norm(CS_VEC.add(b, a, -1)), solids).t >= Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) - 0.7;
  const groundBelow = at => at[1] + 0.1 - csRay([at[0], at[1] + 0.1, at[2]], [0, -1, 0], solids).t;
  // Card Burst: damage falling off from the middle (walls shelter), and a shove away from it.
  const blast = (at, team, by) => {
    const B = CS_CB.burst;
    for (const t of targetsOf(team)) {
      const off = CS_VEC.add(t.center, at, -1), dist = Math.hypot(...off);
      if (dist > B.radius || !clearTo(at, t.center)) continue;
      const away = CS_VEC.norm([off[0], 0, off[2]]), push = B.push * (1 - 0.5 * dist / B.radius);
      hitBody(t, Math.round(B.max - (B.max - B.min) * dist / B.radius), away, by);
      if (t.kind === 'me') { p.boost = { vx: away[0] * push, vz: away[2] * push, t: 0, dur: 0.35 }; p.vy = Math.max(p.vy, 4); p.ground = false; p.slide = null; }
      else if (t.kind === 'foe' && t.ref.state === 'up') t.ref.boost = { vx: away[0] * push, vz: away[2] * push, t: 0, dur: 0.35, shove: true };
    }
    burstFx(at, colorOf(by), '', 2.4 * B.radius / 4.5); // (as big as its reach)
    noise({ x: at[0], y: at[1], z: at[2] }, 30, 4);
  };
  // Glare: everyone on the other side who can see the flash is blinded for a moment (you: a
  // white flash, brightest when you're looking at it). The thrower's own side is too, but only
  // those looking its way: your own Glare blinds you if you look at it (the bot that threw one
  // knows to look away).
  const glareAt = (at, team, by) => {
    const G = CS_CB.glare;
    const blind = (t, ours) => {
      const eyeAt = t.kind === 'me' ? [p.x, p.y + (p.eyeH || CS_EYE), p.z] : [t.ref.x, t.ref.y + csEyeY(t.ref), t.ref.z];
      if (t.kind === 'dummy' || Math.hypot(...CS_VEC.add(eyeAt, at, -1)) > G.radius || !clearTo(eyeAt, at) || csSmokeBlocks(eyeAt, at, clouds)) return;
      const to = CS_VEC.norm(CS_VEC.add(at, eyeAt, -1));
      if (t.kind === 'foe') {
        if (ours && (t.ref === by || Math.sin(t.ref.yaw) * to[0] - Math.cos(t.ref.yaw) * to[2] < 0.5)) return; // (its own side: only facing it)
        t.ref.dazzle = G.time; if (!ours) t.ref.alert = 0;
        return;
      }
      const { f } = view();
      const looking = f[0] * to[0] + f[1] * to[1] + f[2] * to[2];
      if (ours && looking < 0.3) return; // (yours, or a teammate's: only if you look at it)
      glareEl.style.setProperty('--glare', looking > 0.3 ? 0.95 : 0.5);
      glareEl.classList.remove('on'); void glareEl.offsetWidth; glareEl.classList.add('on');
    };
    for (const t of targetsOf(team)) blind(t, false);
    for (const t of sideOf(team)) blind(t, true);
    burstFx(at, [1, 1, 0.92], 'glare', 1.2);
  };
  // Card Wall: a giant card standing on the ground where it landed, square to the way it was
  // thrown (moved back toward the thrower if it would stand in someone).
  const raiseWall = (at, face, team, by) => {
    const W = CS_CB.wall, g = groundBelow(at);
    const across = Math.abs(face[2]) >= Math.abs(face[0]); // (thrown along z: it runs along x)
    const hw = W.width / 2, ht = W.thick / 2;
    const bodies = allBodies().map(t => t.boxes[0]);
    const boxAt = c => ({ x0: c[0] - (across ? hw : ht), x1: c[0] + (across ? hw : ht), z0: c[2] - (across ? ht : hw), z1: c[2] + (across ? ht : hw), y0: g, y1: g + W.height });
    const fl = CS_VEC.norm([face[0], 0, face[2]]);
    let c = CS_VEC.add(at, fl, -0.3), box = boxAt(c);
    for (let k = 0; k < 4 && bodies.some(b => b.x0 < box.x1 && b.x1 > box.x0 && b.z0 < box.z1 && b.z1 > box.z0 && b.y0 < box.y1 && b.y1 > box.y0); k++) {
      c = CS_VEC.add(c, fl, -1); box = boxAt(c);
    }
    Object.assign(box, { color: [1, 1, 1], kind: 4, cardWall: true, left: by === 'me' ? Infinity : W.time, born: now, by, cardColor: colorOf(by), team });
    solids.push(box); walls.push(box);
    burstFx([c[0], g + 1, c[2]], colorOf(by), '', 1.2);
  };
  // A thrown boost goes off: where it landed (or stuck), or where it got to.
  const goOff = o => {
    const at = o.pos;
    if (o.id === 'burst') blast(at, o.team, o.by);
    else if (o.id === 'glare') glareAt(at, o.team, o.by);
    else if (o.id === 'wall') raiseWall(at, o.face, o.team, o.by);
    else if (o.id === 'smoke' || o.id === 'hurricane' || o.id === 'heal') {
      const g = groundBelow(at), spot = { x: at[0], y: g, z: at[2] };
      if (o.id === 'smoke') clouds.push({ ...spot, r: CS_CB.smoke.radius, left: CS_CB.smoke.time, bits: [0, 1, 2, 3, 4].map(i => ({ a: i * 1.26 + Math.random(), d: i ? 0.35 + Math.random() * 0.35 : 0, s: 0.75 + Math.random() * 0.3 })) });
      else storms.push({ ...spot, left: CS_CB[o.id].time, tick: 0, spin: 0, team: o.team, by: o.by, color: o.id === 'heal' ? CS_HEAL_GREEN : colorOf(o.by), heal: o.id === 'heal' });
      burstFx([at[0], g + 0.5, at[2]], o.id === 'smoke' ? [0.85, 0.83, 0.84] : o.id === 'heal' ? CS_HEAL_GREEN : colorOf(o.by), 'dust', 1.6);
    } else if (o.id === 'sticky') {
      const S = CS_CB.sticky;
      for (const t of targetsOf(o.team)) { // (on someone: all of it; else less the further off, 50 to 20)
        if (o.on && t.ref === o.on) { hitBody(t, S.damage, o.dir, o.by, at); continue; }
        const dist = Math.hypot(...CS_VEC.add(t.center, at, -1));
        if (dist <= S.radius && clearTo(at, t.center)) hitBody(t, Math.round(S.damage - (S.damage - S.splash) * Math.max(0, Math.min(1, (dist - 1) / (S.radius - 1)))), CS_VEC.norm(CS_VEC.add(t.center, at, -1)), o.by);
      }
      burstFx(at, [0.9, 0.2, 0.2], '', 1);
      noise({ x: at[0], y: at[1], z: at[2] }, 24, 4);
    }
  };
  // Throw a boost: lobbed (from, with vel) or straight. face: the way it was thrown, flat.
  // Take down `by`'s Card Wall (and any it has on the way): one each.
  const dropWalls = by => {
    let any = false;
    for (const o of thrown) if (o.id === 'wall' && o.by === by && !o.done) { o.done = true; any = true; }
    for (let i = walls.length - 1; i >= 0; i--) {
      const w = walls[i];
      if (w.by !== by) continue;
      walls.splice(i, 1);
      const at = solids.indexOf(w);
      if (at >= 0) solids.splice(at, 1);
      burstFx([(w.x0 + w.x1) / 2, w.y0 + 1, (w.z0 + w.z1) / 2], w.cardColor, '', 1.4);
      any = true;
    }
    return any;
  };
  const launch = (id, team, by, from, vel, life) => {
    if (id === 'wall') dropWalls(by); // (one wall each: the old one goes)
    if (id === 'sticky') for (const o of thrown) if (o.id === 'sticky' && o.by === by && o.stuck && !o.tripped) { o.done = true; burstFx(o.pos, o.color, '', 0.5); } // (one mine each: the old one goes)
    thrown.push({ id, team, by, pos: from, vel, grav: CS_CB_LOBBED.has(id), age: 0, life, spin: 0, color: id === 'glare' ? [1, 1, 0.9] : id === 'sticky' ? [0.85, 0.15, 0.15] : colorOf(by), face: CS_VEC.norm([vel[0], 0, vel[2]]), dir: CS_VEC.norm(vel) });
  };
  // A lob from `from` that comes down on `to` (for the enemies, who aim theirs).
  const lobTo = (from, to) => {
    const T = Math.max(0.45, Math.min(1.5, Math.hypot(to[0] - from[0], to[2] - from[2]) / 15));
    return [(to[0] - from[0]) / T, (to[1] - from[1]) / T + 0.5 * CS_CB.gravity * T, (to[2] - from[2]) / T];
  };
  // One step of a thrown boost: it flies (lobbed ones fall), and lands on what it reaches: the
  // ground, a wall, or someone on the other side (Sticky Ace sticks there, following them).
  const stepThrown = (o, dt) => {
    o.age += dt; if (!o.stuck) o.spin += dt * 22;
    if (o.stuck) {
      if (o.on && o.off) { // (on someone: it goes where they go; the dummy stays put)
        if (o.on.state === 'down' || (o.on === p && d.downT > 0)) o.on = null;
        else o.pos = CS_VEC.add([o.on.x, o.on.y, o.on.z], o.off, 1);
      }
      if (o.id === 'sticky' && !o.tripped) {
        // Sticky Ace: on someone it trips at once; on a wall or the floor it's a mine, armed
        // after a moment, tripped by anyone of the other side who comes near (in the open).
        const S = CS_CB.sticky;
        o.armT = (o.armT || 0) + dt;
        const near = o.armT >= S.arm && targetsOf(o.team).some(t => Math.hypot(...CS_VEC.add(t.center, o.pos, -1)) <= S.trigger && clearTo(o.pos, t.center));
        if (o.on || near) { o.tripped = true; o.wait = S.fuse; noise({ x: o.pos[0], y: o.pos[1], z: o.pos[2] }, 8, 1); }
        else if (o.armT >= S.life) { o.done = true; burstFx(o.pos, o.color, '', 0.5); } // (no one came: it crumbles)
        return;
      }
      if ((o.wait -= dt) <= 0) { o.done = true; goOff(o); }
      return;
    }
    if (o.grav) o.vel[1] -= CS_CB.gravity * dt;
    const speed = Math.hypot(...o.vel), dir = o.vel.map(v => v / (speed || 1)), len = speed * dt;
    const hit = csRay(o.pos, dir, solids, targetsOf(o.team).map(t => ({ id: t.ref, boxes: t.boxes })));
    if (hit.what !== null && hit.t <= len) {
      o.pos = CS_VEC.add(o.pos, dir, Math.max(0, hit.t - 0.05)); o.dir = dir;
      if (o.id === 'wall' && typeof hit.what !== 'string') o.pos = CS_VEC.add(o.pos, dir, -0.6); // (not on top of them)
      o.on = typeof hit.what === 'object' ? hit.what : null;
      if (o.on && o.on.x !== undefined) o.off = CS_VEC.add(o.pos, [o.on.x, o.on.y, o.on.z], -1);
      o.stuck = true;
      if (o.id === 'sticky') return; // (it waits: see above)
      o.wait = (CS_CB[o.id] && CS_CB[o.id].fuse) || 0;
      if (o.wait <= 0) { o.done = true; goOff(o); }
      return;
    }
    o.pos = CS_VEC.add(o.pos, dir, len);
    if (o.age >= o.life) { o.done = true; goOff(o); }
  };
  // Spread Hand (yours): 7 cards at once in a wide cone, none of your deck.
  const spreadMine = () => {
    const S = CS_CB.spread, { eye, f, right, up } = view(), targets = throwTargets();
    for (let i = 0; i < S.cards; i++) {
      const a = i / S.cards * Math.PI * 2 + Math.random() * 0.6, r = i ? S.cone * (0.45 + 0.55 * Math.random()) : Math.random() * 0.02;
      const dir = CS_VEC.norm(CS_VEC.add(CS_VEC.add(f, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a))));
      const hit = csRay(eye, dir, solids, targets), at = CS_VEC.add(eye, dir, hit.t);
      underFire(eye, dir, 'player', hit.t);
      const foe = typeof hit.what === 'number' ? foes[hit.what] : null;
      if (hit.what === 'dummy' || foe) { const head = isHead(foe, eye, dir); myHit(foe, csHas(d, 'sharp') ? csSharp(head ? S.head : S.damage, head) : head ? S.head : S.damage, dir, at, head); }
      addCard(CS_VEC.add(CS_VEC.add(CS_VEC.add(eye, right, 0.28), up, -0.26), f, 0.45), at, dir, foe ? 'enemy' : hit.what, CS_CARD_SPEED, d.yaw + (Math.random() - 0.5) * 0.6, null, 'single');
    }
    noise(p, 24, 4);
    flick();
  };
  // You use your combat boost.
  // Card Radar: a pulse from `who` (you, or a bot) on side `team`. Yours or a teammate's: every
  // enemy within range has its health bar shown through walls (outlined in red) for
  // CS_CB.radar.time s. An enemy's: its whole side learns where you and your teammates in range
  // are (and goes after you), and you're told you've been spotted.
  const revealed = new Map(); // enemy -> until when your side's Card Radar shows it
  const isRevealed = e => (revealed.get(e) ?? -1) > now;
  const radarPulse = (who, team) => {
    const R = CS_CB.radar, near = t => Math.hypot(t.x - who.x, t.z - who.z) <= R.range;
    burstFx([who.x, who.y + 1.2, who.z], team === 'player' ? accent : enemyColor, 'glare', 1.4);
    if (team === 'player') {
      let n = 0;
      for (const e of foes) if (e.state === 'up' && near(e)) { revealed.set(e, now + R.time); n++; }
      if (who === p) news(n ? `Card Radar: ${n} ${n === 1 ? 'enemy' : 'enemies'} found` : 'Card Radar: no enemies near', n ? 'good' : '');
      return;
    }
    const found = (d.downT > 0 ? [] : [p]).concat(allies.filter(a => a.state === 'up')).filter(near);
    if (!found.length) return;
    for (const m of foes) {
      if (m.state !== 'up') continue;
      const t = found.reduce((b, x) => !b || Math.hypot(x.x - m.x, x.z - m.z) < Math.hypot(b.x - m.x, b.z - m.z) ? x : b, null);
      Object.assign(m, { alert: 4, lastX: t.x, lastY: t.y, lastZ: t.z, lastSeen: m.clock, lastVX: t.vx || t.mvx || 0, lastVZ: t.vz || t.mvz || 0 });
    }
    if (found.includes(p)) news('Spotted by an enemy Card Radar!', 'bad');
  };
  const useMine = id => {
    if (id === 'radar') { radarPulse(p, 'player'); return; }
    if (id === 'spread') { spreadMine(); return; }
    const { eye, f, right, up } = view();
    if (id === 'wall') { // Card Wall: up at once where you look (or a little ahead, looking too far off)
      const W = CS_CB.wall, hit = csRay(eye, f, solids, throwTargets());
      const flat = CS_VEC.norm([f[0], 0, f[2]]);
      let at = hit.t <= W.reach ? CS_VEC.add(eye, f, Math.max(0, hit.t - 0.4)) : [p.x + flat[0] * W.fallback, p.y + 0.5, p.z + flat[2] * W.fallback];
      if (Math.hypot(at[0] - p.x, at[2] - p.z) < W.near) at = [p.x + flat[0] * W.near, Math.max(at[1], p.y + 0.5), p.z + flat[2] * W.near]; // (not on top of you)
      dropWalls('me');
      raiseWall(CS_VEC.add(at, flat, 0.3), flat, 'player', 'me'); // (raiseWall steps it back 0.3 m)
      flick();
      return;
    }
    const from = CS_VEC.add(CS_VEC.add(CS_VEC.add(eye, right, 0.28), up, -0.26), f, 0.45);
    if (CS_CB_LOBBED.has(id)) launch(id, 'player', 'me', from, CS_VEC.add(CS_VEC.scale(f, id === 'burst' ? CS_CB.burst.lob : CS_CB.lob), [0, CS_CB.lobUp, 0]), 3);
    else { // straight at what the crosshair is on
      const hit = csRay(eye, f, solids, throwTargets());
      const to = CS_VEC.add(eye, f, Math.min(hit.t, 60));
      const G = CS_CB.glare, speed = id === 'glare' ? G.speed : CS_CB.fly; // (Glare: slower, so you see it go, and time to look away)
      launch(id, 'player', 'me', from, CS_VEC.scale(CS_VEC.norm(CS_VEC.add(to, from, -1)), speed), id === 'wall' ? CS_CB.wall.range / CS_CB.fly : id === 'glare' ? G.fuse : 1.2);
    }
    flick();
  };
  // An enemy or a teammate uses its combat boost (as csStepEnemy picked: e.cbUse).
  const useBy = e => {
    const u = e.cbUse, K = CS_ENEMY_CLASSES[e.klass] || CS_ENEMY;
    e.cbUse = null;
    if (!u || e.state !== 'up') return;
    const team = e.team === 'player' ? 'player' : 'enemy';
    if (u.id === 'radar') { radarPulse(e, team); return; }
    if (u.id === 'wall' && u.block) { // (genius: up at once, between it and the shots)
      const [ax, ay, az] = u.at || [e.x, e.y, e.z]; // (in front of itself, or of a teammate)
      const toShots = CS_VEC.norm([u.block[0] - ax, 0, u.block[2] - az]);
      dropWalls(e);
      raiseWall([ax + toShots[0] * CS_GENIUS_WALL.ahead, ay + 0.2, az + toShots[2] * CS_GENIUS_WALL.ahead], toShots, team, e);
      noise(e, 24, 4, team === 'player' ? foes : allies);
      return;
    }
    const aim = CS_VEC.add(u.chest, u.vel, Math.hypot(...CS_VEC.add(u.chest, u.eye, -1)) / CS_CB.fly * 0.5);
    const f = CS_VEC.norm(CS_VEC.add(aim, u.eye, -1));
    if (u.id === 'spread') {
      const right = CS_VEC.norm(CS_VEC.cross(f, [0, 1, 0])), up = CS_VEC.cross(right, f);
      const n = CS_CB.spread.cards;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + Math.random() * 0.6, r = i ? CS_CB.spread.cone * (0.45 + 0.55 * Math.random()) : 0.004;
        const dir = CS_VEC.norm(CS_VEC.add(CS_VEC.add(f, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a))));
        enemyThrow({ eye: u.eye, dir, damage: CS_CB.spread.damage, sharp: csHas(e, 'sharp'), look: 'single', speed: K.speed || 70, from: u.from }, e);
      }
    } else if (u.id === 'sticky') launch('sticky', team, e, u.from, CS_VEC.scale(CS_VEC.norm(CS_VEC.add(aim, u.from, -1)), CS_CB.fly), 1.2);
    else if (u.id === 'glare') { // shot out at you, going off as it gets to you
      const G = CS_CB.glare, dist = Math.hypot(...CS_VEC.add(u.chest, u.from, -1));
      launch('glare', team, e, u.from, CS_VEC.scale(CS_VEC.norm(CS_VEC.add(u.chest, u.from, -1)), G.speed), Math.max(0.25, Math.min(1.2, (dist - 1.5) / G.speed)));
    } else {
      const toYou = CS_VEC.norm([u.feet[0] - e.x, 0, u.feet[2] - e.z]), dist = Math.hypot(u.feet[0] - e.x, u.feet[2] - e.z);
      const to = u.id === 'heal' ? (u.onto ? [u.feet[0], u.feet[1] + 0.1, u.feet[2]] : [e.x + toYou[0] * 1.5, e.y + 0.1, e.z + toYou[2] * 1.5]) // (onto a teammate, or just in front of itself)
        : u.id === 'smoke' ? [e.x + toYou[0] * dist * 0.35, e.y, e.z + toYou[2] * dist * 0.35] // (between, nearer itself)
        : u.id === 'wall' ? [e.x + toYou[0] * 3.5, e.y + 0.2, e.z + toYou[2] * 3.5] // (cover in front of it)
          : [u.feet[0], u.feet[1] + 0.1, u.feet[2]];
      launch(u.id, team, e, u.from, lobTo(u.from, to), 3);
      thrown[thrown.length - 1].grav = true;
      thrown[thrown.length - 1].face = toYou;
    }
    noise(e, 24, 4, team === 'player' ? foes : allies);
  };
  // Each step (not while a menu is up): thrown boosts fly, walls and clouds wear off, hurricanes spin.
  const stepBoosts = dt => {
    for (let i = thrown.length - 1; i >= 0; i--) { stepThrown(thrown[i], dt); if (thrown[i] && thrown[i].done) thrown.splice(i, 1); }
    for (let i = walls.length - 1; i >= 0; i--) {
      const w = walls[i];
      if ((w.left -= dt) > 0) continue;
      walls.splice(i, 1);
      const at = solids.indexOf(w);
      if (at >= 0) solids.splice(at, 1);
      burstFx([(w.x0 + w.x1) / 2, w.y0 + 1, (w.z0 + w.z1) / 2], w.cardColor, '', 1.4);
    }
    for (let i = clouds.length - 1; i >= 0; i--) if ((clouds[i].left -= dt) <= 0) clouds.splice(i, 1);
    for (let i = storms.length - 1; i >= 0; i--) {
      const st = storms[i], H = st.heal ? CS_CB.heal : CS_CB.hurricane;
      st.spin += dt * 5;
      if ((st.left -= dt) <= 0) { storms.splice(i, 1); continue; }
      if ((st.tick -= dt) > 0) continue;
      st.tick += H.every;
      if (st.heal) { // Healing Whirl: everyone inside heals, on either side
        for (const t of [...sideOf('player'), ...targetsOf('player')]) { // (everyone, and Test's dummy)
          if (Math.hypot(t.center[0] - st.x, t.center[2] - st.z) > H.radius || Math.abs(t.center[1] - 1 - st.y) >= 3) continue;
          if (t.kind === 'me') {
            if (d.downT > 0 || d.myHp >= maxHp()) continue;
            d.myHp = Math.min(maxHp(), d.myHp + H.amount);
            healFlash.classList.remove('on'); void healFlash.offsetWidth; healFlash.classList.add('on');
          } else t.ref.hp = Math.min(t.ref.max, t.ref.hp + H.amount);
        }
        continue;
      }
      for (const t of targetsOf(st.team)) {
        const off = [t.center[0] - st.x, 0, t.center[2] - st.z];
        if (Math.hypot(off[0], off[2]) <= H.radius && Math.abs(t.center[1] - 1 - st.y) < 3) hitBody(t, H.damage, CS_VEC.norm([-off[2], 0, off[0]]), st.by);
      }
    }
  };
  // What the boosts look like: thrown ones, walls, dust clouds, hurricanes.
  const drawBoosts = items => {
    for (const o of thrown) items.push([o.id === 'sticky' || o.id === 'glare' || o.id === 'wall' ? 'card' : 'card2', CS_MAT.chain(CS_MAT.translate(...o.pos), CS_MAT.rotate(0, 1, 0, o.spin), CS_MAT.rotate(1, 0, 0, 0.5)),
      o.tripped && Math.floor(now * 16) % 2 ? [1, 1, 1] : o.color]); // (a tripped Sticky Ace blinks)
    for (const w of walls) {
      const rise = Math.min(1, Math.max(0, now - w.born) / 0.15); // (springs up)
      items.push(['slab', CS_MAT.chain(CS_MAT.translate((w.x0 + w.x1) / 2, w.y0, (w.z0 + w.z1) / 2), CS_MAT.scale(w.x1 - w.x0, (w.y1 - w.y0) * rise, w.z1 - w.z0)), w.cardColor]);
    }
    for (const c of clouds) {
      const grow = Math.min(1, (CS_CB.smoke.time - c.left) / 0.4) * Math.min(1, c.left / 0.8); // (puffs up; thins out at the end)
      for (const b of c.bits) {
        const sz = c.r * 2 * b.s * grow;
        items.push(['puff', CS_MAT.chain(CS_MAT.translate(c.x + Math.cos(b.a) * b.d * c.r, c.y + c.r * 0.5 - sz / 2, c.z + Math.sin(b.a) * b.d * c.r), CS_MAT.rotate(0, 1, 0, b.a), CS_MAT.scale(sz, sz, sz)), [0.66, 0.63, 0.65]]);
      }
    }
    for (const st of storms) {
      const r = (st.heal ? CS_CB.heal : CS_CB.hurricane).radius;
      items.push(['disc', CS_MAT.chain(CS_MAT.translate(st.x, st.y + 0.02, st.z), CS_MAT.rotate(0, 1, 0, st.spin * 0.3), CS_MAT.scale(r * 2, 0.04, r * 2)), st.color]);
      for (let i = 0; i < 20; i++) {
        const a = st.spin * (1 + (i % 3) * 0.25) + i * 2.4, rr = r * (0.3 + 0.7 * ((i * 7) % 20) / 20), y = st.y + 0.2 + (i % 6) * 0.45 + Math.sin(st.spin + i) * 0.15;
        items.push(['card', CS_MAT.chain(CS_MAT.translate(st.x + Math.cos(a) * rr, y, st.z + Math.sin(a) * rr), CS_MAT.rotate(0, 1, 0, -a), CS_MAT.rotate(0, 0, 1, 0.5)), st.color]);
      }
    }
  };

  // ---- Card Stealer: stacks, flash cards, news ----
  const stackColor = st => st.owner === 'enemy' ? enemyColor : [0.72, 0.69, 0.71];
  // A stolen stack vanishes: it isn't drawn and its box leaves the world (nothing bumps into
  // it). One that enemies take back comes back.
  const stackBoxes = stealer ? solids.filter(b => b.stack !== undefined) : [];
  const syncStacks = () => d.stacks.forEach((st, i) => {
    const b = stackBoxes[i], at = solids.indexOf(b), want = st.owner !== 'player';
    if (want && at < 0) solids.push(b);
    else if (!want && at >= 0) solids.splice(at, 1);
  });
  if (stealer) syncStacks();
  // A puff of cards where a stack was (or comes back).
  const poof = (st, color) => {
    const at = [st.x, st.y + CS_STEALER.dais + (capture ? csFlagTop(st) : CS_STACK_H * 0.6), st.z];
    const el = h('div', { className: 'cs-boom' });
    wrap.append(el);
    booms.push({ el, at, born: now });
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2, r = 1.6 + (i % 3) * 0.6;
      addCard(CS_VEC.add(at, [Math.cos(a) * 0.6, (i % 4) * 0.25 - 0.4, Math.sin(a) * 0.6]),
        CS_VEC.add(at, [Math.cos(a) * r, 1.2 + (i % 4) * 0.5, Math.sin(a) * r]), [0, 1, 0], null, 6, a, color);
    }
  };
  const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const atStack = (body, st, reach = CS_STEALER.reach) => flatDist(body, st) < reach && Math.abs(body.y - st.y) < 2; // (on its level)
  // ---- Orbwars ----
  const orbName = side => (side === 0 ? 'Your' : `The ${CS_ORB.names[side]}`);
  const teamOf = side => (side === 0 ? allies : foes.filter(e => e.side === side)); // (its bots)
  const upOf = side => teamOf(side).filter(e => e.state === 'up').concat(side === 0 && !(d.downT > 0) ? [p] : []); // (everyone on it who's up; yours includes you)
  // Those on a team still due back: knocked out while their orb stood (they come back even if it's broken since).
  const dueBack = side => teamOf(side).filter(e => e.state !== 'up' && e.backOk).length + (side === 0 && d.downT > 0 && d.downT < 1e8 ? 1 : 0);
  const leftOf = side => upOf(side).length + dueBack(side); // (players it has left)
  const teamIn = side => (orb && d.orbs[side].alive) || leftOf(side) > 0; // (still in the game)
  // An orb broken (by 'me', or a bot): gone from the map, and no more coming back for its team.
  function breakOrb(o, by) {
    if (!o.alive) return;
    o.alive = false; o.hurt = 1;
    for (let i = solids.length - 1; i >= 0; i--) if (solids[i].orb === o.side) solids.splice(i, 1);
    poof({ x: o.x, y: o.y - CS_STEALER.dais - CS_STACK_H * 0.6, z: o.z }, CS_ORB.colors[o.side]);
    const byUs = by === 'me' || (by && by.side === 0);
    if (o.side === 0) news('Your orb was destroyed! Your next knockout is your last', 'bad');
    else news(by === 'me' ? `You broke the ${CS_ORB.names[o.side]} orb!` : byUs ? `Your team broke the ${CS_ORB.names[o.side]} orb!` : `The ${CS_ORB.names[o.side]} orb was destroyed`, byUs ? 'good' : '');
    // (Anyone waiting to come back still does: that was settled when they were knocked out.)
  }
  // A bot that fell off the islands: knocked out, by whoever last hit it (in the last 8 s).
  const fellOff = e => {
    e.hp = 0; e.state = 'down'; e.downFor = 0;
    const by = e.lastBy && now - (e.lastByAt || -99) < 8 ? e.lastBy : null;
    if (by === 'me') { e.outs = (e.outs || 0) + 1; d.kills = (d.kills || 0) + 1; d.streak = (d.streak || 0) + 1; CS_SFX.kill((d.streak - 1) % 5 + 1); streakPop(); }
    else knockedBy(e, by && by.state ? by : null);
  };
  // Magic rooms: standing on the glowing floor of any base's (yours or not) gathers magic.
  const magicRoom = b => !orb || !b || Math.abs(b.y - solids.layout.Y) >= 1.2 ? -1 : solids.layout.bases.findIndex(B => b.x > B.magic.x0 && b.x < B.magic.x1 && b.z > B.magic.z0 && b.z < B.magic.z1); // (whose, or -1)
  const onMagic = b => magicRoom(b) >= 0;
  // Orb shields: how much of a break each card (or second, for bots) does to orb o; whether bot e's team wants another.
  const orbK = o => 1 / (1 + CS_ORB.shield.more * (o.shield || 0));
  const wantShield = e => { const o = d.orbs[e.side]; return (d.teamStyle && d.teamStyle[e.side]) !== 'aggressive' && o.alive && (o.shield || 0) < CS_ORB.shield.max; };
  // The shop: a panel like a flash card's (the game goes on; leaving the room closes it).
  const onArcane = b => orb && !!b && Math.abs(b.y - solids.layout.Y) < 1.2 && b.x > solids.arcane.x0 && b.x < solids.arcane.x1 && b.z > solids.arcane.z0 && b.z < solids.arcane.z1;
  const SHOP = [['klass', 'Weapons', CS_CLASSES], ['ability', 'Movement', CS_ABILITIES], ['combat', 'Combat boosts', CS_COMBAT], ['power', 'Powers (arcane magic, for your whole team)', CS_POWERS], ['shield', 'Your orb', [{ id: 'orb', name: 'Orb shield', note: 'Each shield makes your orb take 50% more cards to break (up to 3). For your whole team.' }]]];
  const shopHas = (kind, id) => kind === 'power' ? (d.powers || []).includes(id) : kind === 'shield' ? !d.orbs[0].alive || d.orbs[0].shield >= CS_ORB.shield.max : d[kind] === id;
  const shopPurse = kind => Math.floor(kind === 'power' ? d.arcane : d.magic);
  const openShop = () => {
    const first = !quiz;
    quiz = { shop: true, stack: null, gate: null, result: 'shop' };
    drawShop();
    if (first) freeMouse();
    help.hidden = true;
  };
  function drawShop() {
    // (Built once; after that only updated in place, so a button isn't swapped out from under a click.)
    if (!quizBox.classList.contains('cs-shop') || !quizBox.querySelector('[data-buy]')) {
      quizBox.className = 'cs-quiz cs-shop';
      quizBox.replaceChildren(
        h('div', { className: 'cs-quiz-head' }, h('span', { className: 'cs-shop-cash' }),
          h('button', { type: 'button', className: 'cs-quiz-close', 'aria-label': 'Close the shop', title: `Back to the game (${keyName('steal')} or Esc)`, onclick: () => closeQuiz() }, '×')),
        ...SHOP.map(([kind, title, list]) => h('div', { className: 'cs-shop-group' }, h('h4', {}, title),
          h('div', { className: 'cs-shop-items' }, list.map(a => h('button', {
            type: 'button', className: 'cs-shop-item', title: a.note, 'data-buy': `${kind}:${a.id}`, onclick: () => buy(kind, a.id),
          }, h('b', {}, a.name), h('span', {})))))),
        h('p', { className: 'cs-quiz-keys' }, 'Knocked out, you lose your weapon, movement ability and combat boost (one of each at a time: buying another swaps it). Powers are your whole team’s: they stack and stay, but unspent arcane goes to whoever knocked you out.'));
    }
    const cash = shopPurse('klass'), arc = shopPurse('power');
    quizBox.dataset.cash = `${cash}|${arc}`;
    quizBox.querySelector('.cs-shop-cash').textContent = `Shop · ${cash} magic · ${arc} arcane`;
    quizBox.querySelectorAll('[data-buy]').forEach(btn => {
      const [kind, id] = btn.dataset.buy.split(':'), cost = CS_ORB_PRICES[kind][id], have = shopHas(kind, id);
      btn.disabled = have || shopPurse(kind) < cost;
      btn.classList.toggle('have', have);
      btn.classList.toggle('arcane', kind === 'power');
      if (kind === 'shield') { const n = d.orbs[0].shield, t = `Orb shield · ${n} of ${CS_ORB.shield.max}`; if (btn.firstChild.textContent !== t) btn.firstChild.textContent = t; }
      const label = kind === 'shield' && have ? (d.orbs[0].alive ? 'Full' : 'Gone') : have ? 'Yours' : cost ? String(cost) : 'Free';
      if (btn.lastChild.textContent !== label) btn.lastChild.textContent = label;
    });
    quizBox.hidden = false;
  }
  const buy = (kind, id) => {
    const cost = CS_ORB_PRICES[kind][id];
    if (!quiz || !quiz.shop || cost == null || shopPurse(kind) < cost || shopHas(kind, id)) return;
    if (kind === 'shield') {
      d.magic -= cost; d.orbs[0].shield++;
      news(`Your orb has ${d.orbs[0].shield} shield${d.orbs[0].shield > 1 ? 's' : ''}`, 'good');
      drawShop();
      return;
    }
    if (kind === 'power') {
      d.arcane -= cost; (d.powers = d.powers || []).push(id); // (your team's list: your teammates have it too)
      teamThick(0, id);
      news(`Power for your team: ${csPower(id).name}`, 'good');
      drawShop();
      return;
    }
    d.magic -= cost;
    if (kind === 'klass') { d.klass = id; cooldown = 0; bloom = 0; dressHands(); refill(); showClassBtn(); }
    else if (kind === 'ability') { d.ability = id; abilityCool = 0; showAbility(); }
    else { d.combat = id; combatCool = 0; showCombat(); }
    news(`Bought ${(kind === 'klass' ? csClass(id) : kind === 'ability' ? csAbility(id) : csCombat(id)).name}`, 'good');
    drawShop();
  };
  // Your team's chest: put magic and arcane in (safe from knockouts), or take them out.
  const chestHere = () => orb && d.chests && !(d.downT > 0) && d.started && !d.over && atStack(p, d.chests[0], CS_ORB.chest.reach) ? d.chests[0] : null;
  const openChest = () => {
    const first = !quiz;
    quiz = { chestBox: d.chests[0], stack: null, gate: null, result: 'chest' };
    quizBox.className = 'cs-quiz';
    drawChest();
    if (first) freeMouse();
    help.hidden = true;
  };
  const moveLoot = act => {
    const ch = d.chests[0];
    if (act === 'put-magic') { ch.magic += d.magic; d.magic = 0; }
    else if (act === 'put-arcane') { ch.arcane += d.arcane; d.arcane = 0; }
    else if (act === 'take-magic') { d.magic += ch.magic; ch.magic = 0; }
    else if (act === 'take-arcane') { d.arcane += ch.arcane; ch.arcane = 0; }
    drawChest();
  };
  function drawChest() {
    const ch = d.chests[0];
    if (!quizBox.classList.contains('cs-chest') || !quizBox.querySelector('[data-act]')) {
      quizBox.className = 'cs-quiz cs-chest';
      const btn = (act, text) => h('button', { type: 'button', className: 'cs-choice cs-chest-btn', 'data-act': act, onclick: () => moveLoot(act) }, h('span', {}, text));
      quizBox.replaceChildren(
        h('div', { className: 'cs-quiz-head' }, h('span', {}, 'Your team’s chest'),
          h('button', { type: 'button', className: 'cs-quiz-close', 'aria-label': 'Close the chest', title: `Back to the game (${keyName('steal')} or Esc)`, onclick: () => closeQuiz() }, '×')),
        h('p', { className: 'cs-chest-in' }), h('p', { className: 'cs-chest-you' }),
        h('div', { className: 'cs-choices' }, btn('put-magic', 'Put in your magic'), btn('take-magic', 'Take out the magic'), btn('put-arcane', 'Put in your arcane'), btn('take-arcane', 'Take out the arcane')),
        h('p', { className: 'cs-quiz-keys' }, 'What’s in the chest is kept when you’re knocked out, for anyone on your team. Other teams can steal from it by answering cards at it.'));
    }
    const m = Math.floor(ch.magic), a = Math.floor(ch.arcane), ym = Math.floor(d.magic), ya = Math.floor(d.arcane);
    quizBox.dataset.cash = `${m}|${a}|${ym}|${ya}`;
    quizBox.querySelector('.cs-chest-in').textContent = `In the chest: ${m} magic · ${a} arcane`;
    quizBox.querySelector('.cs-chest-you').textContent = `You carry: ${ym} magic · ${ya} arcane`;
    const dis = { 'put-magic': d.magic < 1, 'take-magic': ch.magic < 1, 'put-arcane': d.arcane < 1, 'take-arcane': ch.arcane < 1 };
    quizBox.querySelectorAll('[data-act]').forEach(b => { b.disabled = dis[b.dataset.act]; });
    quizBox.hidden = false;
  }
  // Knocked out: back to the SMG, no ability, no boost (powers stay).
  const loseGear = () => {
    if (d.klass !== 'speed') { d.klass = 'speed'; dressHands(); refill(); showClassBtn(); }
    d.ability = null; d.combat = null; showAbility(); showCombat();
  };
  // Knocked out (you or a bot): unspent arcane goes to whoever did it (if they're still up).
  // (Magic too: what's in a team's chest is safe.)
  const passArcane = (from, by) => {
    const me = from === 'me', amt = me ? d.arcane : from.arcane || 0, mg = me ? d.magic : from.magic || 0;
    if (amt <= 0 && mg <= 0) return '';
    if (me) { d.arcane = 0; d.magic = 0; } else { from.arcane = 0; from.magic = 0; }
    const what = [mg >= 1 ? `${Math.floor(mg)} magic` : '', amt >= 1 ? `${Math.floor(amt)} arcane` : ''].filter(Boolean).join(', ');
    if (by === 'me') { if (!(d.downT > 0)) { d.arcane += amt; d.magic += mg; if (what) news(`+${what} taken`, 'good'); } }
    else if (by && by.state === 'up') { by.arcane = (by.arcane || 0) + amt; by.magic = (by.magic || 0) + mg; }
    return what;
  };
  // Thick Deck, just bought for a team: everyone on it gets the 100 more health now.
  const teamThick = (side, id) => {
    if (id !== 'thick') return;
    for (const b of teamOf(side)) { b.max += CS_PW.thick; if (b.state === 'up') b.hp += CS_PW.thick; }
    if (side === 0 && !(d.downT > 0)) d.myHp = Math.min(maxHp(), d.myHp + CS_PW.thick);
  };
  // A bot's power (for its whole team): one the team hasn't got (each once), bought in a magic room with arcane.
  const botPower = e => {
    const own = e.powers || (e.powers = []), left = powersLeft(e);
    if (!left.length || (e.arcane || 0) < CS_ORB_PRICES.power.shark) return;
    const id = left[Math.floor(Math.random() * left.length)];
    e.arcane -= CS_ORB_PRICES.power[id]; own.push(id);
    teamThick(e.side, id);
    if (e.side === 0) news(`A teammate got your team ${csPower(id).name}`, 'good');
    e.arcRun = false; e.padPt = null;
  };
  // A bot at its team's chest: takes out what it needs for what it wants next (gear, a power), and
  // puts in what it carries but can't use now.
  const botChest = e => {
    const c = d.chests[e.side], w = botWants(e), need = w ? CS_ORB_PRICES[w[0]][w[1]] : 0, pw = CS_ORB_PRICES.power.shark;
    const mg = e.magic || 0, ar = e.arcane || 0;
    if (w && mg < need && c.magic >= 1) { const t = Math.min(c.magic, need - mg); c.magic -= t; e.magic = mg + t; }
    else if (!w && wantShield(e) && mg < CS_ORB.shield.cost && c.magic + mg >= CS_ORB.shield.cost) { c.magic -= CS_ORB.shield.cost - mg; e.magic = CS_ORB.shield.cost; e.shopping = true; e.shopUntil = d.fightTime + 40; } // (enough for a shield: off to buy it)
    else if (!w && mg > 0 && !(wantShield(e) && mg >= CS_ORB.shield.cost)) { c.magic += mg; e.magic = 0; }
    if (powersLeft(e).length && ar < pw && c.arcane + ar >= pw) { c.arcane -= pw - ar; e.arcane = pw; e.arcRun = true; e.arcUntil = d.fightTime + 60; }
    else if ((!powersLeft(e).length || !e.arcRun) && ar > 0 && ar < pw) { c.arcane += ar; e.arcane = 0; }
    else if (!powersLeft(e).length && ar > 0) { c.arcane += ar; e.arcane = 0; }
  };
  const padSpot = e => {
    if (!e.padPt) { const M = solids.layout.bases[e.side].magic; e.padPt = { x: M.x0 + 1 + Math.random() * (M.x1 - M.x0 - 2), y: solids.layout.Y, z: M.z0 + 1 + Math.random() * (M.z1 - M.z0 - 2), hold: true }; }
    return e.padPt;
  };
  // A bot's shopping: a better weapon first, then a movement ability, then a combat boost (what it
  // wants picked once); bought standing in its base's magic room, when it has the magic.
  // (What it may buy: its Advanced settings' lists, e.allow, or anything.)
  const mayBuy = (e, key, all) => all.filter(id => !e.allow || !e.allow[key] || e.allow[key].includes(id));
  const anyIn = list => list[Math.floor(Math.random() * list.length)];
  const botWants = e => {
    const guns = mayBuy(e, 'klass', Object.keys(CS_ENEMY_CLASSES).filter(k => k !== 'speed')), abs = mayBuy(e, 'ability', CS_ABILITIES.map(a => a.id)), cbs = mayBuy(e, 'combat', CS_COMBAT.map(a => a.id));
    if ((!e.klass || e.klass === 'speed') && guns.length) return ['klass', guns.includes(e.wantGun) ? e.wantGun : (e.wantGun = anyIn(guns))];
    if (!e.ability && abs.length) return ['ability', abs.includes(e.wantAb) ? e.wantAb : (e.wantAb = anyIn(abs))];
    if (!e.combat && cbs.length) return ['combat', cbs.includes(e.wantCb) ? e.wantCb : (e.wantCb = anyIn(cbs))];
    return null;
  };
  const powersLeft = e => mayBuy(e, 'power', CS_ENEMY_POWERS).filter(id => !(e.powers || []).includes(id));
  const botBuy = e => {
    if (!botWants(e) && wantShield(e) && (e.magic || 0) >= CS_ORB.shield.cost) { e.magic -= CS_ORB.shield.cost; d.orbs[e.side].shield++; if (e.side === 0) news(`A teammate shielded your orb (${d.orbs[0].shield})`, 'good'); e.shopping = false; return; } // (kitted out: a shield for its orb)
    const w = botWants(e);
    if (!w || (e.magic || 0) < CS_ORB_PRICES[w[0]][w[1]]) return;
    e.magic -= CS_ORB_PRICES[w[0]][w[1]];
    if (w[0] === 'klass') { e.klass = w[1]; e.ammo = null; e.cool = Math.max(e.cool || 0, 0.4); }
    else if (w[0] === 'ability') { e.ability = w[1]; e.abCool = 1; }
    else { e.combat = w[1]; e.cbCool = 2; }
    if (Math.random() < 0.3) e.shopping = false; // (some go back out after one thing)
  };
  // Whether a bot goes shopping (as it starts, and each time it comes back): most do, the
  // aggressive less often; defenders shop whenever they want something (the room is in their fort).
  const startShop = e => {
    const style = d.teamStyle && d.teamStyle[e.side];
    e.shopping = Math.random() < (style === 'smart' ? 1 : style === 'aggressive' ? 0.3 : e.tag === 'aggressive' ? 0.3 : 0.65); e.shopUntil = d.fightTime + (style === 'smart' ? 60 : 35); e.padPt = null;
  };
  // Every 3 s, each team's roles: one bot stays home to defend (two or more bots), the rest go after
  // the orb that's nearest and most broken; everyone defends when their orb is being broken (and
  // near enough), and everyone attacks once it's gone.
  let orbRolesIn = 0;
  const orbRoles = () => {
    for (let side = 0; side < d.orbs.length; side++) {
      const own = d.orbs[side], bots = teamOf(side).filter(e => e.state === 'up');
      if (!bots.length) continue;
      const threat = own.alive && d.fightTime - own.attackedAt < 4, style = (d.teamStyle && d.teamStyle[side]) || 'defensive';
      bots.sort((a, b) => flatDist(a, own) - flatDist(b, own));
      // (smart: building up till everyone's kitted and the team has its powers, or time's up)
      const teamPw = bots[0].powers || [], wantPw = Math.min(CS_ORB_SMART.powers, teamPw.length + powersLeft(bots[0]).length); // (as many as it may buy, up to 2)
      const building = style === 'smart' && d.fightTime < CS_ORB_SMART.by && (bots.some(b => botWants(b)) || teamPw.length < wantPw);
      d.teamBuilding = d.teamBuilding || []; d.teamBuilding[side] = building;
      const keep = !own.alive ? 0 : style === 'aggressive' ? 0 : style === 'defensive' ? Math.max(1, Math.ceil(bots.length / 2)) : building ? bots.length : bots.length >= 2 ? 1 : 0;
      const runners = bots.filter(b => b.arcRun).length;
      bots.forEach((e, i) => {
        e.orbRole = threat && flatDist(e, own) < (style === 'defensive' ? 70 : 45) ? 'defend' : i < keep ? 'defend' : 'attack';
        if (e.shopping === undefined) startShop(e);
        if (building && !e.arcRun && runners < 2 && !botWants(e) && powersLeft(e).length && Math.random() < 0.4) { e.arcRun = true; e.arcUntil = d.fightTime + 170; e.arcPt = null; e.padPt = null; } // (smart, building: up to two after arcane)
        if (e.orbRole === 'defend' && !threat && !e.shopping && botWants(e)) { e.shopping = true; e.shopUntil = d.fightTime + 60; }
        if (!threat && !e.shopping && !botWants(e) && wantShield(e) && (e.magic || 0) >= CS_ORB.shield.cost) { e.shopping = true; e.shopUntil = d.fightTime + 40; } // (magic for a shield: to the magic room)
        // Arcane runs (one bot a team at a time): a fully kitted attacker now and then goes to the
        // arcane room, then home to buy a power; one carrying enough arcane (taken in a fight) goes to spend it.
        const left = powersLeft(e).length;
        // Snipers: a perch over where they fight (their orb, or the one they're after), if they can get up there.
        if (e.klass === 'heavy' && (!e.perchFor || e.perchFor !== `${e.orbRole}${e.orbT}` || Math.random() < 0.05)) {
          e.perchFor = `${e.orbRole}${e.orbT}`; e.perchAt = null;
          const o = e.orbRole === 'defend' || e.orbT == null ? own : d.orbs[e.orbT];
          const can = CS_LEAP_ANY | (CS_LEAP_BITS[e.ability] || 0), from = csNavNearest(nav, e);
          for (const P of (solids.perches || []).filter(P => flatDist(P, o) < 45).sort((a, b) => flatDist(a, o) - flatDist(b, o))) {
            const to = csNavNearest(nav, P), r = from >= 0 && to >= 0 ? csNavPath(nav, from, to, can) : null;
            if (r && Math.abs(nav.nodes[to].y - P.y) < 0.3) { e.perchAt = { x: nav.nodes[to].x, y: P.y, z: nav.nodes[to].z, hold: true }; break; }
          }
        }
        // Now and then an attacker goes to steal from a rich chest of another team (not too far off).
        if (e.robSide == null && e.orbRole === 'attack' && !e.shopping && !e.arcRun && Math.random() < (style === 'aggressive' ? 0.25 : style === 'defensive' ? 0.04 : 0.12)) {
          const rich = d.chests.filter(c => c.side !== side && c.magic + 3 * c.arcane >= 40 && flatDist(e, c) < 80);
          if (rich.length) { e.robSide = rich[Math.floor(Math.random() * rich.length)].side; e.robUntil = d.fightTime + 35; }
        }
        if (!e.arcRun && left && ((e.arcane || 0) >= CS_ORB_PRICES.power.shark
          || (e.orbRole === 'attack' && !botWants(e) && !bots.some(b => b.arcRun) && Math.random() < 0.3))) { e.arcRun = true; e.arcUntil = d.fightTime + 170; e.arcPt = null; e.padPt = null; }
        const cur = e.orbT != null ? d.orbs[e.orbT] : null;
        if (!cur || !cur.alive || cur.side === side || Math.random() < 0.15) {
          let best = null, bestS = Infinity;
          for (const o of d.orbs) {
            if (!o.alive || o.side === side) continue;
            const sc = flatDist(e, o) * (1 - 0.6 * o.hurt);
            if (sc < bestS) { bestS = sc; best = o; }
          }
          e.orbT = best ? best.side : null;
        }
      });
    }
  };
  // Where a bot heads when it isn't fighting: about its orb (defending), or to the one it's after.
  const orbGoal = e => {
    if (e.shopping) { // (to a spot in its base's magic room, while it wants something, its orb isn't under attack, and not too long)
      const own = d.orbs[e.side], threat = own.alive && d.fightTime - own.attackedAt < 4;
      const w = botWants(e), c = d.chests[e.side], need = w ? CS_ORB_PRICES[w[0]][w[1]] : 0;
      if (!threat && w && (e.magic || 0) < need && c.magic >= need - (e.magic || 0) && !atStack(e, c, CS_ORB.chest.reach - 0.5)) return c.front; // (what it needs is in the chest: that first)
      if (!threat && (w || (wantShield(e) && (e.magic || 0) >= CS_ORB.shield.cost)) && d.fightTime < e.shopUntil) return padSpot(e);
      e.shopping = false; e.padPt = null;
    }
    if (e.arcRun) { // (to the arcane room till it has enough for a power, then home to buy it)
      if (d.fightTime < e.arcUntil && powersLeft(e).length) {
        if ((e.arcane || 0) >= CS_ORB_PRICES.power.shark) return padSpot(e);
        const c = d.chests[e.side];
        if (c.arcane + (e.arcane || 0) >= CS_ORB_PRICES.power.shark) return c.front; // (enough in the chest: no need for the arcane room)
        if (!e.arcPt) { const A = solids.arcane; e.arcPt = { x: A.x0 + 1 + Math.random() * (A.x1 - A.x0 - 2), y: solids.layout.Y, z: A.z0 + 1 + Math.random() * (A.z1 - A.z0 - 2), hold: true }; }
        return e.arcPt;
      }
      e.arcRun = false; e.arcPt = null; e.padPt = null;
    }
    if (e.robSide != null) { // (to another team's chest, to steal from it)
      const c = d.chests[e.robSide];
      if (c.magic + c.arcane >= 1 && d.fightTime < e.robUntil) return c.front;
      e.robSide = null;
    }
    if (e.perchAt && e.klass === 'heavy') return e.perchAt; // (a sniper on its perch)
    if (e.orbRole === 'defend' && (((e.magic || 0) > 10 && !botWants(e)) || ((e.arcane || 0) > 0 && !e.arcRun))) return d.chests[e.side].front; // (a defender with something to put away)
    if (e.orbRole === 'defend' || e.orbT == null) {
      const own = d.orbs[e.side];
      if (!e.post || e.clock > e.postUntil) {
        const B = solids.layout.bases[e.side], sp = B.spawns[Math.floor(Math.random() * B.spawns.length)];
        e.post = { x: sp.x, y: sp.y, z: sp.z, hold: true }; e.postUntil = e.clock + 5 + Math.random() * 4;
      }
      if (!own.alive) e.orbRole = 'attack';
      return e.post;
    }
    const o = d.orbs[e.orbT];
    return { ...o.front, hold: true };
  };
  // The stack (or flag) you're close enough to take cards from (one you don't hold yet), or null.
  const stackHere = () => {
    if (orb) { // Orbwars: another team's orb, still standing
      if (d.downT > 0 || d.over || !d.started) return null;
      let best = null;
      d.orbs.forEach(o => { if (o.alive && o.side !== 0 && atStack(p, o, CS_ORB.reach) && (!best || flatDist(p, o) < flatDist(p, best))) best = o; });
      if (!best) d.chests.forEach(c => { if (c.side !== 0 && c.magic + c.arcane >= 1 && atStack(p, c, CS_ORB.chest.reach) && (!best || flatDist(p, c) < flatDist(p, best))) best = c; }); // (or another team's chest, to steal from)
      return best;
    }
    if (!castle || d.downT > 0 || d.over) return null;
    let best = null;
    d.stacks.forEach(st => { if (st.owner !== 'player' && atStack(p, st) && (!best || flatDist(p, st) < flatDist(p, best))) best = st; });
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
  // Closing returns to the game and takes the mouse again (see lockMouse).
  const closeQuiz = () => {
    quiz = null; quizBox.hidden = true; quizBox.replaceChildren(); quizBox.className = 'cs-quiz'; d.quizAt = null; d.quizCard = null;
    lockMouse();
    help.hidden = document.pointerLockElement === canvas || !!d.menu || coarse;
    if (!d.menu) canvas.focus({ preventScroll: true });
  };
  // st is the stack, or null for required cards (gate: { need, left, label, then? }).
  const openQuiz = (st, gate = null) => {
    // A card still unanswered when the screen was redrawn (after a sync, say) comes back as it
    // was (same card, same choices), not swapped for another mid-question.
    const kept = d.quizCard && api.cards.find(c => c.id === d.quizCard.id);
    const card = kept || nextCard();
    const backs = [...new Set(api.cards.map(c => plain(c.back)).filter(b => b && b !== plain(card.back)))];
    // Multiple choice needs other answers to choose from; with too few, the card is flipped instead.
    const style = settings.answer === 'flip' ? 'flip' : 'choice'; // (Settings' Answer by, for every game)
    const choices = kept ? d.quizCard.choices : style === 'choice' && backs.length >= 1
      ? shuffle([plain(card.back), ...shuffle(backs).slice(0, 3)]) : null;
    const first = !quiz;
    quiz = { stack: st, gate, card, choices, flipped: kept ? !!d.quizCard.flipped : false, picked: null, result: null, until: 0 };
    d.quizCard = { id: card.id, choices, flipped: quiz.flipped };
    d.quizAt = st && d.stacks ? d.stacks.indexOf(st) : null; // (so a redrawn screen can bring them back)
    drawQuiz();
    // The card fills much of the screen and frees the mouse to click an answer (without
    // opening the menu, as losing the mouse otherwise would).
    if (first) freeMouse();
    help.hidden = true;
  };
  const answerQuiz = (result, picked = null) => {
    if (!quiz || quiz.result !== null) return;
    quiz.result = result;
    quiz.picked = picked;
    quiz.until = now + (result ? 0.55 : 1.5);
    d.quizCard = null; // (answered: a redraw brings up the next card)
    api.mark(quiz.card.id, result);
    if (quiz.gate) quiz.gate.left = Math.max(0, quiz.gate.left - 1); // (any answer counts; the round's tally is only cards at stacks)
    else {
      if (result) d.right++; else d.wrong++;
      if (result) quiz.stack.count++;
      if (orb && quiz.stack.chest) { // (Orbwars: each right answer at another team's chest takes a share of what's in it; a wrong one, half a share)
        const c = quiz.stack, k = (c.magic + c.arcane < 4 ? 1 : CS_ORB.chest.steal) * (result ? 1 : 0.5), mg = c.magic * k, ar = c.arcane * k;
        c.magic -= mg; c.arcane -= ar; d.magic += mg; d.arcane += ar; c.attackedAt = d.fightTime;
        news(`Stole ${[mg >= 1 ? `${Math.floor(mg)} magic` : '', ar >= 1 ? `${Math.floor(ar)} arcane` : ''].filter(Boolean).join(', ') || 'a little'}`, 'good');
      } else if (orb && !quiz.stack.chest) { quiz.stack.hurt = Math.min(1, quiz.stack.hurt + (result ? 1 : 0.5) * orbK(quiz.stack) / d.rules.need + 1e-9); quiz.stack.attackedAt = d.fightTime; } // (Orbwars: each right answer breaks a share of the orb; a wrong one, half a share)
      if (!orb) { noise(quiz.stack, 16, 2); gStackHeard(quiz.stack); } // (shuffling cards at a stack or flag can be heard)
    }
    drawQuiz();
  };
  const flipQuiz = () => { if (quiz && !quiz.choices && quiz.result === null) { quiz.flipped = !quiz.flipped; if (d.quizCard) d.quizCard.flipped = quiz.flipped; drawQuiz(); } };
  const kbd = text => coarse ? null : h('kbd', {}, text);
  function drawQuiz() {
    if (!quiz) return;
    if (quiz.shop) { drawShop(); return; }
    if (quiz.chestBox) { drawChest(); return; }
    const { stack: st, gate, card, choices, flipped, result } = quiz;
    const warm = gate && d.menu === 'warmup';
    const head = gate
      ? h('div', { className: 'cs-quiz-head' },
        h('span', {}, `${gate.label} · ${gate.need - gate.left} of ${gate.need} done`),
        warm ? h('button', { type: 'button', className: 'cs-quiz-close', 'aria-label': 'Back to the loadout', title: 'Back to the loadout (Esc)', onclick: cancelWarmup }, '×') : null)
      : h('div', { className: 'cs-quiz-head' },
        h('span', {}, orb && st.chest ? `${CS_ORB.names[st.side]} chest · ${Math.floor(st.magic)} magic · ${Math.floor(st.arcane)} arcane` : orb ? `${CS_ORB.names[st.side]} orb · ${Math.round(st.hurt * 100)}% broken` : capture ? `${st.where} flag · ${st.count} of ${d.rules.need}` : `Stack ${d.stacks.indexOf(st) + 1} · ${st.count} of ${d.rules.need}`),
        h('button', { type: 'button', className: 'cs-quiz-close', 'aria-label': 'Close the card and go back to the game', title: `Back to the game (${keyName('steal')} or Esc)`, onclick: () => closeQuiz() }, '×'));
    const leave = warm ? 'Esc goes back to the loadout.' : gate ? 'Right or wrong, each card counts.' : `Esc, ${keyName('steal')} or × goes back to the game.`;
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
      coarse ? null : h('p', { className: 'cs-quiz-keys' }, (choices ? 'Click an answer or press 1–4. '
        : flipped ? 'Press 1 if you got it, 2 if you missed it. ' : 'Press F to flip. ') + leave));
    quizBox.hidden = false;
  }
  // After an answer shows for a moment: the stack is stolen, or the next card comes up.
  const stepQuiz = () => {
    if (!quiz) return;
    if (quiz.gate) { // required cards: the next one, or done
      if (quiz.result === null || now < quiz.until) return;
      const g = quiz.gate;
      if (g.left > 0) { openQuiz(null, g); return; }
      closeQuiz();
      if (g.then) g.then();
      return;
    }
    // (Left behind: closed. A card not yet answered allows more room, so a shove from a blast or a
    // bump doesn't take it away mid-question.)
    if (quiz.shop) { if (!onMagic(p) || d.downT > 0) closeQuiz(); return; } // (Orbwars' shop: open while you're in a magic room)
    if (quiz.chestBox) { if (!atStack(p, quiz.chestBox, CS_ORB.chest.reach + 1) || d.downT > 0) closeQuiz(); return; } // (your chest: while you're at it)
    if (orb && quiz.stack.chest) { // Orbwars: stealing from a chest, till it's empty
      const c = quiz.stack;
      if (!atStack(p, c, CS_ORB.chest.reach + (quiz.result === null ? 4 : 1))) { closeQuiz(); return; }
      if (quiz.result === null || now < quiz.until) return;
      if (c.magic + c.arcane < 1) { closeQuiz(); news('The chest is empty', ''); } else openQuiz(c);
      return;
    }
    if (orb) { // Orbwars: breaking an orb
      const o = quiz.stack;
      if (!o.alive || !atStack(p, o, CS_ORB.reach + (quiz.result === null ? 4 : 1))) { closeQuiz(); return; }
      if (quiz.result === null || now < quiz.until) return;
      if (o.hurt >= 1) { breakOrb(o, 'me'); closeQuiz(); } else openQuiz(o);
      return;
    }
    if (quiz.stack.owner === 'player' || !atStack(p, quiz.stack, CS_STEALER.reach + (quiz.result === null ? 4 : 1))) { closeQuiz(); return; }
    if (quiz.result === null || now < quiz.until) return;
    const st = quiz.stack;
    if (st.count >= d.rules.need && capture) {
      st.owner = 'player'; st.count = 0; st.take = 0;
      poof(st, accent);
      closeQuiz();
      news(`Flag captured! ${d.stacks.filter(x => x.owner === 'player').length} of ${d.stacks.length}`, 'good');
    } else if (st.count >= d.rules.need) {
      st.owner = 'player'; st.count = d.rules.need; st.retake = 0;
      syncStacks(); poof(st, accent);
      closeQuiz();
      const mine = d.stacks.filter(x => x.owner === 'player').length;
      if (mine === d.stacks.length) { d.over = 'win'; endAt = now + 1.4; firing = false; news('Every stack is yours!', 'good'); }
      else news(`Stack stolen! ${mine} of ${d.stacks.length}`, 'good');
    } else openQuiz(st);
  };
  // Leaving the cards before a round: back to the loadout (they start over next time).
  const cancelWarmup = () => { closeQuiz(); openMenu('class'); };
  const toggleQuiz = () => {
    if (quiz) { if (!quiz.gate) closeQuiz(); return; } // (required cards can't be put away)
    const st = stackHere();
    if (st) openQuiz(st);
    else if (chestHere()) openChest();
    else if (orb && d.started && !d.over && !(d.downT > 0) && onMagic(p)) openShop();
  };
  stealBtn.addEventListener('click', e => { e.preventDefault(); if (!d.menu) toggleQuiz(); });
  // How enemies find their way around the castle (see csNavBuild), and the spots they wander
  // to: anywhere they can get to but the spawn rooms, and, for each stack, the spots near it.
  const nav = castle || fight || orb ? csNavBuild(solids, 'enemy') : null; // (Duel's too: its blocks and decks need finding a way around and up)
  const jugNav = fight && foes.some(e => csSize(e) > 1) ? csNavBuild(solids, 'enemy', CS_JUG.size) : null; // (Juggernaut: the big one's own, with room for it)
  const navOf = e => (csSize(e) > 1 && jugNav) || nav;
  const allyNav = tdm ? csNavBuild(solids, 'player') : null; // (your teammates go through your base's barrier, not theirs)
  const inRoom = n => CS_STEALER.rooms.some(([x0, z0, x1, z1]) => n.x > x0 && n.x < x1 && n.z > z0 && n.z < z1 && n.y >= CS_STEALER.ground);
  const roam = castle ? csNavReach(nav, CS_STEALER.enemies[0], inRoom) : [];
  const guardSpots = castle ? d.stacks.map(st => roam.filter(n => Math.abs(n.y - st.y - CS_STEALER.dais) < 0.6 && flatDist(n, st) < 10)) : [];
  const nextTo = castle ? d.stacks.map(st => roam.filter(n => Math.abs(n.y - st.y - CS_STEALER.dais) < 0.6 && flatDist(n, st) > 2.2 && flatDist(n, st) < CS_STEALER.reach - 0.4)) : [];
  const anyOf = list => list[Math.floor(Math.random() * list.length)];
  // Your base (the fort in your corner, its tower included): the enemies keep out of it unless
  // they're after you (chasing, or searching where they last saw you); their wandering and
  // sweeping never take them in.
  const inYourBase = n => n.x < -24.5 && n.z > 24.5;
  const roamOut = roam.filter(n => !inYourBase(n));
  // Where an enemy walks when it can't see you:
  //   - after losing sight of you (or being hit from out of sight): to where it last saw you,
  //     then around that area, spot to spot, for CS_STEALER.search seconds;
  //   - otherwise: patrolling between the stacks you haven't stolen: first the nearest, then,
  //     every CS_STEALER.patrol seconds or so, another one (the one fewest others patrol),
  //     walking around each spot to spot (stopping a moment at each). When enemies may retake
  //     stacks, it sometimes goes to stand at one you hold instead.
  const there = (e, g) => flatDist(e, g) < 1.3 && Math.abs(e.y - g.y) < 1.2;
  const rest = (e, g) => { e.waitUntil = e.clock + 0.8 + Math.random() * 1.5; return { x: e.x, y: e.y, z: e.z, hold: true, next: g }; };
  // ---- What enemies know about you (no more than they could) ----
  // They see you (csStepEnemy), are hit by you, hear you (throws, footsteps, cards being answered
  // at a stack or flag: noise), and tell each other when one sees you (callout). Each gives a
  // clue: a spot (less exact the farther off it came from) to search, like where it last saw you.
  const levelOf = y => (y < 1 ? 0 : y < 6 ? 1 : 2);
  const snap = (pt, y) => { const i = csNavNearest(nav, { x: pt.x, y, z: pt.z }); return i >= 0 ? nav.nodes[i] : null; };
  const hint = (e, at, err = 0, force = false) => {
    if (e.state !== 'up') return;
    const fresh = e.clock - (e.hintAt ?? -99) > 1 || flatDist(at, { x: e.lastX, z: e.lastZ }) > 6;
    if (!fresh && !force) return; // (one clue a second or so: a spray of throws is one noise)
    const a = Math.random() * Math.PI * 2, r = err * Math.sqrt(Math.random());
    const n = snap({ x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r }, at.y + 0.3);
    const spot = n && levelOf(n.y) === levelOf(at.y) ? n : at;
    e.lastX = spot.x; e.lastY = spot.y; e.lastZ = spot.z; e.lastSeen = e.clock; e.hintAt = e.clock;
    e.lastVX = 0; e.lastVZ = 0; // (a clue doesn't say which way you were going)
    // (no alert: it has to turn and look to see you, unlike when your card hits it)
  };
  // A sound at `at` heard `radius` m off (less through walls), placed within `err` m. Enemies busy
  // capturing a flag only answer sounds close by.
  const noise = (at, radius, err, who = foes) => { // (who hears: the enemies, or your teammates)
    if (!(castle || fight) || d.over) return;
    for (const e of who) {
      if (e.state !== 'up' || (!castle && !genius(e))) continue; // (Duel: only Genius bots go by what they hear; the others just know)
      const far = Math.hypot(e.x - at.x, (e.y - at.y) * 1.5, e.z - at.z);
      if (far > radius) continue;
      const eye = [e.x, e.y + csEyeY(e), e.z], to = [at.x, at.y + 1, at.z], span = Math.hypot(to[0] - eye[0], to[1] - eye[1], to[2] - eye[2]) || 1;
      const open = csRay(eye, CS_VEC.norm(CS_VEC.add(to, eye, -1)), solids).t >= span - 0.3;
      if (!open && far > radius * 0.55) continue;
      if (e.role === 'capture' && e.mode === 'take' && far > 12) continue;
      hint(e, at, err + far * 0.12);
    }
  };
  // Roles, so they play to win: in Capture the Card most go capture flags (yours first, which
  // also stops your points) while the rest hunt you; in Card Stealer half guard the stacks and
  // half hunt. Kept as they are where possible (so they don't keep changing their minds).
  const assignRoles = () => {
    const up = upFoes();
    if (!up.length) return;
    const want = capture ? (d.stacks.some(st => st.owner !== 'enemy') ? Math.ceil(up.length * 0.6) : 0) : 0;
    const guards = tdm ? 0 : capture ? (want ? 0 : Math.ceil(up.length * 0.4)) : Math.ceil(up.length * 0.5); // (Team Deathmatch: all hunt)
    const first = capture && want ? 'capture' : 'guard', n = capture && want ? want : guards;
    // (By tag: objective bots take it first, then safe ones and flankers; aggressive ones always
    // hunt, and lurkers and supports do their own thing: see tagGoal.)
    const fit = { objective: 0, safe: 1, flanker: 1 }, can = up.filter(e => e.tag in fit || !e.tag);
    const keep = can.filter(e => e.role === first).sort((a, b) => (fit[a.tag] ?? 1) - (fit[b.tag] ?? 1)).slice(0, n);
    // (the nearest to an objective take the role first)
    const near = e => Math.min(...d.stacks.map(st => flatDist(e, st) + 3 * Math.abs(e.y - st.y))) + 1000 * (fit[e.tag] ?? 1);
    const pool = can.filter(e => !keep.includes(e)).sort((a, b) => near(a) - near(b));
    while (keep.length < n && pool.length) keep.push(pool.shift());
    for (const e of keep) if (e.role !== first) { e.role = first; e.mode = null; e.goal = null; }
    for (const e of up.filter(e => !keep.includes(e))) if (e.role !== 'hunt') { e.role = 'hunt'; e.mode = null; e.goal = null; }
  };
  // Hunters sweep the castle area by area (8 m squares on each level), heading for ones nobody
  // has looked at for a while, more so near what you hold and toward your side of the castle.
  const cells = new Map();
  for (const n of roam) {
    const key = `${levelOf(n.y)}:${Math.floor(n.x / 8)}:${Math.floor(n.z / 8)}`;
    if (!cells.has(key)) cells.set(key, { key, nodes: [], checked: -60, allyChecked: -60, x: 0, z: 0, y: n.y });
    cells.get(key).nodes.push(n);
  }
  for (const c of cells.values()) { c.x = c.nodes.reduce((a, n) => a + n.x, 0) / c.nodes.length; c.z = c.nodes.reduce((a, n) => a + n.z, 0) / c.nodes.length; }
  const cellOf = b => cells.get(`${levelOf(b.y)}:${Math.floor(b.x / 8)}:${Math.floor(b.z / 8)}`);
  const home = CS_STEALER.player[0];
  const sweepGoal = e => {
    // (your teammates sweep too, for the enemies: their own record of where they've looked, toward the enemies' side)
    const ally = e.team === 'player', mates = ally ? allies : foes, toward = ally ? CS_STEALER.enemies[0] : home;
    const yours = d.stacks.filter(st => st.owner === 'player' || st.count > 0);
    const taken = new Set(mates.filter(o => o !== e && o.state === 'up' && o.role === 'hunt' && o.cell).map(o => o.cell));
    let best = null, bestScore = -Infinity;
    for (const c of cells.values()) {
      if (c.nodes.length < 4 || taken.has(c) || (!ally && inYourBase(c))) continue;
      const age = Math.min(60, d.fightTime - (ally ? c.allyChecked : c.checked));
      const worth = 1 + (yours.some(st => flatDist(st, c) < 14) ? 1 : 0) + 0.6 * Math.max(0, 1 - flatDist(c, toward) / 90);
      const score = age * worth - 0.5 * flatDist(e, c) - 4 * Math.abs(levelOf(e.y) - levelOf(c.y)) + Math.random() * 6;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best) return null;
    e.cell = best;
    const n = anyOf(ally ? best.nodes : best.nodes.filter(n => !inYourBase(n))) || anyOf(best.nodes);
    return { x: n.x, y: n.y, z: n.z };
  };
  const goalFor = e => {
    e.goalT -= 1 / 60;
    // Its tag first (see tagGoal). Aggressive: a rough idea of where its target is every 10 s or
    // so when it hasn't seen it for a while (it hunts you down), and a longer search. Objective
    // (but in Team Deathmatch): its role (guard, capture) is its objective.
    const tgt = e.team === 'player' || tdm ? e.tgt || null : d.downT > 0 ? null : p;
    if (e.tag === 'aggressive' && tgt && !genius(e) && e.clock - (e.trackAt ?? -99) > 10 && (e.lastSeen === undefined || e.clock - e.lastSeen > 8)) { e.trackAt = e.clock; hint(e, bodyOf(tgt), 6, true); }
    // Genius, healthy: defending a stack or flag you're at, or taking one while you can't stop it
    // (see gObjective), before what its tag would have it do.
    if (genius(e) && e.hp > e.max * 0.5) { const g = gObjective(e); if (g) return g; }
    const tg = e.tag !== 'aggressive' && (e.tag !== 'objective' || tdm) ? tagGoal(e, tgt) : null;
    if (tg) { if (e.mode !== 'tag') { e.mode = 'tag'; e.goal = null; } return tg; }
    if (e.mode === 'tag') e.mode = null;
    // Searching where it last saw (or heard) you: first where you were heading, if it saw that.
    if (e.lastSeen !== undefined && e.clock - e.lastSeen < CS_STEALER.search * (e.tag === 'aggressive' ? 2 : 1) && !(genius(e) && gKnows(gI.down, e)) &&
        !(e.role === 'capture' && e.mode === 'take' && e.goal && e.goal.stack && flatDist(e, e.goal) < 3 && Math.hypot(e.lastX - e.x, e.lastZ - e.z) > 15)) {
      if (e.mode !== 'search' || e.searchFor !== e.lastSeen) {
        e.mode = 'search'; e.searchFor = e.lastSeen;
        const lead = Math.min(6, Math.hypot(e.lastVX || 0, e.lastVZ || 0) * 1.2);
        const v = Math.hypot(e.lastVX || 0, e.lastVZ || 0) || 1;
        const ahead = lead > 1 && snap({ x: e.lastX + (e.lastVX || 0) / v * lead, z: e.lastZ + (e.lastVZ || 0) / v * lead }, e.lastY + 0.3);
        const at = ahead && levelOf(ahead.y) === levelOf(e.lastY) ? { x: ahead.x, y: ahead.y, z: ahead.z } : { x: e.lastX, y: e.lastY, z: e.lastZ };
        e.searchSpots = roam.filter(n => flatDist(n, at) < (genius(e) ? 14 : 8) && Math.abs(n.y - at.y) < 1.5); // (Genius: wider, but see below)
        e.goal = at; e.goalT = 10; // straight there first
      } else if (!e.goal || (e.goal.hold ? e.clock >= e.waitUntil : (there(e, e.goal) || e.goalT <= 0))) {
        if (e.goal && !e.goal.hold) return (e.goal = rest(e, e.goal));
        // (Genius: the spots you use most, more often: where it has seen or found you before)
        const heat = genius(e) ? gHeatOf(e) : null;
        const spot = heat ? e.searchSpots.reduce((b, n) => { const r = Math.random() * (1 + gScore(heat[gKey(n.x, n.y, n.z)] || [0, 0])); return r > b.r ? { n, r } : b; }, { n: null, r: -1 }).n : anyOf(e.searchSpots);
        e.goal = spot ? { x: spot.x, y: spot.y, z: spot.z } : { x: e.lastX, y: e.lastY, z: e.lastZ };
        e.goalT = 8;
      }
      return e.goal;
    }
    // Genius, not having seen you for a while (not off capturing): your usual spots (see gHunt).
    if (genius(e) && e.role !== 'capture') { const g = gHunt(e); if (g) return g; }
    // Capture the Card: off to capture a flag they don't hold (the one fewest others are after,
    // the nearer of those), standing at it till it's theirs; when they hold them all, patrolling.
    if (capture) {
      const want = d.stacks.filter(st => st.owner !== 'enemy');
      if (want.length && e.role !== 'hunt' && e.role !== 'guard') {
        if (e.mode === 'take' && want.includes(e.goal.stack)) return e.goal;
        // The nearest, but yours count as much nearer (taking one back stops your points too), and
        // ones others are already going for as farther (so they spread out).
        const away = st => (flatDist(e, st) + 3 * Math.abs(e.y - st.y)) * (st.owner === 'player' ? 0.4 : 1);
        const after = st => foes.filter(o => o !== e && o.state === 'up' && o.mode === 'take' && o.goal && o.goal.stack === st).length;
        const st = want.reduce((best, st) => !best || away(st) + 40 * after(st) < away(best) + 40 * after(best) ? st : best, null);
        const spot = anyOf(nextTo[d.stacks.indexOf(st)]);
        if (spot) { e.mode = 'take'; e.goal = { x: spot.x, y: spot.y, z: spot.z, hold: true, stack: st }; e.goalT = 30; return e.goal; }
      }
    }
    // Hunters: sweeping the castle for you, area by area.
    if (e.role === 'hunt') {
      if (e.mode !== 'sweep' || !e.goal) { e.mode = 'sweep'; e.goal = sweepGoal(e); e.goalT = 25; }
      else if (e.goal.hold ? e.clock >= e.waitUntil : (there(e, e.goal) || e.goalT <= 0)) {
        if (!e.goal.hold) return (e.goal = rest(e, e.goal));
        e.goal = sweepGoal(e); e.goalT = 25;
      }
      if (e.goal) return e.goal;
    }
    // Standing at a stack you hold, to take it back.
    const held = stealer ? d.stacks.filter(st => st.owner === 'player') : [];
    if (e.mode === 'retake' && d.rules.retake && held.includes(e.goal.stack)) return e.goal;
    // Guarding: patrolling the stacks you haven't stolen (their flags, in Capture the Card): the
    // nearest first, then on to the others; ones you've started on count as nearer.
    const open = capture ? d.stacks.filter(st => st.owner === 'enemy').concat(d.stacks.every(st => st.owner !== 'enemy') ? d.stacks : []) : d.stacks.filter(st => st.owner !== 'player');
    const away = st => flatDist(e, st) + 3 * Math.abs(e.y - st.y) - (st.count > 0 ? 20 : 0);
    if (e.mode !== 'patrol' || !open.includes(e.patrol)) {
      e.mode = 'patrol';
      e.patrol = open.reduce((best, st) => !best || away(st) < away(best) ? st : best, null);
      e.patrolUntil = e.clock + CS_STEALER.patrol * (0.7 + Math.random() * 0.6);
      e.goal = null;
    } else if (e.clock >= e.patrolUntil && open.length > 1 && !(e.goal && !e.goal.hold)) {
      // Time to move on (once it isn't walking somewhere): to another stack, the one fewest
      // others are patrolling (the nearer of those).
      const count = st => foes.filter(o => o !== e && o.state === 'up' && o.mode === 'patrol' && o.patrol === st).length - (st.count > 0 ? 1 : 0);
      e.patrol = open.filter(st => st !== e.patrol).reduce((best, st) => !best || count(st) < count(best) || (count(st) === count(best) && away(st) < away(best)) ? st : best, null);
      e.patrolUntil = e.clock + CS_STEALER.patrol * (0.7 + Math.random() * 0.6);
      e.goal = null;
    }
    if (e.goal && !e.goal.hold && !there(e, e.goal) && e.goalT > 0) return e.goal;  // on its way
    if (e.goal && !e.goal.hold) return (e.goal = rest(e, e.goal));                    // got there: a moment's stop
    if (e.goal && e.clock < e.waitUntil) return e.goal;
    if (d.rules.retake && held.length && Math.random() < 0.4) {
      const st = anyOf(held), spot = anyOf(nextTo[d.stacks.indexOf(st)]);
      if (spot) { e.mode = 'retake'; e.goal = { x: spot.x, y: spot.y, z: spot.z, hold: true, stack: st }; return e.goal; }
    }
    const spot = e.patrol && anyOf(guardSpots[d.stacks.indexOf(e.patrol)]) || anyOf(e.team === 'player' ? roam : roamOut);
    e.goal = spot ? { x: spot.x, y: spot.y, z: spot.z } : { x: e.x, y: e.y, z: e.z };
    e.goalT = 20; // give up on a spot it can't get to
    return e.goal;
  };
  // A spot to (re)appear: of `spots`, the one farthest from `others` (and clear).
  const farthest = (spots, others) => spots.reduce((best, s) => {
    const near = others.length ? Math.min(...others.map(o => flatDist(o, s))) : 0;
    return near > best.near ? { s, near } : best;
  }, { s: spots[0], near: -1 }).s;
  // ---- Genius bots: they learn how you play and play the way that's hardest for you ----
  // What a Genius enemy has seen this game (e.gStats), each as [a, b]:
  //   move[style]: [your cards thrown at it while it moved that way, how many hit];
  //   range[close|mid|far], height[above|level], cover[cover|open]: [damage you did it, damage
  //     it did you] at that distance, height, or in cover or not;
  //   vs[your weapon][its weapon]: the same, by weapons.
  // Past games' (all Genius bots', older ones counting for less) are saved on this device and
  // start each one off; what it sees itself this game counts double.
  //   habit.flip: [seconds you strafed one way before turning back, how many times], and
  //     habit.jumpShot: [its cards thrown close by you, how many times you jumped just after];
  //   heat[map][cell]: [seconds it saw you in that 4 m cell, times it found you there after
  //     losing you for a while] (where you go, and where you hide);
  //   down[map][cell]: times it was knocked out there (it keeps away: see csFindCover, gHunt).
  const G_MOVES = ['slide', 'walk', 'jump', 'ability', 'still'];
  const gBlank = () => ({ move: Object.fromEntries(G_MOVES.map(k => [k, [0, 0]])), range: { close: [0, 0], mid: [0, 0], far: [0, 0] }, height: { above: [0, 0], level: [0, 0] }, cover: { cover: [0, 0], open: [0, 0] }, habit: { flip: [0, 0], jumpShot: [0, 0] }, vs: {}, heat: {}, down: {} });
  const gAdd = (a, b, k = 1) => { // (b's numbers into a, times k)
    for (const g of ['move', 'range', 'height', 'cover', 'habit']) for (const key in b[g]) { a[g][key] = a[g][key] || [0, 0]; a[g][key][0] += b[g][key][0] * k; a[g][key][1] += b[g][key][1] * k; }
    for (const mine in b.vs) for (const its in b.vs[mine]) { const t = ((a.vs[mine] = a.vs[mine] || {})[its] = a.vs[mine][its] || [0, 0]); t[0] += b.vs[mine][its][0] * k; t[1] += b.vs[mine][its][1] * k; }
    for (const m in b.heat || {}) { const am = (a.heat[m] = a.heat[m] || {}); for (const c in b.heat[m]) { const t = (am[c] = am[c] || [0, 0]); t[0] += b.heat[m][c][0] * k; t[1] += b.heat[m][c][1] * k; } }
    a.down = a.down || {};
    for (const m in b.down || {}) { const am = (a.down[m] = a.down[m] || {}); for (const c in b.down[m]) am[c] = (am[c] || 0) + b.down[m][c] * k; }
    return a;
  };
  const gBase = (() => { // (past games', counting for a little less each new game)
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(CS_GENIUS_KEY) || 'null'); } catch {}
    return saved && saved.move ? gAdd(gBlank(), saved, 0.8) : gBlank();
  })();
  const genius = e => e && e.team === 'enemy' && csLevel(e) === 3 && e.state !== undefined;
  const gMine = e => (e.gStats = e.gStats || gBlank());
  const gSeen = e => gAdd(gAdd(gBlank(), gBase, 1), gMine(e), 2); // (what it goes by)
  // What it's doing right now, as you see it.
  const gMoveOf = e => (e.abAt !== undefined && e.clock - e.abAt < 0.6) || e.dash ? 'ability'
    : !e.ground ? (e.boost && e.boost.hold ? 'slide' : 'jump')
      : Math.hypot(e.mvx || 0, e.mvz || 0) < 1.2 ? 'still' : 'walk';
  const gRangeOf = e => { const r = Math.hypot(e.x - p.x, e.z - p.z); return r < 9 ? 'close' : r < 18 ? 'mid' : 'far'; };
  // Each card you throw: which Genius enemies it was thrown at (its line passing close by one you
  // can see), and whether it hit.
  const gShot = (eye, dir, hitFoe) => {
    for (const e of foes) {
      if (!genius(e) || e.state !== 'up') continue;
      const c = [e.x, e.y + csEyeY(e) * 0.6, e.z], to = CS_VEC.add(c, eye, -1), r = Math.hypot(...to);
      if (r > 60 || CS_VEC.dot(to, dir) / r < Math.cos(0.12 + 0.6 / Math.max(r, 1))) continue;
      const m = gMine(e).move[gMoveOf(e)];
      m[0]++; if (hitFoe === e) m[1]++;
    }
  };
  // Damage between you and a Genius enemy (took: you hit it; else it hit you).
  const gHit = (e, dmg, took) => {
    if (!genius(e)) return;
    const st = gMine(e), i = took ? 0 : 1;
    st.range[gRangeOf(e)][i] += dmg;
    st.height[e.y - p.y > 1.2 ? 'above' : 'level'][i] += dmg;
    st.cover[e.cover ? 'cover' : 'open'][i] += dmg;
    const v = ((st.vs[d.klass] = st.vs[d.klass] || {})[e.klass || 'poker'] = st.vs[d.klass][e.klass || 'poker'] || [0, 0]);
    v[i] += dmg;
  };
  const gGood = ([took, dealt]) => (dealt + 25) / (took + 25); // (how well it does that way: above 1, better than you)
  // Every couple of seconds: how it should move and fight, from what it's seen.
  const gThink = e => {
    const S = (e.gS = gSeen(e)); // (kept, for its aim, timing and routes till it next thinks)
    // You hit it least in some styles: it moves those ways more (and never quite stops the others).
    e.gStyle = Object.fromEntries(G_MOVES.map(k => { const [n, hits] = S.move[k]; const miss = 1 - (hits + 1) / (n + 3); return [k, 0.15 + miss ** 4 * (k === 'still' ? 0.6 : 1)]; }));
    if (!e.ability || e.ability === 'double') e.gStyle.ability = 0;
    // The distance it does best at against you (once there's enough to go on).
    const ranges = Object.entries(S.range).filter(([, v]) => v[0] + v[1] > 40);
    e.gRange = ranges.length ? { close: 6, mid: 13, far: 22 }[ranges.reduce((a, b) => gGood(b[1]) > gGood(a[1]) ? b : a)[0]] : null;
    const pref = (a, b) => (a[0] + a[1] + b[0] + b[1] > 40 ? Math.max(0, Math.min(1, 0.5 + (gGood(a) - gGood(b)) * 0.8)) : null);
    e.gHigh = pref(S.height.above, S.height.level);
    e.gCover = pref(S.cover.cover, S.cover.open);
    e.gDown = (gMap && S.down && S.down[gMap]) || null;
  };
  // When it comes back (or a game or round starts): the loadout that's hardest for you, of what
  // its rules allow.
  const G_RANGE_FIT = { speed: [1, 0.5, 0.1], poker: [0.7, 0.85, 0.4], deliberate: [0.4, 0.9, 0.65], counter: [0.3, 0.7, 0.9], heavy: [0.1, 0.5, 1] };
  const gLoadout = (e, r) => {
    gThink(e);
    const S = gSeen(e), ok = (key, list) => (r && r[key] && r[key].length ? list.filter(v => r[key].includes(v)) : list);
    const best = (list, score) => list.reduce((a, b) => score(b) > score(a) ? b : a, list[0]);
    const bin = e.gRange ? (e.gRange < 9 ? 0 : e.gRange < 18 ? 1 : 2) : 1, vs = S.vs[d.klass] || {};
    const w = e.gStyle || {};
    const longGun = ['heavy', 'counter', 'deliberate'].includes(d.klass), closeGun = ['speed', 'pickup'].includes(d.klass);
    const klasses = ok('klass', Object.keys(CS_ENEMY_CLASSES));
    e.klass = best(klasses, k => (G_RANGE_FIT[k] || [0.5, 0.5, 0.5])[bin] * (vs[k] && vs[k][0] + vs[k][1] > 40 ? gGood(vs[k]) : 1) + Math.random() * 0.1);
    const abilities = ok('ability', CS_ABILITIES.map(a => a.id));
    e.ability = best(abilities, a => (a === 'double' ? (w.jump || 0) + (w.slide || 0) * 0.5 : a === 'dash' ? (w.ability || 0.3) + (w.slide || 0) * 0.3 : (w.ability || 0.3) * 0.7 + (e.gHigh ?? 0.5) * 0.5) + Math.random() * 0.1);
    const combats = ok('combat', CS_COMBAT.map(a => a.id));
    const cScore = { wall: longGun ? 1 : 0.4 + (e.gCover ?? 0.5) * 0.4, smoke: longGun ? 0.9 : 0.4, spread: closeGun || bin === 0 ? 1 : 0.3, sticky: closeGun ? 0.8 : 0.5, burst: 0.7, hurricane: 0.65, glare: 0.6, heal: 0.4, radar: 0.4 };
    e.combat = best(combats, c => (cScore[c] ?? 0.5) + Math.random() * 0.15);
    const took = S.range.close[0] + S.range.mid[0] + S.range.far[0], dealt = S.range.close[1] + S.range.mid[1] + S.range.far[1];
    const powers = ok('power', CS_ENEMY_POWERS);
    const pScore = { thick: took > dealt * 1.2 ? 1 : 0.5, sharp: took <= dealt * 1.2 ? 0.9 : 0.5, hands: ['heavy', 'counter'].includes(e.klass) ? 0.8 : 0.4, shark: 0.45 };
    const newPower = best(powers, k => (pScore[k] ?? 0.4) + Math.random() * 0.1);
    if ((csHas(e, 'thick')) !== (newPower === 'thick')) { const more = (newPower === 'thick' ? 1 : -1) * CS_PW.thick * (e.jug ? CS_JUG.hp : 1); e.max += more; e.hp = Math.max(1, Math.min(e.max, e.hp + more)); }
    e.power = newPower; e.ammo = null;
  };
  // Each step: a Genius enemy that has just (re)appeared picks its loadout; every 2 s it thinks again.
  const gStep = (dt, out) => {
    gFrame(dt, out);
    let knocked = false;
    foes.forEach((e, i) => {
      if (!genius(e)) return;
      if (e.state === 'up' && e.gWas !== 'up') gLoadout(e, csBotRules(d.botRules, 'enemy', i));
      else if (e.state === 'up' && (e.gThinkAt === undefined || e.clock - e.gThinkAt > 2)) { gThink(e); e.gThinkAt = e.clock; }
      if (e.gWas === 'up' && e.state !== 'up') { // (knocked out: where, noted; and saved now, so nothing's lost if you leave)
        knocked = true;
        if (gMap) { const m = (gMine(e).down[gMap] = gMine(e).down[gMap] || {}), key = gKey(e.x, e.y, e.z); m[key] = (m[key] || 0) + 1; }
      }
      e.gWas = e.state;
    });
    if (knocked) { gSave(); gSavedAt = now; }
  };
  // Saved now and then (and as a game ends): past games' plus what every Genius enemy saw this one.
  let gSavedAt = 0;
  const gSave = () => {
    const mine = foes.filter(genius);
    if (!mine.length) return;
    const all = gAdd(gBlank(), gBase, 1);
    for (const e of mine) gAdd(all, gMine(e), 1);
    for (const m in all.heat) { // (the 300 cells that say most, per map, so it stays small)
      const cells = Object.entries(all.heat[m]).sort((a, b) => gScore(b[1]) - gScore(a[1])).slice(0, 300);
      all.heat[m] = Object.fromEntries(cells.map(([c, v]) => [c, [Math.round(v[0] * 10) / 10, Math.round(v[1] * 100) / 100]]));
    }
    for (const m in all.down) all.down[m] = Object.fromEntries(Object.entries(all.down[m]).filter(([, v]) => v >= 0.15).sort((a, b) => b[1] - a[1]).slice(0, 120).map(([c, v]) => [c, Math.round(v * 100) / 100]));
    try { localStorage.setItem(CS_GENIUS_KEY, JSON.stringify(all)); } catch {}
  };
  // ---- Genius, smarter: your habits (for its aim), timing, teamwork and your routes ----
  const G_CELL = 4;
  const gMap = fight ? 'duel' : castle ? 'castle' : null; // (the maps are the same every game)
  const gKey = csGKey; // (G_CELL m cells)
  const gCell = k => { const [i, j, l] = k.split(',').map(Number); return { x: i * G_CELL, y: j * 2, z: l * G_CELL }; };
  const gScore = ([seen, found]) => seen * 0.15 + found * 3; // (a hiding spot it found you in says more)
  const gHeatOf = e => (gMap && e.gS && e.gS.heat[gMap]) || {};
  // The cells it knows you use near `at` (within r m), best first: { x, y, z, key, score }.
  const gHot = (e, at, r) => Object.entries(gHeatOf(e)).map(([key, v]) => ({ ...gCell(key), key, score: gScore(v) }))
    .filter(c => c.score >= 1 && flatDist(c, at) < r).sort((a, b) => b.score - a.score);
  const g3 = e => e && e.state === 'up' && csLevel(e) === 3; // (teamwork: Genius bots on either side)
  const hpShare = t => (t === p ? (gI.hp ?? maxHp()) / maxHp() : t.max ? t.hp / t.max : 1); // (yours: as far as they can tell)
  // Your strafing (which way, for how long) and when its cards last flew by you.
  const gYou = { dir: null, run: 0, still: 0, ground: true, shotAt: -9, shotBy: null };
  // One of its cards going close by you (see enemyThrow).
  const gShotNear = (e, shot) => {
    if (!genius(e) || now - gYou.shotAt < 0.6) return;
    const v = [p.x - shot.eye[0], p.y + 1.2 - shot.eye[1], p.z - shot.eye[2]], t = CS_VEC.dot(v, shot.dir);
    if (t < 0 || Math.hypot(...CS_VEC.add(v, shot.dir, -t)) > 2.5) return;
    gYou.shotAt = now; gYou.shotBy = e; gMine(e).habit.jumpShot[0]++;
  };
  // ---- Genius, fair: it knows only what a smart player could ----
  // It sees you (in front of it, nothing in the way), hears you (your throws, footsteps, reloads,
  // cards at a stack: noise), counts your cards, and its Genius teammates call out what they see
  // and hear, a moment later (G_CALL). It never just knows where you are or what you're doing.
  // (What it learns of your playstyle, between fights, it may know more freely: see gFrame.)
  const G_CALL = 0.8, G_RELOAD_HEARD = 14;
  // Does Genius enemy o see you right now (facing your way, in sight, no wall or smoke between)?
  const gLooks = o => {
    if (!genius(o) || o.state !== 'up' || o.dazzle > 0 || d.downT > 0) return false;
    const eye = [o.x, o.y + csEyeY(o), o.z], to = [p.x, p.y + (p.eyeH || CS_EYE) - 0.4, p.z], v = CS_VEC.add(to, eye, -1), l = Math.hypot(...v) || 1;
    if (l > (castle ? CS_STEALER.sight : 80) || Math.abs(csAngle(Math.atan2(v[0], -v[2]) - o.yaw)) > 1.4) return false;
    return csRay(eye, CS_VEC.scale(v, 1 / l), solids).t >= l - 0.2 && !csSmokeBlocks(eye, to, clouds);
  };
  // Could it hear something at `at` from r m (as noise: less through walls)?
  const gHears = (o, at, r) => {
    const far = Math.hypot(o.x - at.x, (o.y - at.y) * 1.5, o.z - at.z);
    if (far > r) return false;
    if (far <= r * 0.55) return true;
    const eye = [o.x, o.y + csEyeY(o), o.z], to = [at.x, at.y + 1, at.z], v = CS_VEC.add(to, eye, -1), l = Math.hypot(...v) || 1;
    return csRay(eye, CS_VEC.scale(v, 1 / l), solids).t >= l - 0.3;
  };
  // The Genius enemies who see you, or hear you from r m (0: seeing only).
  const gWho = r => foes.filter(o => genius(o) && o.state === 'up' && (gLooks(o) || (r > 0 && !(d.downT > 0) && gHears(o, p, r))));
  // Does e know of it (gI's entries): one who saw or heard it itself, or told a moment later.
  const gKnows = (ev, e) => !!ev && (ev.by.includes(e) || now - ev.t >= G_CALL);
  // A card of yours thrown (heard from r m): counted; out of cards, you must be reloading.
  const gThrown = r => {
    const by = gWho(r);
    if (!by.length) return;
    gI.shots++; gI.lastShot = now;
    if (gI.shots >= klass().ammo) { gI.reload = { t: now, until: now + reloadTime(), by }; gI.shots = 0; }
  };
  const gReloaded = () => { const by = gWho(G_RELOAD_HEARD); if (by.length) { gI.reload = { t: now, until: now + reloadT, by }; gI.shots = 0; } };
  const gAbility = () => { const by = gWho(0); if (by.length) gI.ab = { t: now, cd: csAbility(d.ability).cooldown, by }; };
  // You at stack st (seen or heard there by `by`): when it was first known (for the callout), and last.
  const gAtStack = (st, by) => {
    const a = gI.atStack;
    if (a && a.st === st && now - a.last < 3) { a.last = now; for (const o of by) if (!a.by.includes(o)) a.by.push(o); }
    else gI.atStack = { st, t: now, last: now, by };
  };
  const gStackHeard = st => { const by = foes.filter(o => genius(o) && o.state === 'up' && (gLooks(o) || gHears(o, st, 16))); if (by.length) gAtStack(st, by); };
  const gYouReload = e => !!gI.reload && now < gI.reload.until && gKnows(gI.reload, e);
  const gYouLow = () => { const n = klass().ammo; return n > 2 && gI.shots >= n - Math.max(2, Math.round(n * 0.2)); }; // (nearly out, by its count)
  const gYouAbility = e => !!gI.ab && now - gI.ab.t < gI.ab.cd && gKnows(gI.ab, e);
  // A callout: o hears where you are (and which way you're going) a moment from now.
  const gCalls = [];
  const gTell = (o, at, vx = 0, vz = 0) => gCalls.push({ to: o, at: now + G_CALL, pos: { x: at.x, y: at.y, z: at.z }, vx, vz });
  // Where e thinks you are: where it last saw or heard you, or was told (else where you start),
  // which way you were going, and how long ago (s).
  const gHome = () => (castle ? CS_STEALER.player[0] : fight ? csDuelSpot('player', 0) : { x: 0, z: 0 });
  const gWhere = e => {
    if (e.lastSeen === undefined || e.lastX === undefined) { const h = gHome(); return { x: h.x, y: h.y || 0, z: h.z, vx: 0, vz: 0, ago: Infinity }; }
    return { x: e.lastX, y: e.lastY ?? 0, z: e.lastZ, vx: e.lastVX || 0, vz: e.lastVZ || 0, ago: e.clock - e.lastSeen };
  };
  // What csStepEnemy goes by when it can't see you (brain.know): you, where it thinks you are.
  const gKnow = e => {
    if (d.downT > 0) return null;
    const k = gWhere(e), lead = k.ago < 2 ? Math.min(k.ago, 1) : 0; // (a moment on the way you were going)
    return { x: k.x + k.vx * lead, y: k.y, z: k.z + k.vz * lead, vx: 0, vz: 0, vy: 0, ground: true };
  };
  // Genius, Duel, not seeing you: to where it last knew you were; there and you're gone, your
  // usual spots near it (then anywhere you go), one after another.
  const gSeek = e => {
    const k = gWhere(e);
    if (k.ago < 1.5 || (flatDist(e, k) > 2.5 && k.ago < 12)) { e.gLook = null; return { x: k.x, y: k.y, z: k.z }; }
    if (!e.gLook || there(e, e.gLook) || e.clock > e.gLook.until) {
      const hot = gHot(e, k, 25).filter(c => !(e.gChecked && e.clock - (e.gChecked[c.key] ?? -99) < 20));
      const c = hot.length ? hot[Math.floor(Math.random() * Math.min(3, hot.length))] : null;
      if (c) (e.gChecked = e.gChecked || {})[c.key] = e.clock;
      const A = (solids.size || CS_ARENA) - 2, to = c || { x: Math.max(-A, Math.min(A, k.x + (Math.random() - 0.5) * 24)), y: k.y, z: Math.max(-A, Math.min(A, k.z + (Math.random() - 0.5) * 24)) };
      const n = snap(to, to.y + 0.3);
      e.gLook = { x: n ? n.x : to.x, y: n ? n.y : to.y, z: n ? n.z : to.z, until: e.clock + 8 };
    }
    return e.gLook;
  };
  // Genius, on the castle, its objectives: to a spot with a view of a stack or flag of theirs
  // you're at (seen or heard there, or told), to stop you; or, while you're knocked out (or, as
  // far as it knows, far off), to take one (Capture the Card: a flag; Card Stealer: one of
  // yours back, if they may).
  // (May it go for `st` now: you knocked out, or, as far as it knows, far from it (40 m), and
  // no other Genius already going for one that way.)
  const gTakeNow = (e, st) => {
    if (gKnows(gI.down, e)) return true;
    const k = gWhere(e);
    return k.ago < 10 && flatDist(k, st) > 40 && !foes.some(o => o !== e && o.state === 'up' && o.mode === 'gtake'); // (one at a time, when you're only far off)
  };
  const gObjective = e => {
    if (!castle || tdm) return null;
    const mine = st => (capture ? st.owner !== 'enemy' : st.owner === 'player');
    const a = gI.atStack;
    if (a && gKnows(a, e) && now - a.last < 8 && e.role !== 'capture' && flatDist(e, a.st) < 70 && !gKnows(gI.down, e)) {
      if (!e.gDef || e.gDef.st !== a.st) {
        const list = (guardSpots[d.stacks.indexOf(a.st)] || []).filter(n => flatDist(n, a.st) > 3);
        let pick = null;
        for (let k = 0; k < 14 && !pick && list.length; k++) {
          const n = anyOf(list);
          if (e.gDown && (e.gDown[gKey(n.x, n.y, n.z)] || 0) >= 1.5) continue;
          const eye = [n.x, n.y + 1.7, n.z], to = [a.st.x, a.st.y + 1.5, a.st.z], v = CS_VEC.add(to, eye, -1), l = Math.hypot(...v) || 1;
          if (csRay(eye, CS_VEC.scale(v, 1 / l), solids).t >= l - 0.8) pick = n;
        }
        pick = pick || anyOf(list) || a.st;
        e.gDef = { x: pick.x, y: pick.y, z: pick.z, hold: true, st: a.st };
      }
      e.mode = 'gdef'; return e.gDef;
    }
    e.gDef = null;
    if (e.mode === 'gtake' && e.goal && e.goal.stack && mine(e.goal.stack) && (gKnows(gI.down, e) || gWhere(e).ago > 3 || flatDist(gWhere(e), e.goal.stack) > 25)) return e.goal; // (on with it, unless you're coming)
    if ((e.role === 'hunt' || e.role === 'guard') && (capture || d.rules.retake)) {
      const want = d.stacks.filter(st => mine(st) && gTakeNow(e, st));
      if (want.length) {
        const away = st => (flatDist(e, st) + 3 * Math.abs(e.y - st.y)) * (st.owner === 'player' ? 0.5 : 1);
        const st = want.reduce((b, st) => !b || away(st) < away(b) ? st : b, null), spot = anyOf(nextTo[d.stacks.indexOf(st)]);
        if (spot) { e.mode = 'gtake'; e.goal = { x: spot.x, y: spot.y, z: spot.z, hold: true, stack: st }; e.goalT = 30; return e.goal; }
      }
    }
    if (e.mode === 'gtake' || e.mode === 'gdef') { e.mode = null; e.goal = null; }
    return null;
  };
  // Where a lobbed boost comes down (flying on from where it is now): { x, y, z, t }.
  const gLanding = o => {
    const pos = o.pos.slice(), vel = o.vel.slice();
    for (let t = 0; t < 3; t += 0.04) {
      if (o.grav) vel[1] -= CS_CB.gravity * 0.04;
      const sp = Math.hypot(...vel) || 1, dir = vel.map(v => v / sp), len = sp * 0.04, hit = csRay(pos, dir, solids);
      if (hit.t <= len) { const at = CS_VEC.add(pos, dir, hit.t); return { x: at[0], y: at[1], z: at[2], t }; }
      for (let i = 0; i < 3; i++) pos[i] += dir[i] * len;
      if (o.age + t >= o.life) break;
    }
    return { x: pos[0], y: pos[1], z: pos[2], t: Math.max(0, o.life - o.age) };
  };
  // Genius, Duel: when it can't see you, to where you usually go next (a cell you use, ahead of
  // the way you were going when it last saw you), cutting you off; null to go by gSeek.
  const gCutoff = e => {
    if (e.gCutAt !== undefined && e.clock - e.gCutAt < 1) return e.gCut;
    e.gCutAt = e.clock; e.gCut = null;
    if (!genius(e)) return null;
    const k = gWhere(e), sp = Math.hypot(k.vx, k.vz);
    if (k.ago > 4 || sp < 2) return null;
    const ux = k.vx / sp, uz = k.vz / sp;
    let best = null, bestS = 1;
    for (const c of gHot(e, k, 15)) {
      const off = flatDist(c, k), ahead = off > 4 ? ((c.x - k.x) * ux + (c.z - k.z) * uz) / off : 0;
      const sc = c.score * ahead / (1 + off / 10);
      if (ahead > 0.5 && sc > bestS) { best = c; bestS = sc; }
    }
    return (e.gCut = best && { x: best.x, y: best.y, z: best.z });
  };
  // Genius, on the castle, not having seen you for a while: off to check a spot you use (most of
  // all, where it has found you hiding), or to wait with a view of one, to ambush you there.
  const gHunt = e => {
    const h = e.gHunt;
    if (h && e.clock < h.until && !(h.check && there(e, h))) return h;
    if (h && h.check && there(e, h)) { (e.gChecked = e.gChecked || {})[h.key] = e.clock; e.gHunt = { ...h, check: false, hold: true, until: e.clock + 1.5 }; return e.gHunt; }
    e.gHunt = null;
    if (e.clock < (e.gHuntNext || 0)) return null;
    e.gHuntNext = e.clock + 2;
    const hot = gHot(e, e, 1e9).filter(c => !(e.gChecked && e.clock - (e.gChecked[c.key] ?? -99) < 40) && !(e.team !== 'player' && inYourBase(c)) && (e.role !== 'guard' || flatDist(c, e) < 25)) // (guards: only near their stacks)
      .sort((a, b) => b.score / (1 + flatDist(b, e) / 40) - a.score / (1 + flatDist(a, e) / 40)).slice(0, 4); // (nearer ones first)
    const k0 = Math.floor(Math.random() * hot.length);
    let cell = null, node = null;
    for (let k = 0; k < hot.length && !node; k++) { cell = hot[(k0 + k) % hot.length]; node = snap(cell, cell.y); } // (one it can get to)
    if (!node) return null;
    if (Math.random() < 0.5) { // (an ambush: a spot 8 to 20 m off with a view of it)
      for (let k = 0; k < 40; k++) {
        const n = anyOf(roam), far = flatDist(n, node);
        if (far < 8 || far > 20 || inYourBase(n) || (e.gDown && (e.gDown[gKey(n.x, n.y, n.z)] || 0) >= 1.5)) continue; // (not where it keeps getting knocked out)
        const eye = [n.x, n.y + 1.7, n.z], to = [node.x, node.y + 1.2, node.z], span = Math.hypot(...CS_VEC.add(to, eye, -1)) || 1;
        if (csRay(eye, CS_VEC.norm(CS_VEC.add(to, eye, -1)), solids).t < span - 0.3) continue;
        (e.gChecked = e.gChecked || {})[cell.key] = e.clock;
        return (e.gHunt = { x: n.x, y: n.y, z: n.z, hold: true, key: cell.key, until: e.clock + flatDist(e, n) / 5 + 7 });
      }
    }
    return (e.gHunt = { x: node.x, y: node.y, z: node.z, check: true, key: cell.key, until: e.clock + flatDist(e, node) / 4 + 6 });
  };
  // Genius: whom to go after, of `list`: one it can see that its Genius teammates are already on
  // (focusing it down), or the most hurt; null when it sees none.
  const gFocus = (e, list) => {
    const eye = [e.x, e.y + csEyeY(e), e.z], side = e.team === 'player' ? allies : foes;
    let best = null, bestS = -Infinity;
    for (const t of list) {
      const far = Math.hypot(t.x - e.x, (t.y - e.y) * 1.5, t.z - e.z);
      if (far >= CS_STEALER.sight) continue;
      const to = [t.x, t.y + 1.3, t.z], span = Math.hypot(...CS_VEC.add(to, eye, -1)) || 1;
      if (csRay(eye, CS_VEC.norm(CS_VEC.add(to, eye, -1)), solids).t < span - 0.3) continue;
      const on = side.filter(o => o !== e && g3(o) && o.tgt === t).length;
      const sc = on * 10 + (1 - hpShare(t)) * 8 - far / 10;
      if (sc > bestS) { best = t; bestS = sc; }
    }
    return best;
  };
  // Each step, for the Genius bots: your habits and routes (what each one sees of you), and how
  // each should aim, time its fights and work with its Genius teammates.
  const gFrame = (dt, out) => {
    const sp = Math.hypot(p.vx || 0, p.vz || 0);
    const watching = out ? [] : foes.filter(e => genius(e) && e.state === 'up' && e.seen > 0 && (!e.tgt || e.tgt === p));
    if (!out && sp > 2) { // (a strafe: you moving one way, till you turn back)
      const ux = p.vx / sp, uz = p.vz / sp, dot = gYou.dir ? ux * gYou.dir[0] + uz * gYou.dir[1] : 0;
      if (gYou.dir && dot < -0.3) {
        if (gYou.run > 0.15 && gYou.run < 4) for (const e of watching) { const f = gMine(e).habit.flip; f[0] += gYou.run; f[1]++; }
        gYou.dir = [ux, uz]; gYou.run = 0;
      } else if (!gYou.dir || dot < 0.5) { gYou.dir = [ux, uz]; gYou.run = 0; }
      else gYou.run += dt;
      gYou.still = 0;
    } else if ((gYou.still += dt) > 0.3) { gYou.dir = null; gYou.run = 0; }
    if (!out && gYou.ground && !p.ground && (p.vy || 0) > 4 && now - gYou.shotAt < 0.6 && genius(gYou.shotBy)) { gMine(gYou.shotBy).habit.jumpShot[1]++; gYou.shotAt = -9; }
    gYou.ground = !!p.ground;
    // Routes: where it sees you, and where it finds you again.
    if (gMap && !out) {
      const key = gKey(p.x, p.y, p.z);
      for (const e of foes) {
        if (!genius(e) || e.state !== 'up') continue;
        const heat = (gMine(e).heat[gMap] = gMine(e).heat[gMap] || {}), c = (heat[key] = heat[key] || [0, 0]);
        if (e.seen > 0 && (!e.tgt || e.tgt === p)) { c[0] += dt; if ((e.gUnseen || 0) > 4) c[1]++; e.gUnseen = 0; }
        else e.gUnseen = (e.gUnseen || 0) + dt;
      }
    }
    // What they know (see gI): callouts arriving, your health as far as they can tell (down by
    // the hits they see land, up only by healing they see), you knocked out, at a stack, your
    // footsteps (Duel; the castle's are below), and a reload they missed (quiet a while: you
    // probably did).
    for (let i = gCalls.length - 1; i >= 0; i--) {
      const c = gCalls[i];
      if (now < c.at) continue;
      gCalls.splice(i, 1);
      if (c.to.state !== 'up' || (c.to.lastSeen !== undefined && c.to.clock - c.to.lastSeen < G_CALL)) continue; // (it knows better already)
      hint(c.to, c.pos, 2, true); c.to.lastVX = c.vx; c.to.lastVZ = c.vz;
    }
    const full = maxHp();
    if (d.downT > 0) { gI.hp = full; if (!gI.down) gI.down = { t: now, by: [] }; }
    else {
      gI.down = null;
      const was = gI.hpWas ?? d.myHp, dd = d.myHp - was;
      gI.hp = gI.hp ?? full;
      if (dd < 0) gI.hp += dd; else if (dd > 0 && foes.some(gLooks)) gI.hp += dd;
      gI.hp = Math.max(1, Math.min(full, gI.hp));
    }
    gI.hpWas = d.myHp;
    if (gI.shots > 0 && now - gI.lastShot > reloadTime() + 2) gI.shots = 0;
    if (fight && !out && p.ground && !p.crouch && sp > 2.5 && (gI.step -= dt) <= 0) { gI.step = 0.5; noise(p, (p.slide ? 10 : 7) * (csHas(d, 'quiet') ? 0.5 : 1), 1.5); }
    if (castle && !out && !tdm) for (const e of watching) { // (seen at one of their stacks or flags)
      const st = d.stacks.find(st => st.owner !== 'player' && flatDist(st, p) < CS_STEALER.reach + 1 && Math.abs(st.y - p.y) < 3);
      if (st) { gAtStack(st, [e]); break; }
    }
    // Your Card Bursts and Card Hurricanes: a Genius enemy that sees one coming gets out from
    // under it (e.gEvade, see csStepEnemy); and out of a Card Hurricane it sees.
    for (const o of thrown) {
      if (o.team !== 'player' || o.done || (o.id !== 'burst' && o.id !== 'hurricane')) continue;
      if (!o.gLand || now - o.gLandAt > 0.15) { o.gLand = o.stuck ? { x: o.pos[0], y: o.pos[1], z: o.pos[2], t: 0 } : gLanding(o); o.gLandAt = now; }
      const L = o.gLand, R = CS_CB[o.id].radius + 1.2, T = (o.stuck ? o.wait || 0 : L.t) + (o.id === 'burst' && !o.stuck ? CS_CB.burst.fuse : 0) + 0.3;
      for (const e of foes) {
        if (!genius(e) || e.state !== 'up' || Math.hypot(e.x - L.x, e.z - L.z) > R + 1 || Math.abs(e.y - L.y) > 3) continue;
        const eye = [e.x, e.y + csEyeY(e), e.z], v = CS_VEC.add(o.pos, eye, -1), l = Math.hypot(...v) || 1;
        if (l > 45 || csRay(eye, CS_VEC.scale(v, 1 / l), solids).t < l - 0.3) continue; // (it has to see it)
        e.gEvade = { x: L.x, z: L.z, r: R, t: o.id === 'hurricane' ? T + CS_CB.hurricane.time : T };
      }
    }
    for (const st of storms) {
      if (st.heal || st.team === 'enemy') continue;
      for (const e of foes) if (genius(e) && e.state === 'up' && !e.gEvade && Math.hypot(e.x - st.x, e.z - st.z) < CS_CB.hurricane.radius + 1 && Math.abs(e.y - st.y) < 2.5) e.gEvade = { x: st.x, z: st.z, r: CS_CB.hurricane.radius + 1.2, t: st.left };
    }
    // Aim (at you), timing, and what it can tell about its target.
    const floor = groundBelow([p.x, p.y + 0.05, p.z]);
    const youWeak = e => gYouReload(e) || gYouLow() || hpShare(p) < 0.35 || gYouAbility(e); // (only what it knows: see gI)
    const look = [Math.sin(d.yaw) * Math.cos(d.pitch), Math.sin(d.pitch), -Math.cos(d.yaw) * Math.cos(d.pitch)], eyeY = p.y + (p.eyeH || CS_EYE);
    const bots = foes.concat(allies).filter(g3);
    for (const e of bots) {
      const t = e.team === 'player' ? e.tgt : (e.tgt || (out ? null : p));
      const atYou = t === p && !out;
      const S = e.gS;
      if (atYou && S && genius(e)) {
        const f = S.habit.flip, j = S.habit.jumpShot;
        e.gLead = { run: f[1] >= 3 ? f[0] / f[1] : 2, since: gYou.run, jump: j[0] >= 4 ? j[1] / j[0] : 0, floor };
      } else e.gLead = null;
      const to = atYou ? [p.x - e.x, eyeY - (e.y + 1.1), p.z - e.z] : null, toL = to && Math.hypot(...to);
      const seeing = e.seen > 0; // (what you're doing right now: only while it sees you)
      e.gSense = !t ? null : atYou
        ? { reload: gYouReload(e), low: gYouLow(), still: seeing && sp < 1.5 && p.ground, aimed: seeing && toL > 0 && CS_VEC.dot(look, to) / toL < -Math.cos(0.08) }
        : { reload: t.reloadUntil > t.clock, still: Math.hypot(t.mvx || 0, t.mvz || 0) < 1.5 };
      const hurt = 1 - hpShare(e), tHurt = t ? 1 - hpShare(t) : 0;
      e.gTiming = e.reloadUntil > e.clock || (hurt > 0.6 && hurt > tHurt + 0.15) ? 'back'
        : t && hurt < 0.6 && (atYou ? youWeak(e) : t.reloadUntil > t.clock || hpShare(t) < 0.35) ? 'push' : null;
      // Sneaking up: it sees you, you haven't seen it (no fight for a while), your back is turned:
      // it creeps in close before it throws (see csStepEnemy). You turn its way while it's still
      // far: into cover, to wait for you to look away again.
      if (atYou && genius(e) && seeing && toL > 0) {
        const away = CS_VEC.dot(look, to) / toL > -0.26, calm = now - (e.gEng ?? -99) > 4 && !(e.shotT > 0), far = flatDist(e, p);
        if (e.gSneak) { if (!away || !calm || far < 9 || hurt > 0.5) { e.gSneak = false; if (!away && calm && far > 14) e.gDuck = true; e.gEng = now; } }
        else if (away && calm && far > 11 && hurt < 0.5 && !e.cover && !e.gQuiet) e.gSneak = true;
      } else e.gSneak = false;
    }
    // Teamwork: one pushes while a Genius teammate backs off (drawing the fire); two or more on
    // one target come at it from different sides; a Card Wall goes up for a hurt teammate under
    // fire.
    for (const e of bots) {
      const mates = bots.filter(o => o !== e && o.team === e.team);
      if (!e.gTiming && 1 - hpShare(e) < 0.5 && mates.some(m => m.tgt === e.tgt && (m.gTiming === 'back' || m.cover))) e.gTiming = 'push';
      if (e.combat === 'wall' && e.cbCool <= 0 && !e.cbUse) {
        const m = mates.find(o => o.shotT > 0 && o.shotFrom && hpShare(o) < 0.6 && flatDist(o, e) < 10);
        if (m) {
          e.cbUse = { id: 'wall', eye: [e.x, e.y + csEyeY(e), e.z], chest: [m.x, m.y + 1.2, m.z], feet: [m.x, m.y, m.z], vel: [0, 0, 0], from: csHandAt(e), block: m.shotFrom.slice(), at: [m.x, m.y, m.z] };
          e.cbCool = CS_GENIUS_WALL.cool + Math.random() * 2; e.cbT = 0.5;
        }
      }
    }
    // Bait and crossfire: two or more Genius bots on one target: one (the healthiest that sees
    // it) takes it on from the front, drawing its attention, while the others get round to its
    // sides, quietly (e.gQuiet: no throws till they're there), to catch it from two angles.
    // (After you: where they know you are, not where you are.)
    if ((gFrame.flankIn = (gFrame.flankIn || 0) - dt) <= 0) {
      gFrame.flankIn = 0.5;
      const was = new Set(bots.filter(e => e.gRole === 'flank'));
      for (const e of bots) { e.gFlank = null; e.gRole = null; }
      const groups = new Map();
      for (const e of bots) {
        const t = e.team === 'player' ? e.tgt : e.tgt || p;
        const knows = t === p ? !out && e.lastSeen !== undefined && e.clock - e.lastSeen < 3 : e.seen > 0;
        if (t && knows) { if (!groups.has(t)) groups.set(t, []); groups.get(t).push(e); }
      }
      const A = (solids.size || CS_ARENA) - 1.5, cl = v => Math.max(-A, Math.min(A, v));
      for (const [t, list] of groups) for (const team of ['enemy', 'player']) {
        const g = list.filter(e => e.team === team);
        if (g.length < 2) continue;
        const at = t === p ? g.map(gWhere).reduce((a, b) => (b.ago < a.ago ? b : a)) : t;
        const bait = g.reduce((a, b) => ((b.seen > 0) - (a.seen > 0) || hpShare(b) - hpShare(a)) > 0 ? b : a);
        bait.gRole = 'bait';
        const ang = e => Math.atan2(e.x - at.x, e.z - at.z), front = ang(bait);
        let side = 1;
        g.filter(e => e !== bait).sort((a, b) => Math.abs(csAngle(ang(a) - front)) - Math.abs(csAngle(ang(b) - front))).forEach((e, i) => {
          if (i === 0) side = csAngle(ang(e) - front) >= 0 ? 1 : -1; // (the first to the side it's nearer)
          const a = front + side * (i < 2 ? 1.6 : 2.4), r = Math.max(6, Math.min(16, e.gRange || flatDist(e, at)));
          let slot = { x: cl(at.x + Math.sin(a) * r), y: at.y ?? e.y, z: cl(at.z + Math.cos(a) * r) };
          if (team === 'enemy' && nav) { const n = snap(slot, slot.y + 0.3); if (n) slot = { x: n.x, y: n.y, z: n.z }; }
          e.gFlank = slot; e.gRole = 'flank'; side = -side;
          if (team === 'enemy' && t === p && !was.has(e) && !(e.gQuietDone > now - 10)) { e.gQuiet = true; e.gQuietT = 0; }
        });
      }
    }
    for (const e of bots) { // (quiet till it's there, or seen to, or shot at, or the bait's in trouble: then the crossfire)
      if (!e.gQuiet) continue;
      const bait = bots.find(b => b.gRole === 'bait' && b.team === e.team && b.tgt === e.tgt);
      if (e.gRole !== 'flank' || !e.gFlank || flatDist(e, e.gFlank) < 3 || (e.gQuietT += dt) > 8 || e.shotT > 0 || (e.gSense && e.gSense.aimed) || 1 - hpShare(e) > 0.5 || !bait || 1 - hpShare(bait) > 0.5) { e.gQuiet = false; e.gQuietDone = now; }
    }
  };
  const upFoes = () => foes.filter(e => e.state === 'up');
  // Team Deathmatch: whom each fighter goes after: the nearest of `list` it can see (within
  // sight, not through walls), or null. And the shape csStepEnemy aims at (with which way it's going).
  const pickTarget = (e, list) => {
    let best = null, bestD = CS_STEALER.sight;
    const eye = [e.x, e.y + csEyeY(e), e.z];
    for (const t of list) {
      const far = Math.hypot(t.x - e.x, (t.y - e.y) * 1.5, t.z - e.z);
      if (far >= bestD) continue;
      const to = [t.x, t.y + 1.3, t.z], span = Math.hypot(to[0] - eye[0], to[1] - eye[1], to[2] - eye[2]) || 1;
      if (csRay(eye, CS_VEC.norm(CS_VEC.add(to, eye, -1)), solids).t >= span - 0.3) { best = t; bestD = far; }
    }
    return best;
  };
  const bodyOf = t => t === p ? p : { x: t.x, y: t.y, z: t.z, vx: t.mvx || 0, vz: t.mvz || 0, eyeH: csSize(t) > 1 ? CS_EYE * csSize(t) : undefined }; // (aimed at its chest: a juggernaut's is higher)
  const nearestOf = (e, list) => list.reduce((best, t) => !best || flatDist(e, t) < flatDist(e, best) ? t : best, null);

  // ---- Bot tags (see CS_TAGS): where a bot goes when it can't see its target ----
  // Its teammates still up (your teammates' include you), each with whom they're fighting (busy).
  const matesOf = e => {
    const side = e.team === 'player' ? allies : foes;
    const list = side.filter(o => o !== e && o.state === 'up').map(o => ({ ref: o, x: o.x, y: o.y, z: o.z, hp: o.hp, max: o.max, busy: o.seen > 0.3 ? o.tgt || (d.downT > 0 ? null : p) : null }));
    if (e.team === 'player' && !(d.downT > 0)) list.push({ ref: p, x: p.x, y: p.y, z: p.z, hp: d.myHp, max: maxHp(), busy: null });
    return list;
  };
  const lurkSpots = fight ? csNavReach(nav, { x: CS_FIGHT_ENEMY.x, y: 0, z: CS_FIGHT_ENEMY.z }) : castle ? roam : [];
  // Expert: a higher spot near e (a little way off, that it can walk to) with a view of t, or null.
  const perchFor = (e, t) => {
    let best = null, bestScore = -Infinity;
    for (let k = 0; k < 40 && lurkSpots.length; k++) {
      const n = anyOf(lurkSpots), off = flatDist(n, e), up = n.y - e.y;
      if (off < 2 || off > 12 || up < 1.2 || up > 7 || (castle && e.team !== 'player' && inYourBase(n))) continue;
      const eye = [n.x, n.y + csEyeY(e), n.z], to = [t.x, t.y + 1.2, t.z], span = Math.hypot(...CS_VEC.add(to, eye, -1)) || 1;
      if (csRay(eye, CS_VEC.norm(CS_VEC.add(to, eye, -1)), solids).t < span - 0.3) continue;
      const score = up - off * 0.3 + Math.random();
      if (score > bestScore) { bestScore = score; best = n; }
    }
    return best ? { x: best.x, y: best.y, z: best.z, hold: true, until: e.clock + 6 } : null;
  };
  // Where its tag sends it (tgt: whom it's after: you or a bot; null: no one), or null to do what
  // the mode has it do (in Duel: go at its target; on the castle: its role).
  const tagGoal = (e, tgt) => {
    const hurt = e.max ? 1 - e.hp / e.max : 0, t = tgt ? bodyOf(tgt) : null, mates = matesOf(e);
    const ago = e.lastSeen === undefined ? Infinity : e.clock - e.lastSeen;
    // Where it thinks its target is: Duel's bots always know (but Genius, after you); on the
    // castle, where it last saw it.
    const lvl = csLevel(e), gk = fight && genius(e) && tgt === p ? gWhere(e) : null;
    const at = !t ? null : gk ? (gk.ago < 25 ? { x: gk.x, y: gk.y, z: gk.z } : null) : fight ? t : ago < (lvl && e.tag === 'aggressive' ? 45 : 25) ? { x: e.lastX, y: e.lastY ?? t.y, z: e.lastZ } : null; // (skilled aggressive: remembers longer)
    // Skilled and up: a healthy safe bot plays as an aggressive one.
    const tag = e.tag === 'objective' && !mates.length ? 'between' : lvl && e.tag === 'safe' && hurt < 0.3 ? 'aggressive' : e.tag; // (a team player with no team: in between)
    if (tag === 'aggressive' && lvl && at) {
      // Skilled aggressive: heads where its target is going (where it was, plus the way it was
      // moving, for a moment), cutting it off rather than trailing it.
      const vx = fight && !gk ? t.vx || 0 : e.lastVX || 0, vz = fight && !gk ? t.vz || 0 : e.lastVZ || 0, ahead = Math.min(1.2, flatDist(e, at) / 12);
      const A = (solids.size || CS_ARENA) - 1, cl = v => Math.max(-A, Math.min(A, v));
      return flatDist(e, at) > 5 ? { x: cl(at.x + vx * ahead), y: at.y, z: cl(at.z + vz * ahead) } : null;
    }
    if (tag === 'safe' || tag === 'between') {
      if (hurt > (tag === 'safe' ? (lvl ? 0.45 : 0.5) : 0.65)) { // (skilled safe: off to heal a little sooner)
        // Below half: healing (a health pack near, on the castle; Healing Whirls: csStepEnemy), or
        // out of sight of its target, in cover away from it, for a while.
        const pk = castle ? d.packs.filter(k => flatDist(k, e) < 40 && Math.abs(k.y - e.y) < 3).sort((a, b) => flatDist(a, e) - flatDist(b, e))[0] : null;
        if (pk) return { x: pk.x, y: pk.y, z: pk.z };
        if (at) {
          if (!e.hide || e.clock > e.hide.until) {
            // (Cover it can peek out of to shoot back: it fights on from there, see csStepEnemy.)
            const pc = csFindCover(e, [at.x, at.y + 1.5, at.z], at, solids, true, true, lvl === 3);
            if (pc) { e.cover = { ...pc, t: 0, held: 0, hold: true, cover: true, stay: 8 }; e.hide = { ...pc, hold: true, until: e.clock + 8 }; return e.cover; }
            const c = csFindCover(e, [at.x, at.y + 1.5, at.z], at, solids, true, false, lvl === 3);
            e.hide = { ...(c || { x: e.x, y: e.y, z: e.z }), hold: true, until: e.clock + (c ? 8 : 3) };
          }
          return e.cover && e.cover.peek ? e.cover : e.hide;
        }
      }
      // Hurt a bit: it waits where it is for its target to come (for a while) rather than going after it.
      if (hurt > (tag === 'safe' ? (lvl ? 0.3 : 0.25) : 0.5) && ago < 15) return { x: e.x, y: e.y, z: e.z, hold: true };
      return null;
    }
    if (tag === 'objective') { // (a team player: with whoever's fighting, or with the nearest teammate)
      const fighting = mates.find(m => m.busy);
      if (fighting) { const b = bodyOf(fighting.busy); return { x: b.x, y: b.y, z: b.z }; }
      const m = nearestOf(e, mates);
      return flatDist(e, m) > 7 ? { x: m.x, y: m.y, z: m.z } : null;
    }
    if (tag === 'support') { // (a few meters behind the teammate that needs it most: hurt, in a fight, near)
      if (!mates.length) return null;
      const need = m => (1 - m.hp / m.max) * 2 + (m.busy ? 1 : 0) - flatDist(e, m) / 30;
      const m = mates.reduce((a, b) => need(b) > need(a) ? b : a);
      const from = m.busy ? bodyOf(m.busy) : at;
      if (!from) return flatDist(e, m) > 4 ? { x: m.x, y: m.y, z: m.z } : { x: e.x, y: e.y, z: e.z, hold: true };
      const dx = m.x - from.x, dz = m.z - from.z, l = Math.hypot(dx, dz) || 1;
      const spot = { x: m.x + dx / l * 3, y: m.y, z: m.z + dz / l * 3 };
      return flatDist(e, spot) < 1.5 ? { ...spot, hold: true } : spot;
    }
    if (tag === 'flanker' && at) { // (round to its target's side, a little behind, before going in)
      const fy = tgt === p ? d.yaw : tgt.yaw || 0, fx = Math.sin(fy), fz = -Math.cos(fy);
      const ox = e.x - at.x, oz = e.z - at.z, ol = Math.hypot(ox, oz) || 1;
      if ((ox * fx + oz * fz) / ol < 0.35 || ol < 7) return null; // (already off to its side or behind, or close: in it goes)
      if (!e.flankSide) e.flankSide = Math.random() < 0.5 ? 1 : -1;
      const A = (solids.size || CS_ARENA) - 1.5, cl = v => Math.max(-A, Math.min(A, v));
      const wide = lvl ? 14 : 11; // (skilled: circles wider)
      const spot = { x: cl(at.x - fz * e.flankSide * wide - fx * 3), y: at.y, z: cl(at.z + fx * e.flankSide * wide - fz * 3) };
      return flatDist(e, spot) < 2.5 ? null : spot;
    }
    if (tag === 'lurker' && lurkSpots.length) { // (a spot with a view, 10 to 30 m from where its target is, or was)
      if (!e.lurk || e.clock > e.lurk.until || (e.underFire > 0 && e.clock - e.lurk.at > (lvl ? 1 : 2))) {
        const around = at || (castle && d.stacks.length ? anyOf(d.stacks) : e);
        let best = null, bestScore = -Infinity;
        for (let k = 0; k < 60; k++) {
          const n = anyOf(lurkSpots), far = flatDist(n, around);
          if (far < 10 || far > 30 || (castle && e.team !== 'player' && inYourBase(n))) continue;
          const eye = [n.x, n.y + 1.7, n.z], to = [around.x, (around.y || 0) + 1.2, around.z], span = Math.hypot(...CS_VEC.add(to, eye, -1)) || 1;
          const view = csRay(eye, CS_VEC.norm(CS_VEC.add(to, eye, -1)), solids).t >= span - 0.3;
          const score = n.y * 1.5 + (view ? 8 : 0) - Math.abs(far - 18) * 0.2 + Math.random() * 2;
          if (score > bestScore) { bestScore = score; best = n; }
        }
        e.lurk = { ...(best || { x: e.x, y: e.y, z: e.z }), hold: true, until: e.clock + (best ? (lvl ? 12 + Math.random() * 6 : 20 + Math.random() * 10) : 4), at: e.clock }; // (skilled: moves on sooner)
      }
      return e.lurk;
    }
    return null;
  };
  // Support: its Healing Whirl lobbed onto a hurt teammate near it.
  const supportHeal = e => {
    if ((e.tag !== 'support' && csLevel(e) !== 3) || e.combat !== 'heal' || e.cbCool > 0 || e.cbUse || e.clock < 2) return; // (Genius bots heal their teammates too)
    const m = matesOf(e).find(m => m.hp < m.max * 0.6 && flatDist(m, e) < 10 && Math.abs(m.y - e.y) < 2);
    if (!m) return;
    e.cbUse = { id: 'heal', eye: [e.x, e.y + csEyeY(e), e.z], chest: [m.x, m.y + 1.2, m.z], feet: [m.x, m.y, m.z], vel: [0, 0, 0], from: csHandAt(e), onto: true };
    e.cbCool = csCombat('heal').cooldown + Math.random() * 4;
  };

  // A green "+35" where a health pack was picked up.
  const healNumber = (amount, at) => {
    const el = h('div', { className: 'cs-dmg heal' }, `+${amount}`);
    wrap.append(el);
    numbers.push({ el, at, born: now });
  };

  // ---- damage numbers ----
  // A damage number where a hit landed, shown at once (placed now, not on the next frame).
  let lastView = null; // the last frame's view-projection and size, to place it with
  const showHit = head => {
    hitMark.hidden = false;
    hitMark.classList.toggle('head', head);
    hitMark.classList.remove('on'); void hitMark.offsetWidth; hitMark.classList.add('on'); // (restart the fade)
    clearTimeout(hitMark.timer);
    hitMark.timer = setTimeout(() => { hitMark.hidden = true; }, 320);
  };
  // The kill effect, where someone you knocked out stood (feet at `at`), `dir` the way your card
  // went: the class's chosen one (see KILL_EFFECTS), or `id` (a preview).
  const ring = (at, gold = false) => {
    const el = h('div', { className: 'cs-kill-ring' + (gold ? ' gold' : '') });
    const s = lastView && csProject(lastView.vp, at, lastView.w, lastView.h);
    el.hidden = !s;
    if (s) el.style.transform = `translate(${s.x}px, ${s.y}px)`;
    wrap.append(el);
    numbers.push({ el, at, born: now, life: 600, rise: 0, center: false });
  };
  const GOLD = [1, 0.78, 0.25];
  // On the screen, as the kill effect plays out there: Card Burst's golden glow round the edges
  // with a shine pouring up; Card Cyclone's cards fluttering down from the top; Royal Flush's five
  // gold cards appearing at the top, fanning out and bursting into golden light. Short and bold.
  // (With reduced motion: the glow, for any.)
  const cardArt = {};
  const cardUrl = hex => cardArt[hex] || (cardArt[hex] = (() => {
    const c = document.createElement('canvas'); c.width = CS_CARD_W; c.height = CS_CARD_H;
    csPaintCardBack(c.getContext('2d'), 0, 0, hex); return c.toDataURL();
  })());
  const screenFx = id => {
    if ((id !== 'cyclone' && id !== 'royal') || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      killVig.classList.remove('on'); void killVig.offsetWidth; killVig.classList.add('on'); // (restart it)
      return;
    }
    const layer = h('div', { className: 'cs-kill-screen', 'aria-hidden': 'true' });
    wrap.append(layer);
    setTimeout(() => layer.remove(), 1700);
    const W = layer.clientWidth || 800, H = layer.clientHeight || 600;
    if (id === 'cyclone') {
      const url = `url(${cardUrl(accentHex)})`;
      for (let i = 0; i < 18; i++) {
        const el = h('div', { className: 'cs-kill-card' });
        el.style.backgroundImage = url;
        el.style.left = `${3 + (i + Math.random()) / 18 * 94}%`;
        layer.append(el);
        const sway = (Math.random() - 0.5) * W * 0.12, r0 = Math.random() * 360, spin = (Math.random() < 0.5 ? -1 : 1) * (300 + Math.random() * 360), s = 0.75 + Math.random() * 0.5;
        el.animate([
          { transform: `translate(0, -${H * 0.12}px) rotate(${r0}deg) rotateY(0deg) scale(${s})`, opacity: 1 },
          { transform: `translate(${sway}px, ${H * 0.45}px) rotate(${r0 + spin / 2}deg) rotateY(180deg) scale(${s})`, opacity: 1, offset: 0.5 },
          { transform: `translate(${-sway * 0.5}px, ${H * 1.05}px) rotate(${r0 + spin}deg) rotateY(360deg) scale(${s})`, opacity: 0 },
        ], { duration: 900 + Math.random() * 500, delay: Math.random() * 220, easing: 'cubic-bezier(0.35, 0.05, 0.65, 1)', fill: 'backwards' });
      }
      return;
    }
    // Royal Flush: big gold cards fan out at the top and burst into golden light, with the
    // screen's edges glowing gold and sparks flying far out.
    const edge = h('div', { className: 'cs-kill-edge' });
    layer.append(edge);
    edge.animate([
      { opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0.7, offset: 0.4 }, { opacity: 1, offset: 0.5 }, { opacity: 0 },
    ], { duration: 1300, easing: 'ease-out', fill: 'forwards' });
    const fan = h('div', { className: 'cs-kill-fan' }), url = `url(${cardUrl('#e3ad2b')})`;
    layer.append(fan);
    for (let i = 0; i < 5; i++) {
      const el = h('div', {}), a = (i - 2) * 20;
      el.style.backgroundImage = url;
      fan.append(el);
      el.animate([
        { transform: 'translateY(60%) rotate(0deg) scale(0.4)', opacity: 0, filter: 'brightness(1) drop-shadow(0 0 0 rgba(255, 200, 60, 0))' },
        { transform: `rotate(${a}deg) scale(1.08)`, opacity: 1, filter: 'brightness(1.1) drop-shadow(0 0 10px rgba(255, 200, 60, 0.9))', offset: 0.3 },
        { transform: `rotate(${a}deg) scale(1)`, opacity: 1, filter: 'brightness(1.3) drop-shadow(0 0 14px rgba(255, 200, 60, 1))', offset: 0.55 },
        { transform: `translateY(-30%) rotate(${a * 1.6}deg) scale(1.9)`, opacity: 0, filter: 'brightness(3.5) drop-shadow(0 0 24px rgba(255, 220, 120, 1))' },
      ], { duration: 760, delay: Math.abs(i - 2) * 30, easing: 'ease-out', fill: 'both' });
    }
    const flash = h('div', { className: 'cs-kill-flash' });
    layer.append(flash);
    flash.animate([
      { transform: 'translate(-50%, -50%) scale(0.2)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(0.2)', opacity: 0, offset: 0.45 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.6 },
      { transform: 'translate(-50%, -50%) scale(1.7)', opacity: 0 },
    ], { duration: 1100, easing: 'ease-out', fill: 'forwards' });
    const tint = h('div', { className: 'cs-kill-tint' }); // (the whole screen flashes gold as it bursts)
    layer.append(tint);
    tint.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: 1000, easing: 'ease-out', fill: 'forwards' });
    for (let i = 0; i < 30; i++) {
      const el = h('div', { className: 'cs-kill-spark' + (i % 3 ? '' : ' big') }), a = i / 30 * Math.PI * 2 + Math.random() * 0.25, r = Math.min(W, H) * (0.25 + Math.random() * 0.3);
      layer.append(el);
      el.animate([
        { transform: 'translate(-50%, -50%) scale(1.2)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(1.2)', opacity: 1, offset: 0.01 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * r * 1.3}px), calc(-50% + ${Math.abs(Math.sin(a)) * r + Math.sin(a) * r * 0.25}px)) scale(0.3)`, opacity: 0 },
      ], { duration: 700, delay: 480 + Math.random() * 60, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)', fill: 'both' });
    }
  };
  const killFx = (at, dir, id = Cardency.killEffectOf(playClass)) => {
    screenFx(id);
    const chest = [at[0], at[1] + 1.2, at[2]];
    const flat = CS_VEC.norm([dir[0], 0, dir[2]]);
    if (id === 'cyclone') {
      // Card Cyclone: cards whirl up around where it stood, the circle widening, then blow away.
      for (let i = 0; i < 26; i++) {
        const a0 = i / 26 * Math.PI * 2, rise = 2.6 + Math.random() * 1.2, delay = Math.random() * 0.25;
        addCard(chest, chest, [0, 1, 0], null, 1, a0, null, 'single');
        Object.assign(cards[cards.length - 1], { dur: 1.2 + delay, path: t => {
          const k = Math.max(0, (t * (1.2 + delay) - delay) / 1.2), a = a0 + k * Math.PI * 5, r = 0.35 + k * 1.3;
          return [at[0] + Math.cos(a) * r + flat[0] * k * k * 2, at[1] + 0.2 + k * rise, at[2] + Math.sin(a) * r + flat[2] * k * k * 2];
        } });
      }
      return;
    }
    if (id === 'royal') {
      // Royal Flush: five gold cards rise and fan out facing you, hold a moment, then go;
      // gold sparks burst out and a gold ring flashes.
      const side = [-flat[2], 0, flat[0]], yaw = Math.atan2(-flat[0], flat[2]);
      for (let i = 0; i < 5; i++) {
        const fan = (i - 2) * 0.32;
        addCard(chest, chest, [0, 1, 0], null, 1, yaw, GOLD, 'single');
        Object.assign(cards[cards.length - 1], { dur: 1.4, still: true, tilt: Math.PI / 2 - 0.1, roll: fan, path: t => {
          const k = Math.min(1, t / 0.35), e = 1 - (1 - k) * (1 - k);
          return [chest[0] + side[0] * Math.sin(fan) * 0.9 * e - flat[0] * 0.05 * i, chest[1] + 0.5 * e + Math.cos(fan) * 0.25 * e, chest[2] + side[2] * Math.sin(fan) * 0.9 * e - flat[2] * 0.05 * i];
        } });
      }
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2;
        addCard(chest, [chest[0] + Math.cos(a) * 1.6, chest[1] + 0.3 + (i % 3) * 0.4, chest[2] + Math.sin(a) * 1.6], [0, 1, 0], null, 7, a, GOLD, 'single');
      }
      ring(chest, true);
      return;
    }
    // Card Burst (the default): cards burst out; some fly up and away (and vanish), the rest
    // land around and stick a while; and a ring flashes out at its chest.
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2, up = i < 10;
      const r = up ? 1.2 + Math.random() * 1.6 : 0.8 + Math.random() * 2.2;
      const to = up ? [chest[0] + Math.cos(a) * r + dir[0] * 0.8, chest[1] + 0.8 + Math.random() * 1.4, chest[2] + Math.sin(a) * r + dir[2] * 0.8]
        : [at[0] + Math.cos(a) * r + dir[0] * 0.6, at[1] + 0.01, at[2] + Math.sin(a) * r + dir[2] * 0.6];
      addCard(chest, to, CS_VEC.norm(CS_VEC.add(to, chest, -1)), up ? null : 'solid', 5 + Math.random() * 4, a, null, 'single');
    }
    ring(chest);
  };
  // A preview from the Cosmetics menu: the menu steps aside while it plays 6 m in front of you.
  const previewFx = id => {
    const fwd = [Math.sin(d.yaw), 0, -Math.cos(d.yaw)], at = [p.x + fwd[0] * 6, p.y, p.z + fwd[2] * 6];
    const hit = csRay([p.x, p.y + 1, p.z], fwd, solids); // (nearer, if a wall is closer)
    if (hit.t < 6.5) { at[0] = p.x + fwd[0] * Math.max(2, hit.t - 1.5); at[2] = p.z + fwd[2] * Math.max(2, hit.t - 1.5); }
    menu.classList.add('previewing');
    killFx(at, fwd, id);
    clearTimeout(menu.previewT);
    menu.previewT = setTimeout(() => menu.classList.remove('previewing'), 1700);
  };
  // The same x, small, on the target where the card hit (placed each frame like the numbers).
  const markHit = (at, head) => {
    const el = h('div', { className: 'cs-hitmark body on' + (head ? ' head' : '') }, ...[0, 1, 2, 3].map(i => h('span', { className: `hm-${i}` })));
    const s = lastView && csProject(lastView.vp, at, lastView.w, lastView.h);
    el.hidden = !s;
    if (s) el.style.transform = `translate(${s.x}px, ${s.y}px)`;
    wrap.append(el);
    numbers.push({ el, at, born: now, life: 350, rise: 0, center: false });
  };
  const damageNumber = (amount, at, big, head = false) => {
    const el = h('div', { className: 'cs-dmg' + (big ? ' big' : '') + (head ? ' head' : '') }, String(amount));
    const n = { el, at: CS_VEC.add(at, [(Math.random() - 0.5) * 0.3, 0.1, 0]), born: now };
    const s = lastView && csProject(lastView.vp, n.at, lastView.w, lastView.h);
    el.hidden = !s;
    if (s) el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    wrap.append(el);
    numbers.push(n);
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
    const zoomed = 1 / (1 + (zoomOf(klass()) - 1) * zoom); // slower when zoomed in
    const s = base * settings.sens * (zoom > 0 ? zoomed * settings.scopedSens : 1);
    d.yaw += dx * s;
    d.pitch = Math.max(-1.5, Math.min(1.5, d.pitch - dy * s * (settings.invert ? -1 : 1)));
  };

  // ---- keyboard ----
  const playing = () => document.pointerLockElement === canvas || wrap.contains(document.activeElement) || wrap.classList.contains('expanded');
  const onKeyDown = e => {
    if (!playing() || document.querySelector('.overlay')) return;
    if (e.key !== 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) lockMouse(); // lost the mouse while playing: take it back
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.key !== 'Escape') return;
    if (e.key === 'Escape') {
      if (d.menu === 'end') return;
      if (d.menu === 'warmup') { e.preventDefault(); cancelWarmup(); return; }
      if (quiz && !d.menu) { e.preventDefault(); if (quiz.gate) { openMenu('main'); escMenuAt = performance.now(); } else closeQuiz(); return; }
      if (performance.now() - escMenuAt < 400) return; // the same Esc already opened the menu
      if (d.menu === 'stealer-setup' || d.menu === 'capture-setup' || d.menu === 'tdm-setup' || d.menu === 'fight-setup' || d.menu === 'orb-setup') { e.preventDefault(); openMenu('play'); return; }
      if (d.menu === 'moves' || d.menu === 'cosmetics' || d.menu === 'play' || (d.menu === 'settings' && !d.mode) || (d.menu === 'class' && !d.started)) { e.preventDefault(); openMenu('main'); return; }
      if (d.menu) { e.preventDefault(); openMenu(null); return; }
      // (Esc with the mouse free opens the menu.)
      if (d.mode && document.pointerLockElement !== canvas) { e.preventDefault(); openMenu('main'); return; }
    }
    // (A key held with Cmd, Ctrl or Alt is the browser's, unless the key bound is Ctrl or Alt itself.)
    const act = e.metaKey || ((e.ctrlKey || e.altKey) && !/^(Control|Alt)/.test(e.code)) ? null : actOf(e.code);
    if (act === 'ability') { e.preventDefault(); if (!e.repeat && !d.menu) abilityPressed = true; return; } // Dash or Magic Jump
    if (act === 'reload') { e.preventDefault(); if (!d.menu && !e.repeat) startReload(); return; }
    if (act === 'aim') { e.preventDefault(); if (!d.menu) scoped = true; return; } // hold to aim down sights, like right click
    if (act === 'crouch') { e.preventDefault(); if (!e.repeat && !d.menu) crouchPressed = true; return; }
    // A flash card up (at a stack, or required ones): 1–4 answer, F flips.
    if (quiz && (!d.menu || d.menu === 'warmup') && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
      if (digit) {
        e.preventDefault();
        const i = Number(digit[1]) - 1;
        if (quiz.choices) { if (i < quiz.choices.length) answerQuiz(quiz.choices[i] === plain(quiz.card.back) ? 1 : 0, i); }
        else if (quiz.flipped && i < 2) answerQuiz(i === 0 ? 1 : 0);
        return;
      }
      if (e.code === 'KeyF') { e.preventDefault(); if (!e.repeat) flipQuiz(); return; }
    }
    if (act === 'steal' && (castle || orb) && !d.menu) { e.preventDefault(); if (!e.repeat) toggleQuiz(); return; }
    if (act === 'loadout' && d.mode && !d.over && d.menu !== 'warmup') { e.preventDefault(); if (d.menu !== 'class' && !canLoadout()) loadoutLocked(); else openMenu(d.menu === 'class' ? null : 'class'); return; }
    if (act === 'combat') { e.preventDefault(); if (!e.repeat && !d.menu && !quiz) combatPressed = true; return; } // your combat boost
    if (act === 'players' && !d.menu) { e.preventDefault(); rosterHeld = true; return; } // the player list, while held
    if (!act || !['f', 'b', 'l', 'r', 'jump'].includes(act) || d.menu) return;
    e.preventDefault();
    if (act === 'jump') { if (!e.repeat) jumpBuffer = CS_BUFFER; } else keys.add(act);
  };
  const onKeyUp = e => {
    const act = actOf(e.code);
    if (act === 'players') rosterHeld = false;
    if (act === 'aim') scoped = false;
    if (['f', 'b', 'l', 'r'].includes(act)) keys.delete(act);
  };
  const onBlur = () => { keys.clear(); firing = false; scoped = false; rosterHeld = false; };

  // ---- mouse ----
  const onMouseMove = e => {
    if (document.pointerLockElement !== canvas) return;
    turn(e.movementX, e.movementY, CS_MOUSE_SPEED);
  };
  const onLockChange = () => {
    const locked = document.pointerLockElement === canvas;
    wrap.classList.toggle('locked', locked);
    help.hidden = !coarse || locked || !!d.menu || !!quiz;
    if (!locked) { keys.clear(); firing = false; scoped = false; }
    if (locked && quiz) { freeMouse(); return; } // (a flash card is up: its answers need the mouse)
    if (locked) { freeing = false; return; }
    if (freeing || quiz) { freeing = false; return; } // the game let go of the mouse on purpose
    // While playing, the browser takes the first Esc to free the mouse (the page never sees
    // that key press), so losing the mouse that way opens the menu, as Esc should. The mouse
    // also goes when the window loses focus (switching apps or tabs); that isn't Esc, so it
    // doesn't open the menu: a click or key takes the mouse back.
    setTimeout(() => {
      if (document.pointerLockElement === canvas || !document.hasFocus() || document.hidden) return;
      if (!d.menu && !d.over && !quiz && !retired && canvas.isConnected) { openMenu('main'); escMenuAt = performance.now(); }
    }, 120);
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
    if (!d.menu && e.button === 0 && watched()) { nextWatch(); return; } // (spectating: the next teammate)
    if (d.menu || quiz) return;
    if (document.pointerLockElement === canvas) {
      if (e.button === 0) startFiring();
      else if (e.button === 2) scoped = true;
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
    if (watched()) { e.preventDefault(); nextWatch(); return; } // (spectating: the next teammate)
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
  combatBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) combatPressed = true; });
  // On a phone the scope is a toggle button.
  scopeBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) scoped = !scoped; });
  reloadBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) startReload(); });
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
    freeMouse();
  };

  // ---- the loop ----
  let last = null;
  const frame = ts => {
    if (retired || !canvas.isConnected) { retired = true; stop(); gfx.dispose(); return; } // left the game screen (or a new round's was made)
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
    const speed = (p.crouch ? CS_CROUCH_SPEED : CS_WALK) * (zoom > 0.5 ? (klass().scope ? 0.55 : 0.75) : 1) * (csSize(p) > 1 ? CS_JUG.speed : 1) * (d.ability === 'double' ? CS_DOUBLE_FAST : 1) * (csHas(d, 'quiet') ? CS_PW.quietSpeed : 1); // (Juggernaut: slower; Double Jump, Soft Step: faster) // m/s, slower while zoomed in (aiming down sights, a bit slower)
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
    p.jumpK = csHas(d, 'quiet') ? Math.sqrt(CS_PW.quietJump) : 1; // (Soft Step: 20% higher, so √1.2 the speed up)
    if (jumpBuffer > 0 && !d.menu && !d.over && !out) {
      const sliding = p.slide;
      if (csJump(p)) {
        jumpBuffer = 0; p.slide = null; p.crouch = false; // a jump ends a slide (and a crouch)
        if (sliding) {
          // A slide jump is the slide with a jump: you carry on at the slide's speed (held for a
          // moment, then fading back to a walk, faster once you land), jumping as high as usual.
          const k01 = Math.min(1, sliding.t / CS_SLIDE_S);
          const sp = CS_SLIDE_SPEED + (CS_SLIDE_END - CS_SLIDE_SPEED) * k01 * (2 - k01);
          const len = Math.hypot(wx, wz), along = len > 0.05 ? Math.max(0, (wx * sliding.x + wz * sliding.z) / len) : 0;
          const extra = Math.max(0, sp - CS_WALK * along); // (on top of the walk you're steering, if it's the same way)
          p.boost = { vx: sliding.x * extra, vz: sliding.z * extra, t: 0, dur: 1.1, hold: 0.35 };
        }
      }
      else if (d.ability === 'double' && !p.ground && !p.usedDouble && !p.dash) {
        // Double Jump: a full jump from mid air, heading wherever you steer now, at the speed you
        // had (a slide jump's, say: what's over the walk carries on, turned the new way, fading
        // as a slide jump's does). Steering nowhere, it carries on the way you were going.
        const cur = Math.hypot(p.vx || 0, p.vz || 0), l = Math.hypot(wx, wz);
        const ux = l > 0.05 ? wx / l : cur > 0.1 ? p.vx / cur : 0, uz = l > 0.05 ? wz / l : cur > 0.1 ? p.vz / cur : 0;
        const extra = Math.max(0, cur - (l > 0.05 ? speed * l : 0));
        p.boost = extra > 0.3 && (ux || uz) ? { vx: ux * extra, vz: uz * extra, t: 0, dur: 1.1, hold: 0.35 } : null;
        p.vy = CS_DOUBLE_JUMP * (p.jumpK || 1); p.usedDouble = true; jumpBuffer = 0;
      }
    }
    jumpBuffer = Math.max(0, jumpBuffer - dt);
    // Dash or Magic Jump, when off cooldown.
    abilityCool = Math.max(0, abilityCool - dt);
    if (abilityPressed && d.ability && !d.menu && !d.over && !out && abilityCool === 0 && d.ability !== 'double') {
      if (d.ability === 'dash') {
        const { f } = view();
        p.dash = { x: f[0], y: f[1], z: f[2], t: 0 };
        p.slide = null; p.crouch = false; p.boost = null;
        dashLines.classList.remove('on'); void dashLines.offsetWidth; dashLines.classList.add('on'); // (restart the streaks)
      } else throwMagic();
      abilityCool = csAbility(d.ability).cooldown;
      gAbility(); // (if they see it)
    }
    abilityPressed = false;
    // Your combat boost: used at once when F is pressed and it's ready; then it cools down.
    if (!d.menu) combatCool = Math.max(0, combatCool - dt);
    if (combatPressed && d.combat && !d.menu && !d.over && !out && d.mode && combatCool === 0) {
      const a = csCombat(d.combat);
      // Card Wall: no cooldown, one at a time: pressing it again takes yours back.
      if (a.toggle && dropWalls('me')) { combatPressed = false; }
      else {
        combatCool = a.toggle ? 0 : a.cooldown;
        useMine(a.id);
      }
      combatFlash.className = 'cs-combat-flash'; void combatFlash.offsetWidth; combatFlash.classList.add('on');
    }
    combatPressed = false;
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
      const hold = p.boost.hold || 0; // (a slide jump's: full speed for a moment before fading)
      const left = Math.max(0, 1 - Math.max(0, p.boost.t - hold) / (p.boost.dur - hold)), fade = left * left;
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
        p.vy = Math.max(0, p.dash.y) * CS_DASH_SPEED * 0.6; // (carrying on up: looking up, a dash clears a castle wall)
        p.dash = null;
      }
    }
    const foeBoxes = csFoeBox;
    if (d.botRules && !orb) { foes.forEach((e, i) => csFitBot(e, csBotRules(d.botRules, 'enemy', i))); allies.forEach((a, i) => csFitBot(a, csBotRules(d.botRules, 'ally', i))); } // (what a bot comes back with fits too)
    if (d.botRules && d.started && !d.over) { gStep(dt, out); if (now - gSavedAt > 10) { gSavedAt = now; gSave(); } } // (Genius: see gStep)
    if (d.over && gSavedAt >= 0) { gSave(); gSavedAt = -1; }
    const upNow = upFoes();
    const upAllies = allies.filter(a => a.state === 'up');
    const moved = csStep(p, upNow.length || upAllies.length ? solids.concat(...upNow.map(foeBoxes), ...upAllies.map(foeBoxes)) : solids, vx, vz, dt, solids.ladders);
    if (p.slide && (p.slide.t >= CS_SLIDE_S || !p.ground || moved < slideSpeed * dt * 0.3)) p.slide = null; // done, off an edge, or hit something
    if (p.ground) p.usedDouble = false;
    // Stay inside the arena (a dash or fling could otherwise clear the outer walls).
    const edge = (solids.size || CS_ARENA) - csRad(p) - 0.01;
    p.x = Math.max(-edge, Math.min(edge, p.x)); p.z = Math.max(-edge, Math.min(edge, p.z));
    // The view lowers when crouched or sliding, smoothly.
    const eyeTo = (p.crouch || p.slide ? CS_CROUCH_EYE : CS_EYE) * csSize(p); // (a juggernaut sees from higher up)
    p.eyeH = (p.eyeH || eyeTo) + (eyeTo - (p.eyeH || eyeTo)) * Math.min(1, dt * 14);

    // Duel: the enemies (and your teammates) act, each going after the nearest of the other side
    // it can see. A round ends when one side is all down; the first to rules.wins rounds wins.
    if (fight && !d.menu && !d.over) {
      d.fightTime += dt;
      if (d.roundGap > 0 || d.roundCards) {
        // Between rounds: a moment's pause, and CS_ROUND_CARDS flash cards to answer (right or
        // wrong, each counts); the next round starts once both are done.
        d.roundGap = Math.max(0, d.roundGap - dt);
        const g = d.roundCards;
        if (g && g.left > 0 && !quiz && d.roundGap < 1.6) openQuiz(null, g);
        if (d.roundGap <= 0 && !(g && g.left > 0) && !(quiz && quiz.gate)) {
          // Everyone back at their end; then CS_PICK_S seconds in the loadout before it starts.
          d.roundCards = null; nextDuelRound();
          d.pickT = CS_PICK_S; openMenu('class');
        }
      } else {
        const meUp = !(d.downT > 0);
        const upE = foes.filter(e => e.state === 'up'), upA = allies.filter(a => a.state === 'up');
        const theirs = (meUp ? [p] : []).concat(upA); // (whom the enemies go after)
        const step = (e, list) => {
          if ((e.pickIn = (e.pickIn || 0) - dt) <= 0 || !e.tgt || !list.includes(e.tgt)) { e.pickIn = 0.3; e.tgt = (csLevel(e) === 3 && gFocus(e, list)) || pickTarget(e, list) || nearestOf(e, list); } // (Genius: focusing with its teammates)
          if (!e.tgt) return;
          const blockers = solids.concat(meUp ? csPlayerBox(p, false) : [], ...upE.filter(o => o !== e).map(foeBoxes), ...upA.filter(o => o !== e).map(foeBoxes));
          const x0 = e.x, z0 = e.z;
          // (It always knows where its target is: when it can't see it, it goes there, around the
          // blocks and up the stairs. Genius, after you: only where it saw or heard you, or was
          // told, cutting you off or checking your usual spots: see gSeek.)
          const tb = bodyOf(e.tgt), fair = genius(e) && e.tgt === p;
          const shot = csStepEnemy(e, tb, solids, blockers, dt, { sight: Infinity, ignore: false, goal: o => tagGoal(o, o.tgt) || (fair ? gCutoff(o) || gSeek(o) : { x: tb.x, y: tb.y, z: tb.z }), route: (o, to) => csNavSteer(navOf(o), o, to), perch: perchFor, know: fair ? gKnow : null }); // (its tag may send it elsewhere)
          if (dt > 0) { e.mvx = (e.x - x0) / dt; e.mvz = (e.z - z0) / dt; }
          if (fair && e.lastSeen === e.clock) { // (seeing you: which way you're going, and a callout to its Genius teammates)
            e.lastVX = p.vx || 0; e.lastVZ = p.vz || 0;
            if (e.clock - (e.calledAt ?? -99) > 1) { e.calledAt = e.clock; for (const o of foes) if (o !== e && genius(o) && o.state === 'up') gTell(o, p, e.lastVX, e.lastVZ); }
          }
          if (shot) enemyThrow(shot, e);
          supportHeal(e);
          if (e.cbUse) useBy(e);
        };
        upE.forEach(e => step(e, theirs));
        upA.forEach(a => step(a, upE));
        if (meUp && d.myHp <= 0) { // knocked out: out for the rest of the round (your teammates fight on)
          d.downT = 1e9; d.knockouts = (d.knockouts || 0) + 1; d.streak = 0; myKnockout(); firing = false; abilityCool = 0; combatCool = 0; // (your ability and boost ready again)
          if (allies.some(a => a.state === 'up')) news('Knocked out: your team fights on', 'bad');
        }
        const enemiesUp = foes.some(e => e.state === 'up'), oursUp = !(d.downT > 0) || allies.some(a => a.state === 'up');
        if (!enemiesUp || !oursUp) {
          const side = enemiesUp ? 'enemy' : 'player';
          d.score[side]++;
          if (d.score[side] >= d.rules.wins) { d.over = side === 'player' ? 'win' : 'lose'; endAt = now + (side === 'player' ? CS_FALL_S + 0.6 : 0.9); firing = false; }
          else {
            d.roundGap = 2.5;
            d.roundCards = api.cards.length ? { need: CS_ROUND_CARDS, left: CS_ROUND_CARDS, label: 'Before the next round' } : null;
            news(`Round ${d.round} to ${side === 'player' ? (allies.length ? 'your team' : 'you') : 'the enemies'} · ${d.score.player} : ${d.score.enemy}`, side === 'player' ? 'good' : 'bad');
          }
        }
      }
    }
    // Duel, between rounds: the loadout is up for a few seconds, then the round starts (Start now
    // starts it sooner; leaving the loadout any other way starts it too).
    if (fight && d.pickT > 0) {
      if (d.menu === 'class') {
        d.pickT = Math.max(0, d.pickT - dt);
        const t = menu.querySelector('.cs-round-timer b');
        if (t) t.textContent = String(Math.ceil(d.pickT));
        if (d.pickT === 0) openMenu(null);
      } else if (!d.menu) d.pickT = 0;
    }
    // Card Stealer and Capture the Card: the enemies roam; anyone knocked out comes back after a moment.
    // Orbwars: everyone's bots, the orbs, knockouts and coming back, and who's left.
    if (orb && !d.menu && !d.over && d.started) {
      d.fightTime += dt;
      if ((orbRolesIn -= dt) <= 0) { orbRolesIn = 3; orbRoles(); }
      // Bots standing at another team's orb break it (not while one of that team is there too).
      for (const o of d.orbs) {
        if (!o.alive) continue;
        const takers = upNow.concat(upAllies).filter(e => e.side !== o.side && atStack(e, o, CS_ORB.reach));
        if (!takers.length) continue;
        o.attackedAt = d.fightTime;
        if (upOf(o.side).some(b => atStack(b, o, CS_ORB.reach + 1.5))) continue;
        o.hurt = Math.min(1, o.hurt + dt * takers.length / CS_ORB.take * orbK(o));
        if (o.hurt >= 1) breakOrb(o, takers[0]);
      }
      // Magic rooms: an empty one builds up magic (to CS_ORB.pool); whoever's in one collects it.
      d.pools.forEach((pool, i) => {
        const inIt = upNow.concat(upAllies).filter(e => magicRoom(e) === i);
        const meIn = !out && magicRoom(p) === i, n = inIt.length + (meIn ? 1 : 0);
        if (!n) { d.pools[i] = Math.min(CS_ORB.pool, pool + CS_ORB.gain * dt); return; }
        const take = Math.min(pool, CS_ORB.poolTake * dt);
        d.pools[i] = pool - take;
        for (const e of inIt) e.magic = (e.magic || 0) + take / n;
        if (meIn) d.magic += take / n;
      });
      { // (the arcane room the same: builds up arcane while empty)
        const inIt = upNow.concat(upAllies).filter(onArcane), meIn = !out && onArcane(p), n = inIt.length + (meIn ? 1 : 0);
        if (!n) d.arcPool = Math.min(CS_ORB.arcanePool, d.arcPool + CS_ORB.arcaneGain * dt);
        else {
          const take = Math.min(d.arcPool, CS_ORB.arcanePoolTake * dt);
          d.arcPool -= take;
          for (const e of inIt) e.arcane = (e.arcane || 0) + take / n;
          if (meIn) d.arcane += take / n;
        }
      }
      // Bots at another team's chest steal from it (not while one of that team is there).
      for (const c of d.chests) {
        if (c.magic + c.arcane < 0.5) continue;
        const thieves = upNow.concat(upAllies).filter(e => e.side !== c.side && atStack(e, c, CS_ORB.chest.reach));
        if (!thieves.length || upOf(c.side).some(b => atStack(b, c, CS_ORB.chest.reach + 1.5))) continue;
        const k = c.magic + c.arcane < 2 ? 1 : Math.min(1, CS_ORB.chest.botSteal * dt * thieves.length), mg = c.magic * k, ar = c.arcane * k, t = thieves[0];
        c.magic -= mg; c.arcane -= ar; t.magic = (t.magic || 0) + mg; t.arcane = (t.arcane || 0) + ar;
        if (c.side === 0 && d.fightTime - c.attackedAt > 4) news('Your chest is being robbed!', 'bad');
        c.attackedAt = d.fightTime;
      }
      const brain = { sight: CS_STEALER.sight, ignore: false, goal: orbGoal, route: (e, to) => csNavSteer(nav, e, to) };
      for (const e of allies.concat(foes)) {
        if (e.state === 'up') {
          if (e.y < CS_ORB.fall) { fellOff(e); continue; }
          if (onMagic(e)) { e.magic = (e.magic || 0) + CS_ORB.gain * dt; botBuy(e); botPower(e); }
          if (onArcane(e)) e.arcane = (e.arcane || 0) + CS_ORB.arcaneGain * dt;
          if (atStack(e, d.chests[e.side], CS_ORB.chest.reach)) botChest(e);
          // After the nearest one of another team it can see (looked at again every 0.3 s).
          if ((e.pickIn = (e.pickIn || 0) - dt) <= 0 || (e.tgt && (e.tgt === p ? d.downT > 0 : e.tgt.state !== 'up'))) {
            e.pickIn = 0.3;
            e.tgt = pickTarget(e, targetsOf(e.team).map(t => t.ref));
          }
          const goal = orbGoal(e), tb = e.tgt ? bodyOf(e.tgt) : goal;
          const blockers = solids.concat(d.downT > 0 ? [] : csPlayerBox(p, false), ...upNow.concat(upAllies).filter(o => o !== e).map(foeBoxes));
          const x0 = e.x, z0 = e.z;
          const shot = csStepEnemy(e, tb, solids, blockers, dt, { ...brain, ignore: !e.tgt, goal: () => goal });
          if (dt > 0) { e.mvx = (e.x - x0) / dt; e.mvz = (e.z - z0) / dt; }
          if (shot && e.tgt) enemyThrow(shot, e);
          if (e.magicAt) { burstFx(e.magicAt); e.magicAt = null; }
          if (e.cbUse) { if (e.tgt) useBy(e); else e.cbUse = null; }
        } else if (e.backOk === undefined) {
          e.backOk = d.orbs[e.side].alive; // (knocked out just now: back, if its orb stands now)
        } else if (e.arcane > 0 || e.magic > 0) {
          passArcane(e, e.lastBy && now - (e.lastByAt || -99) < 8 ? e.lastBy : null); // (knocked out: its arcane to whoever did it)
        } else if (e.state === 'down' && (e.downFor += dt) >= CS_STEALER.enemyBack && e.backOk) {
          // Back at its orb (the spawn farthest from the others), with what it started with.
          const B = solids.layout.bases[e.side], at = farthest(B.spawns, targetsOf(e.team).map(t => t.ref));
          Object.assign(e, csNewEnemy({ ...at }, 'speed', null, null, null, null), { team: e.team, side: e.side, magic: e.magic || 0, arcRun: false, arcPt: null, perchAt: null, perchFor: null, leap: null, leapTo: null, robSide: null, backOk: undefined });
          if (csHas(e, 'thick')) { e.max += CS_PW.thick; e.hp = e.max; } // (its powers stay)
          startShop(e);
        }
      }
      // You: knocked out at 0 health or by falling off; back at your orb after a few seconds and 3
      // flash cards while it stands, else out for good (watching your teammates).
      if (!out && onMagic(p)) d.magic += CS_ORB.gain * dt;
      if (!out && onArcane(p)) d.arcane += CS_ORB.arcaneGain * dt;
      if (!out && (d.myHp <= 0 || p.y < CS_ORB.fall)) {
        d.myHp = 0; loseGear();
        const lostArc = passArcane('me', lastHitBy), arcNote = lostArc ? ` · ${lostArc} ${lastHitBy && lastHitBy.state === 'up' ? 'taken' : 'lost'}` : '';
        const back = d.orbs[0].alive;
        d.downT = back ? CS_STEALER.respawn : 1e9; d.knockouts++; d.streak = 0; myKnockout(); abilityCool = 0; combatCool = 0;
        closeQuiz(); firing = false; scoped = false; p.slide = null; p.crouch = false; p.boost = null; p.dash = null;
        if (p.y < CS_ORB.fall) { const at = solids.layout.bases[0].spawns[0]; Object.assign(p, { x: at.x, y: at.y, z: at.z, vy: 0 }); } // (out of the sky while you wait)
        d.downCards = back && api.cards.length ? { need: CS_RESPAWN_CARDS, left: CS_RESPAWN_CARDS, label: 'To come back' } : null;
        news((back ? 'Knocked out' : 'Knocked out, and your orb is gone: you’re out') + arcNote, 'bad');
      } else if (out && d.downT < 1e8 && d.downCards && d.downCards.left > 0 && !quiz) {
        openQuiz(null, d.downCards);
      }
      if (out && d.downT < 1e8 && (d.downT = Math.max(0.001, d.downT - dt)) <= 0.001 && !(d.downCards && d.downCards.left > 0) && !(quiz && quiz.gate)) {
        d.downT = 0; d.downCards = null;
        const at = farthest(solids.layout.bases[0].spawns, targetsOf('player').map(t => t.ref));
        Object.assign(p, { x: at.x, y: at.y, z: at.z, vy: 0, ground: true, slide: null, crouch: false, boost: null, dash: null });
        d.yaw = at.yaw; d.pitch = 0; d.myHp = maxHp();
        refill();
      }
      // Teams out (orb gone, no one up), and the end: the last team standing wins.
      d.orbs.forEach(o => {
        if (!d.outOrder.includes(o.side) && !teamIn(o.side)) {
          d.outOrder.push(o.side);
          if (o.side) news(`${orbName(o.side)} team is out`, '');
        }
      });
      const left = d.orbs.filter(o => !d.outOrder.includes(o.side));
      if (d.outOrder.includes(0)) {
        d.over = 'lose'; d.place = left.length + 1; endAt = now + 1.4; firing = false; closeQuiz();
        news('Your team is out', 'bad');
      } else if (left.length === 1) {
        d.over = 'win'; d.place = 1; endAt = now + 1.4; firing = false; closeQuiz();
        news('Last team standing!', 'good');
      }
      stepQuiz(); // (a card at an orb, or the cards to come back)
    }
    if (castle && !d.menu && !d.over) {
      d.fightTime += dt;
      const brain = { sight: CS_STEALER.sight, ignore: out, goal: goalFor, route: (e, to) => csNavSteer(nav, e, to), perch: perchFor, know: e => (!tdm || e.tgt === p ? gKnow(e) : null) };
      const allyBrain = tdm ? { sight: CS_STEALER.sight, ignore: false, goal: goalFor, route: (e, to) => csNavSteer(allyNav, e, to), perch: perchFor } : null;
      // Your speed (for guessing where you went), footsteps (not crouched), and the roles.
      if (dt > 0) { pv.x += ((p.x - pv.px) / dt - pv.x) * Math.min(1, dt * 6); pv.z += ((p.z - pv.pz) / dt - pv.z) * Math.min(1, dt * 6); }
      pv.px = p.x; pv.pz = p.z;
      if (!out && p.ground && !p.crouch && Math.hypot(pv.x, pv.z) > 2.5 && (pv.step -= dt) <= 0) { pv.step = 0.5; noise(p, (p.slide ? 10 : 7) * (csHas(d, 'quiet') ? 0.5 : 1), 1.5); } // (Soft Step: half as far)
      if ((rolesIn -= dt) <= 0) { rolesIn = 3; assignRoles(); }
      // When you take a flag, capturers not already taking one think again (it may be worth more).
      const yoursNow = d.stacks.filter(st => st.owner === 'player').length;
      if (capture && yoursNow > (pv.yours || 0)) for (const e of foes) if (e.mode === 'take' && !(e.goal && e.goal.stack && e.goal.stack.take > 0)) { e.mode = null; e.goal = null; }
      pv.yours = yoursNow;
      // Team Deathmatch: each enemy goes after the nearest of you and your teammates it can see
      // (looked at again every 0.3 s), you when it sees no one.
      const theirTargets = tdm ? (out ? [] : [p]).concat(upAllies) : null;
      foes.forEach(e => {
        if (e.state === 'up') {
          let tgt = p;
          if (tdm) {
            if ((e.pickIn = (e.pickIn || 0) - dt) <= 0 || !e.tgt || (e.tgt !== p && e.tgt.state !== 'up') || (e.tgt === p && out)) {
              e.pickIn = 0.3;
              e.tgt = (csLevel(e) === 3 && gFocus(e, theirTargets)) || pickTarget(e, theirTargets) || (out ? nearestOf(e, upAllies) : p) || p;
            }
            tgt = e.tgt;
          }
          const tb = bodyOf(tgt), gone = tgt === p && out; // (you, knocked out: no one to go after)
          const others = upNow.filter(o => o !== e).map(foeBoxes);
          const blockers = solids.concat(out ? [] : csPlayerBox(p, false), ...others, ...upAllies.map(foeBoxes));
          const x0 = e.x, z0 = e.z;
          const shot = csStepEnemy(e, tb, solids, blockers, dt, gone === brain.ignore ? brain : { ...brain, ignore: gone });
          if (dt > 0) { e.mvx = (e.x - x0) / dt; e.mvz = (e.z - z0) / dt; }
          const c = cellOf(e); if (c) c.checked = d.fightTime; // (it has looked here)
          if (e.lastSeen === e.clock && e.hintAt !== e.clock) {
            // It sees you (or a teammate of yours): which way they're going, and (now and then) a callout to the others near it.
            e.lastVX = tb.vx || 0; e.lastVZ = tb.vz || 0;
            if (tgt === p) { e.lastVX = pv.x; e.lastVZ = pv.z; }
            if (e.clock - (e.calledAt ?? -99) > 1.5) {
              e.calledAt = e.clock;
              for (const o of foes) {
                if (o === e || o.state !== 'up' || flatDist(o, e) > (genius(o) ? 80 : 35)) continue;
                if (o.role === 'capture' && o.mode === 'take' && flatDist(o, tb) > 18) continue; // (busy winning)
                if (genius(o)) gTell(o, tb, e.lastVX, e.lastVZ); else hint(o, tb, 3); // (Genius: a callout, a moment later)
              }
            }
          }
          if (shot && !gone) { enemyThrow(shot, e); if (tdm) noise(e, 24, 4, allies); }
          if (e.magicAt) { burstFx(e.magicAt); e.magicAt = null; } // its magic jump (moves only it)
          supportHeal(e);
          if (e.cbUse) { if (gone) e.cbUse = null; else useBy(e); } // its combat boost
        } else if (e.state === 'down' && (e.downFor += dt) >= CS_STEALER.enemyBack) {
          const at = farthest(CS_STEALER.enemies, upFoes()); // back in their spawn room
          Object.assign(e, csNewEnemy({ ...at, yaw: Math.atan2(-at.x, at.z) }, csRandomEnemyClass(), csRandomEnemyAbility(), undefined, undefined, e.tag)); // a new class and ability each time (the same tag)
        }
      });
      // Team Deathmatch: your teammates. They play like the enemies (seeing, hearing, sweeping the
      // castle area by area), but for your side: after the nearest enemy they can see.
      allies.forEach(a => {
        if (a.state === 'up') {
          if ((a.pickIn = (a.pickIn || 0) - dt) <= 0 || !a.tgt || a.tgt.state !== 'up') {
            a.pickIn = 0.3;
            a.tgt = (csLevel(a) === 3 && gFocus(a, upNow)) || pickTarget(a, upNow) || nearestOf(a, upNow);
          }
          const tb = a.tgt ? bodyOf(a.tgt) : { x: CS_STEALER.enemies[0].x, y: CS_STEALER.enemies[0].y, z: CS_STEALER.enemies[0].z };
          const blockers = solids.concat(out ? [] : csPlayerBox(p, false), ...upAllies.filter(o => o !== a).map(foeBoxes), ...upNow.map(foeBoxes));
          const x0 = a.x, z0 = a.z;
          const shot = csStepEnemy(a, tb, solids, blockers, dt, { ...allyBrain, ignore: !a.tgt });
          if (dt > 0) { a.mvx = (a.x - x0) / dt; a.mvz = (a.z - z0) / dt; }
          const c = cellOf(a); if (c) c.allyChecked = d.fightTime;
          if (a.lastSeen === a.clock && a.hintAt !== a.clock && a.tgt) {
            a.lastVX = tb.vx || 0; a.lastVZ = tb.vz || 0;
            if (a.clock - (a.calledAt ?? -99) > 1.5) {
              a.calledAt = a.clock;
              for (const o of allies) if (o !== a && o.state === 'up' && flatDist(o, a) < 35) hint(o, tb, 3);
            }
          }
          if (shot && a.tgt) { enemyThrow(shot, a); noise(a, 24, 4); }
          if (a.magicAt) { burstFx(a.magicAt); a.magicAt = null; }
          supportHeal(a);
          if (a.cbUse) { if (a.tgt || a.cbUse.onto) useBy(a); else a.cbUse = null; }
        } else if (a.state === 'down' && (a.downFor += dt) >= CS_STEALER.enemyBack) {
          const at = farthest(CS_TDM_ALLY_SPOTS, upFoes()); // back in your spawn room
          Object.assign(a, csNewEnemy({ ...at, yaw: Math.atan2(-at.x, at.z) }, csRandomEnemyClass(), csRandomEnemyAbility(), undefined, undefined, a.tag), { team: 'player', role: 'hunt' });
        }
      });
      // Team Deathmatch: every knockout costs its team a life; a team with none left loses.
      if (tdm) {
        for (const b of foes.concat(allies)) if (b.state !== 'up' && !b.counted) {
          b.counted = true;
          const side = b.team === 'player' ? 'player' : 'enemy';
          d.lives[side] = Math.max(0, d.lives[side] - 1);
        }
      }
      // Capture the Card: enemies capture a flag by standing at it (not while you're there too);
      // each side scores for the flags it holds; when time's up, the most points wins.
      if (capture) {
        d.stacks.forEach(st => {
          if (st.owner === 'enemy') { st.take = 0; return; }
          const taking = upFoes().some(e => atStack(e, st)), contested = !out && atStack(p, st);
          st.take = taking && !contested ? st.take + dt : taking ? st.take : Math.max(0, st.take - dt * 0.5);
          if (st.take >= CS_CAPTURE.take) {
            const yours = st.owner === 'player';
            st.owner = 'enemy'; st.count = 0; st.take = 0;
            poof(st, enemyColor);
            news(yours ? `The enemies took the ${st.where} flag!` : `The enemies captured the ${st.where} flag`, 'bad');
          }
        });
        for (const st of d.stacks) if (st.owner) d.score[st.owner] += CS_CAPTURE.rate * dt;
        d.timeLeft = Math.max(0, d.timeLeft - dt);
        if (d.timeLeft === 0) {
          const me = Math.floor(d.score.player), them = Math.floor(d.score.enemy);
          d.over = me > them ? 'win' : me < them ? 'lose' : 'draw';
          endAt = now + 1.2; firing = false; closeQuiz();
          news(d.over === 'win' ? 'Time! You win' : d.over === 'lose' ? 'Time! The enemies win' : 'Time! A draw', d.over === 'lose' ? 'bad' : 'good');
        }
      }
      // Card Stealer: enemies can take back a stolen stack by standing at it (when the rules allow).
      if (stealer && d.rules.retake) {
        d.stacks.forEach(st => {
          if (st.owner !== 'player') return;
          const guarded = upFoes().some(e => atStack(e, st));
          st.retake = guarded ? st.retake + dt : Math.max(0, st.retake - dt * 0.5);
          if (st.retake >= CS_STEALER.retake) {
            st.owner = 'enemy'; st.count = 0; st.retake = 0;
            syncStacks(); poof(st, enemyColor);
            news('An enemy took back a stack!', 'bad');
          }
        });
      }
      // You: knocked out at 0 health, back after a few seconds where enemies are fewest.
      if (!out && d.myHp <= 0) {
        d.downT = CS_STEALER.respawn; d.knockouts++; d.streak = 0; myKnockout(); abilityCool = 0; combatCool = 0; // (your ability and boost ready when you're back)
        if (tdm) d.lives.player = Math.max(0, d.lives.player - 1);
        closeQuiz(); firing = false; scoped = false; p.slide = null; p.crouch = false;
        // Coming back takes a few flash cards too (none when your team has no lives left).
        d.downCards = !api.cards.length || (tdm && d.lives.player === 0) ? null
          : { need: CS_RESPAWN_CARDS, left: CS_RESPAWN_CARDS, label: 'To come back' };
      } else if (out && !d.menu && d.downCards && d.downCards.left > 0 && !quiz) {
        openQuiz(null, d.downCards); // (they come up while the countdown runs)
      }
      if (out && (d.downT = Math.max(0.001, d.downT - dt)) <= 0.001 && !(d.downCards && d.downCards.left > 0) && !(quiz && quiz.gate)) {
        d.downT = 0; d.downCards = null;
        const at = farthest(CS_STEALER.player, upFoes());
        Object.assign(p, { x: at.x, y: at.y, z: at.z, vy: 0, ground: true, slide: null, crouch: false, boost: null, dash: null });
        d.yaw = Math.atan2(-at.x, at.z); d.pitch = 0; d.myHp = maxHp();
        refill();
      }
      // A knocked out enemy drops a health pack; walking over one heals you (only if you're hurt).
      foes.forEach(e => {
        if (e.state !== 'up' && !e.dropped) { e.dropped = true; d.packs.push({ x: e.x, y: e.y, z: e.z, born: d.fightTime }); }
      });
      d.packs = d.packs.filter(pk => {
        if (d.fightTime - pk.born > CS_STEALER.packLife) return false;
        if (!out && d.myHp < maxHp() && flatDist(p, pk) < 1.2 && Math.abs(p.y - pk.y) < 1.6) {
          const gain = Math.min(CS_STEALER.heal, maxHp() - d.myHp);
          d.myHp += gain;
          healNumber(gain, [pk.x, pk.y + 0.8, pk.z]);
          healFlash.classList.remove('on'); void healFlash.offsetWidth; healFlash.classList.add('on');
          return false;
        }
        // (bots pick them up too, when hurt: safe ones go looking for them)
        const bot = foes.concat(allies).find(b => b.state === 'up' && b.hp < b.max && flatDist(b, pk) < 1.2 && Math.abs(b.y - pk.y) < 1.6);
        if (bot) { bot.hp = Math.min(bot.max, bot.hp + CS_STEALER.heal); return false; }
        return true;
      });
      if (tdm && !d.over && (d.lives.player === 0 || d.lives.enemy === 0)) {
        d.over = d.lives.enemy === 0 ? 'win' : 'lose';
        endAt = now + 1.4; firing = false;
        news(d.over === 'win' ? 'The enemies are out of lives: your team wins!' : 'Your team is out of lives', d.over === 'win' ? 'good' : 'bad');
      }
      stepQuiz();
    }
    if (quiz && (d.menu === 'warmup' || (fight && !d.menu))) stepQuiz(); // (the cards before a round, or between Duel rounds; the game waits)
    if (d.over && !d.endShown && now >= endAt) { if (quiz) closeQuiz(); openMenu('end'); }

    // Zooming (only the sniper has a scope).
    const wantZoom = scoped && !d.menu && !(d.downT > 0);
    zoom = Math.max(0, Math.min(1, zoom + (wantZoom ? dt : -dt) / (k.scope ? 0.15 : 0.12)));
    scopeBtn.hidden = !coarse || !d.mode;
    if (scopeBtn.textContent !== (k.scope ? 'Scope' : 'Aim')) scopeBtn.textContent = k.scope ? 'Scope' : 'Aim';
    scopeBtn.setAttribute('aria-pressed', String(scoped));
    scope.hidden = !k.scope || zoom < 0.9;
    wrap.classList.toggle('zoomed', !!k.scope && zoom >= 0.9);
    wrap.classList.toggle('aiming', !k.scope && zoom > 0.5); // aiming down sights: the hands come in
    wrap.classList.toggle('no-cross', !!k.scope); // the sniper only aims through its scope

    // Throwing, and spread settling back.
    spare = cooldown > 0 && cooldown < dt ? Math.min(dt - cooldown, 0.05) : 0;
    cooldown = Math.max(0, cooldown - dt);
    if (reloadT > 0 && !d.menu && (reloadT -= dt) <= 0) {
      ammo = k.ammo; reloadT = 0;
      handBox.classList.remove('reloading'); handBoxL.classList.remove('reloading');
      hand.show(true); handL.show(true);
    }
    if (reloadT > 0) showHands(); // (the new deck comes in while the hands are down)
    if (burstLeft > 0 && !d.menu) { // a burst rifle's burst, card by card (cut short by a reload or a knockout)
      if (reloadT > 0 || d.over || d.downT > 0 || ammo <= 0) burstLeft = 0;
      else if ((burstT -= dt) <= 0) burstShot();
    }
    if (firing && cooldown === 0 && reloadT === 0 && ammo > 0 && !d.menu && !d.over && k.auto) throwCard();
    if (!firing || !k.auto) bloom = Math.max(0, bloom - dt * k.maxSpread * 4);
    // Under the crosshair: a reload filling up, or the slow throwers' next card coming ready.
    reload.hidden = reloadT === 0 && (cooldown === 0 || k.interval < 0.6);
    if (!reload.hidden) reload.firstChild.style.width = `${(reloadT > 0 ? 1 - reloadT / reloadTime() : 1 - cooldown / (k.interval * fireK())) * 100}%`;
    ammoHud.hidden = !d.mode;
    { const n = d.streak || 0; if (streakHud.dataset.v !== String(n)) { streakHud.dataset.v = String(n); streakHud.lastChild.textContent = String(n); streakHud.style.setProperty('--streak-c', n ? csStreakColor(n) : ''); } }
    ammoHud.classList.toggle('low', ammo <= Math.max(1, Math.floor(k.ammo / 5)));
    ammoHud.classList.toggle('busy', reloadT > 0);
    ammoHud.firstChild.textContent = reloadT > 0 ? 'Reloading' : String(ammo);
    ammoHud.lastChild.textContent = reloadT > 0 ? '' : ` / ${k.ammo}`;
    reloadBtn.hidden = !coarse || !d.mode || !!d.menu;
    { const locked = !!d.mode && !d.menu && !canLoadout(); if (classBtn.classList.contains('locked') !== locked) { classBtn.classList.toggle('locked', locked); classBtn.title = locked ? (fight ? 'Loadout: between rounds' : 'Loadout: in your spawn room or while you wait to come back') : 'Class'; } }
    reloadBtn.disabled = reloadT > 0 || ammo >= k.ammo;

    // The dummy and the cards.
    const D = CS_DUMMY_AT;
    const items = [['world', CS_MAT.identity()]];
    if (barriers.length) items.push(['barrier', CS_MAT.identity()]);
    if (!foes.length && !orb) {
      const lean = csStepDummy(d.dummy, dt), ax = d.dummy.axis;
      items.push(['dummy', CS_MAT.multiply(CS_MAT.translate(D.x, 0, D.z), CS_MAT.rotate(ax[0], ax[1], ax[2], lean))]);
    }
    for (const e of allies.length ? foes.concat(allies) : foes) {
      const own = orb ? CS_ORB.colors[e.side] : e.team === 'player' ? accent : enemyColor; // (your teammates in your color; Orbwars: each team's)
      const enemyColor_ = e.cbT > 0 && e.state === 'up' ? own.map((v, j) => v * 0.45 + [0.96, 0.78, 0.29][j] * 0.55) : own; // (a gold flash as it uses its combat boost)
      // An enemy: body turned to its yaw, leaning when hit or falling; legs swing as it walks.
      const lean = d.menu ? csStepDummy(e, 0) : csStepDummy(e, dt), ax = e.axis;
      const base = CS_MAT.chain(CS_MAT.translate(e.x, e.y, e.z), CS_MAT.rotate(ax[0], ax[1], ax[2], lean), CS_MAT.rotate(0, 1, 0, Math.PI - e.yaw), ...(csSize(e) > 1 ? [CS_MAT.scale(csSize(e), csSize(e), csSize(e))] : []));
      const swing = Math.sin(e.stride) * 0.6 * e.legs;
      // (Crouched: the body lower, the legs squashed to fit under it.)
      const low = (e.low || 0) * CS_BOT_CROUCH, up = CS_MAT.chain(base, CS_MAT.translate(0, -low, 0)), shin = (CS_HIP_Y - low) / CS_HIP_Y;
      items.push(['enemy', up, enemyColor_]);
      items.push(['leg', CS_MAT.chain(base, CS_MAT.translate(-CS_HIP_X, CS_HIP_Y - low, 0), CS_MAT.rotate(1, 0, 0, swing), CS_MAT.scale(1, shin, 1)), enemyColor_]);
      items.push(['leg', CS_MAT.chain(base, CS_MAT.translate(CS_HIP_X, CS_HIP_Y - low, 0), CS_MAT.rotate(1, 0, 0, -swing), CS_MAT.scale(1, shin, 1)), enemyColor_]);
      items.push(['arm', CS_MAT.chain(up, CS_MAT.translate(CS_ARM_AT[0], CS_ARM_AT[1], 0), CS_MAT.rotate(1, 0, 0, -swing * 0.8)), enemyColor_]); // (against its legs)
    }
    if (castle) for (const pk of d.packs) {
      const age = d.fightTime - pk.born;
      if (CS_STEALER.packLife - age < 3 && Math.floor(age * 6) % 2) continue; // blinks before it goes
      items.push(['pack', CS_MAT.chain(CS_MAT.translate(pk.x, pk.y + 0.12 + Math.sin(age * 3) * 0.08, pk.z), CS_MAT.rotate(0, 1, 0, age * 1.5))]);
    }
    if (orb) for (const o of d.orbs) if (o.alive) items.push([`orb${o.side}`, CS_MAT.chain(CS_MAT.translate(o.x, o.y + Math.sin(now * 1.6 + o.side) * 0.06, o.z), CS_MAT.rotate(0, 1, 0, now * 0.8 + o.side))]);
    if (stealer) for (const st of d.stacks) if (st.owner !== 'player') items.push(['stack', CS_MAT.translate(st.x, st.y + CS_STEALER.dais, st.z), stackColor(st)]);
    if (capture) for (const st of d.stacks) { // the flags, in their holder's color (pale when no one's)
      const wave = 0.5 + Math.sin(now * 1.4 + st.x * 0.3) * 0.3;
      items.push(['flag', CS_MAT.chain(CS_MAT.translate(st.x, st.y + CS_STEALER.dais + csFlagTop(st), st.z), CS_MAT.rotate(0, 1, 0, wave)), st.owner === 'player' ? accent : st.owner === 'enemy' ? enemyColor : [0.78, 0.76, 0.77]]);
    }
    for (const fl of solids.flags || []) {
      items.push(['flag', CS_MAT.chain(CS_MAT.translate(fl.x, fl.y, fl.z), CS_MAT.rotate(0, 1, 0, 0.6 + Math.sin(now * 1.3 + fl.side * 2) * 0.25)), fl.side ? enemyColor : accent]);
    }
    const meBoxes = [{ id: 'player', boxes: csPlayerBox(p, p.crouch || !!p.slide) }];
    for (let i = cards.length - 1; i >= 0; i--) {
      const c = cards[i];
      if (!c.stuck && c.foe && !d.menu) {
        // An enemy's card on its way: does it pass through you this frame?
        const f = c.foe, s1 = Math.min(f.end, f.end * Math.min(1, (c.t + dt) / c.dur));
        // (Team Deathmatch: a teammate's card hits enemies; an enemy's hits you or a teammate. No one hits their own side.)
        const marks = (f.team === 'player' || d.downT > 0 ? [] : meBoxes).concat(allies.concat(foes).filter(e => e.state === 'up' && e.team !== f.team).map(e => ({ id: e, boxes: csFoeHitboxes(e) })));
        if (!d.over && s1 > f.s && marks.length) {
          const hit = csRay(CS_VEC.add(f.eye, f.dir, f.s), f.dir, [], marks);
          if (hit.what !== null && hit.t <= s1 - f.s) {
            // Sharp Eye: a card does 20% more (30% on the head). Card Shark: the thrower heals 15% of it.
            const hy = f.eye[1] + f.dir[1] * (f.s + hit.t);
            const head = hit.what === 'player' ? hy > p.y + ((p.crouch || p.slide ? CS_CROUCH_H : CS_STAND_H) - 0.35) * csSize(p) : hy > hit.what.y + CS_ENEMY_HEAD.y0 * csSize(hit.what) - csLow(hit.what);
            const dmg = f.sharp ? csSharp(f.damage, head) : f.damage;
            const landed = hit.what === 'player' ? hurtMe(dmg, f.by) : !guarded(hit.what, f.by); // (the hurt window)
            if (landed && csHas(f.by, 'shark') && f.by.state === 'up') f.by.hp = Math.min(f.by.max, f.by.hp + Math.max(1, Math.round(dmg * 0.15)));
            if (hit.what !== 'player' && landed) {
              const who = hit.what;
              if (csHitFoe(who, dmg, f.dir)) { who.lastBy = f.by; who.lastByAt = now; if (who.hp === 0) knockedBy(who, f.by); }
              who.alert = 4; who.lastX = f.by.x; who.lastY = f.by.y; who.lastZ = f.by.z; who.lastSeen = who.clock; // (now it's after whoever threw it)
              who.flinch = true;
            }
            cards.splice(i, 1); continue;
          }
        }
        f.s = s1;
      }
      if (!c.stuck) {
        if (!(c.foe && d.menu)) c.t += dt; // (an enemy's card waits while the menu is open)
        c.spin += dt * 26;
        if (c.t >= c.dur) {
          if (!c.sticks) { cards.splice(i, 1); continue; }
          c.stuck = true;
          c.until = now + CS_STUCK_S;
        }
      } else if (now >= c.until) { cards.splice(i, 1); continue; }
      const t = Math.min(1, c.t / c.dur);
      const at = c.path ? c.path(t) : CS_VEC.add(c.from, CS_VEC.add(c.to, c.from, -1), t);
      if (c.still) { // (a kill effect's card that stands, facing a way, rather than spinning)
        items.push(['card', CS_MAT.chain(CS_MAT.translate(...at), CS_MAT.rotate(0, 1, 0, -c.yaw), CS_MAT.rotate(0, 0, 1, c.roll || 0), CS_MAT.rotate(1, 0, 0, c.tilt || 0)), c.color]);
        continue;
      }
      if (c.look === 'brick') // (flies long side first, pointing the way it goes, without spinning)
        items.push(['brick', CS_MAT.chain(CS_MAT.translate(...at), CS_MAT.rotate(0, 1, 0, -c.yaw), CS_MAT.rotate(1, 0, 0, c.pitch)), c.color]);
      else items.push([c.look === 'double' ? 'card2' : 'card', CS_MAT.chain(CS_MAT.translate(...at), CS_MAT.rotate(0, 1, 0, -c.yaw + c.spin), CS_MAT.rotate(1, 0, 0, 0.08)), c.color]);
    }

    for (let i = magics.length - 1; i >= 0; i--) {
      const m = magics[i];
      if (!d.menu) { m.t += dt; m.spin += dt * 30; }
      if (m.t >= m.dur) { magics.splice(i, 1); if (m.boom) burst(m.to); continue; }
      const at = CS_VEC.add(m.from, CS_VEC.add(m.to, m.from, -1), m.t / m.dur);
      items.push(['card', CS_MAT.chain(CS_MAT.translate(...at), CS_MAT.rotate(0, 1, 0, m.spin), CS_MAT.rotate(1, 0, 0, 0.4)), [1, 0.78, 0.25]]);
    }

    if (!d.menu) stepBoosts(dt);
    drawBoosts(items);

    const spec = watched();
    wrap.classList.toggle('spectating', !!spec);
    const { eye, f } = spec ? specView(spec, dt) : view();
    const vp = gfx.draw(eye, f, items, spec ? CS_FOV : fov()); // (no zoom while spectating)
    lastView = { vp, w: canvas.clientWidth, h: canvas.clientHeight };

    // The crosshair widens with the spread (how far from the middle a card may land, in pixels).
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const spreadPx = steady() ? 0 : Math.tan(spreadNow()) / Math.tan(fov() * Math.PI / 360) * ch / 2; // (closed: the next card goes dead on)
    csStyleCrosshair(crosshair, settings.ch, Math.max(0, spreadPx - 1));

    // Overlays placed over the 3D view: health bars over the dummy or the enemies (only enemies
    // whose body you can see: not through a wall, nor just above one), and the damage numbers.
    const canSee = pt => {
      const span = Math.hypot(pt[0] - eye[0], pt[1] - eye[1], pt[2] - eye[2]);
      return csRay(eye, CS_VEC.norm(CS_VEC.add(pt, eye, -1)), solids).t >= span - 0.3 && !csSmokeBlocks(eye, pt, clouds);
    };
    (foes.length || orb ? foes : [d.dummy]).forEach((target, i) => {
      const head = foes.length ? [target.x, target.y + 2.25 * csSize(target) - csLow(target), target.z] : [D.x, 2.2, D.z];
      let top = target.state === 'up' ? csProject(vp, head, cw, ch) : null;
      if (top && foes.length) {
        const far = Math.hypot(target.x - eye[0], target.y - eye[1], target.z - eye[2]) > 45;
        if (!isRevealed(target) && (far || ![0.5, 1.2, 1.75].some(hgt => canSee([target.x, target.y + hgt * csSize(target), target.z])))) top = null; // (legs, chest or head; a Card Radar shows it anyway)
      }
      const bar = bars[i];
      bar.hidden = !top;
      if (top) {
        bar.style.transform = `translate(${top.x}px, ${top.y}px) translate(-50%, -100%)`;
        bar.firstChild.style.width = `${target.hp / target.max * 100}%`;
        bar.classList.toggle('boost', target.cbT > 0); // (it just used its combat boost: a gold edge)
        bar.classList.toggle('revealed', foes.length > 0 && isRevealed(target)); // (found by your side's Card Radar: a red outline)
      }
    });
    allies.forEach((a, i) => { // your teammates' health, in your color
      let top = a.state === 'up' ? csProject(vp, [a.x, a.y + 2.25 * csSize(a) - csLow(a), a.z], cw, ch) : null;
      if (top && (Math.hypot(a.x - eye[0], a.y - eye[1], a.z - eye[2]) > 45 || ![0.5, 1.2, 1.75].some(hgt => canSee([a.x, a.y + hgt * csSize(a), a.z])))) top = null;
      const bar = allyBars[i];
      bar.hidden = !top;
      if (top) {
        bar.style.transform = `translate(${top.x}px, ${top.y}px) translate(-50%, -100%)`;
        bar.firstChild.style.width = `${a.hp / a.max * 100}%`;
        bar.classList.toggle('boost', a.cbT > 0);
        bar.firstChild.style.background = `rgb(${accent.map(v => Math.round(v * 255)).join(',')})`;
      }
    });
    roster.hidden = !(rosterHeld && !d.menu && d.started && (fight || castle || orb));
    if (!roster.hidden) drawRoster();
    if (duelHud) { // Duel: the round, rounds won, and who's still up on each side
      const text = `${d.round}|${d.score.player}|${d.score.enemy}|${allies.map(a => a.state === 'up' ? 1 : 0).join('')}|${foes.map(e => e.state === 'up' ? 1 : 0).join('')}|${d.downT > 0}`;
      if (stealHud.dataset.v !== text) {
        stealHud.dataset.v = text;
        stealHud.replaceChildren(h('span', {}, `Round ${d.round}`),
          h('span', { className: 'cs-score' }, h('b', { className: 'mine' }, String(d.score.player)), ' : ', h('b', { className: 'theirs' }, String(d.score.enemy))),
          h('span', { className: 'cs-clock' }, `First to ${d.rules.wins}`),
          ...[[!(d.downT > 0), csSize(p) > 1], ...allies.map(a => [a.state === 'up', false])].map(([up, big]) => h('span', { className: 'cs-pip' + (up ? ' player' : '') + (big ? ' jug' : '') })),
          h('span', {}, ' vs '),
          ...foes.map(e => h('span', { className: 'cs-pip' + (e.state === 'up' ? ' enemy' : '') + (e.jug ? ' jug' : '') })));
      }
    }
    if (orb) {
      // Each orb's label: the team, how far off, how broken (or being broken).
      d.orbs.forEach((o, i) => {
        const tag = orbTags[i], at = o.alive ? csProject(vp, [o.x, o.y + 1.4, o.z], cw, ch) : null;
        tag.hidden = !at || (quiz && quiz.stack === o);
        if (tag.hidden) return;
        tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
        tag.style.setProperty('--team', `rgb(${CS_ORB.colors[o.side].map(v => Math.round(v * 255)).join(',')})`);
        const dist = Math.round(Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z)), hit = d.fightTime - o.attackedAt < 1.5;
        const text = [o.side === 0 ? 'Your orb' : `${CS_ORB.names[o.side]} orb`, o.shield ? `${o.shield} shield${o.shield > 1 ? 's' : ''}` : '', hit ? 'being broken!' : o.hurt > 0 ? `${Math.round(o.hurt * 100)}% broken` : '', o.side === 0 ? '' : `${dist} m`].filter(Boolean).join(' · ');
        if (tag.firstChild.textContent !== text) tag.firstChild.textContent = text;
        tag.classList.toggle('alarm', hit && o.side === 0);
        tag.lastChild.hidden = o.hurt <= 0;
        tag.lastChild.firstChild.style.width = `${o.hurt * 100}%`;
      });
      // Top right: each team, in its color: crossed out once its orb is gone, faded once it's out.
      const key = d.orbs.map(o => `${o.alive ? 1 : 0}${d.outOrder.includes(o.side) ? 1 : 0}${leftOf(o.side)}`).join('|');
      if (stealHud.dataset.v !== key) {
        stealHud.dataset.v = key;
        stealHud.replaceChildren(h('span', {}, 'Teams'), ...d.orbs.map(o => h('span', {
          className: 'cs-pip cs-orb-pip' + (o.alive ? '' : ' broken') + (d.outOrder.includes(o.side) ? ' out' : '') + (o.side === 0 ? ' you' : ''),
          style: `--team: rgb(${CS_ORB.colors[o.side].map(v => Math.round(v * 255)).join(',')})`,
          title: `${o.side === 0 ? 'Your team' : `${CS_ORB.names[o.side]} team`}: ${d.outOrder.includes(o.side) ? 'out' : o.alive ? 'orb standing' : `orb gone, ${leftOf(o.side)} left`}`,
        }, o.alive ? '' : String(leftOf(o.side)))));
      }
      // The scoreboard (right, middle): each team's orb health, or once it's gone, the players it has left.
      const bk = d.orbs.map(o => o.alive ? `${Math.round((1 - o.hurt) * 100)}s${o.shield}` : d.outOrder.includes(o.side) ? 'x' : `-${leftOf(o.side)}`).join('|');
      if (orbBoard.dataset.v !== bk) {
        orbBoard.dataset.v = bk;
        orbBoard.replaceChildren(h('div', { className: 'cs-ob-head' }, 'Orbs'), ...d.orbs.map(o => {
          const outT = d.outOrder.includes(o.side), hp = Math.round((1 - o.hurt) * 100), left = leftOf(o.side);
          return h('div', { className: 'cs-ob-row' + (o.side === 0 ? ' you' : '') + (outT ? ' out' : !o.alive ? ' broken' : ''), style: `--team: rgb(${CS_ORB.colors[o.side].map(v => Math.round(v * 255)).join(',')})` },
            h('span', { className: 'cs-ob-dot' }), h('span', { className: 'cs-ob-name' }, o.side === 0 ? 'You' : CS_ORB.names[o.side]),
            o.alive ? h('span', { className: 'cs-ob-hp' }, h('span', { className: 'cs-ob-bar', title: `Orb ${hp}%` }, h('i', { style: `width:${hp}%` })), o.shield ? h('small', { className: 'cs-ob-shield', title: `${o.shield} shield${o.shield > 1 ? 's' : ''}` }, `+${o.shield}`) : null)
              : h('span', { className: 'cs-ob-left' }, outT ? 'Out' : `${left} left`));
        }));
      }
      // At another team's orb: how to break it.
      const here = !quiz && !d.menu ? stackHere() : null;
      const chestNear = !here && !quiz && !d.menu ? chestHere() : null;
      const shopHere = !here && !chestNear && !quiz && !d.menu && !out && d.started && !d.over && onMagic(p);
      const cash = Math.floor(d.magic);
      prompt.hidden = !(here || chestNear || shopHere) || coarse;
      const pText = here && here.chest ? ` Steal from the ${CS_ORB.names[here.side]} chest: answer cards (${Math.floor(here.magic)} magic, ${Math.floor(here.arcane)} arcane)`
        : here ? ` Break the ${CS_ORB.names[here.side]} orb: answer a card (${Math.round(here.hurt * 100)}%)`
          : chestNear ? ` Your team’s chest (${Math.floor(chestNear.magic)} magic, ${Math.floor(chestNear.arcane)} arcane)` : shopHere ? ` Shop: spend your magic (${cash})` : '';
      if (pText && prompt.dataset.text !== pText) { prompt.dataset.text = pText; prompt.replaceChildren(h('kbd', {}, keyName('steal', ' / ')), pText); }
      if (!pText) prompt.dataset.text = '';
      stealBtn.hidden = !(here || chestNear || shopHere) || !coarse;
      const sb = here && here.chest ? 'Steal' : here ? 'Break' : chestNear ? 'Chest' : 'Shop';
      if (stealBtn.textContent !== sb) stealBtn.textContent = sb;
      // Your magic (bottom right), glowing while you gather it; the shop's prices light up as you can pay.
      if (magicHud.firstChild.textContent !== String(cash)) magicHud.firstChild.textContent = String(cash);
      magicHud.classList.toggle('gaining', !out && onMagic(p));
      const arc = Math.floor(d.arcane);
      if (arcaneHud.firstChild.textContent !== String(arc)) arcaneHud.firstChild.textContent = String(arc);
      arcaneHud.classList.toggle('gaining', !out && onArcane(p));
      if (quiz && quiz.shop && quizBox.dataset.cash !== `${cash}|${arc}`) drawShop();
      if (quiz && quiz.chestBox && quizBox.dataset.cash !== `${Math.floor(d.chests[0].magic)}|${Math.floor(d.chests[0].arcane)}|${cash}|${arc}`) drawChest();
      // Each magic room's label (near it): the magic built up in it.
      solids.layout.bases.forEach((B, i) => {
        const tag = poolTags[i], cx = (B.magic.x0 + B.magic.x1) / 2, cz = (B.magic.z0 + B.magic.z1) / 2, Yr = solids.layout.Y;
        const at = Math.hypot(p.x - cx, p.y - Yr, p.z - cz) < 35 ? csProject(vp, [cx, Yr + 2.2, cz], cw, ch) : null;
        tag.hidden = !at || (quiz && quiz.shop);
        if (tag.hidden) return;
        tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
        const text = `Magic room · ${Math.floor(d.pools[i])} built up`;
        if (tag.firstChild.textContent !== text) tag.firstChild.textContent = text;
      });
      { // (and the arcane room's)
        const A = solids.arcane, cx = (A.x0 + A.x1) / 2, cz = (A.z0 + A.z1) / 2, Yr = solids.layout.Y;
        const at = Math.hypot(p.x - cx, p.y - Yr, p.z - cz) < 35 ? csProject(vp, [cx, Yr + 2.2, cz], cw, ch) : null;
        arcPoolTag.hidden = !at;
        if (at) {
          arcPoolTag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
          const text = `Arcane room · ${Math.floor(d.arcPool)} built up`;
          if (arcPoolTag.firstChild.textContent !== text) arcPoolTag.firstChild.textContent = text;
        }
      }
      // Each chest's label, near it: whose, and what's in it (yours: flashing while it's robbed).
      d.chests.forEach((c, i) => {
        const tag = chestTags[i], dist = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z), at = dist < 30 ? csProject(vp, [c.x, c.y + 1.4, c.z], cw, ch) : null;
        tag.hidden = !at || (quiz && (quiz.stack === c || quiz.chestBox === c));
        if (tag.hidden) return;
        tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
        tag.style.setProperty('--team', `rgb(${CS_ORB.colors[c.side].map(v => Math.round(v * 255)).join(',')})`);
        const robbed = d.fightTime - c.attackedAt < 1.5;
        const text = `${c.side === 0 ? 'Your chest' : `${CS_ORB.names[c.side]} chest`} · ${Math.floor(c.magic)} magic · ${Math.floor(c.arcane)} arcane${robbed ? ' · being robbed!' : ''}`;
        if (tag.firstChild.textContent !== text) tag.firstChild.textContent = text;
        tag.classList.toggle('alarm', robbed && c.side === 0);
      });
      quizBox.classList.toggle('behind', !!d.menu && d.menu !== 'warmup');
      downBox.hidden = !out || d.downT > 1e8 && !!watched();
      if (out) {
        const left = d.downCards ? d.downCards.left : 0, secs = Math.ceil(d.downT - 0.001);
        downBox.lastChild.textContent = d.downT > 1e8 ? 'Your orb is gone: you’re out for the rest of the game'
          : left ? `${left} more card${left === 1 ? '' : 's'} to come back` + (secs > 0 ? ` · ${secs}` : '') : secs > 0 ? `Back in ${secs}` : 'Back now';
      }
      if (!banner.hidden && now >= newsUntil) banner.hidden = true;
    }
    if (castle) {
      // Each stack's (or flag's) label (seen through walls, so you can find them): how far along you are.
      d.stacks.forEach((st, i) => {
        const tag = tags[i], at = csProject(vp, [st.x, st.y + CS_STEALER.dais + (capture ? csFlagTop(st) + 0.9 : CS_STACK_H + 0.9), st.z], cw, ch);
        if (capture) {
          tag.hidden = !at || (quiz && quiz.stack === st);
          if (tag.hidden) return;
          tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
          const dist = Math.round(Math.hypot(p.x - st.x, p.y - st.y, p.z - st.z));
          tag.className = 'cs-stack-tag' + (st.owner ? ` ${st.owner}` : '');
          tag.firstChild.textContent = st.take > 0 ? `${st.where}: being captured!`
            : [st.where, st.owner === 'player' ? 'Yours' : st.owner === 'enemy' ? 'Theirs' : '', st.count && st.owner !== 'player' ? `${st.count}/${d.rules.need}` : '', `${dist} m`].filter(Boolean).join(' · ');
          const bar = tag.lastChild;
          bar.hidden = st.take <= 0 && (st.owner === 'player' || st.count === 0);
          bar.firstChild.style.width = `${(st.take > 0 ? st.take / CS_CAPTURE.take : st.count / d.rules.need) * 100}%`;
          return;
        }
        tag.hidden = !at || (quiz && quiz.stack === st) || (st.owner === 'player' && st.retake <= 0); // (the open card shows it; a stolen one is gone)
        if (tag.hidden) return;
        tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
        const dist = Math.round(Math.hypot(p.x - st.x, p.y - st.y, p.z - st.z));
        tag.className = 'cs-stack-tag' + (st.owner ? ` ${st.owner}` : '');
        tag.firstChild.textContent = st.owner === 'player' ? (st.retake > 0 ? `${st.where}: being taken back!` : 'Yours')
          : `${st.where} · ${st.owner === 'enemy' ? 'Taken back · ' : ''}${st.count}/${d.rules.need} · ${dist} m`;
        const bar = tag.lastChild;
        bar.hidden = st.owner === 'player' ? st.retake <= 0 : st.count === 0;
        bar.firstChild.style.width = `${(st.owner === 'player' ? st.retake / CS_STEALER.retake : st.count / d.rules.need) * 100}%`;
      });
      const mine = d.stacks.filter(st => st.owner === 'player').length;
      if (capture) { // the score, the time left, and who holds each flag
        const secs = Math.ceil(d.timeLeft);
        stealHud.replaceChildren(
          h('span', { className: 'cs-score' }, h('b', { className: 'mine' }, String(Math.floor(d.score.player))), ' : ', h('b', { className: 'theirs' }, String(Math.floor(d.score.enemy)))),
          h('span', { className: 'cs-clock' + (secs <= 30 ? ' low' : '') }, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`),
          ...d.stacks.map(st => h('span', { className: 'cs-pip' + (st.owner ? ` ${st.owner}` : ''), title: st.where })));
      } else if (tdm) { // each team's lives left
        stealHud.replaceChildren(h('span', {}, 'Lives'),
          h('span', { className: 'cs-score cs-lives' }, h('b', { className: 'mine' }, String(d.lives.player)), ' : ', h('b', { className: 'theirs' }, String(d.lives.enemy))));
      } else stealHud.replaceChildren(h('span', {}, `Stacks ${mine}/${d.stacks.length}`),
        ...d.stacks.map(st => h('span', { className: 'cs-pip' + (st.owner ? ` ${st.owner}` : '') })));
      // At a stack: how to take a card.
      const here = !quiz && !d.menu ? stackHere() : null;
      prompt.hidden = !here || coarse;
      if (here) prompt.replaceChildren(h('kbd', {}, keyName('steal', ' / ')), capture ? ` Capture the flag: answer a card (${here.count}/${d.rules.need})` : ` Steal a card (${here.count}/${d.rules.need})`);
      stealBtn.hidden = !here || !coarse;
      { // In your spawn room: "[M] Loadout"
        const [x0, z0, x1, z1] = CS_STEALER.rooms[0];
        const home = !quiz && !d.menu && !d.over && !out && p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1;
        loadoutHint.hidden = !home;
        if (home && !coarse) {
          const key = csKeyLabel(binds.loadout.find(Boolean));
          const text = key ? `[${key}] Loadout` : 'Loadout (no key: set one in Settings)';
          if (loadoutHint.textContent !== text) loadoutHint.textContent = text;
        }
      }
      quizBox.classList.toggle('behind', !!d.menu && d.menu !== 'warmup');
      downBox.hidden = !out;
      if (out) {
        const left = d.downCards ? d.downCards.left : 0, secs = Math.ceil(d.downT - 0.001);
        downBox.lastChild.textContent = left ? `${left} more card${left === 1 ? '' : 's'} to come back` + (secs > 0 ? ` · ${secs}` : '')
          : secs > 0 ? `Back in ${secs}` : 'Back now';
      }
      if (!banner.hidden && now >= newsUntil) banner.hidden = true;
    }
    {
      const w = watched();
      spectBox.hidden = !w;
      if (w) {
        const upA = allies.filter(a => a.state === 'up').length, upE = upFoes().length;
        const who = `Spectating · Teammate ${allies.indexOf(w) + 1}`, sub = `${upE} ${upE === 1 ? 'enemy' : 'enemies'} left` + (upA > 1 ? ` · ${coarse ? 'Tap' : 'Click'} to switch` : '');
        if (spectBox.firstChild.textContent !== who) spectBox.firstChild.textContent = who;
        if (spectBox.lastChild.textContent !== sub) spectBox.lastChild.textContent = sub;
        spectBox.children[1].firstChild.style.width = `${Math.max(0, w.hp / w.max) * 100}%`;
      }
    }
    if (fight || castle || orb) {
      showMyCards();
      myHp.querySelector('.cs-me-num').textContent = String(d.myHp);
      myHp.classList.toggle('low', d.myHp <= maxHp() * 0.3);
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
      // The combat boost: cooling down, or ready.
      const ca = csCombat(d.combat), cReady = combatCool === 0;
      combatHud.classList.toggle('ready', cReady);
      combatHud.classList.toggle('raised', !myHp.hidden);
      combatHud.children[1].textContent = coarse ? '' : keyName('combat', ' / ');
      combatHud.lastChild.firstChild.style.width = `${ca.toggle ? 100 : (1 - combatCool / ca.cooldown) * 100}%`;
      combatBtn.classList.toggle('cooling', !cReady);
      combatBtn.hidden = !coarse || !d.mode || !d.combat;
    }
    for (let i = numbers.length - 1; i >= 0; i--) {
      const n = numbers[i], age = (now - n.born) * 1000, life = n.life || CS_DMG_MS;
      if (age > life) { n.el.remove(); numbers.splice(i, 1); continue; }
      const s = csProject(vp, CS_VEC.add(n.at, [0, age / life * (n.rise ?? 0.5), 0]), cw, ch);
      n.el.hidden = !s;
      if (s) n.el.style.transform = `translate(${s.x}px, ${s.y}px)` + (n.center === false ? '' : ' translate(-50%, -50%)');
    }

    // The hand bobs while walking.
    const walking = len > 0.05 && p.ground && !p.slide;
    bob += walking ? dt * 10 : 0;
    const amp = walking ? 1 : 0;
    handBox.style.transform = `translate(${Math.sin(bob) * 5 * amp}px, ${Math.abs(Math.cos(bob)) * 6 * amp + (p.ground ? 0 : -6)}px)`;
    handBoxL.style.transform = `translate(${-Math.sin(bob) * 5 * amp}px, ${Math.abs(Math.sin(bob)) * 6 * amp + (p.ground ? 0 : -6)}px)`;

    requestAnimationFrame(frame);
  };
  // A redraw of the page while this runs (same round's data, still going): this same game moves
  // into the new screen, so nothing starts over (the arena, ammo, cooldowns, boosts out...).
  // Moving it frees the mouse; that's on purpose, so it doesn't open the menu: a click resumes.
  CS_LIVE.set(d, {
    take: into => {
      if (retired) return false;
      if (wrap.classList.contains('locked')) freeing = true;
      into.append(wrap);
      return true;
    },
  });
  dressHands(); refill();
  // The screen can be redrawn mid-round (after a sync, say): flash cards that were up come back.
  if (d.menu === 'warmup' && d.warmCards && d.warmCards.left > 0) {
    menu.hidden = true; menu.dataset.menu = '';
    d.warmCards.then = beginRound;
    openQuiz(null, d.warmCards);
  } else if (d.menu === 'warmup' && d.warmCards) beginRound(); // (all 10 done just before)
  else {
    if (d.menu === 'warmup') d.menu = 'class';
    openMenu(d.menu || null);
    const st = d.quizAt != null && d.stacks ? d.stacks[d.quizAt] : null;
    if (st && !d.menu && !d.over && st.owner !== 'player' && atStack(p, st, CS_STEALER.reach + 1)) openQuiz(st);
  }
  requestAnimationFrame(frame);
}

GAMES.push({
  id: 'cardshooter',
  label: 'Card Shooter',
  note: 'Throw cards in a first person arena: practice, fight an enemy, or steal card stacks by answering your cards.',
  minCards: 1,
  render: csRender,
});
