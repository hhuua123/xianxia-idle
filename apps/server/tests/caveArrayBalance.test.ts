import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { fetchHero } from './accountFixture';
import {it,expect} from 'vitest';
import * as g from '@xianxia/shared';
import {buildApp} from '../src/app';
import {initialSave} from '../src/services/sync';
import {MemoryLock,MemoryStorage} from './memory';
const now=1800000000000;
const request=(baseVersion:number,actions:g.ClientAction[]=[],qiRequestId?:string)=>({baseVersion,actions,qiRequestId,
 clientQiV2:2,clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,
 clientTribulationRulesVersion:1,clientNumericVersion:3,clientCultivationRulesVersion:2});
it('real HTTP: new array cost is authoritative and receipt/idempotency include stones; failures and CAS are atomic',async()=>{
 const db=new MemoryStorage();
 const app=await buildApp({storage:db,locks:new MemoryLock(),now:()=>now,jwtSecret:'joint-economy-fixture-secret-only'});
 await app.listen({host:'127.0.0.1',port:0});
 const url=app.listeningOrigin;
 try {
  const auth=await fetchHero(url,{
   username:'joint_http',password:'joint-fixture-password',clientQiV2:2,clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION});
  expect(auth.status).toBe(200);const {token,user}=await auth.json() as {token:string;user:{id:string}};
  expect(await (await fetch(`${url}/health`)).json()).toMatchObject({qiSyncProtocol:g.QI_SYNC_PROTOCOL});
  const seed=initialSave(now,now-30000,now-20000,now-10000,now);
  seed.state=g.enableManualTribulation(seed.state);
  seed.state.realm={...seed.state.realm,realmId:'qi',periodIndex:0,layer:1};seed.state.lifespan.base=130;
  seed.state.resources={...seed.state.resources,wood:g.unitsToMicros(96),iron:g.unitsToMicros(84),herb:g.unitsToMicros(84),spiritStone:g.unitsToMicros(419)};
  db.saves.set(user.id,{...seed,userId:user.id});
  const send=async(payload:object)=>{
   const response=await fetch(`${url}/api/sync/gongfa-v1`,{method:'POST',headers:{ 'x-game-rules': currentRules,'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify(payload)});
   return {status:response.status,body:await response.json() as g.SyncResponse};
  };
  const action=g.withQiActionQuote(seed.state,{kind:'upgradeArray'});
  const before=await db.getSave(user.id);
  const insufficient=await send(request(1,[action],'aa'.repeat(16)));
  expect(insufficient.status).toBe(409);expect(insufficient.body.qiQuoteRefresh).toBe(true);
  expect(db.flags).toHaveLength(0);
  expect(await db.getSave(user.id)).toEqual(before);
  db.saves.get(user.id)!.state.resources.spiritStone+=g.unitsToMicros(1);
  const funded=await db.getSave(user.id),commit=db.commit.bind(db);
  db.commit=async()=>false;
  // Tracked transactions keep the original request recoverable on a failed CAS.
  expect((await send(request(1,[action],'bb'.repeat(16)))).status).toBe(423);
  expect(await db.getSave(user.id)).toEqual(funded);expect(db.logs).toHaveLength(0);
  db.commit=commit;
  const body=request(1,[action],'cc'.repeat(16));const paid=await send(body);
  expect(paid.status).toBe(200);
  expect(paid.body.state.resources).toMatchObject({wood:0,iron:0,herb:0,spiritStone:0});
  expect(paid.body.actionResults).toEqual([expect.objectContaining({fromLevel:1,toLevel:2,cost:{wood:96,iron:84,herb:84,spiritStone:420}})]);
  expect(paid.body.version).toBe(2);
  const retry=await send(body);expect(retry.status).toBe(200);expect(retry.body.actionResults).toEqual(paid.body.actionResults);
  expect(retry.body.version).toBe(2);expect(db.logs).toHaveLength(1);
  const store=db.saves.get(user.id)!;
  store.state.realm={...store.state.realm,realmId:'foundation',periodIndex:0,layer:1};store.state.lifespan.base=220;
  store.state.spiritArrayLevel=20;store.state.spiritQi=4;store.state.qiV2!.pool='1000';
  const transfer=request(2,[g.withQiActionQuote(store.state,{kind:'withdrawQi',from:'pool',resource:'qi',amount:450})],'dd'.repeat(16));
  const result=await send(transfer);expect(result.status).toBe(200);
  expect(result.body.actionResults).toEqual([expect.objectContaining({transferred:450})]);
  expect(result.body.state.spiritQi).toBe(454);expect(result.body.state.qiV2!.pool).toBe('550');
  const recovered=await send(transfer);expect(recovered.status).toBe(200);
  expect(recovered.body.state.spiritQi).toBe(454);expect(recovered.body.state.qiV2!.pool).toBe('550');
  expect(db.logs).toHaveLength(2);
 } finally {await app.close();}
});
