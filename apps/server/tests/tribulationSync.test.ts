import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { injectHero } from './accountFixture';
import { expect,it } from 'vitest';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { MemoryStorage,MemoryLock } from './memory';
import { privateActionSeed } from '../src/services/sync';
const stamp=1800000000000;
it('HTTP authoritative manual gate: version barrier, one roll/write, exact penalty, cooldown and retry isolation',async()=>{
 const db=new MemoryStorage();let now=stamp;
 const app=await buildApp({storage:db,locks:new MemoryLock(),now:()=>now,jwtSecret:'tribulation-fixture-private-secret-long-enough'});
 try {
  const auth=await injectHero(app,{username:'tribulation_fixture',password:'fixture-password-long',clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientQiV2:2});
  expect(auth.statusCode).toBe(200);const {token,user}=auth.json();
  const send=(payload:object)=>app.inject({method:'POST',url:'/api/sync/gongfa-v1',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`},payload});
  const payload=(baseVersion:number,actions:g.ClientAction[]=[])=>({baseVersion,actions,clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:1,clientQiV2:2,clientNumericVersion:3,clientCultivationRulesVersion:2,clientTribulationRulesVersion:1});
  let save=await db.getSave(user.id);
  save.state.realm={realmId:'qi',periodIndex:0,layer:1,cultivationMicro:'0'};save.state.lifespan.base=130;
  const cost=BigInt(g.getTribulationPlan(save.state)!.costMicro);
  save.state.realm.cultivationMicro=(cost*3n).toString();save.state.cultivationV3!.ledger.openingMicro=save.state.realm.cultivationMicro;
  save.rngSeed='01'.repeat(32);
  while(true){const seed=privateActionSeed(save.rngSeed,save.nonce+1n);if(g.keyedUniform(seed.keyLow,seed.keyHigh,0)>=0.95)break;save.nonce++;}
  db.saves.set(user.id,structuredClone(save));
  const {clientTribulationRulesVersion:_,...old}=payload(1);
  expect((await send(old)).statusCode).toBe(426);expect(await db.getSave(user.id)).toEqual(save);expect(db.flags).toHaveLength(0);
  expect((await send(payload(1,[{kind:'midBreakthrough'}]))).statusCode).toBe(422);expect(await db.getSave(user.id)).toEqual(save);
  const request=payload(1,[{kind:'realmBreakthrough'}]);
  const pair=await Promise.all([send(request),send(request)]);
  expect(pair.filter(r=>r.statusCode===200)).toHaveLength(1);
  const response=pair.find(r=>r.statusCode===200)!.json();
  expect(response.actionResults[0]).toMatchObject({success:false,gate:'layer',thunderCount:3,consumedCultivationMicro:(cost/5n).toString()});
  expect(response.state.realm.cultivationMicro).toBe((cost*3n-cost/5n).toString());
  expect(response.state.tribulation).toEqual({version:1,weaknessRemainingMs:600000});
  expect(response.actionResults[0].roll).toBeGreaterThanOrEqual(0.95);expect(JSON.stringify(response)).not.toContain(save.rngSeed);
  save=await db.getSave(user.id);expect(save.version).toBe(2);expect(db.logs).toHaveLength(1);
  expect((await send(request)).statusCode).toBe(409);expect(await db.getSave(user.id)).toEqual(save);
  now+=599999;
  expect((await send(payload(2,[{kind:'realmBreakthrough'}]))).statusCode).toBe(422);
  expect(await db.getSave(user.id)).toEqual(save);
  now++;
  const ready=await send(payload(2));expect(ready.statusCode).toBe(200);expect(ready.json().state.tribulation.weaknessRemainingMs).toBe(0);
  expect(ready.json().state.realm).toMatchObject({layer:1,periodIndex:0});
  // Follow actual next server roll. Only this explicit action may promote; no chain-auto advancement.
  const nextSeed=privateActionSeed(save.rngSeed,save.nonce+1n);
  const expected=g.keyedUniform(nextSeed.keyLow,nextSeed.keyHigh,0)<0.95;
  const promoted=await send(payload(3,[{kind:'realmBreakthrough'}]));expect(promoted.statusCode).toBe(200);
  expect(promoted.json().actionResults[0].success).toBe(expected);
  expect(promoted.json().state.realm.layer).toBe(expected?2:1);
  expect(db.logs).toHaveLength(2);
 } finally {await app.close();}
});
it('old modern save activates through empty sync, preserves balances and rejects pending old breakthrough',async()=>{
 const db=new MemoryStorage();const app=await buildApp({storage:db,locks:new MemoryLock(),now:()=>stamp,jwtSecret:'tribulation-fixture-migration-private-key'});
 try{
  const auth=await injectHero(app,{username:'tribulation_old',password:'fixture-password-long',clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientQiV2:2});
  const {token,user}=auth.json();const save=await db.getSave(user.id);delete save.state.tribulation;db.saves.set(user.id,structuredClone(save));
  const payload={baseVersion:1,actions:[] as g.ClientAction[],clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:1,clientQiV2:2,clientNumericVersion:3,clientCultivationRulesVersion:2,clientTribulationRulesVersion:1};
  const send=(body:object)=>app.inject({method:'POST',url:'/api/sync/gongfa-v1',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`},payload:body});
  expect((await send({...payload,actions:[{kind:'realmBreakthrough'}]})).statusCode).toBe(409);
  expect(await db.getSave(user.id)).toEqual(save);
  const r=await send(payload);expect(r.statusCode).toBe(200);expect(r.json().state.tribulation).toEqual({version:1,weaknessRemainingMs:0});
  expect(r.json().state.realm).toEqual(save.state.realm);expect(r.json().state.resources).toEqual(save.state.resources);
 }finally{await app.close();}
});
