import {describe,it,expect} from 'vitest';
import * as g from '../index';
import {deepFreeze} from './deepFreeze';
const seed={keyLow:12,keyHigh:34};
function fixture(){let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=220;p=g.joinSect(p,'qingyun').nextState;p.forging={...g.freshForging(),rank:1,apprenticed:true};p.resources.iron=g.unitsToMicros(10000);p.resources.spiritStone=g.unitsToMicros(10000);for(const m of g.FORGING.recipes[0].materials)p=g.addItem(p,m.itemId,m.quantity*2).nextState;return p;}
function command(p:g.PlayerState,intent:g.ForgingIntent){return {intent,actionId:g.getForging(p).actionId+1,quote:g.forgingQuote(p,intent)};}
describe('five-second forging',()=>{
 it('pays once, reserves a deterministic item and delivers only after 5000ms across reload',()=>{
  const p=deepFreeze(fixture()),c=command(p,{type:'craft',recipeId:g.FORGING.recipes[0].id}),start=g.executeForging(p,c,seed);
  expect(start.ok).toBe(true);const job=start.nextState.forging!.job!;
  expect(g.validPlayerSaveState(start.nextState)).toBe(true);expect(start.nextState.inventory.some(i=>i.instanceId===job.instanceId)).toBe(false);
  expect(g.executeForging(start.nextState,c,seed).nextState).toEqual(start.nextState);
  const waiting=g.advanceForgingTime(deepFreeze(start.nextState),4999);expect(waiting.forging!.job!.remainingMs).toBe(1);
  const done=g.advanceForgingTime(JSON.parse(JSON.stringify(waiting)),1);
  expect(done.forging!.job).toBeNull();expect(done.inventory.find(i=>i.instanceId===job.instanceId)?.forgedRolls).toEqual(job.rolls);
  expect(done.forging!.crafted['1']).toContain('weapon');expect(g.validPlayerSaveState(done)).toBe(true);
  expect(done).toEqual(g.advanceForgingTime(start.nextState,5000));expect(g.advanceForgingTime(done,5000)).toBe(done);
  expect(g.executeForging(done,c,seed).nextState).toEqual(done);
 });
 it('blocks another craft or furnace change while active, retains output in a full bag',()=>{
  const p=fixture(),start=g.executeForging(p,command(p,{type:'craft',recipeId:g.FORGING.recipes[0].id}),seed).nextState;
  for(const intent of [{type:'craft',recipeId:g.FORGING.recipes[0].id},{type:'setFurnace',furnace:'public'}] satisfies g.ForgingIntent[])expect(g.executeForging(start,command(start,intent),seed)).toMatchObject({ok:false,reason:'forging_busy',nextState:start});
  let full=start;while(full.inventory.length<g.ITEM_CONFIG.limits.maxEntries)full=g.addItem(full,'gift_sword',1).nextState;
  const ready=g.advanceForgingTime(full,5000);expect(ready.forging!.job!.remainingMs).toBe(0);expect(ready.forging!.crafted['1']).toBeUndefined();
  const free=g.removeItem(ready,ready.inventory.at(-1)!.instanceId,1).nextState;expect(g.advanceForgingTime(free,0).forging!.job).toBeNull();
 });
 it('shared legacy and V3 clocks advance forging and validate saved jobs',()=>{
  const p=fixture(),start=g.executeForging(p,command(p,{type:'craft',recipeId:g.FORGING.recipes[0].id}),seed).nextState;
  expect(g.applyTimeTick(start,4).nextState.forging!.job!.remainingMs).toBe(1000);expect(g.applyTimeTick(start,5).nextState.forging!.job).toBeNull();
  const v3=g.migrateCultivationV3(start,0);expect(g.applyCultivationTime(v3,5000).nextState.forging!.job).toBeNull();
  const bad=structuredClone(start);bad.forging!.job!.rolls.attack=12001;expect(g.validForging(bad)).toBe(false);
 });
 it('switches owned/public furnace authoritatively and preserves the existing owned-tool default',()=>{
  let p=fixture();expect(g.executeForging(p,command(p,{type:'setFurnace',furnace:'owned'}),seed).ok).toBe(false);
  p=g.addItem(p,'xuanhuo_cauldron',1).nextState;const discounted=g.getForgingPlan(p,g.FORGING.recipes[0].id)!.rent;
  const c=command(p,{type:'setFurnace',furnace:'public'});const publicState=g.executeForging(p,c,seed).nextState;
  expect(g.getForgingPlan(publicState,g.FORGING.recipes[0].id)!.rent).toBeGreaterThan(discounted);expect(g.executeForging(publicState,c,seed).nextState).toEqual(publicState);
  const owned=g.executeForging(publicState,command(publicState,{type:'setFurnace',furnace:'owned'}),seed).nextState;expect(g.getForgingPlan(owned,g.FORGING.recipes[0].id)!.rent).toBe(discounted);
 });
});

it('delivers the final reservable instance ID without allocating another ID',()=>{
 const p=fixture();p.inventoryNextId=Number.MAX_SAFE_INTEGER-1;
 const start=g.executeForging(p,command(p,{type:'craft',recipeId:g.FORGING.recipes[0].id}),seed).nextState;
 const done=g.advanceForgingTime(start,5000);expect(done.forging!.job).toBeNull();expect(done.inventoryNextId).toBe(Number.MAX_SAFE_INTEGER);expect(done.inventory.at(-1)!.instanceId).toBe(Number.MAX_SAFE_INTEGER-1);expect(g.validInventoryState(done)).toBe(true);
});
it('rejects primitive forged job state',()=>{for(const job of [false,0,'']){const p=fixture();const bad=JSON.parse(JSON.stringify({...p,forging:{...p.forging,job}}));expect(g.validForging(bad)).toBe(false);}});

it('rejects jobs that disagree with their authoritative craft receipt',()=>{
 const p=fixture(),start=g.executeForging(p,command(p,{type:'craft',recipeId:g.FORGING.recipes[0].id}),seed).nextState;
 const wrongId=structuredClone(start);wrongId.forging!.lastReceipt!.instanceId=1;expect(g.validForging(wrongId)).toBe(false);
 const wrongRecipe=structuredClone(start);wrongRecipe.forging!.job!.recipeId='jindan_weapon';expect(g.validForging(wrongRecipe)).toBe(false);
});

it('未拜师不能提前扣费学习器道心得',()=>{
 const p=fixture();
 p.forging=g.freshForging();
 expect(g.executeForging(p,command(p,{type:'buyManual',rank:1}),seed)).toMatchObject({ok:false,reason:'forging_apprentice_required',nextState:p});
});
