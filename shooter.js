// Card Shooter: a first person 3D arena where you throw playing cards. You hold a deck in
// your right hand; a class (picked from a menu) sets how often you can throw and how hard each
// card hits. A practice dummy stands in the arena: it has CS_DUMMY_HP health, falls over at 0
// and gets back up. Damage numbers fade in and out where a card hits.
//   Computer: click the view to take the mouse, then click to throw (hold to keep throwing);
//             WASD or the arrow keys move, the mouse looks, Space jumps, Shift runs, C opens
//             the class menu, Esc lets go of the mouse.
//   Phone:    drag on the left side to move (a stick appears under your thumb), drag on the
//             right side to look, tap the deck to throw, the Jump button jumps.
// A thrown card flies so you can see it, but the hit counts the moment it leaves your hand
// (whatever is under the crosshair). Drawn with plain WebGL (no libraries) so it works offline.
// Registered in GAMES (see games.js).

// =====================================================================
// Classes
// =====================================================================

// speed is out of 5: how often the class can throw (CS_INTERVAL gives the seconds between throws).
const CS_CLASSES = [
  { id: 'speed', name: 'Speed Dealer', speed: 5, damage: 15, note: 'Quick flicks, light hits.' },
  { id: 'heavy', name: 'Heavy Handed Player', speed: 1, damage: 150, note: 'Slow throws that hit like a truck.' },
  { id: 'poker', name: 'Poker Face', speed: 3, damage: 25, note: 'Steady, middle of the road.' },
];
const CS_INTERVAL = { 1: 1.5, 2: 1.05, 3: 0.65, 4: 0.4, 5: 0.25 };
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
const CS_WALK = 4.5, CS_RUN = 7.5, CS_JUMP = 5.2, CS_GRAVITY = 14;
const CS_START = { x: 0, z: 4 };
const CS_DUMMY_AT = { x: 0, z: -4 };
const CS_DUMMY_HP = 150;

