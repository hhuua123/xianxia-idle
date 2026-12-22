import { describe,expect,it } from 'vitest';
import * as g from '../index';
const make = (realmId:g.RealmId='qi',periodIndex=0,layer=1) => {
  const p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),1),1));
  p.realm={realmId,periodIndex,layer,cultivationMicro:'0'};
  p.lifespan.base=g.getRealmConfig(realmId).baseLifespan;
  const step=g.getCultivationLayer(p.realm,2);
  p.realm.cultivationMicro=(BigInt(step.nextCostPoints ?? '100')*BigInt(g.CULTIVATION_MICROS_PER_POINT)*2n).toString();
  p.cultivationV3!.ledger.openingMicro=p.realm.cultivationMicro;
  return p;
};
const rates=[['qi',[95,94,93],[80,79],70],['foundation',[90,88,86],[75,73],60],
  ['jindan',[79,76,73,70,67],[65,62,59,56],48],['yuanying',[63,59,55,51,47],[52,48,44,40],32]] as const;
describe('XLSX whole-encounter probabilities and manual gates',()=>{
 for(const [realm,layers,periods,major] of rates) for(let period=0;period<layers.length;period++) for(let layer=1;layer<=10;layer++) {
  it(`${realm}:${period}:${layer} uses source-period probability and exactly one next node`,()=>{
   const p=make(realm,period,layer),plan=g.getTribulationPlan(p);
   if(realm==='yuanying' && period===4 && layer===10) {
    expect(plan).toBeNull();expect(g.getBreakthroughStatus(p).reason).toBe('terminal_realm');return;
   }
   const percent=layer<10?layers[period]:period<layers.length-1?periods[period]:major;
   expect(plan?.baseRate).toBe(percent/100);
   expect(plan?.thunderCount).toBe(layer<10?3:period<layers.length-1?6:9);
   const frozen=structuredClone(p);
   let candidate=p;
   if(plan?.gate==='realm')candidate=g.addItem(p,plan.demonPillId!,10).nextState;
   const success=g.attemptRealmBreakthrough(candidate,{authoritativeRoll:percent/100-0.000001,demonPillCount:plan?.gate==='realm'?10:0});
   expect(success.ok).toBe(true);expect(success.detail).toMatchObject({success:true,successRate:percent/100});
   expect(success.nextState.realm).toMatchObject(plan!.target);
   expect(BigInt(success.nextState.realm.cultivationMicro)).toBe(BigInt(p.realm.cultivationMicro)-BigInt(plan!.costMicro));
   const fail=g.attemptRealmBreakthrough(p,{authoritativeRoll:percent/100});
   expect(fail.detail).toMatchObject({success:false});
   expect(fail.nextState.realm).toMatchObject({realmId:realm,periodIndex:period,layer});
   const protectedHere = realm === 'yuanying';
   expect(plan?.protectedBySoul).toBe(protectedHere);
   if (protectedHere) {
     expect(fail.nextState.realm.cultivationMicro).toBe(p.realm.cultivationMicro);
     expect(fail.nextState.tribulation).toMatchObject({escaped:true,weaknessRemainingMs:0});
   }
   const unprotected = protectedHere ? g.attemptRealmBreakthrough(fail.nextState,{authoritativeRoll:.99}) : fail;
   expect(unprotected.detail).toMatchObject({success:false});
   expect(BigInt(unprotected.nextState.realm.cultivationMicro)).toBe(BigInt(p.realm.cultivationMicro)-BigInt(plan!.costMicro)/5n);
   expect(unprotected.nextState.tribulation?.weaknessRemainingMs).toBe(600000);
   expect(fail.nextState.injury.active).toBe(false);
   expect(p).toEqual(frozen);
   expect(g.validPlayerSaveState(success.nextState)).toBe(true);
   expect(g.validPlayerSaveState(fail.nextState)).toBe(true);
  });
 }
 it('formal layers never auto-advance, keep accruing to period cap; long/split settlement agrees',()=>{
  const p=make();const before=structuredClone(p);
  const one=g.applyCultivationTime(p,86400000).nextState;
  let split=p;for(let i=0;i<24;i++) split=g.applyCultivationTime(split,3600000).nextState;
  expect(one.realm).toEqual(split.realm);expect(one.cultivationV3).toEqual(split.cultivationV3);
  expect(one.realm).toMatchObject({realmId:'qi',periodIndex:0,layer:1});
  expect(one.realm.cultivationMicro).toBe((BigInt(g.getCultivationPeriodCapPoints(p))*BigInt(g.CULTIVATION_MICROS_PER_POINT)).toString());
  expect(BigInt(one.cultivationV3!.ledger.lostMicro)).toBeGreaterThan(0n);
  expect(p).toEqual(before);
 });
 it('cooldown survives JSON reload, cannot be bypassed by either action, expires exactly at 600000ms',()=>{
  const p=g.attemptRealmBreakthrough(make(),{authoritativeRoll:0.999}).nextState;
  const reload=JSON.parse(JSON.stringify(p));expect(g.validPlayerSaveState(reload)).toBe(true);
  const early=g.applyCultivationTime(reload,599999).nextState;
  expect(early.tribulation?.weaknessRemainingMs).toBe(1);
  expect(g.attemptRealmBreakthrough(early,{authoritativeRoll:0})).toMatchObject({ok:false,nextState:early,reason:'tribulation_weakness'});
  expect(g.attemptMidStageBreakthrough(early).ok).toBe(false);
  const ready=g.applyCultivationTime(early,1).nextState;
  expect(g.attemptRealmBreakthrough(ready,{authoritativeRoll:0}).detail).toMatchObject({success:true});
  expect(g.applyCultivationTime(reload,172800000).nextState.tribulation?.weaknessRemainingMs).toBe(0);
 });
 it('exact fifth of required amount, not wallet; old period action/pills/invalid random cannot bypass',()=>{
  for(const layer of [1,10]) {
   const p=make('qi',0,layer);const copy=structuredClone(p);
   expect(g.attemptMidStageBreakthrough(p).ok).toBe(false);
   for(const roll of [undefined,NaN,-1,1,Infinity]) expect(g.attemptRealmBreakthrough(p,roll===undefined?undefined:{authoritativeRoll:roll}).ok).toBe(false);
   expect(g.attemptRealmBreakthrough(p,{authoritativeRoll:0,pillCount:1}).reason).toBe('pill_missing');
   expect(g.attemptRealmBreakthrough(p,{authoritativeRoll:0,pillCount:7}).reason).toBe('invalid_pill_for_realm');
   expect(p).toEqual(copy);
  }
 });
 it('migration is idempotent and preserves inventory, current progress, injury and all assets',()=>{
  const modern=make();delete modern.tribulation;modern.injury={active:true,healAtAge:18};
  const original=structuredClone(modern);const next=g.enableManualTribulation(modern);
  const {tribulation,...rest}=next;expect(rest).toEqual(original);expect(g.enableManualTribulation(next)).toBe(next);
  expect(g.validPlayerSaveState({...next,tribulation:{version:1,weaknessRemainingMs:-1}})).toBe(false);
  expect(g.validPlayerSaveState({...next,tribulation:{version:1,weaknessRemainingMs:600001}})).toBe(false);
 });
 it('four tutorial confirmations stay guaranteed and pill-free, root test remains required and free once',()=>{
  let p=make('mortal');expect(g.attemptRealmBreakthrough(p).reason).toBe('spirit_roots_untested');
  p=g.testSpiritRoots(p,1,2).nextState;expect(g.testSpiritRoots(p,1,2).ok).toBe(false);
  for(let i=0;i<4;i++) {
   const cost=BigInt(g.getCultivationLayer(p.realm,2).nextCostPoints!)*BigInt(g.CULTIVATION_MICROS_PER_POINT);
   p.realm.cultivationMicro=cost.toString();p.cultivationV3!.ledger.openingMicro=(cost+BigInt(p.cultivationV3!.ledger.spentMicro)).toString();
   expect(g.getTribulationPlan(p)).toBeNull();
   const r=g.getBreakthroughStatus(p).kind==='mid-stage'?g.attemptMidStageBreakthrough(p):g.attemptRealmBreakthrough(p);
   expect(r.ok).toBe(true);p=r.nextState;expect(p.realm.layer).toBe(1);
  }
  expect(p.realm).toMatchObject({realmId:'qi',periodIndex:0,layer:1});
 });
});

