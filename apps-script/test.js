// Unit tests for the conflict rules in Code.gs. Run: node apps-script/test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const code = fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8');
const ctx = vm.createContext({});
vm.runInContext(code, ctx);
const api = vm.runInContext(
  '({cardsFromRows_, applyOps_, touchRow_, cleanTs_, toStatus_, rowToCard_, cardToRow_, dirtyBlocks_, publicCard_, color_, personName_, tabName_, walletFromRows_, mergeWallet_, walletToRow_})', ctx);

let n = 0;
const newId = () => 'gen-' + (++n);
const NOW = '2026-12-10T12:00:00.000Z';

const row = (id, front, status, upd, supd, del) =>
  [id, 'Bio', 'Ch1', front, front + '-back', status, upd, supd, del || false];
const T = m => `2026-12-10T0${m}:00:00.000Z`; // T(1)..T(9): increasing times
const load = rows => api.cardsFromRows_(rows, 2, NOW, newId);
const by = (cards, id) => cards.find(c => c.id === id);

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('stale offline answer does not beat a newer answer from another device', () => {
  const cards = load([row('a', 'cell', 1, T(1), T(5))]); // laptop answered "right" at 5
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 0, ts: T(3) }], NOW, newId); // phone: wrong at 3
  assert.strictEqual(by(cards, 'a').status, 1);
});

test('newer offline answer beats an older one', () => {
  const cards = load([row('a', 'cell', 1, T(1), T(3))]);
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 0, ts: T(5) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').status, 0);
  assert.strictEqual(by(cards, 'a').status_updated_at, T(5));
});

test('only touched cards change; cards added on the laptop are kept', () => {
  const cards = load([row('a', 'one', 2, T(1), T(1)), row('b', 'two', 2, T(1), T(1))]);
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 0, ts: T(4) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').status, 0);
  assert.strictEqual(by(cards, 'b').status, 2);
  assert.strictEqual(cards.length, 2);
});

test('answer for a card deleted elsewhere is ignored', () => {
  const cards = load([row('a', 'gone', 2, T(4), T(1), true)]);
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 1, ts: T(6) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').status, 2);
  assert.strictEqual(by(cards, 'a').deleted, true);
});

