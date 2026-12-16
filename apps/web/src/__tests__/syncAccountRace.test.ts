import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { expect, it } from 'vitest';
import { setImmediate as settle } from 'node:timers/promises';
import { createInitialPlayerState, SYNC_INTERVAL_MS, type SyncResponse } from '@xianxia/shared';
import { SyncClient, SESSION_KEY } from '../services/syncClient';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function heldBody(data: SyncResponse) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  return {
    response,
    finish: () => {
      controller.enqueue(new TextEncoder().encode(JSON.stringify(data)));
      controller.close();
    },
    fail: () => controller.error(new Error('body disconnected')),
  };
}
function harness() {
  let mono = 0,
    aCount = 0,
    bCount = 0;
  const state = (age: number) => ({ ...createInitialPlayerState(), age });
  const result = (age: number, version: number, time: number): SyncResponse => ({
    state: state(age),
    version,
    skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2, serverNow: 1800000000000 + time,
    pendingMs: 0,
    actionResults: [],
  });
  const aBody = heldBody(result(45, 3, 200)),
    bBody = heldBody(result(66, 8, 1000));
  const loginB = deferred<Response>(),
    memory = new Map<string, string>(),
    requests: { url: string; token: string; username?: string }[] = [],
    applied: { user: string; age: number }[] = [];
  const client = new SyncClient(
    {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => {
        memory.set(k, v);
      },
      removeItem: (k) => {
        memory.delete(k);
      },
    },
    async (url, options) => {
    if (String(url).endsWith('/health')) return Response.json({gameRulesVersion: currentRules, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2});
      const token = new Headers(options?.headers).get('Authorization') ?? '';
      if (String(url).includes('/auth/')) {
        const { username } = JSON.parse(options!.body as string) as { username: string };
        requests.push({ url: String(url), username, token });
        if (username === 'A')
          return Response.json({
            skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2,
            token: 'token-A',
            user: { id: 'A', username: 'A' }, profile: { playerNo: 10001, displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' },
            version: 1,
          });
        return loginB.promise;
      }
      requests.push({ url: String(url), token });
      if (token === 'Bearer token-A')
        return ++aCount === 1 ? Response.json(result(44, 2, 100)) : aBody.response;
      return ++bCount === 1 ? bBody.response : Response.json(result(66, 9, 1100));
    },
    () => 1800000000000 + mono,
    () => mono,
  );
  client.attach({
    getPlayer: () => state(applied.at(-1)?.age ?? 0),
    apply: (p) => {
      applied.push({ user: client.getSnapshot().username, age: p.age });
    },
    reset: () => {},
  });
  return {
    client,
    requests,
    applied,
    memory,
    aBody,
    bBody,
    setMono: (n: number) => {
      mono = n;
    },
    acceptB: () =>
      loginB.resolve(
        Response.json({ skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2, token: 'token-B', user: { id: 'B', username: 'B' }, profile: { playerNo: 10001, displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' }, version: 7 }),
      ),
    rejectB: () =>
      loginB.resolve(Response.json({ message: 'invalid credentials' }, { status: 401 })),
  };
}
it('B认证请求未返回时阻止A心跳，B首同步必须独立请求且读完B响应体才启用操作', async () => {
  const f = harness();
  await f.client.login('A', 'password');
  f.setMono(SYNC_INTERVAL_MS - 1);
  let finished = false;
  const login = f.client.login('B', 'password').then(() => {
    finished = true;
  });
  f.setMono(SYNC_INTERVAL_MS);
  f.client.heartbeat();
  await settle();
  expect(f.requests.filter((r) => r.url === '/api/sync/gongfa-v1')).toHaveLength(1);
  expect(f.client.queue({ kind: 'preset', id: 'balanced' })?.ok).toBe(false);
  await f.client.syncNow();
  expect(f.requests.filter((r) => r.url === '/api/sync/gongfa-v1')).toHaveLength(1);
  f.acceptB();
  await settle();
  expect(finished).toBe(false);
  expect(f.requests.filter((r) => r.token === 'Bearer token-B')).toHaveLength(1);
  expect(f.client.getSnapshot().authenticated).toBe(false);
  expect(f.applied).toEqual([{ user: 'A', age: 44 }]);
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).state).toBeNull();
  f.bBody.finish();
  await login;
  expect(f.client.getSnapshot()).toMatchObject({
    username: 'B',
    authenticated: true,
    busy: false,
  });
  expect(f.applied.at(-1)).toEqual({ user: 'B', age: 66 });
  expect(JSON.parse(f.memory.get(SESSION_KEY)!)).toMatchObject({
    user: { id: 'B' }, profile: { playerNo: 10001, displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' },
    state: { age: 66 },
    version: 8,
  });
  expect(f.client.now()).toBe(1800000001000);
});
it('旧心跳已收到响应头但响应体未完成时拒绝切换；完成后重试B获取自己的状态', async () => {
  const f = harness();
  await f.client.login('A', 'password');
  f.setMono(SYNC_INTERVAL_MS);
  const old = f.client.syncNow();
  await settle();
  await expect(f.client.login('B', 'password')).rejects.toThrow('同步进行中');
  expect(f.requests.some((r) => r.username === 'B')).toBe(false);
  expect(f.client.getSnapshot().username).toBe('A');
  f.aBody.finish();
  await old;
  const login = f.client.login('B', 'password');
  f.acceptB();
  await settle();
  expect(f.client.getSnapshot().authenticated).toBe(false);
  f.bBody.finish();
  await login;
  expect(f.applied).toEqual([
    { user: 'A', age: 44 },
    { user: 'A', age: 45 },
    { user: 'B', age: 66 },
  ]);
  expect(f.client.now()).toBe(1800000001000);
});
it('认证期间拒绝第二次认证与退出，失败后解除互斥并保留A会话', async () => {
  const f = harness();
  await f.client.login('A', 'password');
  const login = f.client.login('B', 'password');
  await expect(f.client.login('C', 'password')).rejects.toThrow();
  expect(() => f.client.logout()).toThrow();
  expect(f.requests.some((r) => r.username === 'C')).toBe(false);
  f.rejectB();
  await expect(login).rejects.toThrow('invalid credentials');
  expect(f.client.getSnapshot()).toMatchObject({
    username: 'A',
    authenticated: true,
    busy: false,
  });
  expect(f.client.queue({ kind: 'preset', id: 'balanced' })?.ok).toBe(true);
  f.setMono(SYNC_INTERVAL_MS);
  const retry = f.client.syncNow();
  await settle();
  f.aBody.finish();
  await retry;
  expect(f.client.getSnapshot().username).toBe('A');
});
it('B首同步响应体失败时保持未认证，人工重试只请求B且不启用A状态', async () => {
  const f = harness();
  await f.client.login('A', 'password');
  const login = f.client.login('B', 'password');
  f.acceptB();
  await settle();
  f.bBody.fail();
  await login;
  expect(f.client.getSnapshot()).toMatchObject({
    username: 'B',
    authenticated: false,
    busy: false,
  });
  expect(f.client.queue({ kind: 'preset', id: 'balanced' })?.ok).toBe(false);
  expect(f.applied).toEqual([{ user: 'A', age: 44 }]);
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).state).toBeNull();
  await f.client.syncNow();
  expect(f.client.getSnapshot().authenticated).toBe(true);
  expect(f.applied.at(-1)).toEqual({ user: 'B', age: 66 });
  expect(f.requests.filter((r) => r.token === 'Bearer token-B')).toHaveLength(2);
});
