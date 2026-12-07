const DB_NAME = 'rdv-offline-pos-v1';
const STORE_NAME = 'kv';
const SNAP_PREFIX = 'rdv_off_snap_';
const QUEUE_PREFIX = 'rdv_off_queue_';
const KDS_PREFIX = 'rdv_off_kds_';
const LOGS_PREFIX = 'rdv_off_logs_';
const META_PREFIX = 'rdv_off_meta_';

const mem = new Map();
let dbPromise = null;

function openIdb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function readLs(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLs(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

async function putIdb(key, value) {
  const db = await openIdb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function getVal(key, fallback) {
  if (mem.has(key)) return mem.get(key);
  const lsVal = readLs(key, fallback);
  mem.set(key, lsVal);
  return lsVal;
}

function setVal(key, value) {
  mem.set(key, value);
  writeLs(key, value);
  putIdb(key, value).catch(() => {});
}

export const offlineDb = {
  async init() {
    const db = await openIdb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const cur = store.openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (!c) { resolve(); return; }
          mem.set(String(c.key), c.value);
          writeLs(String(c.key), c.value);
          c.continue();
        };
        cur.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },
  getSnap(branchId) { return getVal(SNAP_PREFIX + branchId, null); },
  saveSnap(branchId, snap) { setVal(SNAP_PREFIX + branchId, snap); },
  getQueue(branchId) { return getVal(QUEUE_PREFIX + branchId, []); },
  saveQueue(branchId, queue) { setVal(QUEUE_PREFIX + branchId, queue); },
  getKds(branchId) { return getVal(KDS_PREFIX + branchId, []); },
  saveKds(branchId, tickets) { setVal(KDS_PREFIX + branchId, tickets); },
  getLogs(branchId) { return getVal(LOGS_PREFIX + branchId, []); },
  saveLogs(branchId, logs) { setVal(LOGS_PREFIX + branchId, logs); },
  appendLog(branchId, entry) {
    const next = [...this.getLogs(branchId), entry];
    setVal(LOGS_PREFIX + branchId, next);
    return next;
  },
  getMeta(branchId) { return getVal(META_PREFIX + branchId, null); },
  saveMeta(branchId, meta) { setVal(META_PREFIX + branchId, meta); },
  getAnyCachedTerminal() {
    const metas = [];
    for (const [k, v] of mem.entries()) {
      if (k.startsWith(META_PREFIX) && v?.branchId) metas.push(v);
    }
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(META_PREFIX)) {
          const v = readLs(k, null);
          if (v?.branchId && !metas.some((m) => m.branchId === v.branchId)) metas.push(v);
        }
      }
    } catch {}
    return metas.find((m) => this.getSnap(m.branchId)) || null;
  }
};
