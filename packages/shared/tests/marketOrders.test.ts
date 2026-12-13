import { describe, expect, it } from 'vitest';
import * as g from '../index';

function buyer() {
  const p = g.testSpiritRoots(g.createInitialPlayerState(), 7, 19).nextState;
  p.realm.realmId = 'qi';
  p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  p.resources.spiritStone = g.unitsToMicros(500000);
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  return p;
}
describe('坊市整单结算', () => {
  const good = g.COMMERCE_CONFIG.locations[0].goods[0];
  const order = (quantity: number) => ({
    kind: 'commerce' as const,
    command: { type: 'buy' as const, locationId: 'gate', itemId: good.itemId, quantity },
  });
  it('一次回放发放多件装备，余额或纳戒不足时保留原状态', () => {
    const p = buyer();
    const r = g.replayAction(p, g.clientActionSchema.parse(order(3)), { keyLow: 0, keyHigh: 0 });
    expect(r.ok).toBe(true);
    expect(r.nextState.inventory.length).toBe(p.inventory.length + 3);
    expect(p.resources.spiritStone - r.nextState.resources.spiritStone).toBe(g.unitsToMicros(3 * good.price));
    p.resources.spiritStone = g.unitsToMicros(good.price);
    expect(g.buyCommerceItem(p, 'gate', good.itemId, 2).nextState).toBe(p);
    const full = g.addItem(buyer(), good.itemId, g.inventoryRoom(buyer(), good.itemId) - 1).nextState;
    expect(g.buyCommerceItem(full, 'gate', good.itemId, 2)).toMatchObject({
      ok: false,
      reason: 'inventory_full',
      nextState: full,
    });
  });
  it('拒绝小数、非正数与超限数量', () => {
    const p = buyer();
    for (const n of [0, -2, 1.5, NaN, Infinity, g.PURCHASE_LIMIT + 1]) {
      expect(g.clientActionSchema.safeParse(order(n)).success).toBe(false);
      expect(g.buyCommerceItem(p, 'gate', good.itemId, n).nextState).toBe(p);
      expect(g.buySectShopItem(p, 'qingyun', 'commerce_qi_helm', n).nextState).toBe(p);
      expect(g.buyCityItem(p, 'plain_helm', undefined, n).nextState).toBe(p);
      expect(g.buyTianchuanFairItem(p, 'refined_herb', undefined, n).nextState).toBe(p);
    }
  });
  it('商盟杂货与宗门按实际单价结算', () => {
    const p = buyer();
    const r = g.buyCityItem(p, 'plain_helm', undefined, 3);
    expect(r.ok).toBe(true);
    expect(g.countUnlockedItem(r.nextState, 'plain_helm')).toBe(3);
    const itemId = 'commerce_qi_helm';
    const quote = g.getSectShopOffer(p, 'qingyun', itemId)!;
    const bought = g.buySectShopItem(p, 'qingyun', itemId, 3);
    expect(bought.ok,bought.ok ? undefined : bought.reason).toBe(true);
    expect(p.resources.spiritStone - bought.nextState.resources.spiritStone).toBe(quote.priceMicro * 3);
    expect(g.countUnlockedItem(bought.nextState, itemId)).toBe(3);
  });
  it('宗门贡献不足不拆单，足额时一次扣除全部贡献', () => {
    const p = g.joinSect(buyer(), 'qingyun').nextState;
    p.realm.realmId = 'foundation';
    p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    p.sect.rank = 2;
    const itemId = 'commerce_foundation_weapon';
    const quote = g.getSectShopOffer(p, 'qingyun', itemId)!;
    expect(quote.currency).toBe('contribution');
    p.sect.contribution = quote.priceMicro * 3 - 1;
    expect(g.buySectShopItem(p, 'qingyun', itemId, 3).nextState).toBe(p);
    p.sect.contribution++;
    const r = g.buySectShopItem(p, 'qingyun', itemId, 3);
    expect(r.ok).toBe(true);
    expect(r.nextState.sect.contribution).toBe(0);
    expect(r.nextState.resources.spiritStone).toBe(p.resources.spiritStone);
    expect(g.countUnlockedItem(r.nextState, itemId)).toBe(3);
  });
  it('易宝会以份计限购，按整份入袋', () => {
    const p = buyer();
    p.age = 33;
    const item = g.CYCLE_CONFIG.fairItems.find((x) => x.itemId === 'refined_herb')!;
    const r = g.buyTianchuanFairItem(p, item.itemId, undefined, 3);
    expect(r.ok).toBe(true);
    expect(r.nextState.fairPurchases.counts[item.itemId]).toBe(3);
    expect(g.countUnlockedItem(r.nextState, item.itemId)).toBe(3 * item.quantity);
    expect(p.resources.spiritStone - r.nextState.resources.spiritStone).toBe(g.unitsToMicros(item.price * 3));
    expect(g.buyTianchuanFairItem(r.nextState, item.itemId, undefined, 3).nextState).toBe(r.nextState);
  });
});
