import { expect, it } from 'vitest';
import { applyCultivationTime, createInitialPlayerState, migrateCultivationV3, migrateCultivationRulesV2,
  migrateQiEconomyV2, getCultivationProgress, validPlayerSaveState, CULTIVATION_MICROS_PER_POINT } from '../index';
const seed = {keyLow:123, keyHigh:456};
function fresh() {
 const p=migrateQiEconomyV2(migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(),1),1),1,true);
 p.realm={realmId:'qi',periodIndex:2,layer:10,cultivationMicro:'0'}; p.lifespan.base=130; return p;
}
it('200 seeded rounds award actual variable gains inside the quoted range, leaving qi fixed',()=>{
 let p=fresh(); const gains=new Set<string>();
 for(let i=0;i<200;i++) {
   const range=getCultivationProgress(p).perRoundRange;
   const next=applyCultivationTime(p,5000,undefined,seed);
   const gain=BigInt(next.summary.cultivationGainedMicro);
   expect(gain).toBeGreaterThanOrEqual(BigInt(range.minMicro));
   expect(gain).toBeLessThanOrEqual(BigInt(range.maxMicro)+1n);
   expect(next.summary.qiIncome?.produced).toBe(3);
   gains.add(gain.toString()); p=next.nextState;
 }
 expect(gains.size).toBeGreaterThan(100);
 expect(p.cultivationV3!.randomRound).toBe(200);
 expect(validPlayerSaveState(p)).toBe(true);
});
it('partial rounds and JSON reload cannot reroll; long and split settlements are identical',()=>{
 const p=fresh();
 const one=applyCultivationTime(p,123456,undefined,seed).nextState;
 let split=p;
 for(const ms of [1234,3765,1,9999,40801,67656]) split=JSON.parse(JSON.stringify(applyCultivationTime(split,ms,undefined,seed).nextState));
 expect(split.realm).toEqual(one.realm);
 expect(split.cultivationV3).toEqual(one.cultivationV3);
 expect(split.spiritQi).toBe(one.spiritQi);
 const almost=applyCultivationTime(p,4999,undefined,seed).nextState;
 expect(almost.cultivationV3!.randomRound).toBeUndefined();
 expect(almost.realm.cultivationMicro).toBe('0');
 const complete=applyCultivationTime(almost,1,undefined,seed).nextState;
 expect(complete).toEqual(applyCultivationTime(p,5000,undefined,seed).nextState);
});
it('same seed replays; different seeds change outcomes, invalid seeds/counters are rejected',()=>{
 const p=fresh();
 expect(applyCultivationTime(p,10000,undefined,seed)).toEqual(applyCultivationTime(p,10000,undefined,seed));
 expect(applyCultivationTime(p,10000,undefined,{keyLow:321,keyHigh:654}).nextState.realm.cultivationMicro)
   .not.toBe(applyCultivationTime(p,10000,undefined,seed).nextState.realm.cultivationMicro);
 expect(()=>applyCultivationTime(p,5000,undefined,{keyLow:-1,keyHigh:1})).toThrow();
 p.cultivationV3!.randomRound=-1;
 expect(validPlayerSaveState(p)).toBe(false);
});
it('random rounds still traverse small stages with exact ledger conservation',()=>{
 const p=fresh(); p.realm.periodIndex=0; p.realm.layer=9;
 const cost=BigInt(getCultivationProgress(p).nextCostMicro!);
 p.realm.cultivationMicro=(cost-BigInt(CULTIVATION_MICROS_PER_POINT)).toString();
 p.cultivationV3!.ledger.openingMicro=String(p.realm.cultivationMicro);
 const next=applyCultivationTime(p,300000,undefined,seed).nextState;
 expect(next.realm.layer).not.toBe(9);
 expect(validPlayerSaveState(next)).toBe(true);
});
