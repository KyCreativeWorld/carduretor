// Cardency: the in-game currency (for cosmetics later). Each class has its own wallet.
//
// Earning (studying is always the fastest way):
//   Study:   2 for a Right answer, 1 for a Wrong one (honest answers still pay).
//   Games:   1 for a Right answer, plus a small bonus for winning.
//
// Syncing: every device keeps running totals per class, {earned, spent}, that only ever go
// up. The sheet keeps one row per class per device ("Cardency - <name>" tab) and each side
// takes the larger number, so devices can earn offline at the same time and nothing is
// counted twice or lost. A wallet's balance = the sum over devices of earned - spent.
// Renaming a class moves its balance: this device "spends" it from the old name and "earns"
// it under the new one.
//
// Cosmetics: a class can buy color finishes and patterns with its own Cardency, and use one of
// each. Each row also carries the cosmetics bought on that device (owned only grows, so the
// rows are combined) and, per slot, the one it last chose with the time it chose it (the
// latest choice on any device wins).

const CARDENCY = {
  studyRight: 2,
  studyWrong: 1,
  gameRight: 1,
  gameWrong: 0,
  winBonus: 5,
};

// Cosmetics, in four slots (see cosmetics.js, playOutcome in games.js, and killFx in shooter.js
// for how they look):
//   finish:  a coat on the class color (top bar, color dot, class buttons, text boxes, flash cards)
//   pattern: a design in the class color (top bar, page background, class buttons, flash cards)
//   win:     the celebration when a game with the class's cards is won
//   kill:    Card Shooter's effect where an enemy you knock out stood (bought in its menu)
// The first of each slot is the free default. Each costs more than the one before it.
const COSMETICS = [
  { id: 'plain', slot: 'finish', name: 'Plain', price: 0, note: 'The class color as it is.' },
  { id: 'gloss', slot: 'finish', name: 'Gloss', price: 150, note: 'A soft, polished shine.' },
  { id: 'glass', slot: 'finish', name: 'Glass', price: 400, note: 'Lightly frosted, with a bright edge.' },
  { id: 'glitter', slot: 'finish', name: 'Glitter', price: 1000, note: 'Tiny sparkles that twinkle like stars.' },
  { id: 'pearl', slot: 'finish', name: 'Pearl', price: 1500, note: 'A soft rainbow sheen that slowly shifts.' },
  { id: 'none', slot: 'pattern', name: 'None', price: 0, note: 'No design.' },
  { id: 'plaid', slot: 'pattern', name: 'Plaid', price: 300, note: 'Crossing stripes in shades of the class color.' },
  { id: 'floral', slot: 'pattern', name: 'Floral', price: 600, note: 'Flowers on stems with leaves, spotted on black. The flowers are the class color.' },
  { id: 'space', slot: 'pattern', name: 'Space', price: 1200, note: 'A glowing aura in the class color, with blinking stars.' },
  { id: 'honeycomb', slot: 'pattern', name: 'Honeycomb', price: 1500, note: 'Hexagons in shades of the class color.' },
  { id: 'confetti', slot: 'win', name: 'Confetti', price: 0, note: 'Confetti bursts in from both sides.' },
  { id: 'balloons', slot: 'win', name: 'Balloons', price: 250, note: 'Balloons in shades of the class color float up.' },
  { id: 'petals', slot: 'win', name: 'Petal shower', price: 500, note: 'Petals in the class color drift down.' },
  { id: 'coins', slot: 'win', name: 'Coin rain', price: 800, note: 'Spinning Cardency coins rain down.' },
  { id: 'fireworks', slot: 'win', name: 'Fireworks', price: 1500, note: 'Fireworks burst in the class color and gold.' },
  { id: 'burst', slot: 'kill', name: 'Card Burst', price: 0, note: 'Cards burst out in your class color, with a flash.' },
  { id: 'cyclone', slot: 'kill', name: 'Card Cyclone', price: 400, note: 'Cards spin up into a little whirlwind and blow away.' },
  { id: 'royal', slot: 'kill', name: 'Royal Flush', price: 1000, note: 'Five gold cards rise and fan out like a winning hand, in a gold flash.' },
];
const COSMETIC_SLOTS = { finish: 'plain', pattern: 'none', win: 'confetti', kill: 'burst' }; // slot -> its free default
const FINISHES = COSMETICS.filter(c => c.slot === 'finish');
const PATTERNS = COSMETICS.filter(c => c.slot === 'pattern');
const WIN_EFFECTS = COSMETICS.filter(c => c.slot === 'win');
const KILL_EFFECTS = COSMETICS.filter(c => c.slot === 'kill');

