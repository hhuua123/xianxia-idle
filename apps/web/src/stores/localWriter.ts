// Keep one exclusive writer on this origin while its page is visible. Synchronous
// localStorage writes (including pagehide) stay inside the Web Lock lifetime.
const lockName = 'xianxia-local-save-gongfa-v1-r1';
let owner: symbol | undefined;

export const canWriteLocalSave = () => owner !== undefined;
export const localWriterMessage = () => globalThis.navigator?.locks
  ? '本地存档由另一标签页写入或正在接管。本次操作未保存，请稍后重试。'
  : '此浏览器无法锁定本地存档，本次操作未保存。';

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
