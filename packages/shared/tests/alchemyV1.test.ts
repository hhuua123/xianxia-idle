import { describe,it,expect } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
const seed={keyLow:30,keyHigh:41};
function player(rank=1) {
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;
 p.alchemy={...g.freshAlchemy(),learnedRecipes:['foundation_breakthrough'],rank,apprenticed:rank>0};
 p.resources.herb=g.unitsToMicros(100000);p.resources.spiritStone=g.unitsToMicros(100000);
 for(const id of ['lingcao_1','jingpo_1','lingcao_2','jingpo_2','yaodan_2','yaorou_2'])p=g.addItem(p,id,200).nextState;
 return p;
}
function action(p:g.PlayerState,intent:g.AlchemyIntent) {return {kind:'growth' as const,command:{type:'alchemy' as const,intent,actionId:g.getAlchemy(p).actionId+1,quote:g.alchemyQuote(p,intent)}};}
describe('alchemy V1 atomic authoritative contracts',()=>{
 it('old saves without alchemy remain valid and unchanged by queries',()=>{const p=g.createInitialPlayerState(),copy=structuredClone(p);expect(g.validPlayerSaveState(p)).toBe(true);expect(g.getAlchemy(p).rank).toBe(0);g.alchemyBonuses(p);expect(p).toEqual(copy);});
 it('blocks unqualified, missing resources, locks and malformed commands without mutation',()=>{
  const p=player(0);expect(g.replayAction(p,action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),seed).nextState).toBe(p);
  const q=player();q.inventory.find(i=>i.itemId==='jingpo_2')!.locked=true;const before=structuredClone(q);expect(g.replayAction(q,action(q,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),seed).ok).toBe(false);expect(q).toEqual(before);
  expect(g.clientActionSchema.safeParse({...action(q,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),command:{...action(q,{type:'craft',recipeId:'foundation_breakthrough',batches:1}).command,roll:0}}).success).toBe(false);
 });
 it('ten-dose costs are fixed, yields 8..12; replaying a committed action does not double consume',()=>{
  const p=deepFreeze(player()),a=action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),r=g.replayAction(p,a,seed);
  expect(r.ok).toBe(true);expect(r).toEqual(g.replayAction(p,a,seed));const receipt=r.nextState.alchemy!.lastReceipt!;
  expect(receipt.quantity).toBeGreaterThanOrEqual(8);expect(receipt.quantity).toBeLessThanOrEqual(12);
  expect(r.nextState.resources.herb).toBe(p.resources.herb-g.unitsToMicros(800));expect(r.nextState.resources.spiritStone).toBe(p.resources.spiritStone-g.unitsToMicros(100));
  expect(g.countUnlockedItem(r.nextState,'jingpo_2')).toBe(196);expect(g.countUnlockedItem(r.nextState,'lingcao_2')).toBe(180);
  expect(g.replayAction(r.nextState,a,{keyLow:99,keyHigh:99}).nextState).toEqual(r.nextState);
  const reload=JSON.parse(JSON.stringify(r.nextState));expect(g.validPlayerSaveState(reload)).toBe(true);expect(g.replayAction(reload,a,seed).nextState).toEqual(reload);
 });
 it('yield distribution includes all five outcomes without whole-furnace failure',()=>{
  const p=player(),a=action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),counts=[0,0,0,0,0];
  for(let i=0;i<1000;i++){const r=g.replayAction(p,a,{keyLow:i,keyHigh:15});expect(r.ok).toBe(true);counts[r.nextState.alchemy!.lastReceipt!.quantity-8]++;}
  const expected=[100,200,400,200,100];counts.forEach((n,i)=>expect(Math.abs(n-expected[i])).toBeLessThan(60));
 });
 it('batch stops after affordable furnaces and reports exact retained quantity',()=>{
  const p=player();p.resources.herb=g.unitsToMicros(1600);const r=g.replayAction(p,action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:3}),seed);
  expect(r.ok).toBe(true);expect(r.nextState.alchemy!.lastReceipt).toMatchObject({batches:2,stopReason:'alchemy_herb_missing'});expect(r.nextState.resources.herb).toBe(0);
 });
 it('full bag rejects before paying, including max-output capacity preflight',()=>{
  let p=player();while(p.inventory.length<500)p=g.addItem(p,'gift_sword',1).nextState;
  const result=g.replayAction(p,action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),seed);expect(result.ok).toBe(false);expect(result.nextState).toBe(p);
 });
 it('apprenticeship and exams require real thresholds, forging affinity is separate',()=>{
  let p=player(0);p.alchemy!.affinity['qingyun:forging']=5000;
  expect(g.replayAction(p,action(p,{type:'apprentice'}),seed).ok).toBe(false);
  p.alchemy!.affinity['qingyun:alchemy']=5000;p=g.replayAction(p,action(p,{type:'apprentice'}),seed).nextState;
  expect(g.replayAction(p,action(p,{type:'examine',answers:[0,0,0]}),seed).ok).toBe(false);
  p=g.replayAction(p,action(p,{type:'examine',answers:[1,2,0]}),seed).nextState;expect(p.alchemy!.rank).toBe(1);
  expect(g.alchemyPromotion(p).ready).toBe(false);p.alchemy!.crafted['1']=60;p.alchemy!.categories['1']=['breakthrough','pet'];expect(g.alchemyPromotion(p).ready).toBe(true);
  p=g.replayAction(p,action(p,{type:'examine',answers:[1,2,0]}),seed).nextState;expect(p.alchemy!.rank).toBe(2);
 });
 it('yuanying waives only gift requirement, not exams',()=>{const p=player(0);p.realm.realmId='yuanying';const r=g.replayAction(p,action(p,{type:'apprentice'}),seed);expect(r.ok).toBe(true);expect(r.nextState.alchemy).toMatchObject({rank:0,apprenticed:true});});
 it('attribute pills use actual shared stats, cap 20 across reload and reject early use',()=>{
  let p=g.addItem(player(),'alchemy_foundation_attack',21).nextState;p.skills.originSkillId=null;const original=g.computeCombatStats(p).attack,id=p.inventory.find(i=>i.itemId==='alchemy_foundation_attack')!.instanceId;
  for(let i=0;i<20;i++){const r=g.useCraftedPill(p,id);expect(r.ok).toBe(true);p=r.nextState;}
  expect(g.computeCombatStats(p).attack-original).toBeCloseTo(7.2*(1+(g.getSpiritResonance(p)?.bonusRate??0)),8);expect(g.computeCombatStatsWithBreakdown(p,'attack').steps.some(x=>x.kind==='alchemy')).toBe(true);
  const reload=JSON.parse(JSON.stringify(p));expect(g.useCraftedPill(reload,id).nextState).toBe(reload);
  let q=g.addItem(player(),'alchemy_yuanying_health',1).nextState;expect(g.useCraftedPill(q,q.inventory.find(i=>i.itemId==='alchemy_yuanying_health')!.instanceId).ok).toBe(false);
 });
 it('removed bridge recipes reject atomically',()=>{const p=player();for(const realm of ['foundation','jindan','yuanying'])for(const category of ['breakthrough','demon']){const id=realm+'_'+category+'_bridge';expect(g.ALCHEMY.recipes.some(r=>r.id===id)).toBe(false);const r=g.replayAction(p,action(p,{type:'craft',recipeId:id,batches:1}),seed);expect(r).toMatchObject({ok:false,reason:'unknown_recipe'});expect(r.nextState).toBe(p);}});
 it('receipt and state reject malformed persistent counts',()=>{const p=player();p.alchemy!.used.alchemy_foundation_attack=21;expect(g.validPlayerSaveState(p)).toBe(false);});
});
