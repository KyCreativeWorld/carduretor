// Card Shooter: a first person 3D arena where you throw playing cards. A pixel art deck sits in
// the bottom right of the view. Each class throws like a kind of gun (SMG, sniper, AR): how
// often, how hard, how accurately. A practice dummy stands in the arena:
// it has CS_DUMMY_HP health, falls over at 0 and gets back up. Damage numbers fade in and out
// where a card hits. A settings menu sets look sensitivity and the crosshair.
//   Computer: click the view to take the mouse, then click to throw (hold to keep throwing with
//             the SMG and AR); right click (hold) zooms the sniper. WASD or the arrow keys move,
//             the mouse looks, Space jumps (again in the air to double jump), Shift runs,
//             C opens the class menu, M the main menu, Esc lets go of the mouse.
//   Phone:    drag on the left side to move (a stick appears under your thumb), drag on the
//             right side to look, tap the deck to throw, Jump jumps (tap again in the air to double jump), Scope
//             zooms the sniper.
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
    interval: 0.09, auto: true, spread: 0.02, bloom: 0.006, maxSpread: 0.065,
    note: 'Sprays cards like an SMG. Hold to throw; the spray widens the longer you hold.',
  },
  {
    id: 'heavy', name: 'Heavy Handed Player', kind: 'Sniper', speed: 1, damage: 150,
    interval: 1.4, auto: false, spread: 0, bloom: 0, maxSpread: 0, scope: 4,
    note: 'A sniper: one card per click, dead on. Zoom in to pick off far targets.',
  },
  {
    id: 'poker', name: 'Poker Face', kind: 'AR', speed: 3, damage: 25,
    interval: 0.16, auto: true, spread: 0.004, bloom: 0.004, maxSpread: 0.035,
    note: 'An AR: accurate in short bursts, drifts if you hold it.',
  },
];
const CS_MOVE_SPREAD = 0.015, CS_AIR_SPREAD = 0.03; // extra spread while moving / in the air
const CS_CLASS_KEY = 'carduretor_shooter_class';
const csClass = id => CS_CLASSES.find(c => c.id === id) || CS_CLASSES[0];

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
const CS_WALK = 6.5, CS_RUN = 10, CS_JUMP = 7.4, CS_GRAVITY = 26;
const CS_START = { x: 0, z: 4 };                     // Test: the player starts here, facing the dummy
const CS_FIGHT_PLAYER = { x: 0, z: 22, yaw: 0 };     // Fight: the two sides of the arena
const CS_FIGHT_ENEMY = { x: 0, z: -22, yaw: Math.PI };
const CS_DUMMY_AT = { x: 0, z: -4 };
const CS_DUMMY_HP = 150;

