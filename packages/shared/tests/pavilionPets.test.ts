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
    expect(p.pets!.owned).toHaveLength(0);
    expect(p.pets!.codex).toHaveLength(0);
    expect(g.countUnlockedItem(p, 'pet_unbound_wolf')).toBe(Math.min(n, 4));
    expect(g.countUnlockedItem(p, 'pet_unbound_peng')).toBe(n === 5 ? 1 : 0);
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

const seed = {keyLow: 27, keyHigh: 14};
function act(p: g.PlayerState, command: g.PetCommand) {
  return g.executePetAction(p, g.createPetAction(p, command), {}, seed);
}
function stocked() {
  let p = customer();
  p.commerce.unlockedFloor = 1;
  p.commerce.bribedGate = true;
  for (const id of ['wolf','wolf','wolf','peng'] as const) p = buy(p, id).nextState;
  return p;
}
const findPet = (p:g.PlayerState, id:g.PetSpecies) => p.inventory.find(i=>i.itemId===g.unboundPetItem(id))!;
it('认主从选中的堆叠取一只，服务端生成血脉，重复提交不再取走第二只', () => {
  const p = stocked();
  const {instanceId} = findPet(p, 'wolf');
  const action = g.createPetAction(p, {type:'v3Bind', instanceId});
  expect(g.executePetAction(p, action).reason).toBe('pet_random_seed_required');
  const r = g.executePetAction(p, action, {}, seed);
  expect(r.ok).toBe(true);
  expect(r.nextState.pets!.owned).toMatchObject([{speciesId:'wolf', petId:1, bloodStage:1, locked:false}]);
  expect(r.nextState.pets!.owned[0].v3!.blood).toBeGreaterThanOrEqual(5);
  expect(r.nextState.pets!.codex).toEqual(['wolf:1']);
  expect(findPet(r.nextState, 'wolf').quantity).toBe(2);
  expect(r.nextState.resources.spiritStone).toBe(p.resources.spiritStone);
  expect(g.executePetAction(r.nextState, action, {}, seed).nextState).toBe(r.nextState);
  expect(g.validPetSave(r.nextState)).toBe(true);
  expect(g.validInventoryState(r.nextState)).toBe(true);
});
it('跨物种整批解灵按每只独立结算，锁定、非灵兽、超量或重复条目均不消费', () => {
  const p = stocked();
  const wolf = findPet(p, 'wolf'), peng = findPet(p, 'peng');
  const stacks = [wolf, peng].map(({instanceId, quantity}) => ({instanceId, quantity}));
  const cmd = {type:'v3DissolveUnbound' as const, stacks};
  const action = g.createPetAction(p, cmd);
  expect(g.executePetAction(p, action).reason).toBe('pet_random_seed_required');
  expect(g.petCommandSchema.safeParse({...cmd, stacks:[stacks[0],stacks[0]]}).success).toBe(false);
  expect(g.petCommandSchema.safeParse({...cmd, stacks:[{...stacks[0],quantity:64},stacks[1]]}).success).toBe(false);
  for (const quantity of [0, 1.5, -1]) {
    expect(g.petCommandSchema.safeParse({...cmd, stacks:[{...stacks[0],quantity}]}).success).toBe(false);
  }
  expect(act(p, {...cmd,stacks:[{...stacks[0],quantity:4}]}).nextState).toBe(p);
  const other = g.addItem(p,'pet_marrow',1).nextState;
  const item = other.inventory.find(e=>e.itemId==='pet_marrow')!;
  expect(act(other, {...cmd,stacks:[stacks[0],{instanceId:item.instanceId,quantity:1}]}).nextState).toBe(other);
  peng.locked = true;
  expect(g.executePetAction(p, action, {}, seed).nextState).toBe(p);
  expect(act(p, {type:'v3Bind', instanceId:peng.instanceId}).reason).toBe('item_locked');
  peng.locked = false;
  const r = g.executePetAction(p, action, {}, seed);
  expect(r.ok).toBe(true);
  expect(r.nextState.pets!.owned).toHaveLength(0);
  expect(r.nextState.pets!.codex).toHaveLength(0);
  expect(r.nextState.inventory.some(e => g.unboundPetSpecies(e.itemId))).toBe(false);
  const rolls = Array.from({length:4}, (_,i) => 3 + Math.floor(g.formationRoll(seed,i)*3));
  expect(g.countUnlockedItem(r.nextState,'pet_blood_wolf_wisp')).toBe(rolls[0]+rolls[1]+rolls[2]);
  expect(g.countUnlockedItem(r.nextState,'pet_blood_peng_wisp')).toBe(rolls[3]);
  expect(g.executePetAction(r.nextState, action, {}, seed).nextState).toBe(r.nextState);
});
it('先腾出消耗掉的纳戒格，再检查精血空间，满格部分解灵失败时不消耗', () => {
  let p = stocked();
  p = g.addItem(p, 'starter_1_armor', g.inventoryCapacity(p)-g.occupiedSlots(p)).nextState;
  expect(g.occupiedSlots(p)).toBe(g.inventoryCapacity(p));
  expect(buy(p, 'ape').reason).toBe('inventory_full');
  expect(buy(p, 'ape').nextState).toBe(p);
  const {instanceId} = findPet(p,'wolf');
  const dissolve = (quantity:number) => act(p,{type:'v3DissolveUnbound',stacks:[{instanceId,quantity}]});
  expect(dissolve(1).reason).toBe('inventory_full');
  expect(dissolve(1).nextState).toBe(p);
  expect(dissolve(3).ok).toBe(true);
});
it('灵兽苑已满仍可购入纳戒和解灵，认主失败保留灵兽', () => {
  let p = stocked();
  p = g.addItem(p,'pet_unbound_wolf',g.petCapacity(p.realm.realmId)).nextState;
  const {instanceId} = findPet(p,'wolf');
  for(let i=0; i<g.petCapacity(p.realm.realmId); i++) p=act(p,{type:'v3Bind',instanceId}).nextState;
  expect(act(p,{type:'v3Bind',instanceId}).reason).toBe('pet_bag_full');
  expect(act(p,{type:'v3Bind',instanceId}).nextState).toBe(p);
  expect(buy(p).ok).toBe(true);
  expect(act(p,{type:'v3DissolveUnbound',stacks:[{instanceId,quantity:3}]}).ok).toBe(true);
});
