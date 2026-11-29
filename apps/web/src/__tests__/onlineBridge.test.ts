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
  const sync = vi.spyOn(syncClient, 'syncNow').mockResolvedValue();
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

it('真实客户端与桥接器：100ms网络延迟仍保持5–10分钟心跳，30分钟请求不超过6次', async () => {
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
      token: 'test',
      user: { id: 'u', username: 'hero' },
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
    async (_url, options) => {
      requests.push(Date.now());
      bodies.push(JSON.parse(options!.body as string));
      await new Promise((resolve) => setTimeout(resolve, 100));
      return Response.json({
        version: ++version,
        serverNow: Date.now(),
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
    expect(requests.length).toBeGreaterThanOrEqual(4);
    expect(requests.length).toBeLessThanOrEqual(6);
    for (let i = 1; i < requests.length; i++) {
      expect(requests[i] - requests[i - 1]).toBeGreaterThanOrEqual(5 * 60000);
      expect(requests[i] - requests[i - 1]).toBeLessThanOrEqual(10 * 60000);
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
    expect(requests).toHaveLength(count + 1);
    await vi.advanceTimersByTimeAsync(100);
  } finally {
    stop();
  }
  const count = requests.length;
  await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 2);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(requests).toHaveLength(count);
  expect(vi.getTimerCount()).toBe(0);
});
