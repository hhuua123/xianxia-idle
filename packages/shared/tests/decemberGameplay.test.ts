import {it,expect} from 'vitest';
import * as g from '../index';
const fresh=()=>g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),1),1),1,true));
it('batch recruitment charges each escalating price and rejects entire unaffordable or invalid batch',()=>{
 const p=fresh();p.caveFacilityLevels.farm=15;p.resources.food=g.unitsToMicros(2000);
 const before=structuredClone(p);
 const result=g.recruitCaveServant(p,3);
 expect(result).toMatchObject({ok:true,detail:{cost:600,quantity:3,owned:13}});
 expect(g.getServantRecruitPlan(p).maxQuantity).toBe(5);
 expect(result.nextState.resources.food).toBe(g.unitsToMicros(1400));
 expect(result.nextState.qiV2!.recruited).toBe(3);
 let single=p;for(let i=0;i<3;i++)single=g.recruitCaveServant(single).nextState;
 expect(result.nextState).toEqual(single);expect(p).toEqual(before);
 for(const n of [0,-1,1.5,Infinity,1001,20]) expect(g.recruitCaveServant(p,n).nextState).toBe(p);
 const a=g.withQiActionQuote(p,{kind:'recruitServant',quantity:3});
 expect(g.clientActionSchema.parse(a)).toEqual(a);
 expect(g.replayAction(p,a,{keyLow:1,keyHigh:2}).nextState).toEqual(result.nextState);
 expect(g.replayAction(p,{...a,quantity:2} as g.ClientAction,{keyLow:1,keyHigh:2}).ok).toBe(false);
});
it('three, six, nine thunder failures add five percentage points to certainty and success clears pity',()=>{
 for(const [periodIndex,layer] of [[0,1],[0,10],[2,10]]) {
  const p=fresh();p.realm={realmId:'qi',periodIndex,layer,cultivationMicro:'0'};p.lifespan.base=130;
  const cost=BigInt(g.getCultivationLayer(p.realm,2).nextCostPoints!)*BigInt(g.CULTIVATION_MICROS_PER_POINT);
  p.realm.cultivationMicro=(cost*100n).toString();p.cultivationV3!.ledger.openingMicro=p.realm.cultivationMicro;
  let current=p;const base=g.getTribulationPlan(p)!.baseRate;
  for(let i=0;i<20;i++) {
   expect(g.getTribulationPlan(current)!.successRate).toBeCloseTo(Math.min(1,base+i*.05));
   const result=g.attemptRealmBreakthrough(current,{authoritativeRoll:.999999});
   expect(result.ok).toBe(true);
   if(result.detail?.kind==='realm-tribulation'&&result.detail.success){expect(result.nextState.breakthroughFailCount).toBe(0);break;}
   current=result.nextState;current.tribulation!.weaknessRemainingMs=0;
   expect(current.breakthroughFailCount).toBe(i+1);
  }
 }
});
it('encounter awards exact one percent, preserves ledger after JSON, caps overflow and rejects duplicate',()=>{
 const p=fresh();p.encounter.pending=[{instanceId:1,encounterId:'star',triggeredAtElapsedSeconds:0}];
 const expected=BigInt(g.getCultivationLayer(p.realm,2).nextCostPoints!)*BigInt(g.CULTIVATION_MICROS_PER_POINT)/100n;
 const r=g.resolveEncounterChoice(p,1,0,1);expect(r.ok).toBe(true);
 expect(BigInt(r.detail!.cultivationGainedMicro)).toBe(expected);
 expect(r.nextState.cultivationV3!.ledger.encounterMicro).toBe(expected.toString());
 expect(g.validPlayerSaveState(JSON.parse(JSON.stringify(r.nextState)))).toBe(true);
 expect(g.resolveEncounterChoice(r.nextState,1,0,1).nextState).toBe(r.nextState);
 const cap=BigInt(g.getCultivationPeriodCapPoints(p))*BigInt(g.CULTIVATION_MICROS_PER_POINT);
 p.realm.cultivationMicro=(cap-1n).toString();p.cultivationV3!.ledger.openingMicro=p.realm.cultivationMicro;
 const capped=g.resolveEncounterChoice(p,1,1,1);expect(capped.detail!.cultivationGainedMicro).toBe(1);
 expect(capped.nextState.realm.cultivationMicro).toBe(cap.toString());expect(g.validPlayerSaveState(capped.nextState)).toBe(true);
});

it('recruit pricing crosses the escalating-price ceiling without restarting prices',()=>{
 const p=fresh();p.qiV2!.recruited=28;p.caveFacilityLevels.farm=15;p.resources.food=g.unitsToMicros(10000);
 const plan=g.getServantRecruitPlan(p,3);expect(plan.cost).toBe(2900+3000+3000);expect(plan.maxQuantity).toBe(3);
 const r=g.recruitCaveServant(p,3);expect(r.ok).toBe(true);expect(g.validPlayerSaveState(r.nextState)).toBe(true);
});