test('stale edit loses to a newer sheet edit; newer edit wins', () => {
  const cards = load([row('a', 'new text', 2, T(5), T(1))]);
  api.applyOps_(cards, [{ type: 'edit', id: 'a', fields: { front: 'old phone text' }, ts: T(3) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').front, 'new text');
  api.applyOps_(cards, [{ type: 'edit', id: 'a', fields: { front: 'newest' }, ts: T(7) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').front, 'newest');
  assert.strictEqual(by(cards, 'a').back, 'new text-back'); // untouched field kept
});

test('a status change does not count as a text edit', () => {
  const cards = load([row('a', 'x', 2, T(2), T(2))]);
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 0, ts: T(8) }], NOW, newId);
  api.applyOps_(cards, [{ type: 'edit', id: 'a', fields: { front: 'y' }, ts: T(5) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').front, 'y'); // edit at 5 still applies although status is at 8
});

test('reset (status 2) wins over older offline answers, loses to newer ones', () => {
  const cards = load([row('a', 'x', 2, T(1), T(6))]); // reset at 6
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 0, ts: T(4) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').status, 2);
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 1, ts: T(8) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').status, 1);
});

test('replaying the same operations is harmless', () => {
  const cards = load([row('a', 'x', 2, T(1), T(1))]);
  const ops = [
    { type: 'status', id: 'a', status: 0, ts: T(4) },
    { type: 'edit', id: 'a', fields: { front: 'z' }, ts: T(4) },
    { type: 'add', card: { id: 'n', class: 'Bio', set: 'Ch1', front: 'f', back: 'b', status: 2, updated_at: T(4), status_updated_at: T(4), deleted: false } },
    { type: 'delete', id: 'a', ts: T(6) },
  ];
  api.applyOps_(cards, ops, NOW, newId);
  const snapshot = JSON.stringify(cards);
  api.applyOps_(cards, ops, NOW, newId);
  assert.strictEqual(JSON.stringify(cards), snapshot);
  assert.strictEqual(cards.length, 2);
});

test('delete is a soft flag, and an older delete does not beat a newer edit', () => {
  const cards = load([row('a', 'x', 2, T(5), T(1)), row('b', 'y', 2, T(1), T(1))]);
  api.applyOps_(cards, [{ type: 'delete', id: 'a', ts: T(3) }, { type: 'delete', id: 'b', ts: T(3) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').deleted, false);
  assert.strictEqual(by(cards, 'b').deleted, true);
  assert.strictEqual(cards.length, 2); // row kept
});

test('add with an existing id is ignored; new add is appended', () => {
  const cards = load([row('a', 'x', 2, T(1), T(1))]);
  const card = id => ({ id, class: 'Bio', set: 'Ch1', front: 'f', back: 'b', status: 2, updated_at: T(2), status_updated_at: T(2), deleted: false });
  api.applyOps_(cards, [{ type: 'add', card: card('a') }, { type: 'add', card: card('b') }], NOW, newId);
  assert.strictEqual(cards.length, 2);
  assert.strictEqual(by(cards, 'a').front, 'x');
  assert.strictEqual(by(cards, 'b')._row, null);
});

test('timestamps from a far-future clock are clamped to server time', () => {
  const cards = load([row('a', 'x', 2, T(1), T(1))]);
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 0, ts: '2099-01-01T00:00:00.000Z' }], NOW, newId);
  assert.strictEqual(by(cards, 'a').status_updated_at, NOW);
  // and it can't lock out a real answer made after the server's now
  api.applyOps_(cards, [{ type: 'status', id: 'a', status: 1, ts: '2026-12-10T12:03:00.000Z' }], NOW, newId);
  assert.strictEqual(by(cards, 'a').status, 1);
});

test('junk operations do not crash', () => {
  const cards = load([row('a', 'x', 2, T(1), T(1))]);
  api.applyOps_(cards, [null, 5, 'x', {}, { type: 'nope' }, { type: 'status', id: 'zzz', status: 0, ts: T(5) }, { type: 'add' }], NOW, newId);
  assert.strictEqual(cards.length, 1);
});

test('rows typed into the sheet get an id and defaults, and are marked for writing', () => {
  const cards = load([['', 'Bio', 'Ch1', 'new front', 'new back', '', '', '', ''], ['', '', '', '', '', '', '', '', '']]);
  assert.strictEqual(cards.length, 1); // blank row skipped
  const c = cards[0];
  assert.ok(c.id.startsWith('gen-'));
  assert.strictEqual(c.status, 2);
  assert.strictEqual(c.updated_at, NOW);
  assert.strictEqual(c.deleted, false);
  assert.strictEqual(c._dirty, true);
});

test('untouched, well-formed rows are not rewritten', () => {
  const cards = load([row('a', 'x', 1, T(1), T(2))]);
  assert.strictEqual(cards[0]._dirty, false);
});

test('Sheets Date objects are converted back to ISO text', () => {
  const D = vm.runInContext('Date', ctx); // same realm as Code.gs, as in Apps Script
  const cards = load([['a', 'Bio', 'Ch1', 'x', 'y', 1, new D(T(1)), new D(T(2)), false]]);
  assert.strictEqual(cards[0].updated_at, T(1));
  assert.strictEqual(cards[0]._dirty, true);
});

test('manual sheet edits stamp updated_at / status_updated_at', () => {
  const r = row('a', 'x', 2, T(1), T(1));
  const text = api.touchRow_(r, true, false, NOW, newId);
  assert.strictEqual(text[6], NOW);
  assert.strictEqual(text[7], T(1));
  const stat = api.touchRow_(r, false, true, NOW, newId);
  assert.strictEqual(stat[6], T(1));
  assert.strictEqual(stat[7], NOW);
  // so a stale phone edit made before the manual edit loses
  const cards = load([text]);
  api.applyOps_(cards, [{ type: 'edit', id: 'a', fields: { front: 'stale' }, ts: T(3) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').front, 'x');
});

test('blank status cell counts as not tested; invalid values too', () => {
  assert.strictEqual(api.toStatus_(''), 2);
  assert.strictEqual(api.toStatus_(undefined), 2);
  assert.strictEqual(api.toStatus_('0'), 0);
  assert.strictEqual(api.toStatus_(0), 0);
  assert.strictEqual(api.toStatus_(7), 2);
});

test('folder fields round-trip, and old 9-column rows still load without being flagged for rewrite', () => {
  const withFolders = [...row('a', 'x', 1, T(1), T(2)), 'Spring', 'Exams'];
  const c = load([withFolders])[0];
  assert.strictEqual(c.class_folder, 'Spring');
  assert.strictEqual(c.set_folder, 'Exams');
  assert.strictEqual(c._dirty, false);
  const old = load([row('b', 'y', 1, T(1), T(2))])[0]; // sheet from before folders existed
  assert.strictEqual(old.class_folder, '');
  assert.strictEqual(old._dirty, false);
  assert.strictEqual(api.publicCard_(c).class_folder, 'Spring');
});

test('moving to a folder is an edit: newer wins, stale loses, other fields untouched', () => {
  const cards = load([[...row('a', 'x', 1, T(5), T(2)), '', '']]);
  api.applyOps_(cards, [{ type: 'edit', id: 'a', fields: { class_folder: 'Old move' }, ts: T(3) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').class_folder, '');
  api.applyOps_(cards, [{ type: 'edit', id: 'a', fields: { class_folder: 'Spring', set_folder: 'Exams' }, ts: T(7) }], NOW, newId);
  assert.strictEqual(by(cards, 'a').class_folder, 'Spring');
  assert.strictEqual(by(cards, 'a').set_folder, 'Exams');
  assert.strictEqual(by(cards, 'a').front, 'x');
  assert.strictEqual(by(cards, 'a').status, 1);
});

test('a card added with folders keeps them', () => {
  const cards = load([]);
  api.applyOps_(cards, [{ type: 'add', card: { id: 'n', class: 'Bio', set: 'Ch1', front: 'f', back: 'b', class_folder: 'Spring', set_folder: 'Exams', updated_at: T(1), status_updated_at: T(1) } }], NOW, newId);
  assert.strictEqual(cards[0].class_folder, 'Spring');
  assert.strictEqual(cards[0].set_folder, 'Exams');
});

test('hand-editing a folder cell stamps updated_at', () => {
  const r = [...row('a', 'x', 2, T(1), T(1)), 'Spring', ''];
  const out = api.touchRow_(r, true, false, NOW, newId);
  assert.strictEqual(out[6], NOW);
  assert.strictEqual(out[9], 'Spring');
});

test('writes: adjacent changed rows become one block; scattered ones become one spanning block', () => {
  const rowsArr = [];
  for (let i = 0; i < 40; i++) rowsArr.push([...row('id' + i, 'f' + i, 2, T(1), T(1)), '', '']);
  const cards = load(rowsArr);
  const move = ids => api.applyOps_(cards, ids.map(id => ({ type: 'edit', id, fields: { class_folder: 'F' }, ts: T(5) })), NOW, newId);

  move(['id3', 'id4', 'id5', 'id6']);
  let blocks = api.dirtyBlocks_(cards, rowsArr, 2);
  assert.strictEqual(blocks.length, 1);
  assert.strictEqual(blocks[0].start, 5);
  assert.strictEqual(blocks[0].rows.length, 4);
  assert.strictEqual(blocks[0].rows[0][9], 'F');

  cards.forEach(c => { c._dirty = false; });
  move(Array.from({ length: 20 }, (_, i) => 'id' + (i * 2))); // every other row: 20 separate blocks
  blocks = api.dirtyBlocks_(cards, rowsArr, 2);
  assert.strictEqual(blocks.length, 1, 'scattered writes collapse to one block');
  assert.strictEqual(blocks[0].start, 2);
  assert.strictEqual(blocks[0].rows.length, 39);
  assert.strictEqual(blocks[0].rows[0][9], 'F');   // changed row
  assert.strictEqual(blocks[0].rows[1][3], 'f1');  // untouched row between, kept as read
  assert.strictEqual(blocks[0].rows[1][9], '');
});

test('class color: round-trips, only valid #rrggbb accepted, edits follow the usual newer-wins rule', () => {
  const r = [...row('a', 'x', 1, T(1), T(2)), '', '', '#FF8800'];
  const c = load([r])[0];
  assert.strictEqual(c.class_color, '#ff8800');
  assert.strictEqual(api.publicCard_(c).class_color, '#ff8800');
  assert.strictEqual(api.color_('red'), '');
  assert.strictEqual(api.color_('#12345'), '');
  assert.strictEqual(api.color_('javascript:alert(1)'), '');
  const cards = load([[...row('b', 'y', 1, T(5), T(2)), '', '', '']]);
  api.applyOps_(cards, [{ type: 'edit', id: 'b', fields: { class_color: '#00ff00' }, ts: T(3) }], NOW, newId);
  assert.strictEqual(by(cards, 'b').class_color, '');            // stale: ignored
  api.applyOps_(cards, [{ type: 'edit', id: 'b', fields: { class_color: '#00FF00' }, ts: T(7) }], NOW, newId);
  assert.strictEqual(by(cards, 'b').class_color, '#00ff00');     // newer: applied, normalized
  api.applyOps_(cards, [{ type: 'edit', id: 'b', fields: { class_color: 'not a color' }, ts: T(8) }], NOW, newId);
  assert.strictEqual(by(cards, 'b').class_color, '');            // junk clears it, never stored
  assert.strictEqual(by(load([[...row('c', 'z', 1, T(1), T(1)), '', '']]), 'c').class_color, ''); // old 11-column row
});

test('names are cleaned into safe, per-person tab names', () => {
  assert.strictEqual(api.personName_('  Sam   Lee '), 'Sam Lee');
  assert.strictEqual(api.personName_("O'Brien-Núñez"), "O'Brien-Núñez");
  assert.strictEqual(api.personName_('a/b:c*[d]?'), 'abcd');
  assert.strictEqual(api.personName_('   '), '');
  assert.strictEqual(api.personName_(undefined), '');
  assert.strictEqual(api.personName_('x'.repeat(50)).length, 30);
  assert.strictEqual(api.tabName_('Sam'), 'Cards - Sam');
});

// ---- Cardency ----
const W = (cls, device, earned, spent) => ({ class: cls, device, earned, spent });

test('wallet: each number keeps the larger value (stale device totals never lower it)', () => {
  const rows = api.walletFromRows_([['Bio', 'phone', 30, 0, T(1)]], 2);
  api.mergeWallet_(rows, [W('Bio', 'phone', 12, 0)], NOW);
  assert.strictEqual(rows[0].earned, 30);
  assert.strictEqual(rows[0]._dirty, false, 'nothing to write');
  api.mergeWallet_(rows, [W('Bio', 'phone', 41, 5)], NOW);
  assert.deepStrictEqual([rows[0].earned, rows[0].spent, rows[0]._dirty, rows[0].updated_at], [41, 5, true, NOW]);
});

test('wallet: two devices earning offline both count', () => {
  const rows = api.walletFromRows_([], 2);
  api.mergeWallet_(rows, [W('Bio', 'phone', 10, 0)], NOW);
  api.mergeWallet_(rows, [W('Bio', 'laptop', 7, 0), W('Chem', 'laptop', 3, 0)], NOW);
  const bal = cls => rows.filter(r => r.class === cls).reduce((t, r) => t + r.earned - r.spent, 0);
  assert.strictEqual(bal('Bio'), 17);
  assert.strictEqual(bal('Chem'), 3);
  // the same totals sent again (a retried sync) change nothing
  api.mergeWallet_(rows, [W('Bio', 'phone', 10, 0), W('Bio', 'laptop', 7, 0)], NOW);
  assert.strictEqual(bal('Bio'), 17);
  assert.strictEqual(rows.length, 3);
});

test('wallet: bad rows are skipped, numbers cleaned', () => {
  const rows = api.walletFromRows_([['Bio', '', 5, 0, ''], ['', '', '', '', '']], 2);
  assert.strictEqual(rows.length, 0, 'rows without a device are ignored');
  api.mergeWallet_(rows, [null, 'x', W('Bio', '', 5, 0), W('Bio', 'd', -4, 'abc'), W('Bio', 'e', 2.9, 1e12), W('Bio', 'f', 0, 0)], NOW);
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual([rows[0].device, rows[0].earned, rows[0].spent], ['e', 2, 1e9]);
  assert.strictEqual(JSON.stringify(api.walletToRow_(rows[0])), JSON.stringify(['Bio', 'e', 2, 1e9, NOW, '', '', '', '', '', '', '', '', '']));
});

test('wallet: cosmetics combine, and the newest finish choice wins', () => {
  const rows = api.walletFromRows_([['Bio', 'phone', 500, 150, T(1), 'gloss', 'gloss', T(2)]], 2);
  assert.strictEqual(JSON.stringify(rows[0].owned), '["gloss"]');
  api.mergeWallet_(rows, [{ class: 'Bio', device: 'phone', earned: 500, spent: 550, owned: ['glass', 'gloss', 'BAD!', 'glass'], finish: 'glass', finish_at: T(4) }], NOW);
  assert.strictEqual(JSON.stringify(rows[0].owned), '["glass","gloss"]');
  assert.deepStrictEqual([rows[0].finish, rows[0].finish_at, rows[0].spent], ['glass', T(4), 550]);
  // an older choice (a device that was offline) doesn't win; owned never shrinks
  api.mergeWallet_(rows, [{ class: 'Bio', device: 'phone', earned: 500, spent: 550, owned: [], finish: 'gloss', finish_at: T(3) }], NOW);
  assert.deepStrictEqual([rows[0].finish, rows[0].owned.length], ['glass', 2]);
  // a choice alone (no Cardency yet) still makes a row
  api.mergeWallet_(rows, [{ class: 'Chem', device: 'phone', earned: 0, spent: 0, owned: [], finish: 'plain', finish_at: T(5) }], NOW);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(api.walletToRow_(rows[0])[5], 'glass,gloss');
});

test('wallet: the pattern slot is kept apart from the finish slot', () => {
  const rows = api.walletFromRows_([['Bio', 'phone', 900, 450, T(1), 'gloss,plaid', 'gloss', T(2), 'plaid', T(2)]], 2);
  assert.deepStrictEqual([rows[0].pattern, rows[0].pattern_at], ['plaid', T(2)]);
  api.mergeWallet_(rows, [{ class: 'Bio', device: 'phone', earned: 900, spent: 1050, owned: ['floral'], pattern: 'floral', pattern_at: T(5) }], NOW);
  assert.deepStrictEqual([rows[0].pattern, rows[0].finish, rows[0].finish_at], ['floral', 'gloss', T(2)], 'finish untouched');
  assert.strictEqual(rows[0].owned.join(), 'floral,gloss,plaid');
  api.mergeWallet_(rows, [{ class: 'Bio', device: 'phone', earned: 900, spent: 1050, owned: [], pattern: 'none', pattern_at: T(3), finish: 'plain', finish_at: T(6) }], NOW);
  assert.deepStrictEqual([rows[0].pattern, rows[0].finish], ['floral', 'plain'], 'older pattern loses, newer finish wins');
  const out = api.walletToRow_(rows[0]);
  assert.strictEqual(JSON.stringify([out[8], out[9]]), JSON.stringify(['floral', T(5)]));
});

test('wallet: the win effect slot syncs like the others', () => {
  const rows = api.walletFromRows_([['Bio', 'phone', 900, 250, T(1), 'balloons', '', '', '', '', 'balloons', T(2)]], 2);
  assert.deepStrictEqual([rows[0].win, rows[0].win_at], ['balloons', T(2)]);
  api.mergeWallet_(rows, [{ class: 'Bio', device: 'phone', earned: 900, spent: 750, owned: ['petals'], win: 'petals', win_at: T(4) }], NOW);
  assert.deepStrictEqual([rows[0].win, rows[0].owned.join()], ['petals', 'balloons,petals']);
  const out = api.walletToRow_(rows[0]);
  assert.strictEqual(out.length, 14);
  assert.strictEqual(JSON.stringify([out[10], out[11]]), JSON.stringify(['petals', T(4)]));
});

test('wallet: the kill effect slot (Card Shooter) syncs like the others', () => {
  const rows = api.walletFromRows_([['Bio', 'phone', 900, 400, T(1), 'cyclone', '', '', '', '', '', '', 'cyclone', T(2)]], 2);
  assert.deepStrictEqual([rows[0].kill, rows[0].kill_at], ['cyclone', T(2)]);
  api.mergeWallet_(rows, [{ class: 'Bio', device: 'phone', earned: 1500, spent: 1400, owned: ['royal'], kill: 'royal', kill_at: T(4) }], NOW);
  assert.deepStrictEqual([rows[0].kill, rows[0].owned.join()], ['royal', 'cyclone,royal']);
  const out = api.walletToRow_(rows[0]);
  assert.strictEqual(JSON.stringify([out[12], out[13]]), JSON.stringify(['royal', T(4)]));
  // a kill effect choice alone (no Cardency yet) still makes a row
  const fresh = [];
  api.mergeWallet_(fresh, [{ class: 'Chem', device: 'phone', earned: 0, spent: 0, owned: [], kill: 'burst', kill_at: T(5) }], NOW);
  assert.strictEqual(fresh.length, 1);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { n = 0; fn(); console.log('ok   -', name); }
  catch (e) { failed++; console.log('FAIL -', name, '\n      ', e.message); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