it('心魔120%至70%真实多种子战斗；双方无宠，丹药只扣一次，失败不双罚',()=>{
 for(const count of [0,4,10])for(let seed=0;seed<20;seed++){
  let p=make('qi',2,10);p=g.addItem(p,'alchemy_foundation_demon',10).nextState;p=g.addItem(p,'pojing_pill_1',3).nextState;
  const plan=g.getTribulationPlan(p,3,count)!;const r=g.attemptRealmBreakthrough(p,{authoritativeRoll:0,pillCount:3,demonPillCount:count,battleSeed:{keyLow:seed,keyHigh:55}});
  expect(r.ok).toBe(true);if(!r.ok||!r.detail||!('success' in r.detail))throw new Error('missing realm result');expect(r.detail!.demonStrength).toBeCloseTo(1.2-count*.05);expect(r.detail!.demonBattle!.logs.length).toBeGreaterThan(0);expect(r.detail!.demonBattle!.totalRounds).toBeLessThanOrEqual(30);
  expect(g.countUnlockedItem(r.nextState,'alchemy_foundation_demon')).toBe(10-count);expect(g.countUnlockedItem(r.nextState,'pojing_pill_1')).toBe(0);
  expect(BigInt(p.realm.cultivationMicro)-BigInt(r.nextState.realm.cultivationMicro)).toBe(BigInt(r.detail!.success?plan.costMicro:plan.failureLossMicro));
  if(!r.detail!.success){expect(r.nextState.breakthroughFailCount).toBe(p.breakthroughFailCount+1);expect(r.nextState.tribulation!.weaknessRemainingMs).toBe(600000);}
  expect(g.validPlayerSaveState(JSON.parse(JSON.stringify(r.nextState)))).toBe(true);
 }
});