const Cardency = (() => {
  const KEY = 'carduretor_cardency';
  const LIMIT = 1e9;

  function newDevice() {
    return crypto.randomUUID ? crypto.randomUUID() : `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  const BY_ID = new Map(COSMETICS.map(c => [c.id, c]));
  const FREE = new Set(Object.values(COSMETIC_SLOTS));
  const ownedList = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(','))
    .map(x => String(x).trim()).filter(x => BY_ID.has(x) && !FREE.has(x)))].sort();
  const slotId = (slot, v) => (BY_ID.has(String(v)) && BY_ID.get(String(v)).slot === slot ? String(v) : '');
  const stamp = v => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? v : '');
  const cleanRow = r => {
    const row = { earned: count(r.earned), spent: count(r.spent), owned: ownedList(r.owned) };
    for (const slot of Object.keys(COSMETIC_SLOTS)) {
      row[slot] = slotId(slot, r[slot]);
      row[`${slot}_at`] = stamp(r[`${slot}_at`]);
    }
    return row;
  };

  const count = v => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(n, LIMIT) : 0;
  };

  function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY)); } catch { raw = null; }
    const s = { device: (raw && typeof raw.device === 'string' && raw.device) || newDevice(), mine: new Map(), others: [] };
    for (const r of (raw && Array.isArray(raw.mine) ? raw.mine : [])) {
      if (r && typeof r.class === 'string') s.mine.set(r.class, cleanRow(r));
    }
    s.others = (raw && Array.isArray(raw.others) ? raw.others : []).filter(r => r && typeof r.class === 'string')
      .map(r => ({ class: r.class, device: String(r.device), ...cleanRow(r) }));
    return s;
  }

  // {device, mine: Map(class -> {earned, spent, owned, finish, finish_at, pattern, pattern_at}), others: [{class, device, ...the same}]}
  // (after the helpers above: load() uses them)
  let state = load();

  function save() {
    localStorage.setItem(KEY, JSON.stringify({
      device: state.device,
      mine: [...state.mine].map(([cls, v]) => ({ class: cls, ...v })),
      others: state.others,
    }));
  }

  function mineOf(cls) {
    if (!state.mine.has(cls)) state.mine.set(cls, cleanRow({}));
    return state.mine.get(cls);
  }

  function balance(cls) {
    const m = state.mine.get(cls);
    let total = m ? m.earned - m.spent : 0;
    for (const r of state.others) if (r.class === cls) total += r.earned - r.spent;
    return Math.max(0, total);
  }

  const api = { onChange: null };

  function changed() {
    save();
    if (api.onChange) api.onChange();
  }

  // Add `amount` to a class's wallet. Returns the amount added.
  function earn(cls, amount) {
    amount = count(amount);
    if (!amount || typeof cls !== 'string') return 0;
    mineOf(cls).earned = Math.min(LIMIT, mineOf(cls).earned + amount);
    changed();
    return amount;
  }

  // Every row (this device's and the others') for a class.
  function rowsOf(cls) {
    const out = state.others.filter(r => r.class === cls);
    if (state.mine.has(cls)) out.push(state.mine.get(cls));
    return out;
  }

  // The cosmetics a class owns (the free defaults always).
  function owned(cls) {
    const set = new Set(FREE);
    for (const r of rowsOf(cls)) for (const id of r.owned) set.add(id);
    return set;
  }

  // What a class uses in a slot: its latest choice on any device, if it owns it.
  function using(cls, slot) {
    const at = `${slot}_at`;
    let best = null;
    for (const r of rowsOf(cls)) if (r[at] && (!best || r[at] > best[at])) best = r;
    const id = (best && best[slot]) || COSMETIC_SLOTS[slot];
    return owned(cls).has(id) ? id : COSMETIC_SLOTS[slot];
  }
  const finishOf = cls => using(cls, 'finish');
  const patternOf = cls => using(cls, 'pattern');
  const winEffectOf = cls => using(cls, 'win');
  const killEffectOf = cls => using(cls, 'kill');

  function setSlot(m, id) {
    const { slot } = BY_ID.get(id);
    m[slot] = id;
    m[`${slot}_at`] = new Date().toISOString();
  }

  // Start using a cosmetic the class owns (in its slot).
  function choose(cls, id) {
    if (!BY_ID.has(id) || !owned(cls).has(id)) return false;
    setSlot(mineOf(cls), id);
    changed();
    return true;
  }

  // Buy a cosmetic with the class's Cardency (and start using it). False if it can't.
  function buy(cls, id) {
    const item = BY_ID.get(id);
    if (!item || owned(cls).has(id) || balance(cls) < item.price) return false;
    const m = mineOf(cls);
    m.spent += item.price;
    m.owned = ownedList([...m.owned, id]);
    setSlot(m, id);
    changed();
    return true;
  }

  // A class was renamed (or merged into another): its balance and cosmetics go with it.
  function transfer(from, to) {
    if (from === to) return;
    const amount = balance(from);
    const have = [...owned(from)].filter(id => !FREE.has(id));
    const chosen = Object.keys(COSMETIC_SLOTS).map(slot => using(from, slot)).filter(id => !FREE.has(id));
    if (!amount && !have.length && !chosen.length) return;
    const t = mineOf(to);
    if (amount) {
      mineOf(from).spent += amount;
      t.earned += amount;
    }
    t.owned = ownedList([...t.owned, ...have]);
    for (const id of chosen) setSlot(t, id);
    changed();
  }

  // This device's rows, sent with every sync.
  function rows() {
    return [...state.mine].map(([cls, v]) => ({ class: cls, device: state.device, ...v }));
  }

  // The sheet's rows after a sync. Rows for this device can only raise our totals
  // (e.g. after the app's data was cleared on this device); other devices' rows replace ours.
  function applyServer(serverRows) {
    if (!Array.isArray(serverRows)) return;
    const others = [];
    for (const r of serverRows) {
      if (!r || typeof r.class !== 'string') continue;
      const row = { class: r.class, device: String(r.device), ...cleanRow(r) };
      if (row.device === state.device) {
        const m = mineOf(row.class);
        m.earned = Math.max(m.earned, row.earned);
        m.spent = Math.max(m.spent, row.spent);
        m.owned = ownedList([...m.owned, ...row.owned]);
        for (const slot of Object.keys(COSMETIC_SLOTS)) {
          const at = `${slot}_at`;
          if (row[at] > m[at]) { m[slot] = row[slot]; m[at] = row[at]; }
        }
      } else {
        others.push(row);
      }
    }
    state.others = others;
    save();
  }

  // Another person signed in on this device: their wallets come from the sheet.
  function reset() {
    state = { device: state.device, mine: new Map(), others: [] };
    save();
  }

  // ---- display ----

  // A coin and a number. small: for a list row. onclick: makes it a button.
  function badge(cls, { small = false, onclick = null } = {}) {
    const n = balance(cls);
    return h(onclick ? 'button' : 'span', {
      ...(onclick ? { type: 'button', onclick } : {}),
      className: `cardency${small ? ' small' : ''}${onclick ? ' cardency-btn' : ''}`,
      title: `${n.toLocaleString()} Cardency in ${cls}`,
      'aria-label': `${n.toLocaleString()} Cardency`,
    }, coin(), h('span', { className: 'cardency-num' }, n.toLocaleString()));
  }

  function coin() {
    return h('span', { className: 'cardency-coin', 'aria-hidden': 'true' }, 'C');
  }

  // "+2" floating up from `anchor` (an element), or from the top of the screen.
  function float(amount, anchor = null, extra = '') {
    if (!amount) return;
    const el = h('div', { className: 'cardency-float', role: 'status' }, coin(), `+${amount}${extra ? ` ${extra}` : ''}`);
    const box = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : null;
    const bar = document.querySelector('.appbar');
    const top = box ? box.top + Math.min(box.height * 0.25, 40) : (bar ? bar.getBoundingClientRect().bottom : 0) + 24;
    el.style.left = `${box ? box.left + box.width / 2 : window.innerWidth / 2}px`;
    el.style.top = `${Math.max(8, top)}px`;
    document.body.append(el);
    el.addEventListener('animationend', () => el.remove());
    setTimeout(() => el.remove(), 2000); // in case animations are off
  }

  return Object.assign(api, { earn, transfer, balance, rows, applyServer, reset, owned, using, finishOf, patternOf, winEffectOf, killEffectOf, choose, buy, badge, coin, float });
})();
