import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { fetchHero } from './accountFixture';
import {afterEach,beforeEach,it,expect} from 'vitest';
import * as g from '@xianxia/shared';
import type {FastifyInstance} from 'fastify';
import {buildApp} from '../src/app';
import {MemoryStorage,MemoryLock} from './memory';
let app:FastifyInstance,db:MemoryStorage,url:string,token:string,userId:string,now:number;
beforeEach(async()=>{
 now=1800000000000;db=new MemoryStorage();app=await buildApp({storage:db,locks:new MemoryLock(),now:()=>now,jwtSecret:'xuanlu-http-testing-only-012345678901'});url=await app.listen({host:'127.0.0.1',port:0});
 const r=await fetchHero(url,{clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientQiV2:2,username:'xuanlu_hero',password:'xuanlu-fixture-password'});
 expect(r.status).toBe(200);const auth=await r.json() as {token:string;user:{id:string}};token=auth.token;userId=auth.user.id;
 const save=await db.getSave(userId);let p=save.state;p.realm.realmId='jindan';p.realm.layer=10;p.lifespan.base=420;
 for(const slot of g.EQUIPMENT_SLOT_IDS){p=g.addItem(p,`starter_3_${slot}`).nextState;p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;}
 p=g.addItem(p,'tower_token',20).nextState;save.state=p;db.saves.set(userId,save);
});
afterEach(async()=>{await app.close();});
async function send(version:number,actions:g.ClientAction[],id:string){
 const r=await fetch(url+'/api/sync/gongfa-v1',{method:'POST',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,clientQiV2:2,clientNumericVersion:3,clientCultivationRulesVersion:2,clientTribulationRulesVersion:1,baseVersion:version,actions,qiRequestId:id})});
 return {status:r.status,body:await r.json() as g.SyncResponse};
}
it('HTTP挑战、扫荡真实落库，断线后同请求重试不重复发奖或扣费',async()=>{
 let save=await db.getSave(userId);const challenge:g.ClientAction={kind:'world',command:{type:'xuanluChallenge',floor:1,actionId:1}};
 const first=await send(save.version,[challenge],'1'.repeat(32));expect(first.status,JSON.stringify(first.body)).toBe(200);expect(first.body.actionResults[0]).toMatchObject({source:'xuanlu',won:true,floor:1});
 let committed=await db.getSave(userId);expect(g.getXuanluState(committed.state).maxFloor).toBe(1);expect(committed.state.stamina.current).toBe(save.state.stamina.current-1);
 expect((await send(save.version,[challenge],'1'.repeat(32))).body.actionResults).toEqual(first.body.actionResults);expect(await db.getSave(userId)).toEqual(committed);
 save=committed;const sweep:g.ClientAction={kind:'world',command:{type:'xuanluSweep',floors:1,dayKey:save.state.stamina.lastResetDayKey,actionId:2}};
 const swept=await send(save.version,[sweep],'2'.repeat(32));expect(swept.status,JSON.stringify(swept.body)).toBe(200);committed=await db.getSave(userId);
 expect(g.countUnlockedItem(committed.state,'tower_token')).toBe(19);expect(committed.state.stamina).toEqual(save.state.stamina);
 expect((await send(save.version,[sweep],'2'.repeat(32))).body.actionResults).toEqual(swept.body.actionResults);expect(await db.getSave(userId)).toEqual(committed);
 const again:g.ClientAction={kind:'world',command:{type:'xuanluSweep',floors:1,dayKey:save.state.stamina.lastResetDayKey,actionId:3}};
 expect((await send(committed.version,[again],'3'.repeat(32))).status).toBe(409);expect(await db.getSave(userId)).toEqual(committed);expect(db.flags).toHaveLength(0);
 now+=86400000;const nextDay:g.ClientAction={kind:'world',command:{type:'xuanluSweep',floors:1,dayKey:g.getMapDayKey(Math.floor(now/1000)),actionId:3}};
 expect((await send(committed.version,[nextDay],'4'.repeat(32))).status).toBe(200);expect(g.getXuanluState((await db.getSave(userId)).state).maxFloor).toBe(1);
});
it('旧actionId、未通层和伪造日期返回冲突，数据库与令牌不变',async()=>{
 const before=await db.getSave(userId);
 const commands:g.ClientAction[]=[{kind:'world',command:{type:'xuanluChallenge',floor:2,actionId:1}},{kind:'world',command:{type:'xuanluChallenge',floor:1,actionId:2}},{kind:'world',command:{type:'xuanluSweep',floors:1,dayKey:0,actionId:1}}];
 for(const [i,a] of commands.entries()){expect((await send(before.version,[a],String(i+5).repeat(32))).status).toBe(409);expect(await db.getSave(userId)).toEqual(before);}
});
it('随机挑战和扫荡不能放在批次中间来窥探后回滚随机结果',async()=>{
 const before=await db.getSave(userId);
 for(const command of [{type:'xuanluChallenge',floor:1,actionId:1},{type:'xuanluSweep',floors:1,dayKey:before.state.stamina.lastResetDayKey,actionId:1}] as const){
  const r=await send(before.version,[{kind:'world',command},{kind:'equipTitle',titleId:'missing'}],'a'.repeat(32));expect(r.status).toBe(422);expect(await db.getSave(userId)).toEqual(before);
 }
});
it('双窗口同版本不同意图，先挑战成功后旧扫荡冲突，不扣令也不消耗扫荡资格',async()=>{
 const save=await db.getSave(userId);let p=save.state;
 for(let floor=1;floor<=5;floor++){const r=g.challengeXuanlu(p,floor,floor,{keyLow:12,keyHigh:34});expect(r.detail?.won).toBe(true);p=r.nextState;}
 save.state=p;db.saves.set(userId,save);
 const challenge:g.ClientAction={kind:'world',command:{type:'xuanluChallenge',floor:6,actionId:6}};
 const a=await send(save.version,[challenge],'b'.repeat(32));expect(a.status).toBe(200);
 const sweep:g.ClientAction={kind:'world',command:{type:'xuanluSweep',floors:5,actionId:6,dayKey:p.stamina.lastResetDayKey}};
 const b=await send(save.version,[sweep],'c'.repeat(32));expect(b.status).toBe(409);
 expect(g.getXuanluState(b.body.state).lastReceipt).toMatchObject({kind:'challenge',floor:6,actionId:6});
 expect(g.getXuanluState(b.body.state).sweepDay).toBe(-1);expect(g.countUnlockedItem(b.body.state,'tower_token')).toBe(20);
});
