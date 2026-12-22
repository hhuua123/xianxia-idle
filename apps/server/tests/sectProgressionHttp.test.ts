import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { fetchHero } from './accountFixture';
import {afterEach,beforeEach,expect,it} from 'vitest';
import * as g from '@xianxia/shared';
import type {FastifyInstance} from 'fastify';
import {buildApp} from '../src/app';
import {MemoryStorage,MemoryLock} from './memory';
let app:FastifyInstance,db:MemoryStorage,url:string,token:string,userId:string,now:number;
const stamp=1_800_000_000_000;
beforeEach(async()=>{
 now=stamp;db=new MemoryStorage();app=await buildApp({storage:db,locks:new MemoryLock(),now:()=>now,jwtSecret:'sect-progression-http-testing-only-0123456789'});url=await app.listen({host:'127.0.0.1',port:0});
 const r=await fetchHero(url,{clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientQiV2:2,username:'sect_hero',password:'sect-fixture-password'});
 expect(r.status).toBe(200);const auth=await r.json() as {token:string;user:{id:string}};token=auth.token;userId=auth.user.id;
 const save=await db.getSave(userId);let p=save.state;p.realm.realmId='foundation';p.lifespan.base=220;p=g.joinSect(p,'qingyun').nextState;p.resources.spiritStone=g.unitsToMicros(100000);p.sect.contribution=10000;
 p=g.addItem(p,'pojing_pill_2',3).nextState;save.state=p;db.saves.set(userId,save);
});
afterEach(async()=>{await app.close();});
async function send(baseVersion:number,action:g.ClientAction,id:string){const r=await fetch(url+'/api/sync/gongfa-v1',{method:'POST',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,clientQiV2:2,clientNumericVersion:3,clientCultivationRulesVersion:2,clientTribulationRulesVersion:1,baseVersion,actions:[action],qiRequestId:id})});return{status:r.status,body:await r.json() as g.SyncResponse};}
it('HTTP闭关、工具与悬赏真实落库；相同请求ID的重试只结算一次',async()=>{
 for(const [n,action] of ([
  {kind:'sect',command:{type:'retreat'}},
  {kind:'sect',command:{type:'buyWorkshopTool',profession:'alchemy',itemId:'qingyang_furnace'}},
  {kind:'sect',command:{type:'bounty',bountyId:'foundation_pill'}},
 ] satisfies g.ClientAction[]).entries()) {
  const before=await db.getSave(userId),id=String(n+1).repeat(32),r=await send(before.version,action,id);
  expect(r.status,JSON.stringify(r.body)).toBe(200);expect(g.validPlayerSaveState(r.body.state)).toBe(true);
  const committed=await db.getSave(userId),retry=await send(before.version,action,id);
  expect(retry.status,JSON.stringify(retry.body)).toBe(200);expect(await db.getSave(userId)).toEqual(committed);
  if(n===0){expect(committed.state.cultivationV3!.ledger.retreatMicro).toBe(g.getSectRetreatPlan(before.state).gainMicro);expect(committed.state.age).toBe(before.state.age);}
  if(n===1)expect(before.state.resources.spiritStone-committed.state.resources.spiritStone).toBe(g.unitsToMicros(2400));
  if(n===2)expect(committed.state.sect.contribution-before.state.sect.contribution).toBe(150);
 }
 expect(db.flags).toHaveLength(0);
});
it('闭关令走权威物品消耗和修为账本，重复请求不再扣物品',async()=>{
 let save=await db.getSave(userId);save.state=g.addItem(save.state,'retreat_2h',2).nextState;db.saves.set(userId,save);
 const entry=save.state.inventory.find(i=>i.itemId==='retreat_2h')!,a:g.ClientAction={kind:'growth',command:{type:'usePill',instanceId:entry.instanceId}};
 const r=await send(save.version,a,'4'.repeat(32));expect(r.status,JSON.stringify(r.body)).toBe(200);expect(g.countUnlockedItem(r.body.state,'retreat_2h')).toBe(1);
 const committed=await db.getSave(userId);expect((await send(save.version,a,'4'.repeat(32))).status).toBe(200);expect(await db.getSave(userId)).toEqual(committed);
});
it('自然结算使修为余量不足时409且零风控，不扣闭关次数或闭关令',async()=>{
 const save=await db.getSave(userId),p=save.state,gain=BigInt(g.getSectRetreatPlan(p).gainMicro),cap=BigInt(g.getCultivationPeriodCapPoints(p))*BigInt(g.CULTIVATION_MICROS_PER_POINT);
 p.realm.cultivationMicro=(cap-gain).toString();p.cultivationV3!.ledger.openingMicro=p.realm.cultivationMicro;
 expect(g.validPlayerSaveState(p)).toBe(true);expect(g.getSectRetreatPlan(p).reason).toBeNull();db.saves.set(userId,save);now+=5000;
 const before=structuredClone(save),r=await send(save.version,{kind:'sect',command:{type:'retreat'}},'5'.repeat(32));
 expect(r.status,JSON.stringify(r.body)).toBe(409);expect(await db.getSave(userId)).toEqual(before);expect(db.flags).toHaveLength(0);
});
it('炼器HTTP正常拒绝不记作弊，已提交回执丢失后同ID重试不重复扣材料',async()=>{
 const save=await db.getSave(userId);let p=save.state;
 p.forging={...g.freshForging(),apprenticed:true,rank:1,manualRanks:[1]};
 p.caveFacilityLevels.mine=7;p.resources.iron=g.unitsToMicros(800);save.state=p;db.saves.set(userId,save);
 const intent:g.ForgingIntent={type:'craft',recipeId:'foundation_weapon'};
 const action:g.ClientAction={kind:'growth',command:{type:'forging',intent,actionId:1,quote:g.forgingQuote(p,intent)}};
 const rejected=await send(save.version,action,'6'.repeat(32));expect(rejected.status,JSON.stringify(rejected.body)).toBe(409);expect(db.flags).toHaveLength(0);expect(await db.getSave(userId)).toEqual(save);
 p=g.addItem(p,'yaogu_2',4).nextState;save.state=p;db.saves.set(userId,save);
 const noCore=await send(save.version,action,'8'.repeat(32));expect(noCore.status).toBe(409);expect(await db.getSave(userId)).toEqual(save);
 p=g.addItem(p,'yaodan_2',1).nextState;p=g.addItem(p,'forge_weapon_core',1).nextState;save.state=p;db.saves.set(userId,save);
 const first=await send(save.version,action,'7'.repeat(32));expect(first.status,JSON.stringify(first.body)).toBe(200);
 const committed=await db.getSave(userId);expect(g.countUnlockedItem(committed.state,'yaogu_2')).toBe(0);expect(g.countUnlockedItem(committed.state,'yaodan_2')).toBe(0);expect(committed.state.resources.iron).toBe(0);
 expect(committed.state.inventory.filter(i=>i.itemId==='commerce_foundation_weapon')).toHaveLength(0);expect(committed.state.forging!.job!.remainingMs).toBe(5000);
 const recovered=await send(save.version,action,'7'.repeat(32));expect(recovered.status,JSON.stringify(recovered.body)).toBe(200);expect(await db.getSave(userId)).toEqual(committed);expect(recovered.body.actionResults).toEqual(first.body.actionResults);expect(db.flags).toHaveLength(0);
 now+=5000;const change:g.ForgingIntent={type:'setFurnace',furnace:'public'};const done=await send(committed.version,{kind:'growth',command:{type:'forging',intent:change,actionId:2,quote:g.forgingQuote(committed.state,change)}},'9'.repeat(32));expect(done.status,JSON.stringify(done.body)).toBe(200);expect(done.body.state.forging!.job).toBeNull();expect(done.body.state.inventory.filter(i=>i.itemId==='commerce_foundation_weapon')).toHaveLength(1);
});
it('V4物资与问鼎扫荡失回执可按同ID恢复，跨日重置，旧俸禄关闭',async()=>{
 let save=await db.getSave(userId);save.state.trials.wendingMaxFloor=10;db.saves.set(userId,save);
 for(const [n,action]of ([{kind:'growth',command:{type:'buySupply',itemId:'tower_token',quantity:10}},{kind:'world',command:{type:'towerSweep',floors:10}}] satisfies g.ClientAction[]).entries()){
  save=await db.getSave(userId);const id=String(n+10).repeat(16),first=await send(save.version,action,id);expect(first.status,JSON.stringify(first.body)).toBe(200);
  const committed=await db.getSave(userId),retry=await send(save.version,action,id);expect(retry.status,JSON.stringify(retry.body)).toBe(200);expect(retry.body.actionResults).toEqual(first.body.actionResults);expect(await db.getSave(userId)).toEqual(committed);
 }
 save=await db.getSave(userId);expect(g.getWendingDailyFloor(save.state)).toBe(10);expect(g.countUnlockedItem(save.state,'tower_token')).toBe(0);
 expect((await send(save.version,{kind:'world',command:{type:'towerSalary'}},'e'.repeat(32))).status).toBe(409);expect(db.flags).toHaveLength(0);
});
it('V4自动历练真实扣精力不扣令，重试不双结；随机打造和自动历练不能位于批次中途',async()=>{
 let save=await db.getSave(userId),p=save.state;p.realm.realmId='yuanying';p.lifespan.base=700;p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin={exploration:30,bossDefeated:true,claimedMilestones:[]};save.state=p;db.saves.set(userId,save);
 const action:g.ClientAction={kind:'map',command:{type:'autoRun',realmId:'qingshilin'}},first=await send(save.version,action,'f'.repeat(32));expect(first.status,JSON.stringify(first.body)).toBe(200);
 const committed=await db.getSave(userId);expect(committed.state.stamina.current).toBe(save.state.stamina.current-1);expect((await send(save.version,action,'f'.repeat(32))).status).toBe(200);expect(await db.getSave(userId)).toEqual(committed);
 const intent:g.ForgingIntent={type:'craft',recipeId:'foundation_weapon'};
 for(const random of [action,{kind:'growth',command:{type:'forging',intent,actionId:1,quote:g.forgingQuote(committed.state,intent)}}] satisfies g.ClientAction[]){
  const r=await fetch(url+'/api/sync/gongfa-v1',{method:'POST',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,clientQiV2:2,clientNumericVersion:3,clientCultivationRulesVersion:2,clientTribulationRulesVersion:1,baseVersion:committed.version,actions:[random,{kind:'world',command:{type:'towerSweep',floors:1}}]})});
  const body=await r.json();expect(r.status,JSON.stringify(body)).toBe(422);expect(db.flags.at(-1)?.reason).toBe('random_action_must_be_last');expect(await db.getSave(userId)).toEqual(committed);
 }
});

