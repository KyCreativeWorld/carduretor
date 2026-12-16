// How cosmetics look. Each finish and pattern is a list of CSS background layers built in the
// class's color, handed to the page as custom properties (see "Cosmetics" in styles.css):
//   --cos-fin       finish on the strong surfaces: top bar, class buttons
//   --cos-fin-soft  finish on text boxes, list rows and card tiles (fainter)
//   --cos-fin-card  finish on flash cards
//   --cos-pat       pattern on the top bar and class buttons
//   --cos-pat-card  pattern on flash cards: kept faint, so their text is easy to read in any color
//   --cos-pat-page  pattern behind the page (fainter still)
// A finish sits on top of a pattern, so a class can use one of each. Patterns are drawn as SVG
// tiles; their stars twinkle with CSS animations inside the SVG (off when reduced motion is on).

const Cosmetics = (() => {
  const NEUTRAL = '#8a7f86'; // stands in for the class color when a class has none

  // ---- colors ----
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const toHex = c => `#${c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
  const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t)); // t = how much of b
  const rgba = (hex, a) => `rgba(${rgb(hex).join(', ')}, ${a})`;
  const luminance = hex => {
    const [r, g, b] = rgb(hex).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const url = svg => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

  // A small repeatable random sequence, so a tile looks the same every time.
  function seeded(seed) {
    let x = seed >>> 0;
    return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
  }

  // A tile of stars that fade in and out. shape 'sparkle' (four points) or 'dot'.
  function stars({ w, h, count, seed, shape = 'sparkle', peak = 0.7, rMin = 1, rMax = 2.4, color = '#ffffff' }) {
    const rand = seeded(seed);
    let body = '';
    for (let i = 0; i < count; i++) {
      const x = (rand() * w).toFixed(1), y = (rand() * h).toFixed(1);
      const r = rMin + rand() * (rMax - rMin);
      const dur = (3 + rand() * 3.5).toFixed(2), delay = (-rand() * 6).toFixed(2);
      const style = `animation-duration:${dur}s;animation-delay:${delay}s`;
      if (shape === 'dot') {
        body += `<circle class="s" style="${style}" cx="${x}" cy="${y}" r="${(r * 0.55).toFixed(2)}"/>`;
      } else {
        const X = +x, Y = +y;
        body += `<path class="s" style="${style}" d="M${X} ${(Y - r).toFixed(1)}Q${X} ${Y} ${(X + r).toFixed(1)} ${Y}Q${X} ${Y} ${X} ${(Y + r).toFixed(1)}Q${X} ${Y} ${(X - r).toFixed(1)} ${Y}Q${X} ${Y} ${X} ${(Y - r).toFixed(1)}Z"/>`;
      }
    }
    return url(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><style>`
      + `.s{fill:${color};opacity:0;animation:t 4s ease-in-out infinite}`
      + `@keyframes t{0%,100%{opacity:0}45%,55%{opacity:${peak}}}`
      + `@media (prefers-reduced-motion:reduce){.s{animation:none;opacity:${(peak * 0.6).toFixed(2)}}}`
      + `</style>${body}</svg>`);
  }

  // A tile of flower sprigs scattered as spots: each a curved green stem with leaves and a
  // five-petal flower in `color` (with a lighter center). Spots are placed apart so they
  // don't overlap, at random sizes and tilts; ones near an edge also draw on the far side so
  // the tile repeats without seams.
  function sprigs(color, { tile, alpha, seed = 7, count = 5 }) {
    const rand = seeded(seed);
    const center = mix(color, '#ffffff', 0.6);
    const stemColor = '#4f8f46', leafColor = '#5fa653', veinColor = '#3d7336';
    const spots = [];
    for (let tries = 0; spots.length < count && tries < 400; tries++) {
      const x = rand() * tile, y = rand() * tile, size = tile * (0.2 + rand() * 0.1);
      const far = spots.every(o => {
        const dx = Math.min(Math.abs(o.x - x), tile - Math.abs(o.x - x));
        const dy = Math.min(Math.abs(o.y - y), tile - Math.abs(o.y - y));
        return Math.hypot(dx, dy) > (o.size + size) * 0.62;
      });
      if (far) spots.push({ x, y, size, tilt: -35 + rand() * 70, bend: (rand() < 0.5 ? -1 : 1) * (0.15 + rand() * 0.2), leafSide: rand() < 0.5 ? -1 : 1, turn: rand() * 72 });
    }
    const f = n => n.toFixed(1);
    const sprig = ({ size, tilt, bend, leafSide, turn }) => {
      // drawn upright around (0, 0): stem from the bottom (0, h/2) up to the flower at (0, -h/2)
      const h = size, r = size * 0.24, top = -h / 2 + r * 0.6, bottom = h / 2;
      const cx = bend * h; // stem curve
      const stem = `<path d="M0 ${f(bottom)}Q${f(cx)} ${f((top + bottom) / 2)} 0 ${f(top)}" fill="none" stroke="${stemColor}" stroke-width="${f(Math.max(1, size * 0.045))}" stroke-linecap="round"/>`;
      const leaf = (t, side, len) => {
        // a leaf leaving the stem at fraction t (0 = bottom, 1 = top)
        const y = bottom + (top - bottom) * t, x = cx * 2 * t * (1 - t);
        const ang = side * (50 + 15 * t);
        return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(ang)})">`
          + `<path d="M0 0Q${f(len * 0.35)} ${f(-len * 0.5)} 0 ${f(-len)}Q${f(-len * 0.35)} ${f(-len * 0.5)} 0 0Z" fill="${leafColor}"/>`
          + `<path d="M0 0L0 ${f(-len * 0.85)}" stroke="${veinColor}" stroke-width="${f(Math.max(0.5, size * 0.015))}"/></g>`;
      };
      let petals = '';
      for (let i = 0; i < 5; i++) {
        petals += `<ellipse cx="0" cy="${f(-r * 0.55)}" rx="${f(r * 0.4)}" ry="${f(r * 0.58)}" transform="rotate(${i * 72})"/>`;
      }
      const flower = `<g transform="translate(0 ${f(top)}) rotate(${f(turn)})"><g fill="${color}">${petals}</g><circle r="${f(r * 0.28)}" fill="${center}"/></g>`;
      return `<g transform="rotate(${f(tilt)})">${stem}${leaf(0.3, leafSide, size * 0.32)}${leaf(0.55, -leafSide, size * 0.26)}${flower}</g>`;
    };
    let body = '';
    for (const sp of spots) {
      const art = sprig(sp);
      for (const ox of [-tile, 0, tile]) {
        for (const oy of [-tile, 0, tile]) {
          const x = sp.x + ox, y = sp.y + oy;
          if (x < -sp.size || x > tile + sp.size || y < -sp.size || y > tile + sp.size) continue;
          body += `<g transform="translate(${f(x)} ${f(y)})">${art}</g>`;
        }
      }
    }
    return url(`<svg xmlns="http://www.w3.org/2000/svg" width="${tile}" height="${tile}" viewBox="0 0 ${tile} ${tile}"><g opacity="${alpha}">${body}</g></svg>`);
  }

  const solid = c => `linear-gradient(${c}, ${c})`;

  // Pearl: a soft rainbow sheen stretched over the whole surface, slowly sliding back and
  // forth (the SVG has no size, so it fills the surface).
  function pearl(alpha) {
    const stops = ['#ffd6ec', '#d6e8ff', '#d9ffe9', '#fff3cf', '#f0d9ff', '#ffd6ec']
      .map((c, i, all) => `<stop offset="${(i / (all.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join('');
    return url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><style>`
      + `.p{animation:m 9s ease-in-out infinite alternate}@keyframes m{to{transform:translateX(-100px)}}`
      + `@media (prefers-reduced-motion:reduce){.p{animation:none}}</style>`
      + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0.35">${stops}</linearGradient>`
      + `<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.5"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`
      + `<rect class="p" x="0" y="0" width="200" height="100" fill="url(#g)" opacity="${alpha}"/>`
      + `<rect width="100" height="100" fill="url(#w)" opacity="${(alpha * 0.5).toFixed(2)}"/></svg>`);
  }

  // Honeycomb: a tile of pointy-top hexagons (radius r) outlined in `line`, the middle one filled with `fill`.
  function honeycomb({ r, line, fill, width, alpha }) {
    const w = Math.sqrt(3) * r, h = 3 * r;
    const hex = (cx, cy) => Array.from({ length: 6 }, (_, k) => {
      const a = (Math.PI / 180) * (60 * k - 90);
      return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    }).join(' ');
    const cells = [[0, 0], [w, 0], [w / 2, 1.5 * r], [0, h], [w, h]];
    const body = cells.map(([x, y], i) => `<polygon points="${hex(x, y)}" fill="${i === 2 && fill ? fill : 'none'}" stroke="${line}" stroke-width="${width}"/>`).join('');
    return url(`<svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(2)}" height="${h}" viewBox="0 0 ${w.toFixed(2)} ${h}"><g opacity="${alpha}">${body}</g></svg>`);
  }

  // ---- finishes ----
  function finishLayers(id) {
    if (id === 'gloss') {
      return {
        fin: 'linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.05) 48%, rgba(255, 255, 255, 0) 52%, rgba(0, 0, 0, 0.05) 100%)',
        soft: 'linear-gradient(180deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0.02) 50%, rgba(255, 255, 255, 0) 52%)',
        card: 'linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 46%, rgba(255, 255, 255, 0) 50%)',
      };
    }
    if (id === 'glass') {
      const sheen = a => `linear-gradient(135deg, rgba(255, 255, 255, ${a}) 0%, rgba(255, 255, 255, ${a * 0.25}) 42%, rgba(255, 255, 255, 0) 60%, rgba(255, 255, 255, ${a * 0.4}) 100%)`;
      return { fin: sheen(0.14), soft: sheen(0.06), card: sheen(0.07) };
    }
    if (id === 'glitter') {
      return {
        fin: stars({ w: 96, h: 64, count: 6, seed: 11, peak: 0.75, rMin: 1.4, rMax: 2.6 }),
        soft: stars({ w: 120, h: 80, count: 4, seed: 23, peak: 0.35, rMin: 1.2, rMax: 2.2 }),
        card: stars({ w: 150, h: 120, count: 7, seed: 31, peak: 0.5, rMin: 1.4, rMax: 2.8 }),
      };
    }
    if (id === 'pearl') {
      return { fin: pearl(0.18), soft: pearl(0.08), card: pearl(0.1) };
    }
    return { fin: 'none', soft: 'none', card: 'none' };
  }

  // ---- patterns ----
  function patternLayers(id, color) {
    if (id === 'plaid') {
      const dark = mix(color, '#000000', 0.45), light = mix(color, '#ffffff', 0.35);
      const plaid = (d, l, base) => [0, 90].map(deg => `repeating-linear-gradient(${deg}deg, `
        + `${rgba(d, base)} 0 7px, transparent 7px 13px, ${rgba(l, base * 0.6)} 13px 15px, transparent 15px 22px, `
        + `${rgba(d, base * 0.55)} 22px 25px, transparent 25px 34px)`).join(', ');
      return {
        pat: plaid(dark, light, 0.32),
        card: plaid(color, light, 0.13),
        page: plaid(color, light, 0.035),
      };
    }
    if (id === 'floral') {
      // A very dark class color is lifted a little so its flowers still show on black.
      const bloom = luminance(color) < 0.08 ? mix(color, '#ffffff', 0.3) : color;
      // Flower sprigs spotted on black (text on it is light). On flash cards the flowers are
      // dimmer, so the words stay easy to read; behind the page they're faint.
      return {
        pat: `${sprigs(bloom, { tile: 58, alpha: 1, seed: 7, count: 3 })}, ${solid('#000000')}`,
        card: `${sprigs(bloom, { tile: 150, alpha: 0.4, seed: 13, count: 5 })}, ${solid('#0d0c0d')}`,
        page: sprigs(bloom, { tile: 190, alpha: 0.1, seed: 17, count: 5 }),
      };
    }
    if (id === 'space') {
      const aura = (a, b) => `radial-gradient(ellipse 70% 90% at 18% 30%, ${rgba(color, a)}, transparent 70%), `
        + `radial-gradient(ellipse 60% 80% at 82% 75%, ${rgba(mix(color, '#ffffff', 0.25), b)}, transparent 70%)`;
      const starsStrong = stars({ w: 110, h: 70, count: 12, seed: 5, shape: 'dot', peak: 0.95, rMin: 1, rMax: 2.4 });
      const starsCard = stars({ w: 160, h: 130, count: 16, seed: 9, shape: 'dot', peak: 0.75, rMin: 1, rMax: 2.6 });
      const starsPage = stars({ w: 220, h: 220, count: 14, seed: 3, shape: 'dot', peak: 0.55, rMin: 1, rMax: 2.4 });
      return {
        pat: `${starsStrong}, ${aura(0.45, 0.3)}, ${solid(mix(color, '#120f18', 0.86))}`,
        card: `${starsCard}, ${aura(0.24, 0.16)}, ${solid(mix(color, '#1d1823', 0.9))}`,
        page: `${starsPage}, ${aura(0.1, 0.07)}`,
      };
    }
    if (id === 'honeycomb') {
      const dark = mix(color, '#000000', 0.4), light = mix(color, '#ffffff', 0.3);
      return {
        pat: honeycomb({ r: 11, line: dark, fill: rgba(light, 0.35), width: 1.6, alpha: 0.75 }),
        card: honeycomb({ r: 18, line: color, fill: rgba(color, 0.35), width: 1.4, alpha: 0.22 }),
        page: honeycomb({ r: 26, line: color, fill: '', width: 1.2, alpha: 0.07 }),
      };
    }
    return { pat: 'none', card: 'none', page: 'none' };
  }

  // Put a finish and a pattern (in `color`) on an element: the page's <html> (root: true), or a
  // preview. Classes: cos (any cosmetic), finish-<id>, pattern-<id>; previews get fin-<id> / pat-<id>.
  function apply(el, { finish = 'plain', pattern = 'none', color = '', root = false }) {
    const c = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color.toLowerCase() : NEUTRAL;
    const f = finishLayers(finish), p = patternLayers(pattern, c);
    const props = {
      '--cos-fin': f.fin, '--cos-fin-soft': f.soft, '--cos-fin-card': f.card,
      '--cos-pat': p.pat, '--cos-pat-card': p.card, '--cos-pat-page': p.page,
      '--cos-color': c,
    };
    for (const [k, v] of Object.entries(props)) if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v);
    const [fp, pp] = root ? ['finish-', 'pattern-'] : ['fin-', 'pat-'];
    for (const x of FINISHES) el.classList.toggle(fp + x.id, x.id === finish);
    for (const x of PATTERNS) el.classList.toggle(pp + x.id, x.id === pattern);
    if (root) el.classList.toggle('cos', finish !== 'plain' || pattern !== 'none');
  }

  function clear(el) {
    for (const k of ['--cos-fin', '--cos-fin-soft', '--cos-fin-card', '--cos-pat', '--cos-pat-card', '--cos-pat-page', '--cos-color']) el.style.removeProperty(k);
    el.classList.remove('cos', ...FINISHES.map(x => `finish-${x.id}`), ...PATTERNS.map(x => `pattern-${x.id}`));
  }

  return { apply, clear, mix };
})();