// Box kinds, for the shader: 0 floor (grid lines), 1 crate (framed), 2 plain (bands every
// meter), 3 target (rings), 4 card (class color back with a white border), 5 plain, no bands.
// A box with `ghost` is solid to walk into but not drawn and not hit by cards.
function csWorld(accent, { dummy = true } = {}) {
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
  return solids;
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
    const F = CS_ARENA;
    quad([-F, 0, F], [F, 0, F], [F, 0, -F], [-F, 0, -F], [0, 1, 0], [0.44, 0.41, 0.43], 0, F * 2, F * 2);
  }
  for (const { x0, y0, z0, x1, y1, z1, color, kind: k, ghost } of solids) {
    if (ghost) continue;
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

// Movement, the same for the player and the enemy. It's meant to be easy to pick up, with
// plenty to learn:
//  - On the ground you move at the speed you want, right away (snappy).
//  - Late and early jumps count: just after running off a ledge (coyote time), or pressed just
//    before landing (the caller buffers the press for CS_BUFFER).
//  - Bunny hop: jump within CS_HOP_WINDOW of landing and you keep your speed instead of
//    dropping back to running speed.
//  - In the air you keep the speed you jumped with, and can drift slowly in other directions:
//    you gain speed toward the held direction gently (CS_AIR_ACCEL), only up to CS_AIR_CAP
//    *in that direction*.
//  - Air strafe: because that limit is per direction, holding a side key and turning smoothly
//    the same way curves you and builds speed (up to CS_MAX_SPEED).
//  - Wall jump: jump in the air while touching a wall to kick off it (CS_WALL_JUMPS per time
//    in the air). It doesn't use up the double jump.
//  - Double jump: a full jump that lets you pick a new direction, exactly as if you'd jumped
//    from the ground: you move the held direction at your walking or running speed (no
//    direction held: straight up).
const CS_AIR_ACCEL = 10;   // m/s² of push in the air...
const CS_AIR_CAP = 3;      // ...only while your speed along the held direction is under this
const CS_MAX_SPEED = 18;   // m/s
const CS_HOP_WINDOW = 0.1; // s after landing in which a jump keeps your speed
const CS_COYOTE = 0.1;     // s after leaving the ground in which a ground jump still works
const CS_BUFFER = 0.13;    // s an early jump press waits for a chance to jump
const CS_WALL_KICK = 7.5;  // m/s away from the wall
const CS_WALL_JUMPS = 2;
const CS_WALL_REACH = 0.15; // m: how close counts as touching a wall

// Jump. (dirX, dirZ) is the held direction (unit, or 0, 0) and `speed` the ground speed the
// body would move at; the double jump uses them to set the new movement. Returns 'ground', 'wall', 'double', or null if no jump is left.
function csJump(b, dirX, dirZ, speed) {
  b.vx = b.vx || 0; b.vz = b.vz || 0;
  if (b.ground || b.coyote > 0) {
    b.vy = CS_JUMP; b.ground = false; b.coyote = 0; b.jumps = 1; b.wallJumps = 0; b.wallT = 0;
    return 'ground';
  }
  if (b.wallT > 0 && (b.wallJumps || 0) < CS_WALL_JUMPS) {
    const [nx, nz] = b.wallN, into = b.vx * nx + b.vz * nz;
    if (into < 0) { b.vx -= nx * into; b.vz -= nz * into; } // drop the speed into the wall
    b.vx += nx * CS_WALL_KICK; b.vz += nz * CS_WALL_KICK;
    b.vy = CS_JUMP; b.wallJumps = (b.wallJumps || 0) + 1; b.wallT = 0;
    return 'wall';
  }
  if ((b.jumps || 0) >= 2) return null;
  b.vy = CS_JUMP; b.jumps = 2;
  b.vx = dirX * speed; b.vz = dirZ * speed; // as if jumping from the ground
  return 'double';
}

// The outward direction of a wall the body is touching (within CS_WALL_REACH), or null.
function csWallNear(b, solids) {
  const r = CS_RADIUS + CS_WALL_REACH;
  for (const s of solids) {
    if (s.ghost || s.y1 <= b.y + CS_STEP || s.y0 >= b.y + CS_EYE) continue;
    if (b.x + r <= s.x0 || b.x - r >= s.x1 || b.z + r <= s.z0 || b.z - r >= s.z1) continue;
    if (b.x <= s.x0) return [-1, 0];
    if (b.x >= s.x1) return [1, 0];
    if (b.z <= s.z0) return [0, -1];
    if (b.z >= s.z1) return [0, 1];
  }
  return null;
}

// Move a body for dt, wanting velocity (wantX, wantZ) in m/s. Returns how far it moved.
function csStep(b, solids, wantX, wantZ, dt) {
  b.vx = b.vx || 0; b.vz = b.vz || 0;
  const wantSpeed = Math.hypot(wantX, wantZ);
  if (b.ground) {
    b.landT = (b.landT ?? 1) + dt;
    const speed = Math.hypot(b.vx, b.vz);
    if (b.landT < CS_HOP_WINDOW && speed > Math.max(wantSpeed, CS_RUN) + 0.1) {
      // Just landed faster than running: hold the speed a moment, so a quick jump keeps it.
    } else {
      b.vx = wantX; b.vz = wantZ;
    }
  } else {
    b.landT = 0;
    if (!b.jumps) b.jumps = 1; // walked off a ledge: the double jump is still there
    if (wantSpeed > 0.01) {
      const wx = wantX / wantSpeed, wz = wantZ / wantSpeed;
      const along = b.vx * wx + b.vz * wz;
      const push = Math.min(CS_AIR_ACCEL * dt, Math.max(0, CS_AIR_CAP - along));
      b.vx += wx * push; b.vz += wz * push;
    }
    const speed = Math.hypot(b.vx, b.vz);
    if (speed > CS_MAX_SPEED) { b.vx *= CS_MAX_SPEED / speed; b.vz *= CS_MAX_SPEED / speed; }
  }
  const dx = b.vx * dt, dz = b.vz * dt, x0 = b.x, z0 = b.z;
  const wasGround = b.ground;
  csMove(b, solids, dx, dz, dt);
  // Running into something stops that part of the momentum.
  if (Math.abs(b.x - x0) < Math.abs(dx) * 0.5) b.vx = 0;
  if (Math.abs(b.z - z0) < Math.abs(dz) * 0.5) b.vz = 0;
  if (b.ground) {
    b.jumps = 0; b.wallJumps = 0; b.coyote = CS_COYOTE;
    if (!wasGround) b.landT = 0;
  } else {
    b.coyote = Math.max(0, (b.coyote || 0) - dt);
    // Touching a wall in the air (remembered briefly, so the timing isn't too strict).
    const wall = csWallNear(b, solids);
    if (wall) { b.wallN = wall; b.wallT = 0.12; } else b.wallT = Math.max(0, (b.wallT || 0) - dt);
  }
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
const CS_PLAYER_HITBOX = [{ x0: -0.3, y0: 0, z0: -0.3, x1: 0.3, y1: 1.8, z1: 0.3 }];

function csNewEnemy() {
  return {
    ...csNewDummy(CS_ENEMY_HP), stays: true,
    x: CS_FIGHT_ENEMY.x, y: 0, z: CS_FIGHT_ENEMY.z, vy: 0, ground: true, yaw: CS_FIGHT_ENEMY.yaw,
    cool: 1.2, seen: 0, stride: 0, legs: 0, clock: 0, dodgeIn: 4, dodgeSide: 0, detour: 0, detourSide: 1, stuckT: 0,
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
function csStepEnemy(e, p, solids, blockers, dt) {
  if (e.state !== 'up') return null;
  e.clock += dt;
  const dx = p.x - e.x, dz = p.z - e.z, dist = Math.hypot(dx, dz) || 1e-6;
  const ux = dx / dist, uz = dz / dist;

  // Point: turn toward the player.
  const diff = csAngle(Math.atan2(dx, -dz) - e.yaw);
  e.yaw = csAngle(e.yaw + Math.max(-CS_ENEMY.turn * dt, Math.min(CS_ENEMY.turn * dt, diff)));

  // Can it see the player's chest?
  const eye = [e.x, e.y + 1.7, e.z], chest = [p.x, p.y + 1.2, p.z];
  const span = Math.hypot(chest[0] - eye[0], chest[1] - eye[1], chest[2] - eye[2]);
  const look = [(chest[0] - eye[0]) / span, (chest[1] - eye[1]) / span, (chest[2] - eye[2]) / span];
  const sees = csRay(eye, look, solids).t >= span - 0.2;
  e.seen = sees ? e.seen + dt : 0;

  // Walk: in when far or out of sight, back when close, side to side in between. When stuck
  // on something, sidestep for a moment (alternating sides).
  let mx, mz;
  if (e.detour > 0) {
    e.detour -= dt;
    mx = -uz * e.detourSide + ux * 0.3; mz = ux * e.detourSide + uz * 0.3;
  } else if (!sees || dist > CS_ENEMY.far) { mx = ux; mz = uz; }
  else if (dist < CS_ENEMY.near) { mx = -ux * 0.7; mz = -uz * 0.7; }
  else { const side = Math.sin(e.clock * 0.9) * 0.6; mx = -uz * side; mz = ux * side; }
  // Dodge: now and then (sooner after being hit) it jumps, then near the top of the jump
  // double jumps to one side.
  e.dodgeIn -= dt;
  if (sees && e.ground && e.dodgeIn <= 0) {
    csJump(e, 0, 0, 0);
    e.dodgeSide = Math.random() < 0.5 ? 1 : -1;
    e.dodgeIn = 3 + Math.random() * 3.5;
  } else if (!e.ground && e.jumps === 1 && e.dodgeSide && e.vy < 1.5) {
    csJump(e, -uz * e.dodgeSide, ux * e.dodgeSide, CS_RUN); // (the same double jump as the player's)
    e.dodgeSide = 0;
  }
  // It moves with the player's physics: walking speed, gravity, jumps and momentum.
  const step = CS_WALK * dt;
  const moved = csStep(e, blockers, mx * CS_WALK, mz * CS_WALK, dt);
  const wanted = Math.hypot(mx, mz) * step;
  e.stride += moved * 3.2;
  e.legs += ((e.ground && moved > wanted * 0.3 && wanted > 1e-4 ? 1 : 0) - e.legs) * Math.min(1, dt * 8); // how much the legs swing
  if (e.ground && wanted > 1e-4 && moved < wanted * 0.3 && e.detour <= 0) {
    e.stuckT += dt;
    if (e.stuckT > 0.35) { e.detour = 1.1; e.detourSide = -e.detourSide; e.stuckT = 0; }
  } else e.stuckT = 0;

  // Throw: once it has seen you for a moment and is facing you.
  e.cool -= dt;
  if (!sees || e.seen < CS_ENEMY.react || Math.abs(diff) > 0.2 || e.cool > 0) return null;
  e.cool = CS_ENEMY.interval + Math.random() * 0.35;
  const pitch = Math.atan2(chest[1] - eye[1], dist);
  const f = [Math.sin(e.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(e.yaw) * Math.cos(pitch)];
  const right = CS_VEC.norm(CS_VEC.cross(f, [0, 1, 0])), up = CS_VEC.cross(right, f);
  const a = Math.random() * Math.PI * 2, r = CS_ENEMY.spread * Math.sqrt(Math.random());
  const dir = CS_VEC.norm(CS_VEC.add(CS_VEC.add(f, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a))));
  return { eye, dir, from: csLocalToWorld(CS_ENEMY_HAND, e.x, e.y, e.z, e.yaw) };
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
  showSpeed: true,  // a speed readout, to help learn hops and air strafing
  ch: { style: 'cross', color: '#FFFAFA', size: 10, thick: 2, gap: 3, dot: false, outline: true, opacity: 1, dynamic: true },
};
const CS_CH_COLORS = ['#FFFAFA', '#4ade80', '#facc15', '#22d3ee', '#f472b6', '#ef4444'];

function csLoadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(CS_SETTINGS_KEY)) || {}; } catch {}
  return { ...CS_DEFAULTS, ...saved, ch: { ...CS_DEFAULTS.ch, ...(saved.ch || {}) } };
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
  ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump',
};
const CS_MOUSE_SPEED = 0.0024; // radians per pixel at sensitivity 1
const CS_TOUCH_SPEED = 0.006;
const CS_FOV = 75;
const CS_CARD_SPEED = 38;      // m/s, for the card you see fly (the hit already counted)
const CS_STUCK_S = 4;          // how long a card stays stuck where it landed
const CS_DMG_MS = 1100;

// A fresh round of `mode` (null = nothing started yet, shown behind the main menu).
function csModeState(mode) {
  const at = mode === 'fight' ? CS_FIGHT_PLAYER : { ...CS_START, yaw: 0 };
  return {
    mode, player: { x: at.x, y: 0, z: at.z, vy: 0, ground: true }, yaw: at.yaw, pitch: 0,
    dummy: csNewDummy(), enemy: mode === 'fight' ? csNewEnemy() : null,
    myHp: CS_PLAYER_HP, over: null, endShown: false, fightTime: 0,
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
    Object.assign(d, csModeState(null), { klass: csClass(saved).id, menu: 'main' });
  }
  const p = d.player;
  const fight = d.mode === 'fight';
  const settings = csLoadSettings();

  // ---- the view and its overlays ----
  const canvas = h('canvas', { className: 'cs-canvas', tabIndex: 0, 'aria-label': 'Card Shooter arena' });
  const help = h('div', { className: 'cs-help' }, coarse
    ? [h('strong', {}, 'Tap to start'), h('span', {}, 'Drag on the left to move, drag on the right to look, tap the deck to throw, Jump twice to double jump.')]
    : [h('strong', {}, 'Click to play'), h('span', {}, 'Click to throw, right click to zoom (Heavy Handed). WASD or arrows to move, mouse to look, Space to jump (twice to double jump), Shift to run, C for classes, M for the menu. Esc lets go of the mouse.')]);
  const stickBase = h('div', { className: 'cs-stick', hidden: true }, h('div', { className: 'cs-knob' }));
  const jumpBtn = h('button', { type: 'button', className: 'cs-jump cs-round', hidden: !coarse, 'aria-label': 'Jump' }, 'Jump');
  const scopeBtn = h('button', { type: 'button', className: 'cs-scope-btn cs-round', hidden: true, 'aria-pressed': 'false' }, 'Scope');
  const expandBtn = h('button', { type: 'button', className: 'cs-expand small secondary' });
  const menuBtn = h('button', { type: 'button', className: 'cs-menu-btn small secondary' }, 'Menu');
  const classBtn = h('button', { type: 'button', className: 'cs-class-btn small secondary', title: 'Class' });
  const settingsBtn = h('button', { type: 'button', className: 'cs-settings-btn small secondary', 'aria-label': 'Settings', title: 'Settings' }, icon('gear'));
  const crosshair = csCrosshairEl();
  const scope = h('div', { className: 'cs-scope', hidden: true, 'aria-hidden': 'true' }, h('div', { className: 'cs-scope-lens' }));
  const reload = h('div', { className: 'cs-reload', hidden: true }, h('div', {}));
  const hp = h('div', { className: 'cs-hp', hidden: true }, h('div', { className: 'cs-hp-fill' }));
  // Fight: your health (bottom left) and a red flash when you're hit.
  const myHp = h('div', { className: 'cs-me', hidden: !fight },
    h('span', { className: 'cs-me-label' }, 'You'),
    h('div', { className: 'cs-me-bar' }, h('div', { className: 'cs-me-fill' })),
    h('span', { className: 'cs-me-num' }));
  const hurt = h('div', { className: 'cs-hurt', 'aria-hidden': 'true' });
  const speedo = h('div', { className: 'cs-speed', 'aria-hidden': 'true' });
  const hand = csDeck(accentHex);
  const handBox = h('div', { className: 'cs-hand-box' + (coarse ? ' tap' : ''), role: coarse ? 'button' : null, 'aria-label': coarse ? 'Throw a card' : null });
  handBox.append(hand);
  const menu = h('div', { className: 'cs-menu', hidden: true });
  const wrap = h('div', { className: 'cs-wrap' },
    canvas, hurt, scope, crosshair,
    reload, hp, myHp, speedo, handBox, stickBase, jumpBtn, scopeBtn, help,
    h('div', { className: 'cs-top-left' }, menuBtn, classBtn, settingsBtn), expandBtn, menu,
  );
  box.append(wrap);
  csStyleCrosshair(crosshair, settings.ch);

  const solids = csWorld(accent, { dummy: !fight });
  // The enemy's cards are red, or blue when the class color is already reddish.
  const enemyColor = Math.hypot(accent[0] - 0.8, accent[1] - 0.2, accent[2] - 0.2) < 0.45 ? [0.2, 0.42, 0.85] : [0.8, 0.2, 0.18];
  let gfx = null;
  try {
    gfx = csGl(canvas, {
      world: csMesh(solids, { floor: true }),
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
  let firing = false, cooldown = 0, bob = 0;
  let punch = 0; // a quick widening of the view on a wall jump, fading
  let bloom = 0;      // extra spread from throwing, settles back to 0
  let scoped = false; // wants to zoom in
  let zoom = 0;       // 0 (normal) .. 1 (zoomed all the way)
  const stick = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 };
  const looks = new Map(); // touch pointerId -> last x, y
  const cards = [];        // flying and stuck cards
  const numbers = [];      // damage numbers: { el, at, born }
  let now = 0;
  let retired = false; // set when a new round replaces this screen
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
  const fov = () => CS_FOV / (1 + ((klass().scope || 1) - 1) * zoom) + 7 * punch;

  // ---- menus: main, class, settings, and the end of a fight ----
  const showClassBtn = () => { classBtn.textContent = klass().name; };
  // Start Test or Fight: a fresh round in that arena, then pick a class.
  const startMode = mode => {
    retired = true; // this screen's loop stops now (the new one may take a moment to appear)
    Object.assign(d, csModeState(mode), { menu: 'class' });
    api.rerender(); // rebuilds the screen (the arena differs: Fight has no dummy)
  };
  const pips = n => h('span', { className: 'cs-pips', 'aria-label': `${n} out of 5` },
    [1, 2, 3, 4, 5].map(i => h('span', { className: i <= n ? 'on' : '' })));
  const openMenu = which => {
    if (!which && (!d.mode || d.over)) which = d.over ? 'end' : 'main'; // nothing to go back to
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
    if (which === 'main') {
      const item = (label, note, run, extra = {}) => h('button', { type: 'button', className: 'cs-mode', onclick: run, ...extra },
        h('span', { className: 'cs-mode-name' }, label), h('span', { className: 'cs-mode-note' }, note));
      menu.replaceChildren(
        h('h3', { className: 'cs-title' }, 'Card Shooter'),
        h('div', { className: 'cs-modes' },
          d.mode && !d.over ? item('Resume', `Back to ${d.mode === 'fight' ? 'the fight' : 'testing'}.`, () => openMenu(null), { 'data-mode': 'resume' }) : null,
          item('Test', 'Practice in the arena with a target dummy.', () => startMode('test'), { 'data-mode': 'test' }),
          item('Fight', 'Face an enemy from the other side of the arena.', () => startMode('fight'), { 'data-mode': 'fight' }),
          item('How to move', 'Double jumps, hops, air strafing and wall jumps.', () => openMenu('moves'), { 'data-mode': 'moves' }),
          item('Settings', 'Look sensitivity and the crosshair.', () => openMenu('settings'), { 'data-mode': 'settings' }),
          item('Exit', 'Leave Card Shooter.', () => { retired = true; leaveGame(); }, { 'data-mode': 'exit' })),
      );
      const first = menu.querySelector('.cs-mode');
      if (first) first.focus({ preventScroll: true });
    } else if (which === 'moves') {
      const key = (pc, phone) => coarse ? phone : pc;
      const tip = (name, how) => h('li', {}, h('strong', {}, name), ' ', how);
      menu.replaceChildren(
        h('h3', {}, 'How to move'),
        h('ul', { className: 'cs-moves' },
          tip('Run.', key('Hold Shift.', 'Push the stick all the way.')),
          tip('Double jump.', key('Press Space again in the air.', 'Tap Jump again in the air.') + ' It’s a fresh jump in whatever direction you’re holding, at full speed, as if you’d jumped from the ground. Jump forward, then double jump sideways to dodge.'),
          tip('Bunny hop.', 'Jump again right as you land and you keep your speed instead of slowing to a run. A press just before landing counts, so you can time it early.'),
          tip('Drift.', 'In the air you keep going the way you jumped, but you can drift slowly in other directions.'),
          tip('Air strafe.', key('In the air, let go of W, hold A or D, and turn the mouse smoothly the same way.', 'In the air, push the stick sideways and drag to look the same way.') + ' You curve and pick up speed. Chain it with hops to go faster than running.'),
          tip('Wall jump.', 'Jump in the air while touching a wall or crate to kick off it, twice per jump. It doesn’t use up your double jump.'),
          tip('Late jumps.', 'You can still jump just after running off an edge.'),
          tip('Watch your speed.', 'The number at the bottom shows how fast you’re going (Settings can hide it).')),
        h('div', { className: 'cs-menu-actions' },
          h('button', { type: 'button', className: 'primary', onclick: () => openMenu('main') }, 'Back')),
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
          h('button', { type: 'button', className: 'primary', onclick: () => startMode('fight') }, 'Fight again'),
          h('button', { type: 'button', onclick: () => openMenu('main') }, 'Main menu')),
      );
      menu.querySelector('button').focus({ preventScroll: true });
    } else if (which === 'class') {
      menu.replaceChildren(
        h('h3', {}, 'Choose your class'),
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
      );
      const chosen = menu.querySelector('.cs-class.chosen');
      if (chosen) chosen.focus({ preventScroll: true });
    } else if (which === 'settings') {
      renderSettings();
    } else {
      canvas.focus({ preventScroll: true });
    }
  };
  const pick = id => {
    d.klass = id;
    cooldown = 0;
    bloom = 0;
    try { localStorage.setItem(CS_CLASS_KEY, id); } catch {}
    showClassBtn();
    openMenu(null);
  };
  menuBtn.addEventListener('click', () => openMenu(d.menu === 'main' ? null : 'main'));
  classBtn.addEventListener('click', () => openMenu(d.menu === 'class' ? null : 'class'));
  settingsBtn.addEventListener('click', () => openMenu(d.menu === 'settings' ? null : 'settings'));
  showClassBtn();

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
          toggle('Show my speed', () => st.showSpeed, v => { st.showSpeed = v; }),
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
          Object.assign(settings, JSON.parse(JSON.stringify(CS_DEFAULTS)));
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
    return { eye: [p.x, p.y + CS_EYE, p.z], f, right, up };
  };
  const throwCard = () => {
    const k = klass();
    cooldown = k.interval;
    const { eye, f, right, up } = view();
    // The card leaves somewhere inside the spread cone around the crosshair.
    const spread = spreadNow(), a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
    const dir = CS_VEC.norm(CS_VEC.add(CS_VEC.add(f, right, Math.tan(r * Math.cos(a))), up, Math.tan(r * Math.sin(a))));
    const targets = [];
    if (!fight && d.dummy.state === 'up') targets.push({ id: 'dummy', boxes: csPlace(CS_DUMMY_HITBOXES, CS_DUMMY_AT.x, 0, CS_DUMMY_AT.z) });
    if (fight && d.enemy.state === 'up') targets.push({ id: 'enemy', boxes: csPlace(CS_ENEMY_HITBOX, d.enemy.x, d.enemy.y, d.enemy.z) });
    const hit = csRay(eye, dir, solids, targets);
    const at = CS_VEC.add(eye, dir, hit.t);
    if (hit.what === 'enemy' && d.enemy.dodgeIn > 0.4 && Math.random() < 0.35) d.enemy.dodgeIn = 0.15 + Math.random() * 0.25; // flinch into a dodge
    if (hit.what === 'dummy' || hit.what === 'enemy') {
      const dealt = csHitDummy(hit.what === 'dummy' ? d.dummy : d.enemy, k.damage, dir);
      if (dealt) damageNumber(dealt, at, k.damage >= 100);
    }
    bloom = Math.min(k.maxSpread - k.spread, bloom + k.bloom);
    // The card you see starts at the hand (or the middle when zoomed) and flies to where the hit landed.
    const from = zoom > 0.5 ? CS_VEC.add(CS_VEC.add(eye, up, -0.15), f, 0.4)
      : CS_VEC.add(CS_VEC.add(CS_VEC.add(eye, right, 0.28), up, -0.26), f, 0.45);
    addCard(from, at, dir, hit.what, CS_CARD_SPEED * (k.scope ? 2 : 1), d.yaw, null);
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
  // Fight: the enemy throws. A hit costs you health and flashes the view red.
  const enemyThrow = shot => {
    const hit = csRay(shot.eye, shot.dir, solids, [{ id: 'player', boxes: csPlace(CS_PLAYER_HITBOX, p.x, p.y, p.z) }]);
    const at = CS_VEC.add(shot.eye, shot.dir, hit.t);
    if (hit.what === 'player') {
      d.myHp = Math.max(0, d.myHp - CS_ENEMY.damage);
      hurt.classList.remove('on');
      void hurt.offsetWidth; // restart the flash
      hurt.classList.add('on');
    }
    addCard(shot.from, at, shot.dir, hit.what, CS_CARD_SPEED * 0.8, d.enemy.yaw, enemyColor);
  };
  // A press throws right away (so a quick tap counts); automatic classes keep throwing while held.
  const startFiring = () => {
    if (d.over || retired) return;
    firing = true;
    if (cooldown === 0) throwCard();
  };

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
      if (d.menu === 'moves' || (d.menu === 'settings' && !d.mode)) { e.preventDefault(); openMenu('main'); return; }
      if (d.menu) { e.preventDefault(); openMenu(null); return; }
      // (Esc with the mouse free opens the menu; full screen is left with its button.)
      if (d.mode && document.pointerLockElement !== canvas) { e.preventDefault(); openMenu('main'); return; }
    }
    if (e.code === 'KeyC' && !e.metaKey && !e.ctrlKey && d.mode && !d.over) { e.preventDefault(); openMenu(d.menu === 'class' ? null : 'class'); return; }
    if (e.code === 'KeyM' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); openMenu(d.menu === 'main' ? null : 'main'); return; }
    const k = CS_KEYS[e.code];
    if (!k || d.menu) return;
    e.preventDefault();
    if (k === 'jump') { if (!e.repeat) jumpBuffer = CS_BUFFER; } else keys.add(k);
  };
  const onKeyUp = e => { const k = CS_KEYS[e.code]; if (k) keys.delete(k); };
  const onBlur = () => { keys.clear(); firing = false; scoped = false; };

  // ---- mouse ----
  const onMouseMove = e => {
    if (document.pointerLockElement !== canvas) return;
    turn(e.movementX, e.movementY, CS_MOUSE_SPEED);
  };
  const onLockChange = () => {
    const locked = document.pointerLockElement === canvas;
    wrap.classList.toggle('locked', locked);
    help.hidden = locked || !!d.menu;
    if (!locked) { keys.clear(); firing = false; scoped = false; }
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
    if (d.menu) return;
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

  // Full screen is on to start with, and stays as the player left it from round to round
  // (d.expanded), so a new fight doesn't drop them out of it.
  // "Full screen" fills the browser window at once, and the whole screen too where the browser
  // allows it (computers, Android; not iPhone Safari, where filling the window is the most a
  // page can do). Browsers only go truly full screen on a tap or click, so that happens on the
  // first one in the game. The page itself goes full screen (not this view), so a new round
  // that rebuilds the view doesn't drop out of it. If the player leaves true full screen (Esc),
  // it isn't forced again until they press the Full screen button.
  const page = document.documentElement;
  const goFull = () => {
    if (!d.expanded || d.fsDeclined || !page.requestFullscreen || document.fullscreenElement) return;
    try {
      const r = page.requestFullscreen({ navigationUI: 'hide' });
      if (r && r.catch) r.catch(() => {});
    } catch {}
  };
  const setExpanded = on => {
    d.expanded = on;
    wrap.classList.toggle('expanded', on);
    page.classList.toggle('cs-expanded', on);
    expandBtn.textContent = on ? 'Exit full screen' : 'Full screen';
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  };
  setExpanded(d.expanded !== false);
  expandBtn.addEventListener('click', () => {
    setExpanded(!d.expanded);
    if (d.expanded) { d.fsDeclined = false; goFull(); }
    canvas.focus({ preventScroll: true });
  });
  wrap.addEventListener('pointerdown', goFull, true); // any tap or click in the game
  const onFullChange = () => {
    if (document.fullscreenElement) d.wentFull = true;
    else if (d.wentFull) { d.wentFull = false; d.fsDeclined = true; } // they left it: don't force it back
  };
  document.addEventListener('fullscreenchange', onFullChange);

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
    document.removeEventListener('fullscreenchange', onFullChange);
    // (A new round's screen may already be full screen; only undo it when none is.)
    if (!document.querySelector('.cs-wrap.expanded')) {
      document.documentElement.classList.remove('cs-expanded');
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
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
    if (!d.menu && !d.over) {
      mx = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) + stick.dx;
      mz = (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) - stick.dy;
    }
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const run = (keys.has('run') || Math.hypot(stick.dx, stick.dy) > 0.95) && zoom < 0.5;
    const speed = (run ? CS_RUN : CS_WALK) * (zoom > 0.5 ? 0.55 : 1); // m/s, slower while zoomed in
    const sin = Math.sin(d.yaw), cos = Math.cos(d.yaw);
    const wx = (mx * cos + mz * sin), wz = (mx * sin - mz * cos); // the held direction, in the world
    if (jumpBuffer > 0 && !d.menu && !d.over) {
      const how = csJump(p, wx, wz, speed); // (wx, wz: the held direction, length 0..1)
      if (how) jumpBuffer = 0;
      if (how === 'wall') punch = 1;
    }
    jumpBuffer = Math.max(0, jumpBuffer - dt);
    const enemyUp = fight && d.enemy.state === 'up';
    csStep(p, enemyUp ? solids.concat(csPlace(CS_ENEMY_HITBOX, d.enemy.x, d.enemy.y, d.enemy.z)) : solids, wx * speed, wz * speed, dt);
    punch *= Math.exp(-dt * 6);
    speedo.hidden = !settings.showSpeed || !!d.menu;
    if (!speedo.hidden) speedo.textContent = `${Math.hypot(p.vx, p.vz).toFixed(1)} m/s`;

    // Fight: the enemy acts; the round ends when one of you is down.
    if (fight && !d.menu && !d.over) {
      d.fightTime += dt;
      const blockers = solids.concat(csPlace(CS_PLAYER_HITBOX, p.x, p.y, p.z));
      const shot = csStepEnemy(d.enemy, p, solids, blockers, dt);
      if (shot) enemyThrow(shot);
      if (d.enemy.state !== 'up') { d.over = 'win'; endAt = now + CS_FALL_S + 0.6; }
      else if (d.myHp <= 0) { d.over = 'lose'; endAt = now + 0.9; firing = false; }
    }
    if (d.over && !d.endShown && now >= endAt) openMenu('end');

    // Zooming (only the sniper has a scope).
    const wantZoom = scoped && !!k.scope && !d.menu;
    zoom = Math.max(0, Math.min(1, zoom + (wantZoom ? dt : -dt) / 0.15));
    scopeBtn.hidden = !coarse || !k.scope;
    scopeBtn.setAttribute('aria-pressed', String(scoped));
    scope.hidden = zoom < 0.9;
    wrap.classList.toggle('zoomed', zoom >= 0.9);

    // Throwing, and spread settling back.
    cooldown = Math.max(0, cooldown - dt);
    if (firing && cooldown === 0 && !d.menu && !d.over && k.auto) throwCard();
    if (!firing || !k.auto) bloom = Math.max(0, bloom - dt * k.maxSpread * 4);
    reload.hidden = cooldown === 0 || k.interval < 0.6; // only the slow throwers need to see it fill
    if (!reload.hidden) reload.firstChild.style.width = `${(1 - cooldown / k.interval) * 100}%`;

    // The dummy and the cards.
    const D = CS_DUMMY_AT;
    const items = [['world', CS_MAT.identity()]];
    if (!fight) {
      const lean = csStepDummy(d.dummy, dt), ax = d.dummy.axis;
      items.push(['dummy', CS_MAT.multiply(CS_MAT.translate(D.x, 0, D.z), CS_MAT.rotate(ax[0], ax[1], ax[2], lean))]);
    } else {
      // The enemy: body turned to its yaw, leaning when hit or falling; legs swing as it walks.
      const e = d.enemy, lean = csStepDummy(e, dt), ax = e.axis;
      const base = CS_MAT.chain(CS_MAT.translate(e.x, e.y, e.z), CS_MAT.rotate(ax[0], ax[1], ax[2], lean), CS_MAT.rotate(0, 1, 0, Math.PI - e.yaw));
      const swing = Math.sin(e.stride) * 0.6 * e.legs;
      items.push(['enemy', base, enemyColor]);
      items.push(['leg', CS_MAT.chain(base, CS_MAT.translate(-0.15, 0.85, 0), CS_MAT.rotate(1, 0, 0, swing)), enemyColor]);
      items.push(['leg', CS_MAT.chain(base, CS_MAT.translate(0.15, 0.85, 0), CS_MAT.rotate(1, 0, 0, -swing)), enemyColor]);
    }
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

    const { eye, f } = view();
    const vp = gfx.draw(eye, f, items, fov());

    // The crosshair widens with the spread (how far from the middle a card may land, in pixels).
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const spreadPx = Math.tan(spreadNow()) / Math.tan(fov() * Math.PI / 360) * ch / 2;
    csStyleCrosshair(crosshair, settings.ch, Math.max(0, spreadPx - 1));

    // Overlays placed over the 3D view: the dummy's health bar and the damage numbers.
    const target = fight ? d.enemy : d.dummy;
    const head = fight ? [d.enemy.x, d.enemy.y + 2.25, d.enemy.z] : [D.x, 2.2, D.z];
    const top = target.state === 'up' ? csProject(vp, head, cw, ch) : null;
    hp.hidden = !top;
    if (top) {
      hp.style.transform = `translate(${top.x}px, ${top.y}px) translate(-50%, -100%)`;
      hp.firstChild.style.width = `${target.hp / target.max * 100}%`;
    }
    if (fight) {
      myHp.querySelector('.cs-me-fill').style.width = `${d.myHp / CS_PLAYER_HP * 100}%`;
      myHp.querySelector('.cs-me-num').textContent = String(d.myHp);
      myHp.classList.toggle('low', d.myHp <= 30);
    }
    for (let i = numbers.length - 1; i >= 0; i--) {
      const n = numbers[i], age = (now - n.born) * 1000;
      if (age > CS_DMG_MS) { n.el.remove(); numbers.splice(i, 1); continue; }
      const s = csProject(vp, CS_VEC.add(n.at, [0, age / CS_DMG_MS * 0.5, 0]), cw, ch);
      n.el.hidden = !s;
      if (s) n.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    }

    // The hand bobs while walking.
    const walking = len > 0.05 && p.ground;
    bob += walking ? dt * (run ? 13 : 9) : 0;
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
  note: 'Throw cards in a first person arena. Pick a class, hit the dummy. (More coming soon.)',
  minCards: 1,
  render: csRender,
});
