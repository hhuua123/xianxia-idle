import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import {
  createInitialPlayerState,
  addItem,
  joinSect,
  upgradeSkill,
  equipGear,
  computeCombatStats,
  SKILL_CONFIG,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import {
  readLocalSave,
  writeLocalSave,
  allowSaveReset,
  validLocalPlayer,
  LOCAL_SAVE_KEY,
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
it('schema3真实旧结构迁移装备/三轨，继承宗门心法重数，备份后保存4并可重复刷新', () => {
  let p = createInitialPlayerState();
  p.realm.realmId = 'qi';
  p.spiritQi = 1000;
  p = joinSect(p, 'qingyun').nextState;
  p.sect.manuals.manual_qingyun.level = 4;
  p.sect.manuals.manual_qingyun.cultivationMicro = 123;
  const { skills, equipmentSlots, ...old } = p;
  const raw = JSON.stringify({
    schemaVersion: 3,
    player: old,
    savedAtMs: now,
    pendingMs: 123,
    devNonce: 7,
  });
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  useGameStore.getState().initialize();
  const s = useGameStore.getState();
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v4`)).toBe(raw);
  expect(s.player.skills.learned.manual_qingyun.level).toBe(4);
  expect(s.player.skills.originSkillId).toBe('manual_qingyun');
  expect(s.player.sect.manuals.manual_qingyun.cultivationMicro).toBe(123);
  expect(Object.values(s.player.equipmentSlots).every((s) => s === null)).toBe(true);
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).schemaVersion).toBe(6);
  useGameStore.setState({ booted: false });
  s.initialize();
  expect(useGameStore.getState().player.skills).toEqual(s.player.skills);
  expect(useGameStore.getState().pendingMs).toBe(123);
});
it.each([1, 2])('schema%s真旧档迁移保留资源与赠礼保护，可继续学习装备', (schemaVersion) => {
  const p = createInitialPlayerState();
  p.spiritQi = 500;
  const { skills, equipmentSlots, inventory, inventoryNextId, sect, ...phase1 } = p;
  const { welcomeGiftClaimed, ...oldSect } = sect;
  const player =
    schemaVersion === 1
      ? phase1
      : { ...p, skills: undefined, equipmentSlots: undefined, sect: oldSect };
  const raw = JSON.stringify({
    schemaVersion,
    player,
    pills: { longevity_mortal: 2 },
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  const loaded = readLocalSave();
  expect(loaded.error).toBeUndefined();
  expect(loaded.save!.player.spiritQi).toBe(500);
  expect(loaded.save!.player.skills.learned.manual_breath.level).toBe(1);
  expect(loaded.save!.player.sect.welcomeGiftClaimed).toEqual([]);
});
it('装备、学习、升重、出战顺序与被动通过关键操作保存，刷新属性一致且无重复实例', () => {
  let p = createInitialPlayerState();
  p.spiritQi = 500;
  for (const id of ['gift_sword', 'book_blaze', 'book_focus', 'book_iron_body'])
    p = addItem(p, id).nextState;
  useGameStore.setState({ player: p });
  const s = useGameStore.getState();
  s.skillAction({ type: 'gear', instanceId: p.inventory[0].instanceId });
  for (const i of p.inventory.slice(1))
    expect(s.skillAction({ type: 'learn', instanceId: i.instanceId }).ok).toBe(true);
  expect(s.skillAction({ type: 'order', ids: ['focus', 'blaze'] }).ok).toBe(true);
  expect(s.skillAction({ type: 'passive', skillId: 'iron_body' }).ok).toBe(true);
  expect(s.skillAction({ type: 'upgrade', skillId: 'manual_breath' }).ok).toBe(true);
  const before = useGameStore.getState().player;
  expect(before.inventory).toHaveLength(0);
  expect(validLocalPlayer(before)).toBe(true);
  const stats = computeCombatStats(before);
  useGameStore.setState({ booted: false });
  s.initialize();
  expect(useGameStore.getState().player).toEqual(before);
  expect(computeCombatStats(useGameStore.getState().player)).toEqual(stats);
  expect(s.sellInventory('legendary').ok).toBe(false);
  expect(s.skillAction({ type: 'unequip', slot: 'weapon' }).ok).toBe(true);
  expect(s.sellInventory('legendary').ok).toBe(true);
});
it('schema4缺少字段/超载/双份实例/未学招式不静默迁移或覆盖；备份失败保留原档', () => {
  const initial = createInitialPlayerState();
  const { skills, ...missing } = initial;
  const equipped = equipGear(addItem(initial, 'gift_sword').nextState, 1).nextState;
  for (const player of [
    missing,
    { ...initial, skills: { ...initial.skills, activeSkillIds: ['unknown'] } },
    { ...equipped, inventory: [equipped.equipmentSlots.weapon!] },
  ]) {
    allowSaveReset();
    const raw = JSON.stringify({
      schemaVersion: 4,
      player,
      savedAtMs: now,
      pendingMs: 0,
      devNonce: 1,
    });
    localStorage.setItem(LOCAL_SAVE_KEY, raw);
    expect(readLocalSave().error).toBeTruthy();
    expect(
      writeLocalSave({
        player: initial,
        savedAtMs: now,
        pendingMs: 0,
        devNonce: 1,
        pills: {},
      }),
    ).toBeTruthy();
    expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
  }
  allowSaveReset();
  const { equipmentSlots, ...old } = missing;
  const raw = JSON.stringify({
    schemaVersion: 3,
    player: old,
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  const write = localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key.endsWith('pre-v4')) throw new Error('quota');
    write(key, value);
  });
  expect(readLocalSave().error).toBeTruthy();
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
});

it('重置只清数据：动作函数引用保持不变，重置后仍可学习与保存', () => {
  const before = useGameStore.getState();
  before.setNeishiView('inventory');
  before.resetPlayer();
  const after = useGameStore.getState();
  expect(after.setNeishiView).toBe(before.setNeishiView);
  expect(after.skillAction).toBe(before.skillAction);
  expect(after.neishiView).toBe('overview');
  const p = addItem(after.player, 'book_focus').nextState;
  useGameStore.setState({ player: p });
  expect(after.skillAction({ type: 'learn', instanceId: p.inventory[0].instanceId }).ok).toBe(
    true,
  );
  expect(readLocalSave().save?.player.skills.learned.focus.level).toBe(1);
});
