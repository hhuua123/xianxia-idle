/**
 * 本机记住的账号列表（不含密码；密码见 deviceVault）。
 * 最多 10 条，按最后登录时间倒序；只按服务器地址分组展示。
 */
import { gameOrigin } from './apiEndpoint';
import { isPlayerGender, type PlayerProfile } from '@xianxia/shared';
import { credentialKey, forgetPassword, loadPassword, savePassword } from './deviceVault';

export const ACCOUNT_MEMORY_KEY = 'xianxia-remembered-accounts-v1';
export const ACCOUNT_MEMORY_LIMIT = 10;

export interface RememberedAccount {
  apiBaseUrl: string;
  username: string;
  profile: PlayerProfile | null;
  /** 是否在钥匙串里保存了密码。 */
  hasPassword: boolean;
  lastLoginAt: number;
}

const listeners = new Set<() => void>();
let cache: RememberedAccount[] = [];
let cachedRaw: string | null | undefined;

function valid(entry: unknown): entry is RememberedAccount {
  if (!entry || typeof entry !== 'object') return false;
  const e = entry as Record<string, unknown>;
  const profile = e.profile as Record<string, unknown> | null;
  return typeof e.apiBaseUrl === 'string' && typeof e.username === 'string' &&
    typeof e.hasPassword === 'boolean' && Number.isFinite(e.lastLoginAt) &&
    (profile === null || (!!profile && typeof profile.displayName === 'string' &&
      Number.isSafeInteger(profile.playerNo) && isPlayerGender(profile.gender) && typeof profile.avatarId === 'string'));
}

/** 以存储原文为缓存键：内容不变时返回同一数组（供 useSyncExternalStore），其他窗口改动也能读到。 */
function read(): RememberedAccount[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(ACCOUNT_MEMORY_KEY);
  } catch {
    return cache;
  }
  if (raw === cachedRaw) return cache;
  cachedRaw = raw;
  try {
    const parsed = JSON.parse(raw ?? '[]');
    cache = Array.isArray(parsed) ? parsed.filter(valid).map(entry => ({...entry, apiBaseUrl: gameOrigin(entry.apiBaseUrl)})) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(next: RememberedAccount[]) {
  cache = [...next].sort((a, b) => b.lastLoginAt - a.lastLoginAt);
  try {
    cachedRaw = JSON.stringify(cache);
    localStorage.setItem(ACCOUNT_MEMORY_KEY, cachedRaw);
  } catch {
    /* 记住账号只是便利功能，存储失败不影响登录。 */
  }
  for (const listener of listeners) listener();
}

const same = (a: RememberedAccount, apiBaseUrl: string, username: string) =>
  a.apiBaseUrl === apiBaseUrl && a.username === username;

export const accountMemory = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => { if (event.key === ACCOUNT_MEMORY_KEY) listener(); };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', onStorage);
    };
  },
  snapshot: () => read(),
  list(apiBaseUrl: string) {
    return read().filter((a) => a.apiBaseUrl === apiBaseUrl);
  },
  /** 登录成功后记住账号；remember 为真时保存密码，否则清掉已存的密码。 */
  async remember(apiBaseUrl: string, username: string, password: string | null, remember: boolean, profile: PlayerProfile | null, now: number) {
    const key = credentialKey(apiBaseUrl, username);
    let hasPassword = false;
    try {
      if (remember && password) {
        await savePassword(key, password);
        hasPassword = true;
      } else if (!remember) await forgetPassword(key);
      else hasPassword = read().find((a) => same(a, apiBaseUrl, username))?.hasPassword ?? false;
    } catch {
      hasPassword = false;
    }
    const others = read().filter((a) => !same(a, apiBaseUrl, username));
    const entry: RememberedAccount = { apiBaseUrl, username, profile, hasPassword, lastLoginAt: now };
    const kept = [entry, ...others].sort((a, b) => b.lastLoginAt - a.lastLoginAt);
    for (const dropped of kept.slice(ACCOUNT_MEMORY_LIMIT))
      void forgetPassword(credentialKey(dropped.apiBaseUrl, dropped.username)).catch(() => {});
    write(kept.slice(0, ACCOUNT_MEMORY_LIMIT));
  },
  /** 创角或资料刷新后更新列表里的头像与道号。 */
  updateProfile(apiBaseUrl: string, username: string, profile: PlayerProfile | null) {
    const current = read();
    const index = current.findIndex((a) => same(a, apiBaseUrl, username));
    if (index < 0) return;
    const entry = current[index];
    if (JSON.stringify(entry.profile) === JSON.stringify(profile)) return;
    const next = [...current];
    next[index] = { ...entry, profile };
    write(next);
  },
  password(apiBaseUrl: string, username: string) {
    return loadPassword(credentialKey(apiBaseUrl, username)).catch(() => null);
  },
  /** 密码失效（被改过）时只清掉密码，保留账号。 */
  async dropPassword(apiBaseUrl: string, username: string) {
    await forgetPassword(credentialKey(apiBaseUrl, username)).catch(() => {});
    write(read().map((a) => (same(a, apiBaseUrl, username) ? { ...a, hasPassword: false } : a)));
  },
  async forget(apiBaseUrl: string, username: string) {
    // 保留可重试的入口，直到设备确认凭据已移除。
    await forgetPassword(credentialKey(apiBaseUrl, username));
    write(read().filter((a) => !same(a, apiBaseUrl, username)));
  },
};
