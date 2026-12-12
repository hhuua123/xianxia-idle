import { describe, expect, it } from 'vitest';
import * as g from '../index';
const fresh = () =>
  g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), 1), 1),
      1,
      true,
    ),
  );
describe('云端信件附件', () => {
  it('定点入账，重复运行确定且输入保持不变', () => {
    const s = fresh();
    const original = structuredClone(s);
    const gifts = [
      { id: 'spiritStone', quantity: 123 },
      { id: 'lingcao_1', quantity: 7 },
    ];
    const result = g.grantMail(s, gifts)!;
    expect(result.resources.spiritStone).toBe(s.resources.spiritStone + g.unitsToMicros(123));
    expect(result.inventory.some((i) => i.itemId === 'lingcao_1' && i.quantity >= 7)).toBe(true);
    expect(g.grantMail(s, gifts)).toEqual(result);
    expect(g.validPlayerSaveState(result)).toBe(true);
    expect(s).toEqual(original);
  });
  it('正常仓容达到上限时全部拒绝，不借用援助专属溢出空间', () => {
    const s = fresh();
    s.resources.food = g.caveV2Capacity(s, 'food');
    const before = structuredClone(s);
    expect(g.validPlayerSaveState(s)).toBe(true);
    expect(
      g.grantMail(s, [
        { id: 'spiritStone', quantity: 1 },
        { id: 'food', quantity: 1 },
      ]),
    ).toBeNull();
    expect(s).toEqual(before);
  });
  it('零值、超限、非法物品、重复附件或越界一律拒绝', () => {
    const s = fresh();
    for (const quantity of [0, -1, 0.1, 100001, Infinity, NaN])
      expect(g.grantMail(s, [{ id: 'spiritStone', quantity }])).toBeNull();
    const one = { id: 'wood', quantity: 1 };
    expect(g.grantMail(s, [one, one])).toBeNull();
    expect(g.grantMail(s, [{ id: '__proto__', quantity: 1 }])).toBeNull();
    expect(g.grantMail(s, [{ id: 'immortalFate', quantity: 1 }])).toBeNull();
    s.resources.spiritStone = Number.MAX_SAFE_INTEGER;
    expect(g.grantMail(s, [{ id: 'spiritStone', quantity: 1 }])).toBeNull();
  });
});
