import { preIdentityLocalPlayer } from './historicalLocalFixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialPlayerState,
  applyTimeTick,
  applyCultivationTime, migrateCultivationV3, migrateCultivationRulesV2, migrateQiEconomyV2,
  joinSect,
  unitsToMicros,
  LONGEVITY_PILLS,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { SESSION_KEY, syncClient } from '../services/syncClient';
import {
  readLocalSave,
  writeLocalSave,
  LEGACY_LOCAL_SAVE_KEY,
  LOCAL_SAVE_KEY,
  validLocalPlayer,
  allowSaveReset,
} from '../stores/localSave';
const now = 1800000000000;
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  localStorage.clear();
  allowSaveReset();
  useGameStore.getState().resetPlayer();
  useGameStore.setState({ booted: false, storageMessage: null });
});
afterEach(() => vi.restoreAllMocks());
describe('本地闭环', () => {
  it('刷新恢复存档，恰好2小时弹纪要；重复初始化不重复入账', () => {
    writeLocalSave({
      player: createInitialPlayerState(),
      pills: {},
      savedAtMs: now - 7200000,
      pendingMs: 0,
      devNonce: 1,
      resetId: useGameStore.getState().localSaveResetId,
      revision: useGameStore.getState().localSaveRevision,
    });
    useGameStore.getState().initialize();
    const state = useGameStore.getState();
    expect(state.offlineSummary?.closedYears).toBe(1);
    expect(state.player.age).toBe(17);
    state.initialize();
    expect(useGameStore.getState().player.age).toBe(17);
    expect(readLocalSave().save?.player).toEqual(state.player);
  });
  it('小于2小时不弹；72小时封顶，时钟前移只在本地演示结算', () => {
    useGameStore.getState().initialize();
    useGameStore.getState().advanceClock(now + 7199000);
    expect(useGameStore.getState().offlineSummary).toBe(null);
    useGameStore.getState().advanceClock(now + 7199000 + 259200000);
    expect(useGameStore.getState().offlineSummary?.appliedSeconds).toBe(86400);
    expect(useGameStore.getState().offlineSummary?.capped).toBe(true);
  });
  it('毫秒余量持久化，后台恢复/多次调用不会重复结算，时间倒退不倒扣', () => {
    useGameStore.getState().initialize();
    useGameStore.getState().advanceClock(now + 1500);
    useGameStore.getState().saveLocal();
    expect(readLocalSave().save?.pendingMs).toBe(500);
    useGameStore.getState().advanceClock(now + 1500);
    useGameStore.getState().advanceClock(now - 1000);
    expect(useGameStore.getState().player.spiritQi).toBe(4);
    useGameStore.getState().advanceClock(now + 2000);
    expect(useGameStore.getState().player.spiritQi).toBe(8);
  });
  it('关键经营操作保存，精炼扣原石并推进nonce，重复精炼无收益', () => {
    useGameStore.getState().initialize();
    useGameStore.getState().preset('balanced');
    expect(readLocalSave().save?.player.caveServants.farm).toBe(4);
    const player = createInitialPlayerState();
    player.resources.rawOre = unitsToMicros(100) + 1;
    useGameStore.setState({ player });
    useGameStore.getState().refineAll();
    const state = useGameStore.getState();
    expect(state.player.resources.rawOre).toBe(1);
    expect(state.devNonce).toBe(101);
    state.refineAll();
    expect(useGameStore.getState().player.resources.spiritStone).toBe(
      state.player.resources.spiritStone,
    );
    expect(readLocalSave().save?.player).toEqual(state.player);
  });
  it('奇遇领取存档移除，不重复领取；调试发丹可服用并受境界次数限制', () => {
    useGameStore.setState({
      player: applyTimeTick(createInitialPlayerState(), 18000).nextState,
    });
    useGameStore.getState().chooseEncounter(1, 1);
    expect(readLocalSave().save?.player.encounter.pending).toHaveLength(0);
    const buff = useGameStore.getState().player.cultivationBuff;
    useGameStore.getState().chooseEncounter(1, 0);
    expect(useGameStore.getState().player.cultivationBuff).toEqual(buff);
    useGameStore.getState().grantPills();
    const pill = LONGEVITY_PILLS[0];
    for (let i = 0; i < 3; i++) useGameStore.getState().takeLongevity();
    expect(useGameStore.getState().player.lifespan.bonusYears).toBe(15);
    expect(useGameStore.getState().pills[pill.id]).toBe(0);
    useGameStore.getState().grantPills();
    expect(useGameStore.getState().takeLongevity()).toContain('上限');
    expect(useGameStore.getState().pills[pill.id]).toBe(3);
  });
  it('非法/损坏/未知版本存档不崩溃，不自动覆盖；重置后可重新保存', () => {
    for (const bad of [
      '{bad',
      JSON.stringify({ schemaVersion: 999 }),
      JSON.stringify({ schemaVersion: 1, player: {} }),
    ]) {
      localStorage.setItem(LOCAL_SAVE_KEY, bad);
      expect(readLocalSave().error).toBeTruthy();
      useGameStore.getState().saveLocal();
      expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(bad);
    }
    const s = createInitialPlayerState();
    expect(validLocalPlayer(s)).toBe(true);
    expect(
      validLocalPlayer({
        ...s,
        encounter: { ...s.encounter, pending: [null] },
      }),
    ).toBe(false);
    expect(validLocalPlayer({ ...s, realm: { ...s.realm, realmId: 'bad' } })).toBe(false);
    useGameStore.getState().resetPlayer();
    expect(readLocalSave().save?.player).toEqual(createInitialPlayerState());
  });
  it('存储写入失败时给出可见错误且不生效未提交的调配', () => {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(useGameStore.getState().preset('balanced')).toContain('保存失败');
    expect(useGameStore.getState().storageMessage).toContain('保存失败');
    expect(useGameStore.getState().player.caveServants.farm).toBe(0);
    spy.mockRestore();
  });
  it('持久化重置成功后，持旧重置标识的标签页无法重新写入旧门派', () => {
    const before = useGameStore.getState();
    const player = createInitialPlayerState();
    player.realm.realmId = 'qi';
    const joined = joinSect(player, 'qingyun');
    expect(joined.ok).toBe(true);
    useGameStore.setState({ player: joined.nextState, devNonce: 27, pendingMs: 400 });
    useGameStore.getState().saveLocal();
    const oldSave = readLocalSave().save!;
    localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-v2`, JSON.stringify(oldSave));
    localStorage.setItem(SESSION_KEY, '保留在线会话');
    expect(useGameStore.getState().resetPlayer().ok).toBe(true);
    const reset = readLocalSave().save!;
    expect(reset.resetId).not.toBe(before.localSaveResetId);
    expect(reset.player).toEqual(createInitialPlayerState());
    expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v2`)).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBe('保留在线会话');

    useGameStore.setState({ player: oldSave.player, localSaveResetId: oldSave.resetId });
    useGameStore.getState().saveLocal();
    const current = useGameStore.getState();
    expect(current.localSaveResetId).toBe(reset.resetId);
    expect(current.player.sect).toEqual(createInitialPlayerState().sect);
    expect(current.player.inventory).toEqual([]);
    expect(current.devNonce).toBe(1);
    expect(current.pendingMs).toBe(0);
    expect(readLocalSave().save?.player).toEqual(current.player);
  });
  it('重置写盘失败或处于在线模式时保留原存档与进度', () => {
    useGameStore.getState().debugSectStart();
    useGameStore.getState().sectAction({ type: 'join', sectId: 'qingyun' });
    const before = useGameStore.getState().player;
    const raw = localStorage.getItem(LOCAL_SAVE_KEY);
    const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(useGameStore.getState().resetPlayer()).toMatchObject({
      ok: false,
      message: expect.stringContaining('重置失败'),
    });
    write.mockRestore();
    vi.spyOn(syncClient, 'isOnline').mockReturnValue(true);
    expect(useGameStore.getState().resetPlayer().ok).toBe(false);
    expect(useGameStore.getState().player).toBe(before);
    expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
  });
  it('从在线角色退出且没有本地存档时，新建凡人而不保存在线进度', () => {
    const onlinePlayer = createInitialPlayerState();
    onlinePlayer.realm.realmId = 'qi';
    const joined = joinSect(onlinePlayer, 'qingyun');
    expect(joined.ok).toBe(true);
    localStorage.removeItem(LOCAL_SAVE_KEY);
    useGameStore.setState({ player: joined.nextState, booted: false, devNonce: 19 });
    useGameStore.getState().initialize();
    expect(readLocalSave().save).toMatchObject({
      devNonce: 1,
      player: { realm: { realmId: 'mortal' }, sect: { currentSectId: null }, inventory: [] },
    });
  });
});
it('T4.3旧档补齐身份字段，声望迁移后刷新保留10倍蓄积与称号', () => {
  const p = preIdentityLocalPlayer();
  p.sect.reputation = 77;
  const old: Record<string, unknown> = { ...p };
  for (const key of ['immortalFate', 'reputation', 'equippedTitleId', 'unlockedTitleIds'])
    delete old[key];
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(
    LEGACY_LOCAL_SAVE_KEY,
    JSON.stringify({
      schemaVersion: 7,
      player: old,
      savedAtMs: now,
      pendingMs: 0,
      devNonce: 1,
    }),
  );
  const migrated = readLocalSave().save!;
  expect(migrated.player.reputation).toBe(77);
  expect(migrated.player.equippedTitleId).toBe('初入仙途');
  useGameStore.getState().initialize();
  useGameStore.getState().simulateOffline(86400);
  useGameStore.getState().saveLocal();
  expect(readLocalSave().save!.player.realm.cultivationMicro).toBe(
    useGameStore.getState().player.realm.cultivationMicro,
  );
});

