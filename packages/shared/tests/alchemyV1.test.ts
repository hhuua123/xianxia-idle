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
  expect(receipt.quantity).toBe(0);expect(r.nextState.alchemy!.job!.quantities[0]).toBeGreaterThanOrEqual(8);expect(r.nextState.alchemy!.job!.quantities[0]).toBeLessThanOrEqual(12);
  expect(r.nextState.resources.herb).toBe(p.resources.herb-g.unitsToMicros(800));expect(r.nextState.resources.spiritStone).toBe(p.resources.spiritStone-g.unitsToMicros(100));
  expect(g.countUnlockedItem(r.nextState,'jingpo_2')).toBe(196);expect(g.countUnlockedItem(r.nextState,'lingcao_2')).toBe(180);
  expect(g.replayAction(r.nextState,a,{keyLow:99,keyHigh:99}).nextState).toEqual(r.nextState);
  const reload=JSON.parse(JSON.stringify(r.nextState));expect(g.validPlayerSaveState(reload)).toBe(true);expect(g.replayAction(reload,a,seed).nextState).toEqual(reload);
 });
 it('yield distribution includes all five outcomes without whole-furnace failure',()=>{
  const p=player(),a=action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),counts=[0,0,0,0,0];
  for(let i=0;i<1000;i++){const r=g.replayAction(p,a,{keyLow:i,keyHigh:15});expect(r.ok).toBe(true);counts[r.nextState.alchemy!.job!.quantities[0]-8]++;}
  const expected=[100,200,400,200,100];counts.forEach((n,i)=>expect(Math.abs(n-expected[i])).toBeLessThan(60));
 });
 it('拒绝多炉且不扣材料',()=>{
  const p=player();p.resources.herb=g.unitsToMicros(1600);const r=g.replayAction(p,action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:3}),seed);
  expect(r.ok).toBe(false);expect(r.nextState).toBe(p);expect(g.getAlchemyPlan(p,'foundation_breakthrough')!.max).toBe(1);
 });
 it('full bag rejects before paying, including max-output capacity preflight',()=>{
  let p=player();while(p.inventory.length<g.ITEM_CONFIG.limits.maxEntries)p=g.addItem(p,'gift_sword',1).nextState;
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
  expect(g.computeCombatStats(p).attack-original).toBeCloseTo(14.11274*(1+(g.getSpiritResonance(p)?.bonusRate??0)),8);expect(g.computeCombatStatsWithBreakdown(p,'attack').steps.some(x=>x.kind==='alchemy')).toBe(true);
  const reload=JSON.parse(JSON.stringify(p));expect(g.useCraftedPill(reload,id).nextState).toBe(reload);
  let q=g.addItem(player(),'alchemy_yuanying_health',1).nextState;expect(g.useCraftedPill(q,q.inventory.find(i=>i.itemId==='alchemy_yuanying_health')!.instanceId).ok).toBe(false);
 });
 it('removed bridge recipes reject atomically',()=>{const p=player();for(const realm of ['foundation','jindan','yuanying'])for(const category of ['breakthrough','demon']){const id=realm+'_'+category+'_bridge';expect(g.ALCHEMY.recipes.some(r=>r.id===id)).toBe(false);const r=g.replayAction(p,action(p,{type:'craft',recipeId:id,batches:1}),seed);expect(r).toMatchObject({ok:false,reason:'unknown_recipe'});expect(r.nextState).toBe(p);}});
 it('receipt and state reject malformed persistent counts',()=>{const p=player();p.alchemy!.used.alchemy_foundation_attack=21;expect(g.validPlayerSaveState(p)).toBe(false);});
});

