// Light formatting for card text, shown on cards everywhere (study, games, the card list).
// Cards stay plain text; this only changes how they are drawn. It builds DOM nodes (never
// HTML), so nothing typed on a card can run as code.
//
//   *italic* or _italic_      **bold** or __bold__      ~~crossed out~~      `code`
//   - bullet  (also * or •)   1. numbered               two spaces of indent = a sub-item
//   \* puts a plain * on the card (works for the other marks, too)

const RT_ESCAPABLE = '\\*_~`-+';
const RT_PRIVATE = 0xE000; // escaped characters are parked in the private-use area while parsing
const RT_INLINE = [
  { tag: 'code', re: /`([^`]+)`/, raw: true },
  { tag: 'strong', re: /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/ },
  { tag: 'strong', re: /(?<![_\w])__(?=\S)([\s\S]+?)(?<=\S)__(?![_\w])/ },
  { tag: 's', re: /~~(?=\S)([\s\S]+?)(?<=\S)~~/ },
  { tag: 'em', re: /(?<![*\w])\*(?=[^\s*])([\s\S]+?)(?<=[^\s*])\*(?![*\w])/ },
  { tag: 'em', re: /(?<![_\w])_(?=[^\s_])([\s\S]+?)(?<=[^\s_])_(?![_\w])/ },
];

function rtUnpark(text) {
  return text.replace(/[-]/g, ch => RT_ESCAPABLE[ch.charCodeAt(0) - RT_PRIVATE] || ch);
}

// One line of text -> nodes.
function rtInline(text) {
  const out = [];
  while (text) {
    let best = null;
    for (const rule of RT_INLINE) {
      const m = rule.re.exec(text);
      if (m && (!best || m.index < best.m.index)) best = { rule, m };
    }
    if (!best) { out.push(rtUnpark(text)); break; }
    const { rule, m } = best;
    if (m.index) out.push(rtUnpark(text.slice(0, m.index)));
    const el = document.createElement(rule.tag);
    el.append(...(rule.raw ? [rtUnpark(m[1])] : rtInline(m[1])));
    out.push(el);
    text = text.slice(m.index + m[0].length);
  }
  return out;
}

// Whole card side -> an array of nodes (empty if there is nothing to show).
function richText(text) {
  text = String(text ?? '');
  if (!text) return [];
  // Park backslash-escaped marks so the rules above skip them.
  text = text.replace(/\\([\\*_~`\-+])/g, (_, c) => String.fromCharCode(RT_PRIVATE + RT_ESCAPABLE.indexOf(c)));
  const lines = text.replace(/\r/g, '').split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.map(line => {
    const el = document.createElement('span');
    const item = /^(\s*)([-*•+])\s+(\S.*)$/.exec(line);
    const num = !item && /^(\s*)(\d+)[.)]\s+(\S.*)$/.exec(line);
    const m = item || num;
    if (!m) {
      el.className = line.trim() ? 'rt-line' : 'rt-line rt-gap';
      el.append(...rtInline(line.trim()));
      return el;
    }
    el.className = 'rt-line rt-item' + (num ? ' rt-num' : '');
    el.style.setProperty('--rt-depth', Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)));
    const mark = document.createElement('span');
    mark.className = 'rt-mark';
    mark.textContent = num ? m[2] + '.' : '•';
    el.append(mark, ...rtInline(m[3].trim()));
    return el;
  });
}

// Replace what's inside `el` with the formatted text.
function setRich(el, text) {
  el.replaceChildren(...richText(text));
}
