// Keep one exclusive writer on this origin while its page is visible. Synchronous
// localStorage writes (including pagehide) stay inside the Web Lock lifetime.
const lockName = 'xianxia-local-save-gongfa-v1-r1';
const backendKey = 'xianxia-local-save-backend';
let owner: symbol | undefined;

export function usesIndexedLocalSave() {
  if (!globalThis.navigator?.locks) return true;
  try { return localStorage.getItem(backendKey) === 'indexeddb'; }
  catch { return false; }
}

export function pinIndexedLocalSave() {
  // A secure origin that started without Web Locks must keep reading the same
  // database after a browser upgrade introduces the API. HTTP always uses IDB.
  if (globalThis.isSecureContext && localStorage.getItem(backendKey) !== 'indexeddb')
    localStorage.setItem(backendKey, 'indexeddb');
}

export const canWriteLocalSave = () => owner !== undefined;
export const localWriterMessage = () => usesIndexedLocalSave()
  ? '正在读取本地存档，本次操作未保存，请稍后重试。'
  : '本地存档由另一标签页写入或正在接管。本次操作未保存，请稍后重试。';

export function requestLocalWriter(acquired: () => void): () => void {
  const locks = globalThis.navigator?.locks;
  if (!locks) return () => {};
  const request = new AbortController();
  const token = Symbol(lockName);
  let release!: () => void;
  const lifetime = new Promise<void>((resolve) => { release = resolve; });
  void locks.request(lockName, { signal: request.signal }, async () => {
    if (request.signal.aborted) return;
    owner = token;
    try {
      acquired();
      await lifetime;
    } finally {
      if (owner === token) owner = undefined;
    }
  }).catch(() => {
    // Aborted requests and unavailable browser storage both leave this tab read-only.
  });
  return () => {
    if (owner === token) owner = undefined;
    request.abort();
    release();
  };
}