describe('multi-item gifts',()=>{
 it('settles all selected stacks atomically and replay does not charge twice',()=>{
  const p=deepFreeze(player()),items=p.inventory.filter(item=>['lingcao_1','jingpo_1'].includes(item.itemId)).map(item=>({instanceId:item.instanceId,quantity:2}));
  const a=action(p,{type:'giftBatch',profession:'forging',items});
  expect(g.clientActionSchema.safeParse(a).success).toBe(true);
  const result=g.replayAction(p,a,seed);expect(result.ok).toBe(true);
  const value=items.reduce((sum,item)=>sum+g.getItemConfig(p.inventory.find(i=>i.instanceId===item.instanceId)!.itemId)!.sellPrice*item.quantity,0);
  expect(result.nextState.alchemy!.affinity['qingyun:forging']).toBe(value);
  expect(result.nextState.alchemy!.affinity['qingyun:alchemy']).toBeUndefined();
  for(const item of items)expect(result.nextState.inventory.find(i=>i.instanceId===item.instanceId)!.quantity).toBe(p.inventory.find(i=>i.instanceId===item.instanceId)!.quantity-2);
  expect(g.replayAction(result.nextState,a,seed).nextState).toEqual(result.nextState);
  expect(g.validPlayerSaveState(result.nextState)).toBe(true);
 });
 it.each(['locked','missing','excess','duplicate','enhanced','equipped'] as const)('rejects the entire gift for %s without consuming valid items',reason=>{
  const p=player(),first=p.inventory.find(i=>i.itemId==='lingcao_1')!,second=p.inventory.find(i=>i.itemId==='jingpo_1')!;
  const items=[{instanceId:first.instanceId,quantity:1},{instanceId:second.instanceId,quantity:1}];
  if(reason==='locked')second.locked=true;
  if(reason==='missing')items[1].instanceId=999999;
  if(reason==='excess')items[1].quantity=second.quantity+1;
  if(reason==='duplicate')items[1].instanceId=first.instanceId;
  if(reason==='enhanced')second.enhanceLevel=1;
  if(reason==='equipped')p.equipmentSlots.weapon=second;
  const result=g.replayAction(deepFreeze(p),action(p,{type:'giftBatch',profession:'alchemy',items}),seed);
  expect(result.ok).toBe(false);expect(result.nextState).toBe(p);
 });
 it('rejects empty batches and invalid quantities',()=>{
  const p=player();for(const items of [[],[{instanceId:1,quantity:0}],[{instanceId:1,quantity:10000}]])expect(g.clientActionSchema.safeParse(action(p,{type:'giftBatch',profession:'alchemy',items})).success).toBe(false);
 });
});

it('accepts the maximum batch quote through the complete sync schema',()=>{
 const p=player(),items=Array.from({length:500},(_,i)=>({instanceId:Number.MAX_SAFE_INTEGER-i,quantity:9999}));
 const a=action(p,{type:'giftBatch',profession:'alchemy',items});
 expect(a.command.quote.length).toBeGreaterThan(1000);
 expect(g.clientActionSchema.safeParse(a).success).toBe(true);
 expect(g.clientActionSchema.safeParse({...a,command:{...a.command,quote:'x'.repeat(32001)}}).success).toBe(false);
});