it.each([
 ['foundation',2,'alchemy_foundation_demon','alchemy_jindan_demon'],
 ['jindan',4,'alchemy_jindan_demon','alchemy_yuanying_demon'],
] as const)('%s 大境界突破识别并消耗本境界心魔丹，排除下一境界和锁定库存', (realm,period,itemId,nextItemId)=>{
 let p=make(realm,period,10);
 p=g.addItem(p,itemId,4).nextState;
 p=g.addItem(p,nextItemId,7).nextState;
 expect(g.getTribulationPlan(p,0,3)).toMatchObject({demonPillId:itemId,demonPillsAvailable:4,demonStrength:1.05});
 const before=structuredClone(p);
 const result=g.attemptRealmBreakthrough(p,{authoritativeRoll:0.99,demonPillCount:3});
 expect(result.ok).toBe(true);
 expect(g.countUnlockedItem(result.nextState,itemId)).toBe(1);
 expect(g.countUnlockedItem(result.nextState,nextItemId)).toBe(7);
 expect(p).toEqual(before);
 p.inventory.find(x=>x.itemId===itemId)!.locked=true;
 expect(g.getTribulationPlan(p)?.demonPillsAvailable).toBe(0);
 const rejected=g.attemptRealmBreakthrough(p,{authoritativeRoll:0,demonPillCount:1});
 expect(rejected).toMatchObject({ok:false,reason:'pill_missing'});
 expect(rejected.nextState).toBe(p);
});

it.each([
 ['qi',2,'pojing_pill_1','pojing_pill_2'],
 ['foundation',2,'pojing_pill_2','pojing_pill_3'],
 ['jindan',4,'pojing_pill_3','pojing_pill_4'],
] as const)('%s major breakthrough consumes only the source-realm pill', (realm,period,current,next)=>{
 let p=make(realm,period,10);p=g.addItem(p,current,3).nextState;p=g.addItem(p,next,9).nextState;
 expect(g.getTribulationPlan(p,1)).toMatchObject({pillId:current,pillsAvailable:3});
 const r=g.attemptRealmBreakthrough(p,{authoritativeRoll:0.99,pillCount:1});expect(r.ok).toBe(true);
 expect(g.countUnlockedItem(r.nextState,current)).toBe(2);expect(g.countUnlockedItem(r.nextState,next)).toBe(9);
 const locked=structuredClone(p);locked.inventory.find(i=>i.itemId===current)!.locked=true;
 expect(g.getTribulationPlan(locked,1)?.pillsAvailable).toBe(0);expect(g.attemptRealmBreakthrough(locked,{authoritativeRoll:0,pillCount:1}).nextState).toBe(locked);
});
