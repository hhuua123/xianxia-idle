import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { expect, it } from 'vitest';
import { setImmediate as settle } from 'node:timers/promises';
import { SyncClient, SESSION_KEY } from '../services/syncClient';
import {
  addItem,
  createInitialPlayerState,
  replayAction,
  syncRequestSchema,
  SYNC_INTERVAL_MS,
  type SyncResponse,
} from '@xianxia/shared';

type Mode = 'ok' | 'network' | 'lost' | 'html401' | 401 | 403 | 423 | 429 | 503;
function harness() {
  let mono = 0,
    mode: Mode = 'ok',
    version = 1,
    retryAfter: string | undefined;
  let server = addItem(createInitialPlayerState(), 'longevity_mortal', 2).nextState;
  let player = server,
    committedActions = 0;
  const memory = new Map<string, string>();
  const requests: { at: number; body: ReturnType<typeof syncRequestSchema.parse> }[] = [];
  const storage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
  };
  const fetcher: typeof fetch = async (url, options) => {
    if (String(url).endsWith('/health')) return Response.json({gameRulesVersion: currentRules, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1});
    if (String(url).includes('/auth/')) {
      const credentials = JSON.parse(options!.body as string) as { password: string };
      return credentials.password === 'wrong'
        ? Response.json({ message: 'invalid credentials' }, { status: 401 })
        : Response.json({ skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1, token: 'test', user: { id: 'u', username: 'hero' }, profile: { playerNo: 10001, displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' }, version });
    }
    const body = syncRequestSchema.parse(JSON.parse(options!.body as string));
    requests.push({ at: mono, body });
    if (mode === 'network') throw new Error('offline');
    if (mode === 'html401') return new Response('expired', { status: 401 });
    if (typeof mode === 'number')
      return Response.json(
        { message: 'temporarily unavailable' },
        { status: mode, headers: retryAfter ? { 'Retry-After': retryAfter } : {} },
      );
    const response = (status = 200) =>
      Response.json(
        {
          version,
          state: { ...server, version },
          skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1, serverNow: 1800000000000 + mono,
          inboxAttention: true,
          pendingMs: 0,
          actionResults: [],
        } satisfies SyncResponse,
        { status },
      );
    if (body.baseVersion !== version) return response(409);
    for (const action of body.actions) {
      const r = replayAction(server, action, { keyLow: 1, keyHigh: 2 });
      if (!r.ok) return response(422);
      server = r.nextState;
      committedActions++;
    }
    version++;
    if (mode === 'lost') {
      mode = 'ok';
      throw new Error('lost response');
    }
    return response();
  };
  const makeClient = () => {
    const client = new SyncClient(
      storage,
      fetcher,
      () => 1800000000000 + mono,
      () => mono,
    );
    client.attach({
      getPlayer: () => player,
      apply: (p) => {
        player = p;
      },
      reset: () => {},
    });
    return client;
  };
  const client = makeClient();
  return {
    client,
    makeClient,
    requests,
    memory,
    storage,
    setMode: (m: Mode) => {
      mode = m;
    },
    setMono: (n: number) => {
      mono = n;
    },
    setRetryAfter: (v: string) => {
      retryAfter = v;
    },
    get mono() {
      return mono;
    },
    get player() {
      return player;
    },
    get server() {
      return server;
    },
    get committedActions() {
      return committedActions;
    },
  };
}
async function poll(f: ReturnType<typeof harness>, until: number) {
  for (let at = f.mono + 10000; at <= until; at += 10000) {
    f.setMono(at);
    f.client.heartbeat();
    await settle();
  }
}

it.each(['network', 423, 429, 503] as const)(
  '持续%s失败进入退避，30分钟不超过6次请求且不修改队列/版本',
  async (mode) => {
    const f = harness();
    await f.client.login('hero', 'password');
    f.client.queue({ kind: 'preset', id: 'balanced' });
    const before = JSON.parse(f.memory.get(SESSION_KEY)!);
    f.setMode(mode);
    await poll(f, 30 * 60000);
    expect(f.requests.map((r) => r.at)).toEqual([
      0,
      SYNC_INTERVAL_MS,
      2 * SYNC_INTERVAL_MS,
      4 * SYNC_INTERVAL_MS,
    ]);
    expect(f.client.getSnapshot().pending).toBe(1);
    const after = JSON.parse(f.memory.get(SESSION_KEY)!);
    expect(after.pendingActions).toEqual(before.pendingActions);
    expect(after.version).toBe(before.version);
    expect(f.requests.slice(1).every((r) => r.body.baseVersion === before.version)).toBe(true);
  },
);
it.each([401, 403, 'html401'] as const)(
  '%s触发需重新登录标记，暂停心跳与前台恢复，人工重试仍可发起',
  async (mode) => {
    const f = harness();
    await f.client.login('hero', 'password');
    f.client.queue({ kind: 'preset', id: 'balanced' });
    f.setMode(mode);
    await poll(f, 30 * 60000);
    expect(f.requests).toHaveLength(2);
    expect(f.client.getSnapshot().needsReauth).toBe(true);
    expect(f.client.getSnapshot().authenticated).toBe(false);
    const before = JSON.parse(f.memory.get(SESSION_KEY)!);
    for (let i = 0; i < 10; i++) await f.client.autoSync('foreground');
    expect(f.requests).toHaveLength(2);
    await f.client.syncNow();
    expect(f.requests).toHaveLength(3);
    expect(f.requests.at(-1)!.body).toEqual(f.requests[1].body);
    expect(JSON.parse(f.memory.get(SESSION_KEY)!).pendingActions).toEqual(
      before.pendingActions,
    );
    await expect(f.client.login('hero', 'wrong')).rejects.toThrow();
    expect(f.client.getSnapshot().needsReauth).toBe(true);
    const restored = f.makeClient();
    restored.restore();
    await settle();
    restored.heartbeat();
    expect(f.requests).toHaveLength(3);
    expect(restored.getSnapshot().needsReauth).toBe(true);
    f.setMode('ok');
    await f.client.login('hero', 'password');
    expect(f.client.getSnapshot().needsReauth).toBe(false);
    expect(f.client.getSnapshot().authenticated).toBe(true);
    expect(f.client.getSnapshot().pending).toBe(0);
    expect(f.committedActions).toBe(1);
    const count = f.requests.length;
    await poll(f, f.mono + SYNC_INTERVAL_MS);
    expect(f.requests).toHaveLength(count + 1);
    expect(f.committedActions).toBe(1);
  },
);
it('前台恢复遵守故障冷却，明确人工重试可提前恢复，成功后重置退避', async () => {
  const f = harness();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  f.setMode(503);
  await poll(f, SYNC_INTERVAL_MS);
  f.setMono(f.mono + 1000);
  for (let i = 0; i < 10; i++) await f.client.autoSync('foreground');
  expect(f.requests).toHaveLength(2);
  f.setMode('ok');
  await f.client.syncNow();
  expect(f.requests).toHaveLength(3);
  expect(f.client.getSnapshot().pending).toBe(0);
  await poll(f, f.mono + SYNC_INTERVAL_MS);
  expect(f.requests).toHaveLength(4);
  expect(f.committedActions).toBe(1);
});
it('丢失消费成功回执后自动重试保持原版本，409纠偏不重复吃丹', async () => {
  const f = harness();
  await f.client.login('hero', 'password');
  f.setMode('lost');
  const instanceId = f.player.inventory[0].instanceId;
  expect(f.client.queue({ kind: 'growth', command: { type: 'usePill', instanceId } })?.ok).toBe(
    true,
  );
  await f.client.syncNow();
  expect(f.server.inventory[0].quantity).toBe(1);
  expect(f.client.getSnapshot().pending).toBe(1);
  const sent = f.requests.at(-1)!.body;
  await poll(f, SYNC_INTERVAL_MS);
  expect(f.requests.at(-1)!.body).toEqual(sent);
  expect(f.client.getSnapshot().pending).toBe(0);
  expect(f.player.inventory[0].quantity).toBe(1);
  expect(f.committedActions).toBe(1);
});
it('长期故障退避有上限且429 Retry-After不会被轮询跳过', async () => {
  const f = harness();
  await f.client.login('hero', 'password');
  f.setMode(429);
  f.setRetryAfter('1200');
  await poll(f, 25 * 60000);
  expect(f.requests.map((r) => r.at)).toEqual([0, 6 * 60000]);
  await poll(f, 26 * 60000);
  expect(f.requests).toHaveLength(3);
  f.setRetryAfter('0');
  await poll(f, 180 * 60000);
  const gaps = f.requests.slice(1).map((r, i) => r.at - f.requests[i].at);
  expect(gaps.every((g) => g >= 6 * 60000 && g <= 30 * 60000)).toBe(true);
  expect(f.requests.length).toBeLessThan(12);
  expect(f.requests.length).toBeGreaterThan(5);
});

it('已提交消费丢回执再遇Token过期，重新登录仍携原版本纠偏且不重复消费', async () => {
  const f = harness();
  await f.client.login('hero', 'password');
  f.setMode('lost');
  f.client.queue({
    kind: 'growth',
    command: { type: 'usePill', instanceId: f.player.inventory[0].instanceId },
  });
  await f.client.syncNow();
  const sent = f.requests.at(-1)!.body;
  f.setMode(401);
  await f.client.syncNow();
  expect(f.client.getSnapshot().needsReauth).toBe(true);
  expect(f.server.inventory[0].quantity).toBe(1);
  f.setMode('ok');
  await f.client.login('hero', 'password');
  expect(f.requests.at(-1)!.body).toEqual(sent);
  expect(f.client.getSnapshot().pending).toBe(0);
  expect(f.client.getSnapshot().needsReauth).toBe(false);
  expect(f.committedActions).toBe(1);
  expect(f.player.inventory[0].quantity).toBe(1);
});
it('存储写入失败也不解除内存中的重新登录要求，人工成功拉取不绕过重新登录', async () => {
  const f = harness();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  f.setMode(401);
  const original = f.storage.setItem;
  f.storage.setItem = () => {
    throw new Error('quota');
  };
  await f.client.syncNow();
  expect(f.client.getSnapshot().needsReauth).toBe(true);
  const count = f.requests.length;
  await poll(f, 30 * 60000);
  await f.client.autoSync('foreground');
  expect(f.requests).toHaveLength(count);
  f.storage.setItem = original;
  f.setMode('ok');
  await f.client.syncNow();
  expect(f.client.getSnapshot().needsReauth).toBe(true);
  expect(f.client.getSnapshot().authenticated).toBe(false);
  const manualCount = f.requests.length;
  await poll(f, f.mono + SYNC_INTERVAL_MS);
  expect(f.requests).toHaveLength(manualCount);
  await f.client.login('hero', 'password');
  expect(f.client.getSnapshot().needsReauth).toBe(false);
  expect(f.committedActions).toBe(1);
});

it('短时间切回前台不重拉，空闲延至九分钟，有普通操作恢复六分钟', async () => {
  const f = harness();
  await f.client.login('hero', 'password');
  for (let i = 0; i < 12; i++) await f.client.autoSync('foreground');
  expect(f.requests).toHaveLength(1);
  await poll(f, SYNC_INTERVAL_MS);
  expect(f.requests).toHaveLength(2);
  await poll(f, SYNC_INTERVAL_MS * 2);
  expect(f.requests).toHaveLength(2);
  await poll(f, 15 * 60_000);
  expect(f.requests).toHaveLength(3);
  f.client.queue({ kind: 'preset', id: 'balanced' });
  await poll(f, 21 * 60_000);
  expect(f.committedActions).toBe(1);
  await f.client.syncNow();
  expect(f.requests).toHaveLength(5);
});

it('读信以后较早发出的同步不能重新点亮角标', async () => {
  const f = harness();
  await f.client.login('hero', 'password');
  expect(f.client.getSnapshot().inboxAttention).toBe(true);
  const pending = f.client.syncNow();
  f.client.setInboxAttention(false);
  await pending;
  expect(f.client.getSnapshot().inboxAttention).toBe(false);
  await f.client.syncNow();
  expect(f.client.getSnapshot().inboxAttention).toBe(true);
});
