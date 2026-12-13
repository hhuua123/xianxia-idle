import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialPlayerState } from '@xianxia/shared';
import { AuthError, SESSION_KEY, SyncClient } from '../services/syncClient';
import { accountMemory, ACCOUNT_MEMORY_KEY } from '../services/accountMemory';
import { clearLegacyLocalSaves, LEGACY_LOCAL_DATABASE } from '../services/legacyCleanup';

const RULES = { skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1 };
const PROFILE = { playerNo: 10001, displayName: '青云子', gender: 'male' as const, avatarId: 'npc_youth_m3' };

function harness(options: { exists?: boolean; profile?: boolean } = {}) {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, v),
    removeItem: (k: string) => void memory.delete(k),
  };
  const calls: { url: string; body: Record<string, unknown> | null }[] = [];
  let hasProfile = options.profile ?? true;
  let syncStatus = 200;
  const fetcher: typeof fetch = async (url, init) => {
    const path = String(url);
    const body = init?.body ? JSON.parse(init.body as string) : null;
    calls.push({ url: path, body });
    if (path.endsWith('/health')) return Response.json({gameRulesVersion: currentRules, ...RULES});
    if (path.endsWith('/api/auth/login')) {
      if (!options.exists && body.createIfMissing) return Response.json({ code: 'ACCOUNT_NOT_FOUND' }, { status: 404 });
      if (!options.exists) return Response.json({ message: '账号或密码错误' }, { status: 401 });
      return Response.json({ ...RULES, token: 't', user: { id: 'u1', username: body.username, playerNo: 10001 }, profile: hasProfile ? PROFILE : null, version: 1 });
    }
    if (path.endsWith('/api/auth/register')) {
      if (body.deviceId === 'blocked') return Response.json({ code: 'DEVICE_LIMIT', message: '此设备已开辟 10 个洞府，无法再注册新账号' }, { status: 403 });
      return Response.json({ ...RULES, token: 't', user: { id: 'u1', username: body.username, playerNo: 10002 }, profile: null, version: 1 });
    }
    if (path.endsWith('/api/profile')) {
      hasProfile = true;
      return Response.json({ profile: { ...PROFILE, playerNo: 10002, displayName: body.displayName }, version: 1 });
    }
    if (path.endsWith('/api/auth/me')) return Response.json({ ...RULES, user: { id: 'u1', username: 'hero' }, profile: hasProfile ? PROFILE : null });
    if (syncStatus === 428) return Response.json({ code: 'PROFILE_REQUIRED' }, { status: 428 });
    return Response.json({ ...RULES, version: 1, serverNow: 1000, state: createInitialPlayerState(), actionResults: [] });
  };
  const client = new SyncClient(storage, fetcher, () => 1000, () => 0, '');
  client.attach({ getPlayer: createInitialPlayerState, apply: () => {}, reset: () => {} });
  const syncCalls = () => calls.filter((c) => c.url.includes('/api/sync')).length;
  return { client, calls, memory, syncCalls, setSyncStatus: (s: number) => { syncStatus = s; } };
}

it('账号不存在：勾选直接创建只返回 not_found，不注册、不建会话', async () => {
  const h = harness({ exists: false });
  expect(await h.client.login('ghost', 'password-123', true)).toBe('not_found');
  expect(h.client.getSnapshot().online).toBe(false);
  expect(h.calls.some((c) => c.url.endsWith('/register'))).toBe(false);
  await expect(h.client.login('ghost', 'password-123', false)).rejects.toMatchObject({ status: 401 });
});

it('注册携带设备号；新号未创角时不发起同步，创角后才拉取存档', async () => {
  const h = harness({ exists: false });
  await h.client.register('newbie', 'password-123', '7c9e6679-7425-40de-944b-e07fc1f90ae7');
  const reg = h.calls.find((c) => c.url.endsWith('/register'))!;
  expect(reg.body).toMatchObject({ username: 'newbie', deviceId: '7c9e6679-7425-40de-944b-e07fc1f90ae7' });
  const view = h.client.getSnapshot();
  expect(view.online).toBe(true);
  expect(view.profile).toBeNull();
  expect(view.playerNo).toBe(10002);
  expect(h.syncCalls()).toBe(0);
  await h.client.syncNow();
  expect(h.syncCalls()).toBe(0);
  await h.client.createProfile({ displayName: '凌霄', gender: 'male', avatarId: 'npc_youth_m3' });
  expect(h.client.getSnapshot().profile).toMatchObject({ displayName: '凌霄', playerNo: 10002 });
  expect(h.syncCalls()).toBe(1);
  expect(JSON.parse(h.memory.get(SESSION_KEY)!).profile.displayName).toBe('凌霄');
});

it('注册被设备上限拒绝时抛出带错误码的 AuthError', async () => {
  const h = harness({ exists: false });
  const error = await h.client.register('newbie', 'password-123', 'blocked').catch((e) => e);
  expect(error).toBeInstanceOf(AuthError);
  expect(error).toMatchObject({ status: 403, code: 'DEVICE_LIMIT' });
  expect(h.client.getSnapshot().online).toBe(false);
});

it('同步收到 428 时回到未创角状态，并停止后续自动同步', async () => {
  const h = harness({ exists: true });
  await h.client.login('hero', 'password-123');
  expect(h.client.getSnapshot().profile).not.toBeNull();
  h.setSyncStatus(428);
  await h.client.syncNow();
  expect(h.client.getSnapshot().profile).toBeNull();
  const before = h.syncCalls();
  await h.client.syncNow();
  expect(h.syncCalls()).toBe(before);
});

