const DB_NAME = 'tymek-db';
const DB_VERSION = 1;

const STORES = {
  items: 'items',      // { id, kind: 'image'|'sound', name, blob, mime, builtinId, createdAt }
  settings: 'settings' // { key, value }
};

let _db = null;

export function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.items)) {
        const s = db.createObjectStore(STORES.items, { keyPath: 'id', autoIncrement: true });
        s.createIndex('kind', 'kind', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error);
  });
}

function tx(storeName, mode = 'readonly') {
  return openDB().then((db) => db.transaction(storeName, mode).objectStore(storeName));
}

export async function putItem(item) {
  const store = await tx(STORES.items, 'readwrite');
  return new Promise((resolve, reject) => {
    const r = store.put({ ...item, createdAt: item.createdAt || Date.now() });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function getItemsByKind(kind) {
  const store = await tx(STORES.items);
  return new Promise((resolve, reject) => {
    const out = [];
    const idx = store.index('kind');
    const r = idx.openCursor(IDBKeyRange.only(kind));
    r.onsuccess = () => {
      const c = r.result;
      if (c) { out.push(c.value); c.continue(); }
      else resolve(out);
    };
    r.onerror = () => reject(r.error);
  });
}

export async function getAllItems() {
  const store = await tx(STORES.items);
  return new Promise((resolve, reject) => {
    const r = store.getAll();
    r.onsuccess = () => resolve(r.result || []);
    r.onerror = () => reject(r.error);
  });
}

export async function deleteItem(id) {
  const store = await tx(STORES.items, 'readwrite');
  return new Promise((resolve, reject) => {
    const r = store.delete(id);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export async function clearItems() {
  const store = await tx(STORES.items, 'readwrite');
  return new Promise((resolve, reject) => {
    const r = store.clear();
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export async function getSetting(key, fallback) {
  const store = await tx(STORES.settings);
  return new Promise((resolve) => {
    const r = store.get(key);
    r.onsuccess = () => resolve(r.result ? r.result.value : fallback);
    r.onerror = () => resolve(fallback);
  });
}

export async function setSetting(key, value) {
  const store = await tx(STORES.settings, 'readwrite');
  return new Promise((resolve, reject) => {
    const r = store.put({ key, value });
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}