// Box kinds, for the shader: 0 floor (grid lines), 1 crate (framed), 2 plain (bands every
// meter), 3 target (rings), 4 card (class color back with a white border), 5 plain, no bands.
// A box with `ghost` is solid to walk into but not drawn and not hit by cards.
function csWorld(accent) {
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
  const D = CS_DUMMY_AT;
  box(D.x - 0.32, 0, D.z - 0.32, D.x + 0.32, 2, D.z + 0.32, wall, 2, { ghost: true });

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
const CS_DUMMY_HITBOXES = [
  { x0: -0.32, y0: 0.92, z0: -0.2, x1: 0.32, y1: 1.99, z1: 0.2 },
  { x0: -0.09, y0: 0, z0: -0.09, x1: 0.09, y1: 0.95, z1: 0.09 },
];
// A playing card, lying flat and centered on the origin (long side along z).
const CS_CARD_PARTS = [{ x0: -0.09, y0: -0.003, z0: -0.125, x1: 0.09, y1: 0.003, z1: 0.125, color: [1, 1, 1], kind: 4 }];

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

// What a card thrown from `o` along `dir` hits first: { t, what: 'dummy' | 'solid' | 'floor' | null }.
function csRay(o, dir, solids, dummyStanding) {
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
  if (dummyStanding) {
    const D = CS_DUMMY_AT;
    for (const h of CS_DUMMY_HITBOXES) {
      const t = csRayBox(o, dir, { x0: h.x0 + D.x, x1: h.x1 + D.x, y0: h.y0, y1: h.y1, z0: h.z0 + D.z, z1: h.z1 + D.z });
      if (t < best.t) best = { t, what: 'dummy' };
    }
  }
  return best;
}

// =====================================================================
// The dummy's state (no DOM)
// =====================================================================

const CS_FALL_S = 0.5, CS_DOWN_S = 3, CS_RISE_S = 0.8;

const csNewDummy = () => ({ hp: CS_DUMMY_HP, state: 'up', t: 0, axis: [1, 0, 0], wobble: 9 });

// A card hits the dummy for `damage`, thrown along `dir`. Returns the damage dealt.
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
  else if (dm.state === 'down' && dm.t >= CS_DOWN_S) { dm.state = 'rising'; dm.t = 0; }
  else if (dm.state === 'rising' && dm.t >= CS_RISE_S) { Object.assign(dm, csNewDummy()); }
  const flat = Math.PI / 2;
  if (dm.state === 'falling') return flat * (dm.t / CS_FALL_S) ** 2;
  if (dm.state === 'down') return flat;
  if (dm.state === 'rising') return flat * (1 - dm.t / CS_RISE_S) ** 3;
  return Math.sin(dm.wobble * 18) * 0.16 * Math.exp(-dm.wobble * 5); // a wobble after a hit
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
uniform vec3 uEye; uniform vec3 uSky; uniform vec3 uAccent;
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
    // Card: the class color with a white border (the back), on both faces.
    vec2 m = min(vUv, vec2(1.0) - vUv);
    c = min(m.x, m.y) < 0.12 ? vec3(0.98) : uAccent;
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
  const uViewProj = u('uViewProj'), uModel = u('uModel'), uEye = u('uEye');
  gl.uniform3fv(u('uSky'), CS_SKY);
  gl.uniform3fv(u('uAccent'), accent);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);

  const drawMesh = (m, model) => {
    m.bufs.forEach((buf, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.vertexAttribPointer(locs[i], ATTRS[i][2], gl.FLOAT, false, 0, 0);
    });
    gl.uniformMatrix4fv(uModel, false, model);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  };

  return {
    // Draws the scene: `items` are [meshName, modelMatrix]. Returns the view-projection matrix.
    draw(eye, f, items) {
      const w = canvas.width, hgt = canvas.height;
      gl.viewport(0, 0, w, hgt);
      gl.clearColor(...CS_SKY, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const proj = CS_MAT.perspective(75 * Math.PI / 180, w / Math.max(1, hgt), 0.05, 200);
      const vp = CS_MAT.multiply(proj, CS_MAT.look(eye, f));
      gl.uniformMatrix4fv(uViewProj, false, vp);
      gl.uniform3fv(uEye, eye);
      for (const [name, model] of items) drawMesh(gpu[name], model);
      return vp;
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
// The hand: a deck of cards held in the right hand (SVG, bottom right of the view)
// =====================================================================

function csHand(accentHex) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 240 230');
  svg.setAttribute('class', 'cs-hand');
  svg.setAttribute('aria-hidden', 'true');
  const back = (x, y) => `
    <rect x="${x}" y="${y}" width="92" height="128" rx="8" fill="#FFFAFA" stroke="#cfc7cb" stroke-width="1.5"/>
    <rect x="${x + 7}" y="${y + 7}" width="78" height="114" rx="4" fill="${accentHex}"/>
    <rect x="${x + 7}" y="${y + 7}" width="78" height="114" rx="4" fill="url(#cs-lattice)"/>
    <rect x="${x + 12}" y="${y + 12}" width="68" height="104" rx="3" fill="none" stroke="#FFFAFA" stroke-opacity="0.55" stroke-width="1.5"/>`;
  svg.innerHTML = `
    <defs>
      <pattern id="cs-lattice" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <path d="M0 0H10M0 0V10" stroke="#FFFAFA" stroke-opacity="0.28" stroke-width="1.6"/>
      </pattern>
      <linearGradient id="cs-skin" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#e2b08c"/><stop offset="1" stop-color="#c48a64"/>
      </linearGradient>
    </defs>
    <g class="cs-hand-body">
      <!-- fingers curled around the far edge of the deck -->
      <g transform="rotate(-16 120 120)">
        <rect x="160" y="46" width="22" height="30" rx="11" fill="url(#cs-skin)" stroke="#a8724f" stroke-width="1.2"/>
        <rect x="162" y="74" width="22" height="30" rx="11" fill="url(#cs-skin)" stroke="#a8724f" stroke-width="1.2"/>
        <rect x="163" y="102" width="21" height="28" rx="10.5" fill="url(#cs-skin)" stroke="#a8724f" stroke-width="1.2"/>
      </g>
      <!-- the deck: edges under a face-down top card -->
      <g transform="rotate(-16 120 120)">
        <rect x="80" y="62" width="92" height="128" rx="8" fill="#e7e1e4" stroke="#b9b0b4" stroke-width="1.5"/>
        <rect x="78" y="59" width="92" height="128" rx="8" fill="#f1ecee" stroke="#c4bbc0" stroke-width="1.5"/>
        <rect x="76" y="56" width="92" height="128" rx="8" fill="#f6f2f4" stroke="#c4bbc0" stroke-width="1.5"/>
        ${back(74, 53)}
      </g>
      <!-- palm and wrist from the corner, thumb across the near edge -->
      <path d="M150 230 C150 196 160 178 178 168 C196 158 214 150 240 150 L240 230 Z" fill="url(#cs-skin)" stroke="#a8724f" stroke-width="1.2"/>
      <path d="M176 172 C160 166 140 168 120 180 C110 186 108 196 116 200 C124 204 140 196 156 192 C168 189 178 188 186 186 Z" fill="url(#cs-skin)" stroke="#a8724f" stroke-width="1.2"/>
      <path d="M118 182 C116 186 115 192 117 196" fill="none" stroke="#f0cdb2" stroke-width="2" stroke-linecap="round"/>
      <path d="M196 230 L196 200 C204 186 222 178 240 176 L240 230 Z" fill="#4d464a"/>
      <path d="M196 200 C204 186 222 178 240 176" fill="none" stroke="#6a6266" stroke-width="3"/>
    </g>
    <!-- the card that flies off on a throw -->
    <g class="cs-flick" transform="rotate(-16 120 120)">${back(74, 53)}</g>`;
  return svg;
}

// =====================================================================
// The game screen
// =====================================================================

const CS_KEYS = {
  KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b',
  KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
  ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump',
};
const CS_MOUSE_SPEED = 0.0024; // radians per pixel
const CS_TOUCH_SPEED = 0.006;
const CS_CARD_SPEED = 38;      // m/s, for the card you see fly (the hit already counted)
const CS_STUCK_S = 4;          // how long a card stays stuck where it landed
const CS_DMG_MS = 1100;

function csRender(box, api) {
  const cls = mainClass(api.cards);
  const accentHex = (api.cards.find(c => c.class === cls && c.class_color) || {}).class_color || '#8a7f86';
  const accent = CS_HEX(accentHex);
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const d = api.data;
  if (!d.player) {
    let saved = null;
    try { saved = localStorage.getItem(CS_CLASS_KEY); } catch {}
    Object.assign(d, {
      player: { x: CS_START.x, y: 0, z: CS_START.z, vy: 0, ground: true }, yaw: 0, pitch: 0,
      klass: csClass(saved).id, dummy: csNewDummy(), menu: true,
    });
  }
  const p = d.player;

  // ---- the view and its overlays ----
  const canvas = h('canvas', { className: 'cs-canvas', tabIndex: 0, 'aria-label': 'Card Shooter arena' });
  const helpText = () => coarse
    ? [h('strong', {}, 'Tap to start'), h('span', {}, 'Drag on the left to move, drag on the right to look, tap the deck to throw.')]
    : [h('strong', {}, 'Click to play'), h('span', {}, 'Click to throw. WASD or arrows to move, mouse to look, Space to jump, Shift to run, C for classes. Esc lets go of the mouse.')];
  const help = h('div', { className: 'cs-help' }, helpText());
  const stickBase = h('div', { className: 'cs-stick', hidden: true }, h('div', { className: 'cs-knob' }));
  const jumpBtn = h('button', { type: 'button', className: 'cs-jump', hidden: !coarse, 'aria-label': 'Jump' }, 'Jump');
  const expandBtn = h('button', { type: 'button', className: 'cs-expand small secondary' }, 'Full screen');
  const classBtn = h('button', { type: 'button', className: 'cs-class-btn small secondary' });
  const reload = h('div', { className: 'cs-reload', hidden: true }, h('div', {}));
  const hp = h('div', { className: 'cs-hp', hidden: true }, h('div', { className: 'cs-hp-fill' }));
  const hand = csHand(accentHex);
  const handBox = h('div', { className: 'cs-hand-box' + (coarse ? ' tap' : ''), role: coarse ? 'button' : null, 'aria-label': coarse ? 'Throw a card' : null });
  handBox.append(hand);
  const menu = h('div', { className: 'cs-menu', hidden: true });
  const wrap = h('div', { className: 'cs-wrap' },
    canvas,
    h('div', { className: 'cs-crosshair', 'aria-hidden': 'true' }),
    reload, hp, handBox, stickBase, jumpBtn, help, classBtn, expandBtn, menu,
  );
  box.append(wrap);

  const solids = csWorld(accent);
  let gfx = null;
  try {
    gfx = csGl(canvas, {
      world: csMesh(solids, { floor: true }),
      dummy: csMesh(CS_DUMMY_PARTS, { bottoms: true }),
      card: csMesh(CS_CARD_PARTS, { bottoms: true }),
    }, accent);
  } catch (err) { console.error(err); }
  if (!gfx) {
    wrap.replaceChildren(h('p', { className: 'hint' }, 'Card Shooter needs WebGL, which this browser has turned off or doesn\'t support.'));
    return;
  }

  const keys = new Set();
  let jumpQueued = false, firing = false, cooldown = 0, bob = 0;
  const stick = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 };
  const looks = new Map(); // touch pointerId -> last x, y
  const cards = [];        // flying and stuck cards: { from, to, t, dur, spin, yaw, stuck, until }
  const numbers = [];      // damage numbers: { el, at, born }
  let now = 0;

  // ---- class menu ----
  const showClassBtn = () => { classBtn.textContent = `Class: ${csClass(d.klass).name}`; };
  const pips = n => h('span', { className: 'cs-pips', 'aria-label': `${n} out of 5` },
    [1, 2, 3, 4, 5].map(i => h('span', { className: i <= n ? 'on' : '' })));
  const openMenu = on => {
    d.menu = on;
    menu.hidden = !on;
    help.hidden = on || document.pointerLockElement === canvas;
    if (on) {
      firing = false;
      keys.clear();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      menu.replaceChildren(
        h('h3', {}, 'Choose your class'),
        h('div', { className: 'cs-classes' }, CS_CLASSES.map(c => h('button', {
          type: 'button',
          className: 'cs-class' + (c.id === d.klass ? ' chosen' : ''),
          'data-class': c.id,
          onclick: () => pick(c.id),
        },
        h('span', { className: 'cs-class-name' }, c.name),
        h('span', { className: 'cs-stat' }, h('span', {}, 'Throwing speed'), pips(c.speed)),
        h('span', { className: 'cs-stat' }, h('span', {}, 'Damage'), h('strong', {}, String(c.damage))),
        h('span', { className: 'cs-class-note' }, c.note)))),
      );
      const chosen = menu.querySelector('.cs-class.chosen');
      if (chosen) chosen.focus({ preventScroll: true });
    } else {
      canvas.focus({ preventScroll: true });
    }
  };
  const pick = id => {
    d.klass = id;
    cooldown = 0;
    try { localStorage.setItem(CS_CLASS_KEY, id); } catch {}
    showClassBtn();
    openMenu(false);
  };
  classBtn.addEventListener('click', () => openMenu(!d.menu));
  showClassBtn();

  // ---- throwing ----
  const flick = () => {
    hand.classList.remove('throw');
    void hand.getBoundingClientRect(); // restart the animation
    hand.classList.add('throw');
  };
  const view = () => {
    const f = [Math.sin(d.yaw) * Math.cos(d.pitch), Math.sin(d.pitch), -Math.cos(d.yaw) * Math.cos(d.pitch)];
    const right = CS_VEC.norm(CS_VEC.cross(f, [0, 1, 0]));
    const up = CS_VEC.cross(right, f);
    return { eye: [p.x, p.y + CS_EYE, p.z], f, right, up };
  };
  const throwCard = () => {
    const k = csClass(d.klass);
    cooldown = CS_INTERVAL[k.speed];
    const { eye, f, right, up } = view();
    const hit = csRay(eye, f, solids, d.dummy.state === 'up');
    const at = CS_VEC.add(eye, f, hit.t);
    if (hit.what === 'dummy') {
      const dealt = csHitDummy(d.dummy, k.damage, f);
      if (dealt) damageNumber(dealt, at, k.damage >= 100);
    }
    // The card you see starts at the hand and flies to where the hit landed.
    const from = CS_VEC.add(CS_VEC.add(CS_VEC.add(eye, right, 0.28), up, -0.26), f, 0.45);
    const dist = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    // Stop just short of a surface so a stuck card pokes out of it.
    const to = hit.what ? CS_VEC.add(at, f, hit.what === 'floor' ? 0 : -0.04) : at;
    if (hit.what === 'floor') to[1] = 0.004;
    cards.push({ from, to, t: 0, dur: Math.max(0.05, dist / CS_CARD_SPEED), spin: 0, yaw: d.yaw, stuck: false, sticks: hit.what === 'solid' || hit.what === 'floor' });
    if (cards.length > 40) cards.shift();
    flick();
  };

  // A press throws right away (so a quick tap counts) and keeps throwing while held.
  const startFiring = () => {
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

  // ---- keyboard ----
  const playing = () => document.pointerLockElement === canvas || wrap.contains(document.activeElement) || wrap.classList.contains('expanded');
  const onKeyDown = e => {
    if (!playing() || document.querySelector('.overlay')) return;
    if (e.key === 'Escape') {
      if (d.menu) { e.preventDefault(); openMenu(false); return; }
      if (wrap.classList.contains('expanded') && document.pointerLockElement !== canvas) { expandBtn.click(); return; }
    }
    if (e.code === 'KeyC' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); openMenu(!d.menu); return; }
    const k = CS_KEYS[e.code];
    if (!k || d.menu) return;
    e.preventDefault();
    if (k === 'jump') { if (!e.repeat) jumpQueued = true; } else keys.add(k);
  };
  const onKeyUp = e => { const k = CS_KEYS[e.code]; if (k) keys.delete(k); };
  const onBlur = () => { keys.clear(); firing = false; };

  // ---- mouse ----
  const onMouseMove = e => {
    if (document.pointerLockElement !== canvas) return;
    d.yaw += e.movementX * CS_MOUSE_SPEED;
    d.pitch = Math.max(-1.5, Math.min(1.5, d.pitch - e.movementY * CS_MOUSE_SPEED));
  };
  const onLockChange = () => {
    const locked = document.pointerLockElement === canvas;
    wrap.classList.toggle('locked', locked);
    help.hidden = locked || d.menu;
    if (!locked) { keys.clear(); firing = false; }
  };
  const onMouseUp = e => { if (e.button === 0) firing = false; };

  // ---- touch (and mouse) on the view ----
  canvas.addEventListener('pointerdown', e => {
    canvas.focus({ preventScroll: true });
    if (d.menu) return;
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      if (document.pointerLockElement === canvas) { startFiring(); return; }
      if (canvas.requestPointerLock) {
        const r = canvas.requestPointerLock();
        if (r && r.catch) r.catch(() => {});
      }
      return;
    }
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
      d.yaw += (e.clientX - lx) * CS_TOUCH_SPEED;
      d.pitch = Math.max(-1.5, Math.min(1.5, d.pitch - (e.clientY - ly) * CS_TOUCH_SPEED));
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
  jumpBtn.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) jumpQueued = true; });
  // On a phone the deck is the throw button: tap, or hold to keep throwing.
  if (coarse) {
    handBox.addEventListener('pointerdown', e => { e.preventDefault(); if (!d.menu) { help.hidden = true; startFiring(); } });
    const stopFiring = () => { firing = false; };
    handBox.addEventListener('pointerup', stopFiring);
    handBox.addEventListener('pointercancel', stopFiring);
    handBox.addEventListener('pointerleave', stopFiring);
    handBox.addEventListener('contextmenu', e => e.preventDefault());
  }

  expandBtn.addEventListener('click', () => {
    const on = !wrap.classList.contains('expanded');
    wrap.classList.toggle('expanded', on);
    document.documentElement.classList.toggle('cs-expanded', on);
    expandBtn.textContent = on ? 'Exit full screen' : 'Full screen';
    canvas.focus({ preventScroll: true });
  });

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
    document.documentElement.classList.remove('cs-expanded');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  };

  // ---- the loop ----
  let last = null;
  const frame = ts => {
    if (!canvas.isConnected) { stop(); return; } // left the game screen
    const dt = last === null ? 0 : Math.min(0.05, (ts - last) / 1000);
    last = ts;
    now += dt;
    fit();

    // Moving. Wanted direction, relative to where the player faces: x = right, z = forward.
    let mx = 0, mz = 0;
    if (!d.menu) {
      mx = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) + stick.dx;
      mz = (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) - stick.dy;
    }
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const run = keys.has('run') || Math.hypot(stick.dx, stick.dy) > 0.95;
    const speed = (run ? CS_RUN : CS_WALK) * dt;
    const sin = Math.sin(d.yaw), cos = Math.cos(d.yaw);
    const dx = (mx * cos + mz * sin) * speed, dz = (mx * sin - mz * cos) * speed;
    if (jumpQueued && p.ground) { p.vy = CS_JUMP; p.ground = false; }
    jumpQueued = false;
    csMove(p, solids, dx, dz, dt);

    // Throwing.
    cooldown = Math.max(0, cooldown - dt);
    if (firing && cooldown === 0 && !d.menu) throwCard();
    const full = CS_INTERVAL[csClass(d.klass).speed];
    reload.hidden = cooldown === 0 || full < 0.6; // only the slow throwers need to see it fill
    if (!reload.hidden) reload.firstChild.style.width = `${(1 - cooldown / full) * 100}%`;

    // The dummy and the cards.
    const lean = csStepDummy(d.dummy, dt);
    const D = CS_DUMMY_AT, ax = d.dummy.axis;
    const items = [['world', CS_MAT.identity()], ['dummy', CS_MAT.multiply(CS_MAT.translate(D.x, 0, D.z), CS_MAT.rotate(ax[0], ax[1], ax[2], lean))]];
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
      const k = Math.min(1, c.t / c.dur);
      const at = CS_VEC.add(c.from, CS_VEC.add(c.to, c.from, -1), k);
      items.push(['card', CS_MAT.chain(CS_MAT.translate(...at), CS_MAT.rotate(0, 1, 0, -c.yaw + c.spin), CS_MAT.rotate(1, 0, 0, 0.08))]);
    }

    const { eye, f } = view();
    const vp = gfx.draw(eye, f, items);

    // Overlays placed over the 3D view: the dummy's health bar and the damage numbers.
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const top = d.dummy.state === 'up' ? csProject(vp, [D.x, 2.2, D.z], cw, ch) : null;
    hp.hidden = !top;
    if (top) {
      hp.style.transform = `translate(${top.x}px, ${top.y}px) translate(-50%, -100%)`;
      hp.firstChild.style.width = `${d.dummy.hp / CS_DUMMY_HP * 100}%`;
    }
    for (let i = numbers.length - 1; i >= 0; i--) {
      const n = numbers[i], age = (now - n.born) * 1000;
      if (age > CS_DMG_MS) { n.el.remove(); numbers.splice(i, 1); continue; }
      const s = csProject(vp, CS_VEC.add(n.at, [0, age / CS_DMG_MS * 0.5, 0]), cw, ch);
      n.el.hidden = !s;
      if (s) n.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    }

    // The hand bobs while walking.
    const moving = len > 0.05 && p.ground;
    bob += moving ? dt * (run ? 13 : 9) : 0;
    const amp = moving ? 1 : 0;
    handBox.style.transform = `translate(${Math.sin(bob) * 5 * amp}px, ${Math.abs(Math.cos(bob)) * 6 * amp + (p.ground ? 0 : -6)}px)`;

    requestAnimationFrame(frame);
  };
  openMenu(!!d.menu);
  requestAnimationFrame(frame);
}

GAMES.push({
  id: 'cardshooter',
  label: 'Card Shooter',
  note: 'Throw cards in a first person arena. Pick a class, hit the dummy. (More coming soon.)',
  minCards: 1,
  render: csRender,
});
