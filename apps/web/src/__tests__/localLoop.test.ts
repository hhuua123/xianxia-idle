import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialPlayerState,
  applyTimeTick,
  unitsToMicros,
  LONGEVITY_PILLS,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import {
  readLocalSave,
  writeLocalSave,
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
  it('存储写入失败时给出可见错误且保留内存进度', () => {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    useGameStore.getState().preset('balanced');
    expect(useGameStore.getState().storageMessage).toContain('保存失败');
    expect(useGameStore.getState().player.caveServants.farm).toBe(4);
    spy.mockRestore();
  });
});
it('T4.3旧档补齐身份字段，声望迁移后刷新保留10倍蓄积与称号', () => {
  const p = createInitialPlayerState();
  p.sect.reputation = 77;
  const old: Record<string, unknown> = { ...p };
  for (const key of ['immortalFate', 'reputation', 'equippedTitleId', 'unlockedTitleIds'])
    delete old[key];
  localStorage.setItem(
    LOCAL_SAVE_KEY,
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
