import { expect, it } from 'vitest';
import {
  COMBAT_STAT_IDS, EQUIPMENT_SLOT_IDS, FORGING, PROGRESSION, SKILL_CONFIG,
  addItem, computeCombatStats, createInitialPlayerState, equipGear, getEquipmentStatContribution,
  getGearConfig, getItemConfig, prepareCloudPlayerSave, type InventoryEntry,
} from '../index';

const craftable = new Set(FORGING.recipes.map(r => r.itemId));
function stats(itemId: string, level: number, roll: number) {
  const keys = Object.keys(getGearConfig(itemId)!.statBonuses);
  const rolls = craftable.has(itemId) ? Object.fromEntries(keys.map(k => [k, roll])) : undefined;
  return getEquipmentStatContribution(itemId, level, rolls).total;
}

it.each(EQUIPMENT_SLOT_IDS)('%s 同强化时，高一品的保底值比上一品极限值至少高 10%%', slot => {
  const items = SKILL_CONFIG.gear.filter(g => g.slot === slot);
  const grade = (id: string) => getItemConfig(id)!.realmGrade!;
  for (const high of items) {
    for (const low of items.filter(g => grade(g.itemId) === grade(high.itemId) - 1)) {
      const floor = stats(high.itemId, 0, PROGRESSION.forgedMinBp);
      const ceiling = stats(low.itemId, 0, PROGRESSION.forgedMaxBp);
      // 赠礼、特殊兵器只比较同一条属性，不补不存在的词条。
      for (const k of COMBAT_STAT_IDS) {
        if (!floor[k] || !ceiling[k]) continue;
        expect(floor[k], low.itemId + ' → ' + high.itemId + ' ' + k).toBeGreaterThanOrEqual(ceiling[k]! * 1.1);
      }
    }
  }
});

it.each(EQUIPMENT_SLOT_IDS)('%s 同品入门装低于打造下限，洗练仍保留完整区间', slot => {
  for (const r of FORGING.recipes.filter(r => r.slot === slot)) {
    const starter = stats('starter_' + (r.rank + 1) + '_' + slot, 0, 10000);
    for (const level of [0, 5, 10, 15, 20]) {
      const low = stats(r.itemId, level, PROGRESSION.forgedMinBp);
      const standard = stats(r.itemId, level, 10000);
      const high = stats(r.itemId, level, PROGRESSION.forgedMaxBp);
      expect(Object.keys(standard).sort()).toEqual(Object.keys(starter).sort());
      for (const k of COMBAT_STAT_IDS) {
        if (standard[k] === undefined) continue;
        if (!level) expect(low[k]).toBeGreaterThan(starter[k]!);
        expect(low[k]! / standard[k]!).toBeCloseTo(0.8);
        expect(high[k]! / standard[k]!).toBeCloseTo(1.2);
      }
    }
  }
});

it('旧缕烟靴保留独立打造系数，直接替换满洗凌岩靴可继承强化并同时提升速度和闪避', () => {
  let p = createInitialPlayerState();
  p.realm.realmId = 'jindan';
  p.lifespan.base = 500;
  const wear = (id: string, forgedRolls: InventoryEntry['forgedRolls']) => {
    p = addItem(p, id).nextState;
    const item = p.inventory.at(-1)!;
    item.forgedRolls = forgedRolls;
    return item.instanceId;
  };
  const old = wear('commerce_foundation_boots', { speed: 12000, evade: 12000 });
  p = equipGear(p, old).nextState;
  p.equipmentSlots.boots!.enhanceLevel = 5;
  const rolls = { speed: 8304, evade: 10634 };
  const next = wear('commerce_jindan_boots', rolls);
  const saved = prepareCloudPlayerSave(p).state;
  const after = equipGear(saved, next).nextState;
  expect(after.equipmentSlots.boots).toMatchObject({ instanceId: next, enhanceLevel: 5, forgedRolls: rolls });
  for (const k of ['speed', 'evade'] as const)
    expect(computeCombatStats(after)[k]).toBeGreaterThan(computeCombatStats(saved)[k]);
});
