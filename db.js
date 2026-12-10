// Local data layer: IndexedDB store of cards.
// Card shape: {id, class, set, front, back, status, updated_at, status_updated_at, deleted}
// status: 0 = wrong, 1 = right, 2 = not tested / reset

const DB = (() => {
  const DB_NAME = 'carduretor';
  const STORE = 'cards';
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore(STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      const result = fn(store);
      tx.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
      tx.onerror = () => reject(tx.error);
    });
  }

  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function now() {
    return new Date().toISOString();
  }

  async function all() {
    const cards = await run('readonly', s => s.getAll());
    return cards.filter(c => !c.deleted);
  }

  async function get(id) {
    return run('readonly', s => s.get(id));
  }

  async function put(card) {
    await run('readwrite', s => s.put(card));
    return card;
  }

  async function add({ cls, set, front, back }) {
    const t = now();
    return put({
      id: newId(),
      class: cls,
      set,
      front,
      back,
      status: 2,
      updated_at: t,
      status_updated_at: t,
      deleted: false,
    });
  }

  async function update(id, fields) {
    const card = await get(id);
    if (!card) return null;
    Object.assign(card, fields, { updated_at: now() });
    return put(card);
  }

  async function setStatus(id, status) {
    const card = await get(id);
    if (!card) return null;
    card.status = status;
    card.status_updated_at = now();
    return put(card);
  }

  async function remove(id) {
    return update(id, { deleted: true });
  }

  return { all, get, add, update, setStatus, remove };
})();