// These cases exercise roles created before the cultivation and Qi cutovers.
vi.hoisted(() => vi.stubEnv('VITE_CULTIVATION_BALANCE_EFFECTIVE_AT','2099-01-01T00:00:00Z'));

it.each([10, 20] as const)('debug %s倍 advances all local resources once and keeps a real wall clock', scale => {
  const player = migrateQiEconomyV2(migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(),now),now),now,true);
  useGameStore.setState({ player, booted: true, clockAtMs: now, pendingMs: 0, debugTimeScale: 1 });
  useGameStore.getState().setDebugTimeScale(scale);
  useGameStore.getState().advanceClock(now + 1000);
  const expected = applyCultivationTime(player, scale * 1000).nextState;
  const actual = useGameStore.getState();
  expect(actual.player.realm).toEqual(expected.realm);
  expect(actual.player.resources).toEqual(expected.resources);
  expect(actual.player.spiritQi).toBe(expected.spiritQi);
  expect(actual.player.age).toBe(expected.age);
  expect(actual.clockAtMs).toBe(now + 1000);
  useGameStore.getState().advanceClock(now + 1000);
  expect(useGameStore.getState().player).toEqual(actual.player);
  vi.mocked(Date.now).mockReturnValue(now + 1000);
  useGameStore.getState().setDebugTimeScale(1);
  useGameStore.getState().advanceClock(now + 6000);
  expect(useGameStore.getState().player.realm).toEqual(applyCultivationTime(expected,5000).nextState.realm);
});
