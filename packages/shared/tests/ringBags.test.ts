import { it, expect } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';

it.each(g.BAG_RECIPES)('图纸 $id 必须拍得，打造独立于装备，重载后可用十次', (r) => {
  let p = g.createInitialPlayerState();
  p.realm.realmId = r.realmId;
  p.lifespan.base = g.getRealmConfig(r.realmId).baseLifespan;
  p = g.joinSect(p, 'qingyun').nextState;
  p.forging = { ...g.freshForging(), apprenticed: true, rank: r.rank };
  p.resources.iron = g.unitsToMicros(10000);
  p.resources.spiritStone = g.unitsToMicros(10000);
  for (const m of r.materials) p = g.addItem(p, m.itemId, m.quantity * 12).nextState;
  expect(g.getForgingPlan(p, r.id)?.reason).toBe('blueprint_required');
  p = g.addItem(p, r.planId).nextState;
  const drawing = p.inventory.find((i) => i.itemId === r.planId)!;
  expect(g.getForgingPlan(p, r.id)?.reason).toBe('blueprint_required');
  expect(g.learnBlueprint(g.toggleItemLock(p, drawing.instanceId).nextState, drawing.instanceId).ok).toBe(
    false,
  );
  p = g.learnBlueprint(deepFreeze(p), drawing.instanceId).nextState;
  expect(g.learnBlueprint(p, drawing.instanceId).nextState).toBe(p);
  expect(g.knowsBlueprint(p, r.id)).toBe(true);
  const intent = { type: 'craft' as const, recipeId: r.id };
  const result = g.executeForging(
    deepFreeze(p),
    { intent, actionId: 1, quote: g.forgingQuote(p, intent) },
    { keyLow: 4, keyHigh: 9 },
  );
  expect(result.ok, result.reason).toBe(true);
  expect(g.validForging(result.nextState)).toBe(true);
  expect(result.nextState.forging!.job!.remainingMs).toBe(900000);
  p = g.advanceForgingTime(result.nextState, 899999);
  const collect = { type: 'collect' as const, recipeId: r.id, instanceId: p.forging!.job!.instanceId };
  const command = { intent: collect, actionId: 2, quote: g.forgingQuote(p, collect) };
  expect(g.executeForging(p, command).reason).toBe('forging_not_ready');
  p = g.advanceForgingTime(p, 1);
  expect(g.countUnlockedItem(p, r.id)).toBe(0);
  p = g.advanceForgingTime(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(p))).state, 86400000);
  expect(g.countUnlockedItem(p, r.id)).toBe(0);
  expect(p.forging!.job!.remainingMs).toBe(0);
  const wrong = { ...collect, instanceId: collect.instanceId + 1 };
  expect(g.executeForging(p, { intent: wrong, actionId: 2, quote: g.forgingQuote(p, wrong) }).nextState).toBe(
    p,
  );
  const full = g.addItem(p, 'gift_sword', g.inventoryCapacity(p) - p.inventory.length).nextState;
  expect(g.executeForging(full, command).reason).toBe('inventory_full');
  expect(g.executeForging(full, command).nextState).toBe(full);
  p = g.executeForging(deepFreeze(p), command).nextState;
  expect(g.executeForging(p, command)).toMatchObject({ ok: true, nextState: p });
  expect(p.forging?.job).toBeNull();
  expect(p.forging!.crafted).toEqual({});
  expect(g.countUnlockedItem(p, r.id)).toBe(1);
  p = g.addItem(p, r.id, 10).nextState;
  const id = p.inventory.find((i) => i.itemId === r.id)!.instanceId;
  expect(g.useRingBag(g.toggleItemLock(p, id).nextState, id).ok).toBe(false);
  for (let i = 1; i <= 10; i++) {
    p = g.useRingBag(deepFreeze(p), id).nextState;
    expect(g.inventoryCapacity(p)).toBe(48 + i * 2);
  }
  expect(g.useRingBag(p, id).nextState).toBe(p);
  expect(g.getForgingPlan(p, r.id)?.reason).toBe('ring_bag_limit');
  expect(g.validForging({ ...p, forging: { ...p.forging!, bagsUsed: { [r.id]: 11 } } })).toBe(false);
  expect(g.inventoryCapacity(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(p))).state)).toBe(68);
});
it('锁定物品、装备、芥子袋、错配或超量的消耗品不可销毁', () => {
  let p = g.addItem(g.createInitialPlayerState(), 'healing_pill', 3).nextState;
  p = g.addItem(g.addItem(p, 'gift_sword').nextState, 'sack_1').nextState;
  for (const [id, item, n] of [
    [1, 'map_token', 1],
    [1, 'healing_pill', 4],
    [2, 'gift_sword', 1],
    [3, 'sack_1', 1],
  ] as const)
    expect(g.discardConsumable(p, id, item, n).nextState).toBe(p);
  expect(g.discardConsumable(g.toggleItemLock(p, 1).nextState, 1, 'healing_pill', 1).ok).toBe(false);
  expect(g.countUnlockedItem(g.discardConsumable(p, 1, 'healing_pill', 2).nextState, 'healing_pill')).toBe(1);
});
it('仙缘袋与三品分别计数，旧档超限可整理并只允许既有堆叠', () => {
  const p = g.createInitialPlayerState();
  p.forging = { ...g.freshForging(), bagsUsed: { sack_1: 10, sack_2: 10, sack_3: 10 } };
  p.commerce.qixian = { day: 0, daily: {}, lifetime: { bag: 4 } };
  expect(g.inventoryCapacity(p)).toBe(128);
  const old = g.addItem(g.createInitialPlayerState(), 'healing_pill', 2).nextState;
  for (let i = 2; i <= 500; i++)
    old.inventory.push({ instanceId: i, itemId: 'gift_sword', quantity: 1, locked: false, enhanceLevel: 0 });
  old.inventoryNextId = 501;
  const s = g.prepareCloudPlayerSave(old).state;
  expect(s.inventory).toHaveLength(500);
  expect(g.addItem(s, 'healing_pill', 1).ok).toBe(true);
  expect(g.addItem(s, 'gift_sword').ok).toBe(false);
  expect(g.removeItem(s, 2).nextState.inventory).toHaveLength(499);
});

it('批量扩容不越过本品上限，超量和锁定不消耗',()=>{
  const p=g.addItem(g.createInitialPlayerState(),'sack_1',11).nextState;
  const id=p.inventory.find(i=>i.itemId==='sack_1')!.instanceId;
  expect(g.useRingBag(p,id,11).nextState).toBe(p);
  expect(g.useRingBag(g.toggleItemLock(p,id).nextState,id,2).ok).toBe(false);
  const q=g.useRingBag(p,id,10).nextState;
  expect(g.inventoryCapacity(q)-g.inventoryCapacity(p)).toBe(20);
  expect(g.countUnlockedItem(q,'sack_1')).toBe(1);
  expect(g.useRingBag(q,id).nextState).toBe(q);
});
