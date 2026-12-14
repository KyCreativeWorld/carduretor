// Local data layer: IndexedDB.
//   cards  : {id, class, set, front, back, status, updated_at, status_updated_at, deleted,
//             class_folder, set_folder, class_color}
//            status: 0 = wrong, 1 = right, 2 = not tested / reset
//            class_folder / set_folder: folder names ('' = none). A class (or a set within a
//            class) is in a folder when its cards say so; see commonValue() in app.js.
//            class_color: the class's accent color as #rrggbb ('' = none), kept the same way.
//   outbox : operations waiting to be sent to the Google Sheet, in order.
//            {seq, type: 'add'|'edit'|'status'|'delete', ...}
// Every change writes the card and its outbox operation in ONE transaction,
// so a change can never be saved without being queued for sync.

const DB = (() => {
  const DB_NAME = 'carduretor';
  const CARDS = 'cards';
  const OUTBOX = 'outbox';
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 2);
        req.onupgradeneeded = (event) => {
          const db = req.result;
          if (!db.objectStoreNames.contains(CARDS)) {
            db.createObjectStore(CARDS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(OUTBOX)) {
            db.createObjectStore(OUTBOX, { keyPath: 'seq', autoIncrement: true });
          }
          // Cards made before sync existed: queue them so they get uploaded once.
          if (event.oldVersion >= 1 && event.oldVersion < 2) {
            const outbox = req.transaction.objectStore(OUTBOX);
            req.transaction.objectStore(CARDS).getAll().onsuccess = (e) => {
              for (const card of e.target.result) outbox.add({ type: 'add', card });
            };
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  // Run fn(cardsStore, outboxStore) in one transaction. If fn returns a request,
  // resolve with its result once the whole transaction has committed.
  async function withTx(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([CARDS, OUTBOX], mode);
      const ret = fn(tx.objectStore(CARDS), tx.objectStore(OUTBOX));
      tx.oncomplete = () => resolve(ret && 'result' in ret ? ret.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function now() {
    return new Date().toISOString();
  }

  // Card order. A card added here gets `seq`, a number that only goes up, so cards come back in
  // the order they were added (a bulk add keeps the order it was typed in). Once a card has been
  // through a sync, `pos` is where the sheet lists it (the sheet appends in the order cards were
  // sent, so that is the same order). Cards with neither (made before this existed, never synced)
  // come first: most recently practiced first, then the rest alphabetically by front.
  let lastSeq = 0;
  function nextSeq() {
    lastSeq = Math.max(Date.now(), lastSeq + 1);
    return lastSeq;
  }
  const rankOf = c => (typeof c.pos === 'number' ? 1 : typeof c.seq === 'number' ? 2 : 0);
  function compareCards(a, b) {
    const ra = rankOf(a), rb = rankOf(b);
    if (ra !== rb) return ra - rb;
    if (ra === 1) return a.pos - b.pos;
    if (ra === 2) return a.seq - b.seq;
    const pa = a.status !== 2, pb = b.status !== 2; // practiced (Right or Missed)
    if (pa !== pb) return pa ? -1 : 1;
    if (pa) return String(b.status_updated_at).localeCompare(String(a.status_updated_at)) || String(a.front).localeCompare(String(b.front));
    return String(a.front).localeCompare(String(b.front)) || String(a.id).localeCompare(String(b.id));
  }

  function changed() {
    if (api.onChange) api.onChange();
  }

  // Read one card, change it, queue the matching operation: all in one transaction.
  async function mutate(id, apply, makeOp) {
    const card = await withTx('readwrite', (cards, outbox) => {
      const req = cards.get(id);
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        const ts = now();
        apply(c, ts);
        cards.put(c);
        outbox.add(makeOp(c, ts));
      };
      return req;
    });
    if (card) changed();
    return card || null;
  }

  // ---- cards ----

  async function all() {
    const cards = await withTx('readonly', (cards) => cards.getAll());
    return cards.filter(c => !c.deleted).sort(compareCards);
  }

  async function get(id) {
    return withTx('readonly', (cards) => cards.get(id));
  }

  async function add({ cls, set, front, back, classFolder = '', setFolder = '', classColor = '' }) {
    const t = now();
    const card = {
      id: newId(),
      class: cls,
      set,
      front,
      back,
      status: 2,
      updated_at: t,
      status_updated_at: t,
      deleted: false,
      class_folder: classFolder,
      set_folder: setFolder,
      class_color: classColor,
    };
    const seq = nextSeq();
    await withTx('readwrite', (cards, outbox) => {
      cards.put({ ...card, seq });
      outbox.add({ type: 'add', card: { ...card } });
    });
    changed();
    return card;
  }

  // fields: any of class, set, front, back
  function update(id, fields) {
    return mutate(
      id,
      (c, ts) => Object.assign(c, fields, { updated_at: ts }),
      (c, ts) => ({ type: 'edit', id, fields, ts }),
    );
  }

  // Same change to many cards at once (rename or move a whole class or set): one transaction.
  // fields: any of class, set, front, back, class_folder, set_folder, class_color
  async function updateMany(ids, fields) {
    let count = 0;
    await withTx('readwrite', (cards, outbox) => {
      const ts = now();
      for (const id of ids) {
        const req = cards.get(id);
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          Object.assign(c, fields, { updated_at: ts });
          cards.put(c);
          outbox.add({ type: 'edit', id, fields, ts });
          count++;
        };
      }
    });
    if (count) changed();
    return count;
  }

  function setStatus(id, status) {
    return mutate(
      id,
      (c, ts) => { c.status = status; c.status_updated_at = ts; },
      (c, ts) => ({ type: 'status', id, status, ts }),
    );
  }

  function remove(id) {
    return mutate(
      id,
      (c, ts) => { c.deleted = true; c.updated_at = ts; },
      (c, ts) => ({ type: 'delete', id, ts }),
    );
  }

  // Delete many cards at once (a whole set, class or folder): one transaction.
  async function removeMany(ids) {
    let count = 0;
    await withTx('readwrite', (cards, outbox) => {
      const ts = now();
      for (const id of ids) {
        const req = cards.get(id);
        req.onsuccess = () => {
          const c = req.result;
          if (!c || c.deleted) return;
          c.deleted = true;
          c.updated_at = ts;
          cards.put(c);
          outbox.add({ type: 'delete', id, ts });
          count++;
        };
      }
    });
    if (count) changed();
    return count;
  }

  // Restore cards from a backup. Cards whose id already exists here (even deleted
  // ones) are skipped, so importing never overwrites newer work or resurrects deletions.
  // Returns how many cards were added.
  async function importCards(list) {
    let added = 0;
    await withTx('readwrite', (cards, outbox) => {
      const req = cards.getAll();
      req.onsuccess = () => {
        const have = new Set(req.result.map(c => c.id));
        for (const raw of list) {
          if (!raw || typeof raw.id !== 'string' || !raw.id || have.has(raw.id)) continue;
          const c = cleanCard(raw);
          if (!c.class || !c.set) continue;
          if (!c.updated_at) c.updated_at = now();
          if (!c.status_updated_at) c.status_updated_at = c.updated_at;
          have.add(c.id);
          c.seq = nextSeq(); // keeps the order of the backup
          cards.put(c);
          outbox.add({ type: 'add', card: { ...c } });
          added++;
        }
      };
    });
    if (added) changed();
    return added;
  }

  // ---- sync support ----

  function pendingOps() {
    return withTx('readonly', (cards, outbox) => outbox.getAll());
  }

  function pendingCount() {
    return withTx('readonly', (cards, outbox) => outbox.count());
  }

  function cleanCard(s) {
    return {
      id: String(s.id),
      class: String(s.class ?? ''),
      set: String(s.set ?? ''),
      front: String(s.front ?? ''),
      back: String(s.back ?? ''),
      status: [0, 1, 2].includes(Number(s.status)) ? Number(s.status) : 2,
      updated_at: String(s.updated_at ?? ''),
      status_updated_at: String(s.status_updated_at ?? ''),
      deleted: s.deleted === true,
      class_folder: String(s.class_folder ?? ''),
      set_folder: String(s.set_folder ?? ''),
      class_color: /^#[0-9a-fA-F]{6}$/.test(s.class_color ?? '') ? s.class_color.toLowerCase() : '',
    };
  }

  // After a successful round trip, in one transaction:
  //   1. drop the operations the server has now applied,
  //   2. take the sheet's version of every card, EXCEPT cards that still have
  //      unsent operations (those keep the local version until they are sent),
  //   3. drop local cards the sheet no longer has (rows removed by hand).
  function applySync(sentSeqs, serverCards) {
    return withTx('readwrite', (cards, outbox) => {
      for (const seq of sentSeqs) outbox.delete(seq);
      const opsReq = outbox.getAll();
      const localReq = cards.getAll();
      let remaining = null;
      let local = null;

      const merge = () => {
        if (!remaining || !local) return;
        const pending = new Set(remaining.map(op => op.id ?? op.card?.id));
        const serverIds = new Set();
        const localById = new Map(local.map(c => [c.id, c]));
        serverCards.forEach((s, index) => {
          serverIds.add(String(s.id));
          if (pending.has(String(s.id))) return;
          const merged = cleanCard(s);
          merged.pos = index; // where the sheet lists it
          // An Apps Script from before folders existed doesn't send these fields: keep ours.
          for (const k of ['class_folder', 'set_folder', 'class_color']) {
            if (s[k] === undefined) merged[k] = localById.get(merged.id)?.[k] ?? '';
          }
          cards.put(merged);
        });
        for (const c of local) {
          if (!serverIds.has(c.id) && !pending.has(c.id)) cards.delete(c.id);
        }
      };
      opsReq.onsuccess = () => { remaining = opsReq.result; merge(); };
      localReq.onsuccess = () => { local = localReq.result; merge(); };
    });
  }

  // Forget every card and unsent change on this device (switching to another person's cards).
  function clearAll() {
    return withTx('readwrite', (cards, outbox) => { cards.clear(); outbox.clear(); });
  }

  const api = { all, get, add, update, updateMany, setStatus, remove, removeMany, importCards, pendingOps, pendingCount, applySync, clearAll, onChange: null };
  return api;
})();
