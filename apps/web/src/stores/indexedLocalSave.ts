import { LOCAL_SAVE_KEY, type SaveSlots } from './localSave';
import { pinIndexedLocalSave } from './localWriter';

const database = 'xianxia-local-save';
const store = 'character';
const key = 'slots';
let connection: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (connection) return connection;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Local save database upgrade is blocked'));
    request.onsuccess = () => {
      const db = request.result;
      const forget = () => { if (connection === opening) connection = undefined; };
      db.onclose = forget;
      db.onversionchange = () => { db.close(); forget(); };
      if (connection !== opening) db.close();
      else resolve(db);
    };
  });
  connection = opening;
  void opening.catch(() => { if (connection === opening) connection = undefined; });
  return opening;
}

export async function withIndexedLocalSave<T>(mode: 'readonly' | 'readwrite', signal: AbortSignal,
  operation: (slots: SaveSlots) => T, commit: (result: T) => boolean = () => false): Promise<T> {
  const db = await openDatabase();
  if (signal.aborted) throw new Error('Local save session ended');
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode, { durability: 'strict' });
    const abort = () => {
      try { tx.abort(); } catch { /* Already committed or aborted. */ }
    };
    signal.addEventListener('abort', abort, { once: true });
    let result: T;
    tx.oncomplete = () => {
      signal.removeEventListener('abort', abort);
      resolve(result);
    };
    tx.onabort = () => {
      signal.removeEventListener('abort', abort);
      reject(tx.error ?? new Error('Local save transaction aborted'));
    };
    const entries = tx.objectStore(store);
    const request = entries.get(key);
    request.onsuccess = () => {
      try {
        if (signal.aborted) throw new Error('Local save session ended');
        const saved: unknown = request.result;
        if (saved !== undefined && (!Array.isArray(saved) || saved.some((pair: unknown) =>
          !Array.isArray(pair) || pair.length !== 2 || pair.some((part: unknown) => typeof part !== 'string'))))
          throw new Error('Invalid IndexedDB save slots');
        const values = new Map<string, string>(saved);
        if (saved !== undefined && !values.has(LOCAL_SAVE_KEY)) throw new Error('Missing IndexedDB primary save');
        result = operation({
          get length() { return values.size; },
          key: (index) => [...values.keys()][index] ?? null,
          getItem: (name) => values.get(name) ?? null,
          setItem: (name, value) => { values.set(name, value); },
          removeItem: (name) => { values.delete(name); },
        });
        if (commit(result)) {
          pinIndexedLocalSave();
          entries.put([...values], key);
        }
      } catch (error) {
        abort();
        reject(error);
      }
    };
  });
}
