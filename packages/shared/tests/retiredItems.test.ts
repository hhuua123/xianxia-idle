import { describe, expect, it } from 'vitest';
import {
  RETIRED_ITEMS,
  addItem,
  createInitialPlayerState,
  getItemConfig,
  isRetiredItem,
  joinSect,
  prepareCloudPlayerSave,
  purgeRetiredItems,
  purgeRetiredItemsWithReport,
  validInventoryState,
  validPlayerSaveState,
  type PlayerState,
} from '../index';

function ready(): PlayerState {
  const p = createInitialPlayerState();
  p.realm.realmId = 'qi';
  return p;
}
/** 模拟删物品之前写下的老存档：纳戒、装备栏与灵兽旧档案里都还留着已下架物品。 */
function oldSave(): PlayerState {
  let p = addItem(ready(), 'gift_sword').nextState;
  p = addItem(p, 'lingcao_1', 3).nextState;
  const next = p.inventoryNextId;
  return {
    ...p,
    inventoryNextId: next + 3,
    inventory: [
      ...p.inventory,
      { instanceId: next, itemId: 'gift_beast', quantity: 1, enhanceLevel: 0, locked: true },
      { instanceId: next + 1, itemId: 'contract_cloud_crane', quantity: 2, enhanceLevel: 0, locked: false },
    ],
    equipmentSlots: { ...p.equipmentSlots, ring: { instanceId: next + 2, itemId: 'contract_jade_fox', quantity: 1, enhanceLevel: 0, locked: false } },
    pets: {
      ...p.pets!,
      legacy: {
        companions: { owned: [], activeIds: [] },
        contracts: [{ instanceId: next, itemId: 'gift_beast', quantity: 1, locked: true }],
        compensationEssence: 0,
      },
    },
  };
}

describe('已下架物品', () => {
  it('登记表里的物品都已从物品配置删除', () => {
    expect(RETIRED_ITEMS.length).toBeGreaterThan(0);
    for (const item of RETIRED_ITEMS) {
      expect(getItemConfig(item.id)).toBeUndefined();
      expect(isRetiredItem(item.id)).toBe(true);
    }
    expect(isRetiredItem('gift_sword')).toBe(false);
    expect(isRetiredItem(undefined)).toBe(false);
  });

  it('清理纳戒、装备栏和灵兽旧档案，并报告移除了什么；入参不被改动', () => {
    const save = oldSave();
    const before = structuredClone(save);
    const { state, removed } = purgeRetiredItemsWithReport(save);
    expect(save).toEqual(before);
    expect(state.inventory.map((i) => i.itemId)).toEqual(['gift_sword', 'lingcao_1']);
    expect(state.equipmentSlots.ring).toBeNull();
    expect(state.pets!.legacy!.contracts).toEqual([]);
    expect(removed).toEqual([
      { itemId: 'gift_beast', quantity: 1, from: 'inventory' },
      { itemId: 'contract_cloud_crane', quantity: 2, from: 'inventory' },
      { itemId: 'contract_jade_fox', quantity: 1, from: 'equipment' },
      { itemId: 'gift_beast', quantity: 1, from: 'petArchive' },
    ]);
    expect(validInventoryState(state)).toBe(true);
    // 实例序号不回退，避免与旧记录撞号。
    expect(state.inventoryNextId).toBe(save.inventoryNextId);
  });

  it('没有可清理的物品时原样返回同一引用', () => {
    const p = ready();
    expect(purgeRetiredItems(p)).toBe(p);
  });

  it('老存档直接校验会失败，经云端读档入口后可正常读取', () => {
    const save = oldSave();
    expect(validPlayerSaveState(save)).toBe(false);
    const { state } = prepareCloudPlayerSave(save);
    expect(validPlayerSaveState(state)).toBe(true);
    expect(state.inventory.some((i) => isRetiredItem(i.itemId))).toBe(false);
  });

  it('妖兽掉落改版前的老存档：旧灵草、玄铁碎片和三种旧突破丹（含丹纹）读档时清掉，其余物品保留', () => {
    let p = addItem(ready(), 'healing_pill', 2).nextState;
    const next = p.inventoryNextId;
    const old = ['low_herb', 'ore_fragment', 'pill_zhuji', 'pill_zhuji:patterned', 'pill_jiejin', 'pill_jiejin:patterned', 'pill_ningying', 'pill_ningying:patterned'];
    p = {
      ...p,
      inventoryNextId: next + old.length,
      inventory: [...p.inventory, ...old.map((itemId, k) => ({ instanceId: next + k, itemId, quantity: 3, enhanceLevel: 0, locked: k % 2 === 0 }))],
    };
    expect(validPlayerSaveState(p)).toBe(false);
    const { state } = prepareCloudPlayerSave(p);
    expect(validPlayerSaveState(state)).toBe(true);
    expect(state.inventory.map((i) => i.itemId)).toEqual(['healing_pill']);
    expect(state.inventoryNextId).toBe(next + old.length);
  });

  it('格式异常的存档不在清理阶段抛错，交给后续校验拒绝', () => {
    const broken = { ...ready(), inventory: 'oops', equipmentSlots: null, pets: { legacy: { contracts: 7 } } } as unknown as PlayerState;
    expect(() => purgeRetiredItems(broken)).not.toThrow();
    expect(purgeRetiredItems(broken)).toBe(broken);
  });

  it('御灵谷入门礼换成御灵指环，入宗后纳戒里不再出现兽契', () => {
    const joined = joinSect(ready(), 'yuling').nextState;
    expect(joined.inventory.map((i) => i.itemId)).toContain('gift_ring');
    expect(joined.inventory.some((i) => isRetiredItem(i.itemId))).toBe(false);
  });
});
