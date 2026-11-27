/* Minimal promise wrapper around IndexedDB (no dependencies).
 *
 * Every business operation runs inside ONE readwrite transaction via runTx():
 * either all of its writes (sale + stock movements + payments + audit entry)
 * are committed, or none are. IndexedDB serialises overlapping readwrite
 * transactions, so two tabs cannot interleave half-finished updates.
 *
 * Rule for code inside runTx(): only await IndexedDB requests from `t`.
 * Awaiting anything else (timers, fetch, hashing in a worker) lets the
 * transaction auto-commit early. */

export const DB_NAME = 'kheral_impourium';
export const DB_VERSION = 1;

/* store -> indexes. Every record has a string `id` key. */
export const SCHEMA = {
  meta: [],
  users: [['username', 'username', { unique: true }]],
  products: [['sku', 'sku', { unique: true }]],
  stockMovements: [['productId', 'productId']],
  customers: [['phone', 'phone']],
  suppliers: [],
  sales: [['customerId', 'customerId']],
  purchases: [['supplierId', 'supplierId']],
  payments: [['refId', 'refId']],
  returns: [['refId', 'refId']],
  expenses: [],
  auditLog: [],
  submissions: [],
  snapshots: [],
  local: [] // this-device-only settings (backup folder handle, last download); never exported
};

/* Stores that hold business data (everything except housekeeping). */
export const DATA_STORES = ['meta', 'users', 'products', 'stockMovements', 'customers', 'suppliers', 'sales', 'purchases', 'payments', 'returns', 'expenses', 'auditLog'];

let dbPromise = null;

export function idbAvailable() {
  try { return typeof indexedDB !== 'undefined' && indexedDB !== null; } catch { return false; }
}

export function getDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!idbAvailable()) { reject(new Error('This browser does not allow a local database (IndexedDB). Use a normal (not private) Chrome, Edge or Firefox window.')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, indexes] of Object.entries(SCHEMA)) {
        const store = db.objectStoreNames.contains(name) ? req.transaction.objectStore(name) : db.createObjectStore(name, { keyPath: 'id' });
        for (const [iname, path, opts] of indexes) if (!store.indexNames.contains(iname)) store.createIndex(iname, path, opts || {});
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgraded the schema: close so it can proceed, then reload.
      db.onversionchange = () => { db.close(); dbPromise = null; if (typeof location !== 'undefined') location.reload(); };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error || new Error('Could not open the local database.')); };
    req.onblocked = () => { /* another tab holds an older version open; onsuccess follows once it closes */ };
  });
  return dbPromise;
}

const reqP = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

function api(tx) {
  const s = (name) => tx.objectStore(name);
  return {
    get: (store, key) => reqP(s(store).get(key)),
    getAll: (store) => reqP(s(store).getAll()),
    byIndex: (store, index, value) => reqP(s(store).index(index).getAll(value)),
    put: (store, value) => reqP(s(store).put(value)),
    add: (store, value) => reqP(s(store).add(value)),
    del: (store, key) => reqP(s(store).delete(key)),
    clear: (store) => reqP(s(store).clear()),
    count: (store) => reqP(s(store).count())
  };
}

/* Runs fn(t) in a single transaction. Resolves with fn's result only after the
 * transaction has durably committed; rejects (and rolls back) on any error. */
export async function runTx(stores, mode, fn) {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(stores, mode, { durability: 'strict' });
    } catch (e) {
      reject(e);
      return;
    }
    let result, failure = null;
    tx.oncomplete = () => (failure ? reject(failure) : resolve(result));
    tx.onabort = () => reject(failure || tx.error || new Error('The change was not saved (database transaction aborted).'));
    Promise.resolve()
      .then(() => fn(api(tx)))
      .then((r) => { result = r; }, (err) => {
        failure = err;
        try { tx.abort(); } catch { /* already finished */ }
      });
  });
}

export function readAll(stores) {
  return runTx(stores, 'readonly', async (t) => {
    const out = {};
    for (const st of stores) out[st] = await t.getAll(st);
    return out;
  });
}

/* Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (!navigator.storage?.persist) return { supported: false, persisted: false };
    const already = await navigator.storage.persisted();
    const persisted = already || (await navigator.storage.persist());
    return { supported: true, persisted };
  } catch {
    return { supported: false, persisted: false };
  }
}

export async function storageEstimate() {
  try { return (await navigator.storage?.estimate?.()) || null; } catch { return null; }
}
