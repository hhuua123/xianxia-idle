import { it, expect } from 'vitest';
import * as g from '../index';
function customer() {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'jindan';
  p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.applyDailyStaminaReset(p, 20000);
  p.resources.spiritStone = g.unitsToMicros(18000);
  return p;
}
function buy(p: g.PlayerState, speciesId: g.PetSpecies = 'wolf') {
  return g.executePetAction(
    p,
    g.createPetAction(p, { type: 'buyPet', speciesId }),
    {},
    { keyLow: 2, keyHigh: 9 },
  );
}
it('主阁一层开放后绿品宠物可重复购买，跨品种共用五次，次日重置', () => {
  let p = customer();
  expect(buy(p).reason).toBe('pet_pavilion_locked');
  p.commerce.unlockedFloor = 1;
  p.commerce.bribedGate = true;
  for (let n = 1; n <= 5; n++) {
    const r = buy(p, n === 5 ? 'peng' : 'wolf');
    expect(r.reason).toBeUndefined();
    expect(r.ok).toBe(true);
    p = r.nextState;
    expect(p.resources.spiritStone).toBe(g.unitsToMicros(18000 - n * 3000));
    expect(p.pets!.owned.at(-1)?.bloodStage).toBe(1);
    expect(g.validPetSave(p)).toBe(true);
  }
  expect(buy(p, 'ape').reason).toBe('pet_shop_limit');
  expect(buy(p).nextState).toEqual(p);
  p = g.applyDailyStaminaReset(p, 20001);
  expect(buy(p).ok).toBe(true);
  p.resources.spiritStone = g.unitsToMicros(2999);
  expect(buy(p).ok).toBe(false);
  expect(buy(p).nextState).toEqual(p);
});
