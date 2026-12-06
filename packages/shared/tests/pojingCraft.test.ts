import { describe, expect, it } from 'vitest';
import { addItem, craftPill, createInitialPlayerState, getPillCraftPlan, getRealmConfig, CRAFTING_CONFIG } from '../index';

function alchemist() {
  let p = createInitialPlayerState();
  p.realm = { ...p.realm, realmId: 'qi', periodIndex: 0, layer: 1 };
  p.lifespan.base = getRealmConfig('qi').baseLifespan;
  p = addItem(p, 'lingcao_1', 20).nextState;
  return addItem(p, 'jingpo_1', 4).nextState;
}
const count = (p: ReturnType<typeof alchemist>, id: string) =>
  p.inventory.filter((i) => i.itemId === id).reduce((n, i) => n + i.quantity, 0);

describe('破境丹炼制（D4）', () => {
  it('四品配方均为 20 灵草 + 4 精魄 → 20 颗，基础 85%', () => {
    for (const g of [1, 2, 3, 4]) {
      const r = CRAFTING_CONFIG.recipes.find((x) => x.id === `craft_pojing_${g}`)!;
      expect(r.outputItemId).toBe(`pojing_pill_${g}`);
      expect(r.outputQuantity).toBe(20);
      expect(r.successRate).toBe(0.85);
      expect(r.materials).toEqual([
        { materialId: `lingcao_${g}`, quantity: 20 },
        { materialId: `jingpo_${g}`, quantity: 4 },
      ]);
    }
  });

  it('成炉一次入戒 20 颗、永不出丹纹；失败同样耗尽材料', () => {
    const p = alchemist();
    expect(getPillCraftPlan(p, 'craft_pojing_1', false)).toMatchObject({ available: true, patternedChance: 0 });
    const outcomes = new Set<boolean>();
    for (let k = 0; k < 200 && outcomes.size < 2; k++) {
      const r = craftPill(structuredClone(p), 'craft_pojing_1', false, { keyLow: k, keyHigh: 3 });
      expect(r.ok).toBe(true);
      const next = r.nextState;
      expect(count(next, 'lingcao_1')).toBe(0);
      expect(count(next, 'jingpo_1')).toBe(0);
      expect(count(next, 'pojing_pill_1:patterned')).toBe(0);
      expect(count(next, 'pojing_pill_1')).toBe(r.detail!.success ? 20 : 0);
      outcomes.add(r.detail!.success);
    }
    expect(outcomes).toEqual(new Set([true, false]));
  });
});
