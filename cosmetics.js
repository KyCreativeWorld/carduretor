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

  // A tile of little five-petal flowers in `color`, with lighter centers.
  function flowers(color, { tile, alpha, seed = 7 }) {
    const rand = seeded(seed);
    const spots = [[0.25, 0.27, 0.15], [0.74, 0.7, 0.11], [0.78, 0.18, 0.07], [0.2, 0.8, 0.08]];
    const center = mix(color, '#ffffff', 0.55);
    let body = '';
    for (const [fx, fy, fr] of spots) {
      const cx = fx * tile, cy = fy * tile, r = fr * tile, turn = Math.floor(rand() * 72);
      let petals = '';
      for (let i = 0; i < 5; i++) {
        petals += `<ellipse cx="0" cy="${(-r * 0.55).toFixed(1)}" rx="${(r * 0.36).toFixed(1)}" ry="${(r * 0.55).toFixed(1)}" transform="rotate(${i * 72})"/>`;
      }
      body += `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${turn})"><g fill="${color}">${petals}</g>`
        + `<circle r="${(r * 0.26).toFixed(1)}" fill="${center}"/></g>`;
    }
    return url(`<svg xmlns="http://www.w3.org/2000/svg" width="${tile}" height="${tile}" viewBox="0 0 ${tile} ${tile}"><g opacity="${alpha}">${body}</g></svg>`);
  }

  const solid = c => `linear-gradient(${c}, ${c})`;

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
      // The bar and buttons get a dark base so the class-colored flowers show; text there is light.
      return {
        pat: `${flowers(color, { tile: 54, alpha: 0.9 })}, ${solid(mix(color, '#2b2629', 0.84))}`,
        card: flowers(color, { tile: 84, alpha: 0.2, seed: 13 }),
        page: flowers(color, { tile: 110, alpha: 0.08, seed: 17 }),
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
