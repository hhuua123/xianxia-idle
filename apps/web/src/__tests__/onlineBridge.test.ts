import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { startOnlineSync } from '../services/onlineBridge';
import { syncClient } from '../services/syncClient';
import { SYNC_INTERVAL_MS, SYNC_HEARTBEAT_POLL_MS } from '@xianxia/shared';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it('隐藏72小时不发送心跳；回前台同步一次；卸载移除所有监听与计时器', () => {
  vi.useFakeTimers();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const window = new EventTarget();
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', window);
  vi.spyOn(syncClient, 'attach').mockImplementation(() => {});
  vi.spyOn(syncClient, 'restore').mockImplementation(() => {});
  const heartbeat = vi.spyOn(syncClient, 'heartbeat').mockImplementation(() => {});
  const sync = vi.spyOn(syncClient, 'autoSync').mockResolvedValue();
  const stop = startOnlineSync();
  vi.advanceTimersByTime(SYNC_INTERVAL_MS);
  expect(heartbeat).toHaveBeenCalledTimes(SYNC_INTERVAL_MS / SYNC_HEARTBEAT_POLL_MS);
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(72 * 3600000);
  expect(heartbeat).toHaveBeenCalledTimes(SYNC_INTERVAL_MS / SYNC_HEARTBEAT_POLL_MS);
  expect(sync).not.toHaveBeenCalled();
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  expect(sync).toHaveBeenCalledTimes(1);
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  expect(sync).toHaveBeenCalledTimes(2);
  stop();
  vi.advanceTimersByTime(SYNC_INTERVAL_MS);
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  expect(sync).toHaveBeenCalledTimes(2);
  expect(heartbeat).toHaveBeenCalledTimes(SYNC_INTERVAL_MS / SYNC_HEARTBEAT_POLL_MS);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([200, 401, 503])(
  '真实客户端与桥接器：100ms延迟及%s响应满足请求预算/后台/清理约束',
  async (status) => {
    vi.useFakeTimers();
    vi.setSystemTime(1800000000000);
    const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', document);
    vi.stubGlobal('window', new EventTarget());
    const { SyncClient, SESSION_KEY } = await import('../services/syncClient');
    const { createInitialPlayerState } = await import('@xianxia/shared');
    const memory = new Map<string, string>();
    memory.set(
      SESSION_KEY,
      JSON.stringify({
        skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2,
        token: 'test',
        user: { id: 'u', username: 'hero' }, profile: { playerNo: 10001, displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' },
        version: 1,
        pendingActions: [],
        state: createInitialPlayerState(),
      }),
    );
    const requests: number[] = [];
    const bodies: unknown[] = [];
    let version = 1;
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
        requests.push(Date.now());
        bodies.push(JSON.parse(options!.body as string));
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (status !== 200 && requests.length > 1)
          return new Response('temporarily unavailable', { status });
        return Response.json({
          version: ++version,
          skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2, serverNow: Date.now(),
          pendingMs: 600,
          state: createInitialPlayerState(),
          actionResults: [],
        });
      },
      Date.now,
      Date.now,
    );
    const stop = startOnlineSync(client);
    try {
      await vi.advanceTimersByTimeAsync(100);
      expect(client.getSnapshot().authenticated).toBe(true);
      const { useGameStore } = await import('../stores/gameStore');
      expect(useGameStore.getState().pendingMs).toBe(600);
      expect(client.queue({ kind: 'preset', id: 'balanced' })?.ok).toBe(true);
      expect(requests).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(30 * 60000 - 100);
      expect(requests.length).toBeLessThanOrEqual(6);
      if (status === 200) {
        expect(requests.length).toBeGreaterThanOrEqual(4);
        for (let i = 1; i < requests.length; i++) {
          expect(requests[i] - requests[i - 1]).toBeGreaterThanOrEqual(5 * 60000);
          expect(requests[i] - requests[i - 1]).toBeLessThanOrEqual(10 * 60000);
        }
      } else {
        expect(requests).toHaveLength(status === 401 ? 2 : 4);
        expect(client.getSnapshot().needsReauth).toBe(status === 401);
        expect(client.getSnapshot().pending).toBe(1);
        expect(
          bodies.slice(1).every((body) => JSON.stringify(body) === JSON.stringify(bodies[1])),
        ).toBe(true);
      }
      expect((bodies[1] as { actions: unknown[] }).actions).toEqual([
        { kind: 'preset', id: 'balanced' },
      ]);
      const count = requests.length;
      document.visibilityState = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(72 * 3600000);
      expect(requests).toHaveLength(count);
      document.visibilityState = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
      await vi.advanceTimersByTimeAsync(0);
      expect(requests).toHaveLength(count + (status === 401 ? 0 : 1));
      await vi.advanceTimersByTimeAsync(100);
    } finally {
      stop();
    }
    const count = requests.length;
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 2);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(requests).toHaveLength(count);
    expect(vi.getTimerCount()).toBe(0);
  },
);
