/**
 * 纯云端版本首次启动时清掉旧的本地单机存档（docs/account-login-v1.md 第 8.2 节）。
 * 只删除本地存档相关数据；界面偏好、线路、设备号、记住的账号与登录凭证保留。
 */
export const LEGACY_LOCAL_PREFIXES = ['xianxia-local-save', 'xianxia-local-recovery'];
export const LEGACY_LOCAL_DATABASE = 'xianxia-local-save';
const CLEANUP_MARK = 'xianxia-legacy-local-cleared-v1';

export function clearLegacyLocalSaves(storage: Storage = localStorage, idb: IDBFactory | undefined = globalThis.indexedDB) {
  try {
    if (storage.getItem(CLEANUP_MARK)) return false;
    const doomed: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && LEGACY_LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix))) doomed.push(key);
    }
    for (const key of doomed) storage.removeItem(key);
    try {
      idb?.deleteDatabase(LEGACY_LOCAL_DATABASE);
    } catch {
      /* 无 IndexedDB 时忽略 */
    }
    storage.setItem(CLEANUP_MARK, '1');
    return true;
  } catch {
    return false;
  }
}
