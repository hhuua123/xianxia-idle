import { earlyLocalPlayer } from './historicalLocalFixture';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import {
  createInitialPlayerState,
  addItem,
  CYCLE_CONFIG, getGongfaOfferQuote, joinSect,
  TRIAL_CONFIG,
  getWorldCycleStatus,
  unitsToMicros,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import {
  readLocalSave,
  writeLocalSave,
  allowSaveReset,
  LEGACY_LOCAL_SAVE_KEY,
  LOCAL_SAVE_KEY,
  validLocalPlayer,
} from '../stores/localSave';
const now = 1800000000000;
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  localStorage.clear();
  allowSaveReset();
  useGameStore.getState().resetPlayer();
  useGameStore.setState({ booted: false });
});
afterEach(() => vi.restoreAllMocks());
it('真实schema6存档补齐两项活动记录、备份原文且读写刷新一致', () => {
  const old = earlyLocalPlayer(createInitialPlayerState(), 6);
  const raw = JSON.stringify({
    schemaVersion: 6,
    player: old,
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
  const save = readLocalSave().save!;
  expect(save).toBeTruthy();
  expect(save.player.fairPurchases).toEqual({ cycleId: -1, counts: {} });
  expect(save.player.trials.wendingLastRewardDay).toBe(-1);
  expect(validLocalPlayer(save.player)).toBe(true);
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v7`)).toBe(raw);
  expect(writeLocalSave(save)).toBeNull();
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).schemaVersion).toBe(7);
  expect(readLocalSave().save).toEqual({ ...save, sourceValue: undefined, revision: 1 });
});
it('部分缺失schema7与伪造进度拒绝且不覆盖原档', () => {
  const p = createInitialPlayerState();
  const { trials, ...bad } = p;
  const raw = JSON.stringify({
    schemaVersion: 7,
    player: bad,
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 0,
  });
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  expect(readLocalSave().error).toBeTruthy();
  expect(
    writeLocalSave({ player: p, savedAtMs: now, pendingMs: 0, devNonce: 0, pills: {} }),
  ).toBeTruthy();
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
  p.trials.wendingMaxFloor = 100;
  expect(validLocalPlayer(p)).toBe(false);
});
it('调试器跳时与升阶、商会限购、爬塔奖励、大晋标记均即时保存且重载保留', () => {
  const s = () => useGameStore.getState();
  s().initialize();
  s().debugTrialRealm('yuanying');
  let p = joinSect(s().player, 'qingyun').nextState;
  p.age = 33;
  useGameStore.setState({ player: p });
  const g = CYCLE_CONFIG.fairItems[0];
  const quote = getGongfaOfferQuote(p, g.itemId)!;
  expect(s().worldAction({ type: 'fair', itemId: quote.itemId, inheritance: quote }).ok).toBe(true);
  expect(s().worldAction({ type: 'fair', itemId: quote.itemId, inheritance: quote }).ok).toBe(false);
  expect(s().worldAction({ type: 'tower', floor: 1 }).detail?.won).toBe(true);
  expect(s().worldAction({ type: 'towerSalary' }).ok).toBe(false);
  expect(s().worldAction({ type: 'towerSalary' }).ok).toBe(false);
  p = addItem(s().player, TRIAL_CONFIG.portal.tokenItemId).nextState;
  p.realm.periodIndex = 3;
  for (const progress of Object.values(p.mapProgress.realms)) {
    progress.exploration = 30;
    progress.bossDefeated = true;
  }
  p.trials.wendingMaxFloor = 10;
  p.resources.spiritStone = unitsToMicros(TRIAL_CONFIG.portal.spiritStoneCost);
  useGameStore.setState({ player: p });
  expect(s().worldAction({ type: 'portal' }).ok).toBe(true);
  const before = s().player;
  useGameStore.setState({ booted: false });
  s().initialize();
  expect(s().player).toEqual(before);
  expect(s().player.worldLayer).toBe('chuanguo');
  s().debugNextCycle();
  expect(getWorldCycleStatus(s().player.age).type).toBe('alchemy_day');
  expect(s().player.trials).toEqual(before.trials);
});

// These cases exercise roles created before the cultivation and Qi cutovers.
vi.hoisted(() => vi.stubEnv('VITE_CULTIVATION_BALANCE_EFFECTIVE_AT','2099-01-01T00:00:00Z'));
