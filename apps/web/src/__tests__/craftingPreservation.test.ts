import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import {
  createInitialPlayerState, createLegacySkillsState,
  addItem,
  joinSect,
  equipGear,
  CRAFTING_CONFIG,
  validLoadoutState,
  computeCombatStats,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import {
  readLocalSave,
  writeLocalSave,
  allowSaveReset,
  LOCAL_SAVE_KEY,
  LEGACY_LOCAL_SAVE_KEY,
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
function legacy() {
  let p = createInitialPlayerState();
  p.realm.realmId = 'foundation';
  p.lifespan.base = 220;
  p = joinSect(p, 'qingyun').nextState;
  p = addItem(p, 'plain_armor').nextState;
  p = equipGear(p, p.inventory.find((i) => i.itemId === 'plain_armor')!.instanceId).nextState;
  p.skills = createLegacySkillsState();
  p.skills.learned.manual_breath.level = 9;
  p.skills.learned.manual_qingyun = { level: 9 };
  p.skills.originSkillId = 'manual_qingyun';
  p.sect.manuals = { manual_qingyun: { level: 9, sectId: 'qingyun', cultivationMicro: 0 } };
  const { natalArtifact, companions, daoCodex, craftingNonce, skillSystemVersion, migrationStudyQiCredit,
    legacyCodexGrants, legacyBookAllowance, ...old } = p;
  const strip = (i: unknown) => {
    if (!i) return null;
    const { enhanceLevel, ...rest } = i as Record<string, unknown>;
    return rest;
  };
  return {
    ...old,
    inventory: old.inventory.map(strip),
    equipmentSlots: Object.fromEntries(
      Object.entries(old.equipmentSlots).map(([k, v]) => [k, strip(v)]),
    ),
  };
}
function put(player: unknown, version = 5) {
  const raw = JSON.stringify({
    schemaVersion: version,
    player,
    savedAtMs: now,
    pendingMs: 123,
    devNonce: 7,
  });
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
  return raw;
}
it('真实schema5补齐四项养成数据和全背包装备强化，满重图鉴保留且备份后刷新一致', () => {
  const raw = put(legacy());
  const result = readLocalSave();
  expect(result.error).toBeUndefined();
  const save = result.save!;
  expect(validLocalPlayer(save.player)).toBe(true);
  expect(Object.keys(save.player.legacyCodexGrants!)).toEqual(['manual_breath', 'manual_qingyun']);
  expect(save.player.migrationStudyQiCredit).toBe(40800);
  expect(save.player.natalArtifact).toMatchObject({ unlocked: true, level: 1, experience: 0 });
  expect(save.player.companions).toEqual({ owned: [], activeIds: [] });
  expect(save.player.inventory.every((i) => i.enhanceLevel === 0)).toBe(true);
  expect(save.player.equipmentSlots.armor?.enhanceLevel).toBe(0);
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v6`)).toBe(raw);
  expect(writeLocalSave(save)).toBeNull();
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).schemaVersion).toBe(7);
  expect(readLocalSave().save).toEqual({ ...save, revision: 1 });
});
it('迁移备份失败保留原档，半损坏schema6与非法强化不静默补默认值', () => {
  const raw = put(legacy());
  const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  expect(readLocalSave().error).toBeTruthy();
  expect(localStorage.getItem(LEGACY_LOCAL_SAVE_KEY)).toBe(raw);
  set.mockRestore();
  allowSaveReset();
  const p = createInitialPlayerState();
  const { daoCodex, ...partial } = p;
  const broken = put(partial, 6);
  expect(readLocalSave().error).toBeTruthy();
  expect(
    writeLocalSave({ player: p, savedAtMs: now, pendingMs: 0, devNonce: 0, pills: {} }),
  ).toBeTruthy();
  expect(localStorage.getItem(LEGACY_LOCAL_SAVE_KEY)).toBe(broken);
  allowSaveReset();
  const bad = addItem(p, 'gift_sword').nextState;
  bad.inventory[0].enhanceLevel = CRAFTING_CONFIG.enhancement.maxLevel + 1;
  put(bad, 6);
  expect(readLocalSave().error).toBeTruthy();
});
it('调试器开局后强化、换装、提纯、契约、喂丹、出战和温养关键操作即时保存', () => {
  useGameStore.getState().initialize();
  useGameStore.getState().debugGrowthStart();
  const s = () => useGameStore.getState();
  expect(s().player.realm.realmId).toBe('foundation');
  expect(validLoadoutState(s().player)).toBe(true);
  const sword = s().player.inventory.find((i) => i.itemId === 'gift_sword')!;
  expect(s().skillAction({ type: 'gear', instanceId: sword.instanceId }).ok).toBe(true);
  expect(s().growthAction({ type: 'enhance', slot: 'weapon' }).ok).toBe(true);
  expect(s().player.equipmentSlots.weapon?.enhanceLevel).toBe(1);
  expect(s().growthAction({ type: 'refine', materialId: 'iron', batches: 2 }).ok).toBe(true);
  expect(s().growthAction({ type: 'donate', materialId: 'refined_iron', amount: 1 }).ok).toBe(
    true,
  );
  const contract = s().player.inventory.find((i) => i.itemId === 'gift_beast')!;
  expect(s().growthAction({ type: 'contract', instanceId: contract.instanceId }).ok).toBe(true);
  const pill = s().player.inventory.find((i) => i.itemId === 'longevity_mortal')!;
  expect(
    s().growthAction({
      type: 'feedCompanion',
      companionId: 'white_beast',
      pillInstanceId: pill.instanceId,
    }).ok,
  ).toBe(true);
  expect(s().growthAction({ type: 'companions', ids: ['white_beast'] }).ok).toBe(true);
  expect(s().growthAction({ type: 'artifact', instanceIds: [], iron: 50 }).ok).toBe(true);
  const before = s().player;
  expect(validLocalPlayer(before)).toBe(true);
  const power = computeCombatStats(before).power;
  useGameStore.setState({ booted: false });
  s().initialize();
  expect(s().player).toEqual(before);
  expect(computeCombatStats(s().player).power).toBe(power);
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).player).toEqual(before);
});