describe('timed alchemy and gift cap',()=>{
 it('each furnace takes exactly 15 minutes, resumes from saves and cannot start twice',()=>{
  const p=player(),a=action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1});
  const start=g.replayAction(p,a,seed).nextState,job=start.alchemy!.job!;
  expect(g.countUnlockedItem(start,'pojing_pill_1')).toBe(0);
  expect(start.alchemy!.crafted['1']??0).toBe(0);
  expect(g.replayAction(start,action(start,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),seed)).toMatchObject({ok:false,reason:'alchemy_busy'});
  const almost=g.advanceAlchemyTime(deepFreeze(start),899999);
  expect(almost.alchemy!.job!.delivered).toBe(0);
  const first=g.advanceAlchemyTime(JSON.parse(JSON.stringify(almost)),1);
  expect(g.replayAction(almost,action(almost,{type:'collect'}),seed).ok).toBe(false);
  expect(first.alchemy!.job!.delivered).toBe(0);
  expect(g.advanceAlchemyTime(first,900000)).toEqual(first);
  const collect=action(first,{type:'collect'});
  const all=g.replayAction(first,collect,seed).nextState;
  expect(all.alchemy!.job).toBeNull();
  expect(all.alchemy!.crafted['1']).toBe(job.quantities[0]);
  const receipt=all.alchemy!.lastReceipt!;
  expect(g.countUnlockedItem(first,receipt.itemId!)).toBe(0);
  expect(g.countUnlockedItem(all,receipt.itemId!)).toBe(receipt.quantity);
  expect(g.replayAction(all,collect,seed).nextState).toEqual(all);
  expect(g.replayAction(all,action(all,{type:'collect'}),seed).ok).toBe(false);
  expect(g.validPlayerSaveState(first)).toBe(true);expect(g.validPlayerSaveState(all)).toBe(true);
  expect(g.advanceAlchemyTime(all,900000)).toBe(all);
 });
 it('shared legacy and V3 clocks progress offline and retain completed pills when bag fills',()=>{
  const p=player(),start=g.replayAction(p,action(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1}),seed).nextState;
  expect(g.applyTimeTick(start,900).nextState.alchemy!.job!.elapsedMs).toBe(900000);
  const v3=g.migrateCultivationV3(start,0);
  expect(g.applyCultivationTime(v3,899999).nextState.alchemy!.job!.delivered).toBe(0);
  expect(g.applyCultivationTime(v3,900000).nextState.alchemy!.job!.elapsedMs).toBe(900000);
  let full=start;while(full.inventory.length<g.ITEM_CONFIG.limits.maxEntries)full=g.addItem(full,'gift_sword',1).nextState;
  const blocked=g.advanceAlchemyTime(full,900000);expect(blocked.alchemy!.job!.delivered).toBe(0);expect(blocked.alchemy!.job!.elapsedMs).toBe(900000);
  expect(g.replayAction(blocked,action(blocked,{type:'collect'}),seed).nextState).toBe(blocked);
  const free=g.removeItem(blocked,blocked.inventory[blocked.inventory.length-1].instanceId,1).nextState;
  const done=g.replayAction(free,action(free,{type:'collect'}),seed).nextState;expect(done.alchemy!.job).toBeNull();expect(done.alchemy!.crafted['1']).toBe(start.alchemy!.job!.quantities[0]);
 });
 it.each(['alchemy','forging'] as const)('caps %s gifts and returns excess across multiple stacks',profession=>{
  const p=player(),first=p.inventory.find(i=>i.itemId==='lingcao_1')!,second=p.inventory.find(i=>i.itemId==='jingpo_1')!;
  p.alchemy!.affinity[`qingyun:${profession}`]=4999;
  const intent:g.AlchemyIntent={type:'giftBatch',profession,items:[{instanceId:first.instanceId,quantity:10},{instanceId:second.instanceId,quantity:10}]};
  const a=action(p,intent),r=g.replayAction(deepFreeze(p),a,seed);
  expect(r.ok).toBe(true);expect(r.nextState.alchemy!.affinity[`qingyun:${profession}`]).toBe(5000);
  expect(r.nextState.alchemy!.lastReceipt).toMatchObject({quantity:1,returnedQuantity:19});
  expect(g.countUnlockedItem(r.nextState,first.itemId)).toBe(first.quantity-1);expect(g.countUnlockedItem(r.nextState,second.itemId)).toBe(second.quantity);
  expect(g.replayAction(r.nextState,a,seed).nextState).toEqual(r.nextState);
  const again=g.replayAction(r.nextState,action(r.nextState,intent),seed).nextState;
  expect(again.inventory).toEqual(r.nextState.inventory);expect(again.alchemy!.lastReceipt).toMatchObject({quantity:0,returnedQuantity:20});
 });
 it('rejects corrupt queued jobs',()=>{
  const p=player();p.alchemy!.job={recipeId:'foundation_breakthrough',quantities:[8],elapsedMs:0,delivered:1};expect(g.validAlchemy(p)).toBe(false);
  p.alchemy!.job={recipeId:'foundation_breakthrough',quantities:[8],elapsedMs:-1,delivered:0};expect(g.validAlchemy(p)).toBe(false);
 });
});

it('normalizes historical recognition above the cap without changing inventory or qualifications',()=>{
 const p=player();p.alchemy!.affinity={'qingyun:alchemy':8000,'qingyun:forging':6000};
 const normalized=g.normalizeAlchemy(deepFreeze(p));expect(normalized.alchemy!.affinity).toEqual({'qingyun:alchemy':5000,'qingyun:forging':5000});expect(normalized.inventory).toEqual(p.inventory);expect(normalized.alchemy!.rank).toBe(p.alchemy!.rank);
});

it('练气期不能以赠礼或满认可绕过筑基师承门槛',()=>{
 const p=player(0);
 p.realm.realmId='qi';
 for(const profession of ['alchemy','forging'] as const){
  const gift=action(p,{type:'giftBatch',profession,items:[{instanceId:p.inventory[0].instanceId,quantity:1}]});
  expect(g.replayAction(p,gift,seed)).toMatchObject({ok:false,reason:'alchemy_foundation_required'});
 }
 p.alchemy!.affinity['qingyun:alchemy']=5000;
 expect(g.replayAction(p,action(p,{type:'apprentice'}),seed)).toMatchObject({ok:false,reason:'alchemy_foundation_required'});
});
