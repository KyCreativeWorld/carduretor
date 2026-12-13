// Light formatting for card text, shown on cards everywhere (study, games, the card list).
// Cards stay plain text; this only changes how they are drawn. It builds DOM nodes (never
// HTML), so nothing typed on a card can run as code.
//
//   *italic* or _italic_      **bold** or __bold__      ~~crossed out~~      `code`
//   - bullet  (also * or •)   1. numbered               two spaces of indent = a sub-item
//   \* puts a plain * on the card (works for the other marks, too)

const RT_ESCAPABLE = '\\*_~`-+';
const RT_PRIVATE = 0xE000; // escaped characters are parked in the private-use area while parsing
// Each rule: group 1 is the character just before the mark (kept as plain text; this stands in for
// lookbehind, which older iPhones can't parse), group 2 is what's inside the marks. Marked text
// never starts or ends with a space, and * or _ inside a word (2*3*4, snake_case) isn't a mark.
const RT_INLINE = [
  { tag: 'code', re: /()`([^`]+)`/, raw: true },
  { tag: 'strong', re: /()\*\*(\S(?:[\s\S]*?\S)?)\*\*/ },
  { tag: 'strong', re: /(^|[^_\w])__(\S(?:[\s\S]*?\S)?)__(?![_\w])/ },
  { tag: 's', re: /()~~(\S(?:[\s\S]*?\S)?)~~/ },
  { tag: 'em', re: /(^|[^*\w])\*([^\s*](?:[\s\S]*?[^\s*])?)\*(?![*\w])/ },
  { tag: 'em', re: /(^|[^_\w])_([^\s_](?:[\s\S]*?[^\s_])?)_(?![_\w])/ },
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
      if (!m) continue;
      const at = m.index + m[1].length; // where the mark itself starts
      if (!best || at < best.at) best = { rule, m, at };
    }
    if (!best) { out.push(rtUnpark(text)); break; }
    const { rule, m, at } = best;
    if (at) out.push(rtUnpark(text.slice(0, at)));
    const el = document.createElement(rule.tag);
    el.append(...(rule.raw ? [rtUnpark(m[2])] : rtInline(m[2])));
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

// ---- pasting ----
// Copying from Docs, Word, Notes, a web page or a spreadsheet puts formatted text on the
// clipboard. A plain text box would drop it; this turns it into the marks above instead.

const RT_BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'TABLE']);

// Marks around `text`, kept off any spaces at its edges (** bold ** wouldn't count as bold).
function rtWrap(text, mark) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  return m[2] ? m[1] + mark + m[2] + mark + m[3] : text;
}

// Characters in pasted text that would turn into formatting get a backslash.
function rtEscape(text) {
  return text
    .replace(/[\\*`~]/g, '\\$&')
    .replace(/(^|[^\w])_|_(?=[^\w]|$)/g, m => m.replace('_', '\\_'));
}

function rtIsBold(el, inherited) {
  const w = el.style && el.style.fontWeight;
  if (w) return w === 'bold' || w === 'bolder' || Number(w) >= 600; // Docs wraps everything in <b style="font-weight:normal">
  return inherited || /^(B|STRONG|TH|H[1-6])$/.test(el.tagName);
}

function rtIsItalic(el, inherited) {
  const s = el.style && el.style.fontStyle;
  if (s) return s === 'italic' || s === 'oblique';
  return inherited || /^(I|EM|CITE)$/.test(el.tagName);
}

function rtIsStruck(el, inherited) {
  const d = (el.style && (el.style.textDecoration || el.style.textDecorationLine)) || '';
  return inherited || /^(S|STRIKE|DEL)$/.test(el.tagName) || d.includes('line-through');
}

