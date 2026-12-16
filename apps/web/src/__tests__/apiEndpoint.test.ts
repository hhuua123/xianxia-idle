import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { expect, it } from 'vitest';
import { createInitialPlayerState } from '@xianxia/shared';
import { API_BASE_KEY, normalizeApiBaseUrl } from '../services/apiEndpoint';
import { SyncClient, SESSION_KEY } from '../services/syncClient';
function fixture(defaultUrl = '') {
  const memory = new Map<string, string>();
  const requests: { url: string; token: string | null }[] = [];
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  };
  const fetcher: typeof fetch = async (url, options) => {
    if (String(url).endsWith('/health')) return Response.json({gameRulesVersion: currentRules, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2});
    requests.push({
      url: String(url),
      token: new Headers(options?.headers).get('Authorization'),
    });
    return String(url).includes('/auth/')
      ? Response.json({
          skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2,
          token: `token-${url}`,
          user: { id: 'same-id', username: 'hero' }, profile: { playerNo: 10001, displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' },
          version: 1,
        })
      : Response.json({
          state: createInitialPlayerState(),
          version: 2,
          skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2, serverNow: 1800000000000,
          actionResults: [],
        });
  };
  const create = (base = defaultUrl) =>
    new SyncClient(
      storage,
      fetcher,
      () => 0,
      () => 0,
      base,
    );
  return { memory, requests, storage, create, client: create() };
}
it('只接受HTTP(S)服务器来源，标准化尾斜杠并拒绝路径、凭据及参数', () => {
  expect(normalizeApiBaseUrl(' HTTPS://Example.com:443/ ')).toBe('https://example.com');
  expect(normalizeApiBaseUrl('')).toBe('');
  for (const url of [
    'ftp://example.com',
    'javascript:alert(1)',
    '/api',
    'https://user:pass@a.test',
    'https://a.test/api',
    'https://a.test/?x=1',
    'https://a.test/#x',
  ])
    expect(() => normalizeApiBaseUrl(url)).toThrow();
});
it('构建默认地址及运行期地址用于认证和同步，切换后不会把旧Token发到新服务器', async () => {
  const f = fixture('http://127.0.0.1:3000');
  await f.client.login('hero', 'password');
  expect(f.requests[0].url).toBe('http://127.0.0.1:3000/api/auth/login');
  expect(f.requests[1].token).toContain('127.0.0.1:3000');
  f.client.setApiBaseUrl('https://new.example/');
  expect(f.client.getSnapshot()).toMatchObject({ online: false, authenticated: false });
  expect(f.memory.has(SESSION_KEY)).toBe(false);
  await f.client.autoSync('foreground');
  expect(f.requests).toHaveLength(2);
  await f.client.login('hero', 'password');
  expect(f.requests[2]).toEqual({ url: 'https://new.example/api/auth/login', token: null });
  expect(f.requests[3].token).toContain('https://new.example');
  expect(f.create().getApiBaseUrl()).toBe('https://new.example');
});
it('待同步队列阻止跨服，版本及凭据保留，保存后才可切换', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  const saved = f.memory.get(SESSION_KEY);
  expect(() => f.client.setApiBaseUrl('https://new.example')).toThrow('待同步');
  expect(f.memory.get(SESSION_KEY)).toBe(saved);
  expect(f.memory.has(API_BASE_KEY)).toBe(false);
  await f.client.syncNow();
  f.client.setApiBaseUrl('https://new.example');
  expect(f.client.isOnline()).toBe(false);
});
it('认证和响应体解析期间均阻止切换服务器', async () => {
  const f = fixture();
  let complete!: (response: Response) => void;
  const held = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  const client = new SyncClient(f.storage, () => held);
  const login = client.login('hero', 'password');
  expect(() => client.setApiBaseUrl('https://new.example')).toThrow('正在连接');
  complete(Response.json({ message: 'rejected' }, { status: 401 }));
  await expect(login).rejects.toThrow();
  client.setApiBaseUrl('https://new.example');
});
it('缓存会话与服务器绑定，拒绝跨来源恢复；旧无来源存档只兼容同源', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  const saved = JSON.parse(f.memory.get(SESSION_KEY)!);
  delete saved.apiBaseUrl;
  f.memory.set(SESSION_KEY, JSON.stringify(saved));
  f.create().restore();
  await new Promise(setImmediate);
  const count = f.requests.length;
  const changedBuild = f.create('https://other.example');
  changedBuild.restore();
  await new Promise(setImmediate);
  expect(f.requests).toHaveLength(count);
  expect(changedBuild.isOnline()).toBe(false);
});
it('存储清除失败时撤销地址变更，原会话仍只请求原服务器', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  const client = f.create();
  client.restore();
  await new Promise(setImmediate);
  f.storage.removeItem = () => {
    throw new Error('quota');
  };
  expect(() => client.setApiBaseUrl('https://other.example')).toThrow('无法清除');
  expect(client.getApiBaseUrl()).toBe('');
  expect(client.isOnline()).toBe(true);
  expect(f.memory.get(API_BASE_KEY)).toBe('');
});

it('旧游戏线路和会话一同切到 HTTPS，保留待办且不改其他服务器', async () => {
  const old = 'http://110.42.189.171:8080';
  const domain = 'https://xiuxian.hhuua.cloud';
  const f = fixture(domain);
  await f.client.login('hero','password');
  expect(f.client.queue({kind:'assign',facility:'mine',amount:1})?.ok).toBe(true);
  const session = JSON.parse(f.memory.get(SESSION_KEY)!);
  f.memory.set(SESSION_KEY, JSON.stringify({...session,apiBaseUrl:old}));
  f.memory.set(API_BASE_KEY, old);
  const client = f.create();
  expect(client.getApiBaseUrl()).toBe(domain);
  expect(f.memory.get(API_BASE_KEY)).toBe(domain);
  client.restore();
  expect(client.getSnapshot().pending).toBe(1);
  await client.syncNow();
  expect(f.requests.at(-1)?.url).toBe(domain+'/api/sync/gongfa-v1');
  expect(f.requests.at(-1)?.token).toBe('Bearer '+session.token);
  expect(normalizeApiBaseUrl('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080');
});
