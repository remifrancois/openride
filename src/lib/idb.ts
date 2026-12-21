/**
 * Minimal promise-based IndexedDB key-value store.
 *
 * Used for the large per-ride sample blobs: localStorage has a ~5 MB quota
 * that a season of 1 Hz ride data exhausts; IndexedDB is effectively
 * unbounded for this use case. The lightweight activity *index* stays in
 * localStorage (synchronous, tiny) — see models/repository.ts.
 *
 * Where IndexedDB is unavailable (jsdom tests, ancient browsers, some
 * private-mode configurations) callers fall back to localStorage.
 */

const DB_NAME = 'openride-core';
const DB_VERSION = 1;
const STORE = 'activity-blobs';

export function idbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null; // allow retry
        reject(req.error ?? new Error('IndexedDB open failed'));
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB open blocked'));
      };
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        // A successful request can still be rolled back at commit (quota, I/O).
        t.oncomplete = () => resolve(req.result);
        t.onabort = () => reject(t.error ?? req.error ?? new Error('IndexedDB transaction aborted'));
      }),
  );
}

export function idbGet<T>(key: string): Promise<T | undefined> {
  return tx<T | undefined>('readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
}

export function idbPut(key: string, value: unknown): Promise<void> {
  return tx('readwrite', (s) => s.put(value, key)).then(() => undefined);
}

export function idbDelete(key: string): Promise<void> {
  return tx('readwrite', (s) => s.delete(key)).then(() => undefined);
}