it('退出登录清除会话，不再回到本地单机', async () => {
  const h = harness({ exists: true });
  await h.client.login('hero', 'password-123');
  h.client.logout();
  expect(h.client.getSnapshot()).toMatchObject({ online: false, profile: null, message: '已退出登录' });
  expect(h.memory.has(SESSION_KEY)).toBe(false);
});

it('恢复未创角的会话时向服务端刷新资料', async () => {
  const h = harness({ exists: true, profile: false });
  await h.client.login('hero', 'password-123');
  const raw = h.memory.get(SESSION_KEY)!;
  const restored = harness({ exists: true, profile: true });
  restored.memory.set(SESSION_KEY, raw);
  restored.client.restore();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  expect(restored.calls.some((c) => c.url.endsWith('/api/auth/me'))).toBe(true);
  expect(restored.client.getSnapshot().profile).toMatchObject(PROFILE);
});

describe('账号记忆', () => {
  beforeEach(() => localStorage.clear());
  it('记住账号与密码，按最近登录排序，移除时一并删除密码', async () => {
    await accountMemory.remember('', 'alpha', 'password-a', true, PROFILE, 1);
    await accountMemory.remember('', 'beta', 'password-b', false, null, 2);
    const list = accountMemory.list('');
    expect(list.map((a) => a.username)).toEqual(['beta', 'alpha']);
    expect(list.find((a) => a.username === 'alpha')).toMatchObject({ hasPassword: true, profile: PROFILE });
    expect(await accountMemory.password('', 'alpha')).toBe('password-a');
    expect(await accountMemory.password('', 'beta')).toBeNull();
    await accountMemory.forget('', 'alpha');
    expect(accountMemory.list('').map((a) => a.username)).toEqual(['beta']);
    expect(await accountMemory.password('', 'alpha')).toBeNull();
  });
  it('设备拒绝删除凭据时保留账号，仍能重试移除', async () => {
    await accountMemory.remember('', 'alpha', 'test-only', true, PROFILE, 1);
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: vi.fn().mockRejectedValue(new Error('vault unavailable')) });
    try {
      await expect(accountMemory.forget('', 'alpha')).rejects.toThrow('vault unavailable');
      expect(accountMemory.list('')).toMatchObject([{ username: 'alpha', hasPassword: true }]);
    } finally {
      vi.unstubAllGlobals();
    }
    await accountMemory.forget('', 'alpha');
    expect(accountMemory.list('')).toEqual([]);
  });
  it('密码失效只清密码；不同服务器互不可见；最多保留 10 个', async () => {
    await accountMemory.remember('', 'alpha', 'password-a', true, null, 1);
    await accountMemory.dropPassword('', 'alpha');
    expect(accountMemory.list('')[0]).toMatchObject({ username: 'alpha', hasPassword: false });
    await accountMemory.remember('https://other.example', 'gamma', 'password-g', true, null, 2);
    expect(accountMemory.list('').map((a) => a.username)).toEqual(['alpha']);
    for (let i = 0; i < 12; i++) await accountMemory.remember('', `user_${i}`, null, false, null, 10 + i);
    expect(accountMemory.snapshot().length).toBe(10);
    expect(JSON.parse(localStorage.getItem(ACCOUNT_MEMORY_KEY)!)).toHaveLength(10);
  });
  it('创角后更新列表里的道号与头像', async () => {
    await accountMemory.remember('', 'alpha', null, false, null, 1);
    accountMemory.updateProfile('', 'alpha', PROFILE);
    expect(accountMemory.list('')[0].profile).toEqual(PROFILE);
  });
});

it('首次启动清理旧本地存档，保留偏好、线路与账号数据，只执行一次', () => {
  localStorage.clear();
  for (const key of ['xianxia-local-save-v1', 'xianxia-local-save-gongfa-v1-r1', 'xianxia-local-save-backend', 'xianxia-local-recovery-v1'])
    localStorage.setItem(key, 'old');
  localStorage.setItem('xianxia-ui-prefs', 'keep');
  localStorage.setItem('xianxia-api-base-url-v1', 'keep');
  localStorage.setItem(SESSION_KEY, 'keep');
  const deleted: string[] = [];
  const idb = { deleteDatabase: (name: string) => { deleted.push(name); } } as unknown as IDBFactory;
  expect(clearLegacyLocalSaves(localStorage, idb)).toBe(true);
  expect(Object.keys(localStorage).filter((k) => k.startsWith('xianxia-local-save'))).toEqual([]);
  expect(localStorage.getItem('xianxia-local-recovery-v1')).toBeNull();
  expect(localStorage.getItem('xianxia-ui-prefs')).toBe('keep');
  expect(localStorage.getItem('xianxia-api-base-url-v1')).toBe('keep');
  expect(localStorage.getItem(SESSION_KEY)).toBe('keep');
  expect(deleted).toEqual([LEGACY_LOCAL_DATABASE]);
  localStorage.setItem('xianxia-local-save-v1', 'again');
  expect(clearLegacyLocalSaves(localStorage, idb)).toBe(false);
});

it('HTTP 内测地址没有 crypto.randomUUID 时仍能生成合法设备号', async () => {
  const { randomUuidV4, getDeviceId, DEVICE_ID_KEY } = await import('../services/deviceVault');
  const original = crypto.randomUUID;
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
  try {
    const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const ids = new Set(Array.from({ length: 200 }, () => randomUuidV4()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(v4);
    localStorage.removeItem(DEVICE_ID_KEY);
    const id = await getDeviceId();
    expect(id).toMatch(v4);
    expect(localStorage.getItem(DEVICE_ID_KEY)).toBe(id);
  } finally {
    Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
  }
});
