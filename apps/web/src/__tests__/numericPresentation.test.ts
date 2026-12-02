import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import * as g from '@xianxia/shared';
import {
  announceBreakthrough,
  BREAKTHROUGH_EVENT,
  TRIBULATION_FAILURE_EVENT,
} from '../services/breakthroughPresentation';
import {
  LOCAL_SAVE_KEY,
  allowSaveReset,
  readLocalSave,
  writeLocalSave,
} from '../stores/localSave';
import { useGameStore } from '../stores/gameStore';
import {
  cultivationPointsToMicro,
  exactCultivationMicro,
  formatCultivationMicro,
} from '../lib/cultivationPresentation';
beforeEach(() => {
  localStorage.clear();
  allowSaveReset();
  useGameStore.getState().resetPlayer();
});
afterEach(() => vi.restoreAllMocks());
it('修为显示与提示保留大整数和微修为余额', () => {
  const points = '9007199254740993';
  const amount = (BigInt(cultivationPointsToMicro(points)) + 1n).toString();
  expect(formatCultivationMicro(amount)).toBe('9,007.19兆');
  expect(exactCultivationMicro(amount)).toBe('9,007,199,254,740,993 点 + 1 微修为');
  expect(formatCultivationMicro('1')).toBe('0.00001');
  expect(formatCultivationMicro('873600')).toBe('15.16666');
});
it('旧schema7修为比例迁移一次；读写和刷新保留未完成轮，未知数值版本拒绝', () => {
  const legacy = JSON.parse(JSON.stringify(g.createInitialPlayerState()));
  delete legacy.numericVersion;
  delete legacy.cultivationRoundProgressSec;
  delete legacy.cultivationRoundWork;
  legacy.realm.cultivationMicro = g.CULTIVATION_MICROS_PER_POINT;
  legacy.resources.spiritStone = g.unitsToMicros(4.75);
  localStorage.setItem(
    LOCAL_SAVE_KEY,
    JSON.stringify({
      schemaVersion: 7,
      player: legacy,
      savedAtMs: Date.now(),
      pendingMs: 0,
      devNonce: 1,
    }),
  );
  const save = readLocalSave().save!;
  expect(save.player.realm.cultivationMicro).toBe(288 * g.CULTIVATION_MICROS_PER_POINT);
  expect(save.player.resources.spiritStone).toBe(g.unitsToMicros(4));
  save.player = g.applyTimeTick(save.player, 4).nextState;
  writeLocalSave(save);
  expect(readLocalSave().save?.player).toEqual(save.player);
  const raw = JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!);
  raw.player.numericVersion = 99;
  localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(raw));
  expect(readLocalSave().save).toBeUndefined();
});
it('成功操作广播旧新境界；失败、调试与普通读档不触发演出', () => {
  const listener = vi.fn();
  window.addEventListener(BREAKTHROUGH_EVENT, listener);
  try {
    const p = g.createInitialPlayerState();
    announceBreakthrough(p, p);
    expect(listener).not.toHaveBeenCalled();
    useGameStore.getState().realmBreakthrough();
    useGameStore.getState().debugTrialRealm('jindan');
    expect(listener).not.toHaveBeenCalled();
    const ready = g.createInitialPlayerState();
    ready.realm.realmId = 'qi';
    ready.realm.layer = 10;
    ready.realm.cultivationMicro = g.expPerLayerMicro(g.getRealmConfig('qi'));
    useGameStore.setState({ player: ready });
    expect(listener).not.toHaveBeenCalled();
    expect(useGameStore.getState().midBreakthrough().ok).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    const event = listener.mock.calls[0][0] as CustomEvent;
    expect(event.detail.major).toBe(false);
    expect(event.detail.before.realm.periodIndex).toBe(0);
    expect(event.detail.after.realm.periodIndex).toBe(1);
  } finally {
    window.removeEventListener(BREAKTHROUGH_EVENT, listener);
  }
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
