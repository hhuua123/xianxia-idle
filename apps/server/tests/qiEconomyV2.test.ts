import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { injectHero } from './accountFixture';
import { expect, it } from 'vitest';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { initialSave, SyncService, privateCultivationSeed } from '../src/services/sync';
import { MemoryLock, MemoryStorage } from './memory';

const start = 1800000000000;
const request = (baseVersion:number,actions:g.ClientAction[]=[],qiRequestId?:string) => ({
  baseVersion,actions,qiRequestId,clientQiV2:2,clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,
  clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,clientTribulationRulesVersion: 1, clientNumericVersion:3,clientCultivationRulesVersion:2,
});
it('HTTP新号在旧开关缺省时直接领新版配置，旧客户端同步零写入',async()=>{
  const db=new MemoryStorage();
  let now=start;
  const app=await buildApp({storage:db,locks:new MemoryLock(),now:()=>now,jwtSecret:'test-only-key-for-qi-economy-v2-http'});
  try {
    const auth=await injectHero(app,{
      clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientQiV2:2,username:'new_qi_v2',password:'fixture-qiv2-password',
    });
    expect(auth.statusCode).toBe(200);
    const {token,user}=auth.json();
    const send=(payload:object)=>app.inject({method:'POST',url:'/api/sync/gongfa-v1',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`},payload});
    const before=await db.getSave(user.id);
    expect(before.state).toMatchObject({spiritQi:0,qiEconomyRulesVersion:2,spiritRoots:{stages:{metal:1,wood:1,water:1,fire:1,earth:1}},qiV2:{rootTested:false,recruited:0}});
    const {clientQiV2:__,...legacy}=request(1);
    expect((await send(legacy)).statusCode).toBe(426);
    expect(await db.getSave(user.id)).toEqual(before);
    now+=4999;
    expect((await send(request(1))).json().state.spiritQi).toBe(0);
    now++;
    expect((await send(request(2))).json().state.spiritQi).toBe(3);
  } finally { await app.close(); }
});
it('第二切点只迁移一次，新招募CAS及同ID历史回执只扣一次',async()=>{
  const db=new MemoryStorage(), locks=new MemoryLock();
  const cut=start+10000;
  let now=cut+5000;
  const srv=new SyncService(db,locks,()=>now,{effectiveAt:start-30000,rulesEffectiveAt:start-20000,qiEffectiveAt:start-10000,qiV2EffectiveAt:cut});
  const old=initialSave(start,start-30000,start-20000,start-10000);
  old.state.resources.food=g.unitsToMicros(480);
  old.state.spiritQi=999;
  const user=(await db.createUser('old_v2','fixture',old))!;
  const before=await db.getSave(user.id);
  const failCommit=db.commit.bind(db);
  db.commit=async()=>false;
  expect((await srv.sync(user.id,request(1))).status).toBe(409);
  expect(db.qiV2Backups.size).toBe(0);
  expect(await db.getSave(user.id)).toEqual(before);
  db.commit=failCommit;
  const migrated=await srv.sync(user.id,request(1));
  expect(migrated.status).toBe(200);
  expect(migrated.body.state.qiEconomyRulesVersion).toBe(2);
  expect(db.qiV2Backups.get(user.id)).toMatchObject({state:before.state,lastSyncAt:start});
  const state=migrated.body.state;
  const recruit=g.withQiActionQuote(state,{kind:'recruitServant',quantity:2});
  const payload=request(2,[recruit],'1d'.repeat(16));
  const pair=await Promise.all([srv.sync(user.id,payload),srv.sync(user.id,payload)]);
  expect(pair.map(x=>x.status).sort()).toEqual([200,423]);
  const initial=pair.find(x=>x.status===200)!;
  now++;
  const replay=await srv.sync(user.id,payload);
  expect(replay.body.actionResults).toEqual(initial.body.actionResults);
  expect(replay.body.state.resources.food).toBe(state.resources.food-g.unitsToMicros(300));
  expect(replay.body.state.qiV2?.recruited).toBe(2);
  expect(db.qiV2Backups.size).toBe(1);
  expect(db.logs).toHaveLength(1);
});

it('server-private cultivation stream matches authoritative gains and stale retries cannot award again',async()=>{
 const db=new MemoryStorage(); let now=start+10000;
 const srv=new SyncService(db,new MemoryLock(),()=>now,{effectiveAt:start-30000,rulesEffectiveAt:start-20000,qiEffectiveAt:start-10000,qiV2EffectiveAt:start});
 const save=initialSave(start,start-30000,start-20000,start-10000,start);
 save.state.realm={realmId:'qi',periodIndex:2,layer:10,cultivationMicro:'0'};
 save.state.lifespan.base=130;
 const user=(await db.createUser('variance','fixture',save))!;
 const expected=g.applyCultivationTime(save.state,10000,undefined,privateCultivationSeed(save.rngSeed));
 const response=await srv.sync(user.id,request(1));
 expect(response.status).toBe(200);
 expect(response.body.state.realm).toEqual(expected.nextState.realm);
 expect(response.body.state.cultivationV3!.randomRound).toBe(2);
 expect(JSON.stringify(response.body)).not.toContain(save.rngSeed);
 expect(JSON.stringify(response.body)).not.toContain('keyLow');
 const committed=await db.getSave(user.id);
 expect((await srv.sync(user.id,request(1))).status).toBe(409);
 expect(await db.getSave(user.id)).toEqual(committed);
});
