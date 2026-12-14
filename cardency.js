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
// Cosmetics: a class can buy color finishes with its own Cardency. Each row also carries the
// finishes bought on that device (owned only grows, so the rows are combined) and the finish
// it last chose with the time it chose it (the latest choice on any device wins).

const CARDENCY = {
  studyRight: 2,
  studyWrong: 1,
  gameRight: 1,
  gameWrong: 0,
  winBonus: 5,
};

// Color finishes: a look on the class color (top bar, class color dot, class buttons and
// flash cards). Each costs more than the last; plain is the default and free.
const FINISHES = [
  { id: 'plain', name: 'Plain', price: 0, note: 'The class color as it is.' },
  { id: 'gloss', name: 'Gloss', price: 150, note: 'A shiny, polished coat.' },
  { id: 'glass', name: 'Glass', price: 400, note: 'Frosted and see-through, with a bright edge.' },
  { id: 'glitter', name: 'Glitter', price: 1000, note: 'Sparkles that catch the light.' },
];

const Cardency = (() => {
  const KEY = 'carduretor_cardency';
  const LIMIT = 1e9;

  function newDevice() {
    return crypto.randomUUID ? crypto.randomUUID() : `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  const FINISH_IDS = new Set(FINISHES.map(f => f.id));
  const finishList = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(','))
    .map(x => String(x).trim()).filter(x => FINISH_IDS.has(x) && x !== 'plain'))].sort();
  const finishId = v => (FINISH_IDS.has(String(v)) ? String(v) : '');
  const stamp = v => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? v : '');
  const cleanRow = r => ({
    earned: count(r.earned), spent: count(r.spent),
    owned: finishList(r.owned), finish: finishId(r.finish), finish_at: stamp(r.finish_at),
  });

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

  // {device, mine: Map(class -> {earned, spent, owned, finish, finish_at}), others: [{class, device, ...the same}]}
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

  // The finishes a class owns (plain always).
  function owned(cls) {
    const set = new Set(['plain']);
    for (const r of rowsOf(cls)) for (const id of r.owned) set.add(id);
    return set;
  }

  // The finish a class uses: its latest choice on any device, if it owns it.
  function finishOf(cls) {
    let best = null;
    for (const r of rowsOf(cls)) if (r.finish_at && (!best || r.finish_at > best.finish_at)) best = r;
    const id = best ? best.finish || 'plain' : 'plain';
    return owned(cls).has(id) ? id : 'plain';
  }

  function choose(cls, id) {
    if (!owned(cls).has(id)) return false;
    const m = mineOf(cls);
    m.finish = id;
    m.finish_at = new Date().toISOString();
    changed();
    return true;
  }

  // Buy a finish with the class's Cardency (and start using it). False if it can't.
  function buy(cls, id) {
    const f = FINISHES.find(x => x.id === id);
    if (!f || owned(cls).has(id) || balance(cls) < f.price) return false;
    const m = mineOf(cls);
    m.spent += f.price;
    m.owned = finishList([...m.owned, id]);
    m.finish = id;
    m.finish_at = new Date().toISOString();
    changed();
    return true;
  }

  // A class was renamed (or merged into another): its balance and finishes go with it.
  function transfer(from, to) {
    if (from === to) return;
    const amount = balance(from);
    const have = [...owned(from)].filter(id => id !== 'plain');
    const using = finishOf(from);
    if (!amount && !have.length && using === 'plain') return;
    const t = mineOf(to);
    if (amount) {
      mineOf(from).spent += amount;
      t.earned += amount;
    }
    t.owned = finishList([...t.owned, ...have]);
    if (using !== 'plain') {
      t.finish = using;
      t.finish_at = new Date().toISOString();
    }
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
        m.owned = finishList([...m.owned, ...row.owned]);
        if (row.finish_at > m.finish_at) { m.finish = row.finish; m.finish_at = row.finish_at; }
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

  return Object.assign(api, { earn, transfer, balance, rows, applyServer, reset, owned, finishOf, choose, buy, badge, coin, float });
})();
