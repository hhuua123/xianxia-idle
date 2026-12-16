import { expect, it } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
const seed = { keyLow: 9, keyHigh: 11 };
function fixture(levels: number[]) {
  let p = g.createInitialPlayerState();
  p.realm = { ...p.realm, realmId: 'yuanying', periodIndex: 4, layer: 1 };
  p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  p.resources.spiritStone = g.unitsToMicros(1000000);
  for (const [i, slot] of g.EQUIPMENT_SLOT_IDS.entries()) {
    p = g.addItem(p, 'commerce_yuanying_' + slot).nextState;
    p = g.equipGear(p, p.inventory.at(-1)!.instanceId).nextState;
    p.equipmentSlots[slot]!.enhanceLevel = levels[i] ?? 0;
  }
  for (const id of g.SECRET_REALM_DAILY.enhanceMaterials) p = g.addItem(p, id, 10).nextState;
  return p;
}
it('每级强化增幅与突破节点', () => {
  expect(Array.from({ length: 21 }, (_, i) => Math.round((g.enhancementMultiplier(i) - 1) * 100))).toEqual([
    0, 5, 11, 18, 26, 40, 49, 59, 70, 82, 100, 113, 127, 142, 158, 190, 207, 225, 244, 264, 310,
  ]);
});
it('按当前期开放新强化，越级与过期请求均不扣费', () => {
  const p = fixture([]);
  for (const [realmId, caps] of [
    ['qi', [0, 0, 0]],
    ['foundation', [0, 0, 5]],
    ['jindan', [6, 7, 8, 9, 10]],
    ['yuanying', [11, 12, 15, 18, 20]],
  ] as const) {
    for (const [periodIndex, cap] of caps.entries()) {
      p.realm = { ...p.realm, realmId, periodIndex };
      const gear = p.equipmentSlots.weapon!;
      gear.enhanceLevel = cap;
      expect(g.enhancementCap(p)).toBe(cap);
      expect(g.getEquipmentEnhancePlan(p, 'weapon')).toBeUndefined();
      expect(g.enhanceEquipment(p, 'weapon', seed).nextState).toBe(p);
      if (!cap) continue;
      gear.enhanceLevel--;
      expect(g.getEquipmentEnhancePlan(p, 'weapon')).toBeDefined();
      expect(
        g.enhanceEquipment(p, 'weapon', seed, { instanceId: gear.instanceId, level: cap - 1, serial: 1 })
          .nextState,
      ).toBe(p);
      expect(g.enhanceEquipment(p, 'weapon', seed).ok).toBe(true);
    }
  }
});
it('五件通玄、一件凝魄，最后一次突破只激活六件档；重复达标只恢复数值', () => {
  const p = fixture([20, 20, 20, 20, 20, 19]);
  p.enhancementPity = { necklace: 9 };
  deepFreeze(p);
  const r = g.enhanceEquipment(p, 'necklace', seed);
  expect(r.detail?.awakened).toEqual(['six']);
  expect(g.gearResonance(p).bonus).toBe(40);
  expect(g.gearResonance(r.nextState).bonus).toBe(50);
  const next = g.unequipGear(r.nextState, 'necklace').nextState;
  expect(g.gearResonance(next).bonus).toBe(25);
  expect(next.resonancePeak).toEqual({ three: 20, six: 20 });
  const repeat = fixture([20, 20, 20, 20, 20, 19]);
  repeat.enhancementPity = { necklace: 9 };
  repeat.resonancePeak = next.resonancePeak;
  expect(g.enhanceEquipment(repeat, 'necklace', seed).detail?.awakened).toEqual([]);
  expect(g.validEnhancementPity({ ...repeat, resonancePeak: { three: 5, six: 6 } })).toBe(false);
});
it('三器首次达标与打造浮动基数，生命攻击单独加算，其他属性无额外共鸣', () => {
  const p = fixture([4, 5, 5, 0, 0, 0]);
  p.enhancementPity = { weapon: 4 };
  expect(g.gearResonance(p).bonus).toBe(0);
  const r = g.enhanceEquipment(p, 'weapon', seed);
  expect(r.detail?.awakened).toEqual(['three']);
  const after = r.nextState;
  after.equipmentSlots.weapon!.forgedRolls = { attack: 12000 };
  for (const id of g.COMBAT_STAT_IDS) {
    const { steps } = g.computeCombatStatsWithBreakdown(after, id);
    const effects = steps.filter((s) => s.kind === 'gearResonance');
    if (id !== 'health' && id !== 'attack') {
      expect(effects).toHaveLength(0);
      continue;
    }
    const base = g.EQUIPMENT_SLOT_IDS.reduce(
      (sum, slot) =>
        sum +
        (g.getGearConfig(after.equipmentSlots[slot]!.itemId)!.statBonuses[id] ?? 0) *
          (slot === 'weapon' && id === 'attack' ? 1.2 : 1),
      0,
    );
    expect(effects).toHaveLength(1);
    expect(effects[0].after - effects[0].before).toBeCloseTo(base * 0.05, 7);
  }
});