// Formatted clipboard HTML -> text with our marks. Never inserts the HTML anywhere.
function htmlToMarkup(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, head, template').forEach(n => n.remove());
  // BRK = "start a new line here unless one just started". Docs and Word make every line its own
  // paragraph, so paragraphs only break the line; a blank line in the document (an empty
  // paragraph or a <br> between them) is what becomes a blank line.
  const BRK = '\u0002';
  const isBlock = n => n && n.nodeType === 1 && (RT_BLOCKS.has(n.tagName) || /^(UL|OL|LI|TR|TD|TH|TBODY|THEAD)$/.test(n.tagName));

  function walk(node, ctx) {
    if (node.nodeType === 3) {
      // Indentation between tags in the HTML source isn't text.
      if (/^[ \t\r\n]*$/.test(node.nodeValue) && (isBlock(node.previousSibling) || isBlock(node.nextSibling)
        || (isBlock(node.parentNode) && (!node.previousSibling || !node.nextSibling)))) return '';
      const t = ctx.pre ? node.nodeValue : node.nodeValue.replace(/[ \t\r\n]+/g, ' ');
      return t ? (ctx.code ? t : rtEscape(t)) : '';
    }
    if (node.nodeType !== 1) return '';
    const tag = node.tagName;
    if (tag === 'BR') return '\n';
    if (tag === 'IMG' || tag === 'SVG') return '';

    const c = { ...ctx };
    const wasBold = c.bold, wasItalic = c.italic, wasStruck = c.struck;
    c.bold = rtIsBold(node, ctx.bold);
    c.italic = rtIsItalic(node, ctx.italic);
    c.struck = rtIsStruck(node, ctx.struck);
    const mono = /^(CODE|TT|KBD|SAMP|PRE)$/.test(tag) || /mono|courier|consolas/i.test((node.style && node.style.fontFamily) || '');
    if (mono && !ctx.code) c.code = true;
    if (tag === 'PRE') c.pre = true;
    if (tag === 'UL' || tag === 'OL') { c.depth = (ctx.depth ?? -1) + 1; c.counter = { n: Number(node.getAttribute('start') || 1), ordered: tag === 'OL' }; }

    if (tag === 'LI') {
      const depth = Math.max(ctx.depth ?? 0, 0);
      const marker = ctx.counter && ctx.counter.ordered ? `${ctx.counter.n++}. ` : '- ';
      const body = [...node.childNodes].map(ch => walk(ch, c)).join('').replace(/^[\s\u0002]+|[\s\u0002]+$/g, '');
      return `${BRK}${'\u0003'.repeat(depth)}${marker}${body}${BRK}`; // \u0003 = one level of indent
    }
    let inner = [...node.childNodes].map(ch => walk(ch, c)).join('');
    if (tag === 'TD' || tag === 'TH') return inner.replace(/\u0002/g, ' ').trim() + '\t';

    // Only mark what changed here, so nested bold-in-bold doesn't double up.
    if (c.code && !ctx.code) inner = rtWrap(inner, '`');
    else if (!ctx.code) {
      if (c.struck && !wasStruck) inner = rtWrap(inner, '~~');
      if (c.italic && !wasItalic) inner = rtWrap(inner, '*');
      if (c.bold && !wasBold) inner = rtWrap(inner, '**');
    }
    if (tag === 'TR') return BRK + inner.replace(/\t$/, '') + BRK; // rows are single lines
    // An empty paragraph (Docs: <p><br></p>, Word: <p>&nbsp;</p>) is a blank line.
    if ((tag === 'P' || tag === 'DIV') && /^[\s\u00a0\u0002]*$/.test(inner)) return BRK + '\n' + BRK;
    if (tag === 'UL' || tag === 'OL' || RT_BLOCKS.has(tag)) return BRK + inner + BRK;
    return inner;
  }

  // Resolve the breaks: one is dropped at the start of a line, and spaces next to it are dropped.
  let out = '', pending = false;
  for (const ch of walk(doc.body, {}).replace(/ /g, ' ')) {
    if (ch === BRK) { if (out && !out.endsWith('\n')) pending = true; continue; }
    if (pending && (ch === ' ' || ch === '\t')) continue;
    if (pending) { out += '\n'; pending = false; if (ch === ' ') continue; }
    out += ch;
  }
  return out
    .replace(/\u0003/g, '  ')
    .replace(/(\S) {2,}/g, '$1 ')  // doubled spaces where formatting met a space
    .replace(/[ \t]+\n/g, '\n')    // spaces left at line ends
    .replace(/\n{3,}/g, '\n\n')    // at most one blank line
    .replace(/^\s*\n|\s+$/g, '');  // blank lines at the edges
}

// Does this clipboard HTML carry anything beyond plain text worth converting?
function rtHasFormatting(html) {
  return /<(b|strong|i|em|s|strike|del|code|ul|ol|li|tr|td|br|h[1-6]|p|div)\b|font-weight|font-style|line-through/i.test(html);
}

// Make a textarea turn formatted pastes into marks (plain pastes are left alone).
function richPaste(box) {
  box.addEventListener('paste', e => {
    const html = e.clipboardData && e.clipboardData.getData('text/html');
    if (!html || !rtHasFormatting(html)) return;
    const text = htmlToMarkup(html);
    if (!text) return;
    e.preventDefault();
    box.focus();
    if (!document.execCommand('insertText', false, text)) { // keeps undo working where supported
      box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  return box;
}
