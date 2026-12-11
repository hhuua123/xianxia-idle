import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import * as g from '@xianxia/shared';
import {
  announceBreakthrough,
  BREAKTHROUGH_EVENT,
  TRIBULATION_FAILURE_EVENT,
} from '../services/breakthroughPresentation';
import { resetGameSession, useGameStore } from '../stores/gameStore';
import {
  cultivationPointsToMicro,
  exactCultivationMicro,
  formatCultivationMicro,
} from '../lib/cultivationPresentation';
beforeEach(() => {
  localStorage.clear();
  resetGameSession();
});
afterEach(() => vi.restoreAllMocks());
it('修为显示与提示保留大整数和微修为余额', () => {
  const points = '9007199254740993';
  const amount = (BigInt(cultivationPointsToMicro(points)) + 1n).toString();
  expect(formatCultivationMicro(amount)).toBe('9,007,199,254,740,993');
  expect(exactCultivationMicro(amount)).toBe('9,007,199,254,740,993 点 + 1 微修为');
  expect(formatCultivationMicro('1')).toBe('0');
  expect(formatCultivationMicro('873600')).toBe('15');
});
it('在线回执仅成功动作触发演出，登录/恢复与拒绝纠偏不会误播', async () => {
  const { syncClient } = await import('../services/syncClient');
  const { startOnlineSync } = await import('../services/onlineBridge');
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  );
  const attach = vi.spyOn(syncClient, 'attach').mockImplementation(() => {});
  vi.spyOn(syncClient, 'restore').mockImplementation(() => {});
  const listener = vi.fn();
  const failureListener = vi.fn();
  window.addEventListener(BREAKTHROUGH_EVENT, listener);
  window.addEventListener(TRIBULATION_FAILURE_EVENT, failureListener);
  const stop = startOnlineSync();
  try {
    const port = attach.mock.calls[0][0],
      before = g.createInitialPlayerState();
    before.realm.realmId = 'qi';
    before.realm.layer = 10;
    before.realm.cultivationMicro = g.expPerLayerMicro(g.getRealmConfig('qi'));
    const after = g.attemptMidStageBreakthrough(before).nextState;
    useGameStore.setState({ player: before });
    port.apply(after, {
      state: after,
      version: 2,
      skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1 as const, serverNow: Date.now(),
      actionResults: [],
    });
    expect(listener).not.toHaveBeenCalled();
    useGameStore.setState({ player: before });
    port.apply(after, {
      state: after,
      version: 3,
      skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1 as const, serverNow: Date.now(),
      actionResults: [{ kind: 'mid-stage' }],
    });
    expect(listener).toHaveBeenCalledTimes(1);
    port.apply(after, {
      state: after,
      version: 4,
      skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1 as const, serverNow: Date.now(),
      actionResults: [],
    });
    expect(listener).toHaveBeenCalledTimes(1);
    const modern = g.migrateCultivationV3(after, 0);
    const eventResponse = {
      state: modern,
      skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 1 as const, serverNow: Date.now(),
      actionResults: [
        { kind: 'realm-tribulation', success: false, consumedCultivationMicro: 1 },
      ],
    };
    port.apply(modern, { ...eventResponse, version: 5 });
    expect(failureListener).not.toHaveBeenCalled();
    port.apply(modern, {
      ...eventResponse,
      version: 6,
      actionResults: [
        { kind: 'realm-tribulation', success: false, consumedCultivationMicro: '9007199254740993' },
      ],
    });
    expect(failureListener.mock.calls[0][0].detail.lostCultivationMicro)
      .toBe('9007199254740993');
  } finally {
    stop();
    window.removeEventListener(BREAKTHROUGH_EVENT, listener);
    window.removeEventListener(TRIBULATION_FAILURE_EVENT, failureListener);
    vi.unstubAllGlobals();
  }
});