it('大比发奖后同一报名请求重试只返回原回执，不重发灵石和道具', async () => {
  const before = await db.getSave(userId);
  const action: g.ClientAction = {kind:'sect', command:{type:'tournament', scope:'sect', track:'foundation'}};
  const id = '9'.repeat(32);
  const result = await send(before.version, action, id);
  expect(result.status).toBe(200);
  const committed = await db.getSave(userId);
  const prize = committed.state.sect.tournaments!.sect!.prize!;
  expect(committed.state.resources.spiritStone - before.state.resources.spiritStone).toBe(g.unitsToMicros(prize.stones));
  for (const item of prize.items) {
    expect(g.countUnlockedItem(committed.state,item.itemId) - g.countUnlockedItem(before.state,item.itemId)).toBe(item.quantity);
  }
  const retry = await send(before.version, action, id);
  expect(retry.status).toBe(200);
  expect(retry.body.actionResults).toEqual(result.body.actionResults);
  const repeat = await send(committed.version, action, '8'.repeat(32));
  // A different id is an unauthorized second entry, not a transport retry.
  expect(repeat.status).toBe(422);
  expect(await db.getSave(userId)).toEqual(committed);
});

it('深度闭关由服务器结算，断线重取首战，同一层换请求号也不能重打',async()=>{
  const save=await db.getSave(userId);
  save.state.realm.realmId='jindan';
  save.state.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  save.state=g.advanceSectDay(save.state,stamp/1000);
  db.saves.set(userId,save);
  const action={kind:'sect',command:{type:'deepRetreat',day:save.state.sect.dayIndex,floor:1}} as const;
  const id='a'.repeat(32);
  const first=await send(save.version,action,id);
  expect(first.status,JSON.stringify(first.body).slice(0,200)).toBe(200);
  const stored=await db.getSave(userId);
  expect(stored.state.sect.deepRetreat?.floor).toBe(1);
  expect(stored.state.sect.deepRetreat?.report.roster).toHaveLength(2);
  const retry=await send(save.version,action,id);
  expect(retry.status).toBe(200);
  expect(retry.body.state.sect.deepRetreat).toEqual(stored.state.sect.deepRetreat);
  expect((await send(stored.version,action,'b'.repeat(32))).status).toBe(409);
  expect((await db.getSave(userId)).state).toEqual(stored.state);
});
