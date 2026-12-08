import { earlyLocalPlayer } from './historicalLocalFixture';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import {
  createInitialPlayerState,
  getMapDayKey,
  applyDailyStaminaReset,
  exploreSecretRealm,
  getDailyWanderer,
  getExpeditionPaths,
  MAP_CONFIG,
  unitsToMicros,
  clonePlayerState,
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
it.each([1, 2, 3, 4])(
  'schema%s真正旧结构升级地图精力，备份后写5，旧进度不丢',
  (schemaVersion) => {
    const p = createInitialPlayerState();
    p.resources.wood = unitsToMicros(37);
    const old = earlyLocalPlayer(p, schemaVersion);
    const raw = JSON.stringify({
      schemaVersion,
      player: old,
      pills: {},
      savedAtMs: now,
      pendingMs: 0,
      devNonce: 1,
    });
    localStorage.removeItem(LOCAL_SAVE_KEY);
    localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
    useGameStore.getState().initialize();
    expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v5`)).toBe(raw);
    expect(useGameStore.getState().player.resources.wood).toBe(p.resources.wood);
    expect(useGameStore.getState().player.stamina.current).toBe(100);
    expect(useGameStore.getState().player.stamina.reserve).toBe(0);
    expect(useGameStore.getState().player.mapProgress.realms.qingshilin.exploration).toBe(0);
    expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).schemaVersion).toBe(7);
  },
);
it('秘境待处理奇遇存入档，刷新不覆盖且二选一只结算一次', () => {
  let p = applyDailyStaminaReset(createInitialPlayerState(), getMapDayKey(now / 1000));
  p.realm.realmId = 'yuanying';
  p.lifespan.base = 700;
  // 根据公开路口查询选择奇遇，不绑定固定槽位。
  p.mapProgress.actionNonce = 3;
  for (let i = 0; i < 100; i++) {
    p.mapProgress.currentMapNodeId = 'qingshilin';
    const r = exploreSecretRealm(p, 'qingshilin', { keyLow: i, keyHigh: 2 }, getExpeditionPaths(p, 'qingshilin')!.indexOf('encounter'));
    if (r.detail?.kind === 'encounter') {
      p = r.nextState;
      break;
    }
  }
  expect(p.mapProgress.pendingSecretEncounter).not.toBeNull();
  useGameStore.setState({ player: p });
  useGameStore.getState().saveLocal();
  useGameStore.getState().initialize();
  const s = useGameStore.getState();
  expect(s.player.mapProgress).toEqual(p.mapProgress);
  expect(s.mapAction({ type: 'explore', realmId: 'qingshilin', path: 0 }).ok).toBe(false);
  expect(s.mapAction({ type: 'choice', choiceIndex: 0 }).ok).toBe(true);
  const balance = useGameStore.getState().player.resources.spiritStone;
  expect(s.mapAction({ type: 'choice', choiceIndex: 0 }).ok).toBe(false);
  expect(useGameStore.getState().player.resources.spiritStone).toBe(balance);
  expect(readLocalSave().save?.player.mapProgress.pendingSecretEncounter).toBeNull();
});
it('跨日调试只推进精力/散修日历，储蓄70%且刷新不重复；闭关调试不推进日历', () => {
  const s = useGameStore.getState();
  s.initialize();
  const before = clonePlayerState(useGameStore.getState().player);
  before.stamina.current = 9;
  useGameStore.setState({ player: before });
  s.debugCrossDay();
  const after = useGameStore.getState().player;
  expect(after.stamina.reserve).toBe(6);
  expect(after.stamina.current).toBe(100);
  expect(after.stamina.lastResetDayKey).toBe(before.stamina.lastResetDayKey + 1);
  expect(after.age).toBe(before.age);
  expect(after.sect.dayIndex).toBe(before.sect.dayIndex);
  useGameStore.setState({ booted: false });
  s.initialize();
  expect(useGameStore.getState().player.stamina).toEqual(after.stamina);
  s.simulateOffline(259200);
  expect(useGameStore.getState().player.stamina).toEqual(after.stamina);
});
it('真实跨日遵循调用边界，72小时离线修为仍封顶24h，精力结余独立按3日累计', () => {
  const s = useGameStore.getState();
  s.initialize();
  const p = useGameStore.getState().player;
  const later = now + 3 * 86400000;
  s.advanceClock(later);
  const after = useGameStore.getState();
  expect(after.lastSummary?.appliedSeconds).toBe(86400);
  expect(after.player.stamina.reserve).toBe(210);
  expect(after.player.stamina.lastResetDayKey - p.stamina.lastResetDayKey).toBe(3);
  s.advanceClock(later);
  expect(useGameStore.getState().player.stamina.reserve).toBe(210);
});
it('城内移动、交易、散修日记录与宝箱标记关键保存，刷新不重领', () => {
  const s = useGameStore.getState();
  s.initialize();
  s.debugSectStart();
  expect(s.mapAction({ type: 'move', roomId: 'market' }).ok).toBe(true);
  expect(s.mapAction({ type: 'cityBuy', itemId: 'plain_helm' }).ok).toBe(true);
  expect(readLocalSave().save?.player.mapProgress.currentRoomId).toBe('market');
  expect(s.mapAction({ type: 'move', roomId: 'gate' }).ok).toBe(true);
  const w = getDailyWanderer(useGameStore.getState().player)!;
  if (w.roomId !== 'gate')
    expect(s.mapAction({ type: 'move', roomId: w.roomId }).ok).toBe(true);
  expect(s.mapAction({ type: 'wandererGift' }).ok).toBe(true);
  expect(s.mapAction({ type: 'wandererTrade' }).ok).toBe(false);
  const before = useGameStore.getState().player;
  useGameStore.setState({ booted: false });
  s.initialize();
  expect(useGameStore.getState().player).toEqual(before);
  expect(s.mapAction({ type: 'wandererGift' }).ok).toBe(false);
  expect(s.mapAction({ type: 'wandererTrade' }).ok).toBe(false);
});
it('schema5缺字段/损坏进度/超额精力保留原档，旧档备份失败也不覆盖', () => {
  const p = createInitialPlayerState(),
    { stamina, ...missing } = p;
  for (const player of [
    missing,
    { ...p, stamina: { ...p.stamina, current: 21 } },
    {
      ...p,
      mapProgress: {
        ...p.mapProgress,
        realms: {
          ...p.mapProgress.realms,
          qingshilin: { exploration: 51, bossDefeated: true, claimedMilestones: [] },
        },
      },
    },
  ]) {
    allowSaveReset();
    const raw = JSON.stringify({
      schemaVersion: 5,
      player,
      savedAtMs: now,
      pendingMs: 0,
      devNonce: 1,
    });
    localStorage.setItem(LOCAL_SAVE_KEY, raw);
    expect(readLocalSave().error).toBeTruthy();
    expect(
      writeLocalSave({ player: p, savedAtMs: now, pendingMs: 0, devNonce: 1, pills: {} }),
    ).toBeTruthy();
    expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
  }
  allowSaveReset();
  const { mapProgress, ...old } = missing,
    raw = JSON.stringify({
      schemaVersion: 4,
      player: old,
      savedAtMs: now,
      pendingMs: 0,
      devNonce: 1,
    });
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  const write = localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key.endsWith('pre-v5')) throw new Error('quota');
    write(key, value);
  });
  expect(readLocalSave().error).toBeTruthy();
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
});

// These cases exercise roles created before the cultivation and Qi cutovers.
vi.hoisted(() => vi.stubEnv('VITE_CULTIVATION_BALANCE_EFFECTIVE_AT','2099-01-01T00:00:00Z'));
