import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { injectHero } from './accountFixture';
import {beforeEach,afterEach,it,expect} from 'vitest';
import type {FastifyInstance} from 'fastify';
import * as g from '@xianxia/shared';
import {buildApp} from '../src/app';
import {MemoryStorage,MemoryLock} from './memory';
let app:FastifyInstance,db:MemoryStorage,token:string,userId:string,now:number,day:number;
beforeEach(async()=>{now=1800000000000;day=g.getMapDayKey(Math.floor(now/1000));db=new MemoryStorage();app=await buildApp({storage:db,locks:new MemoryLock(),jwtSecret:'secret-realms-tests-01234567890123456789',now:()=>now});const r=await injectHero(app,{clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,username:'secret_realms',password:'correct-horse-battery'});expect(r.statusCode).toBe(200);token=r.json().token;userId=r.json().user.id;const save=await db.getSave(userId);save.state.realm={...save.state.realm,realmId:'yuanying',periodIndex:0,layer:1};save.state.lifespan.base=g.getRealmConfig('yuanying').baseLifespan;db.saves.set(userId,save);});
afterEach(async()=>{await app.close();});
const send=(baseVersion:number,action:g.ClientAction,id:string)=>app.inject({method:'POST',url:'/api/sync',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`},payload:{baseVersion,actions:[action],qiRequestId:id.repeat(32),clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION}});
it('妖塔布雷只保存在服务器，普通响应、冲突、恢复回执均不泄露；重放不会重开',async()=>{
 const start:g.ClientAction={kind:'dailyRealm',command:{type:'towerStart',floor:1,day,serial:1}};
 expect((await send(1,start,'a')).statusCode).toBe(200);
 const reveal:g.ClientAction={kind:'dailyRealm',command:{type:'reveal',cell:24,day,serial:2}};
 const response=await send(2,reveal,'b');expect(response.statusCode,response.body).toBe(200);
 const privateBoard=(await db.getSave(userId)).state.dailyRealms!.board!;expect(privateBoard.mines).toHaveLength(5);expect(response.json().state.dailyRealms.board.mines).toBeUndefined();expect(response.body).not.toContain('"mines"');
 const restored=await send(2,reveal,'b');expect(restored.statusCode).toBe(200);expect(restored.body).not.toContain('"mines"');expect((await db.getSave(userId)).version).toBe(3);
 const conflict=await send(2,reveal,'c');expect(conflict.statusCode).toBe(409);expect(conflict.body).not.toContain('"mines"');
 const safe=privateBoard.cells.findIndex((v,i)=>v===-2&&!privateBoard.mines!.includes(i));
 expect((await send(3,{kind:'dailyRealm',command:{type:'reveal',cell:safe,day,serial:3}},'d')).statusCode).toBe(200);
});
it('并发挑战只结算一次；跨日旧请求拒绝，新日可再挑战',async()=>{
 const action:g.ClientAction={kind:'dailyRealm',command:{type:'challenge',realmId:'ice',floor:1,day,serial:1}};
 const both=await Promise.all([send(1,action,'a'),send(1,action,'b')]);expect(both.filter(r=>r.statusCode===200)).toHaveLength(1);expect(both.filter(r=>r.statusCode===409)).toHaveLength(1);
 const p=(await db.getSave(userId)).state;expect(p.dailyRealms!.cleared.ice).toBe(1);expect(g.resourceUnits(p.resources.spiritStone)).toBe(150);
 now+=86400000;expect((await send(2,{kind:'dailyRealm',command:{type:'challenge',realmId:'ice',floor:2,day,serial:2}},'c')).statusCode).toBe(409);
 expect((await send(2,{kind:'dailyRealm',command:{type:'challenge',realmId:'ice',floor:1,day:day+1,serial:2}},'d')).statusCode).toBe(200);
});
it('强化请求使用服务端随机并保留幂等请求身份，重复恢复不二次消耗',async()=>{
 const save=await db.getSave(userId);let p=g.addItem(save.state,'gift_sword').nextState;p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;p=g.addItem(p,'secret_sha_pearl',2).nextState;p.resources.spiritStone=g.unitsToMicros(1000);save.state=p;db.saves.set(userId,save);
 const action:g.ClientAction={kind:'growth',command:{type:'enhance',slot:'weapon'}};const first=await send(1,action,'a');expect(first.statusCode,first.body).toBe(200);expect(first.json().actionResults[0].success).toBe(true);
 const retry=await send(1,action,'a');expect(retry.statusCode).toBe(200);expect(retry.json().state.equipmentSlots.weapon.enhanceLevel).toBe(1);expect(g.countUnlockedItem(retry.json().state,'secret_sha_pearl')).toBe(1);expect((await db.getSave(userId)).nonce).toBe(1n);
});
it('越过本期上限、旧装备和过期序号不结算，突破重试不重复扣款',async()=>{
 const save=await db.getSave(userId);
 let p=g.addItem(save.state,'gift_sword').nextState;
 p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;
 const gear=p.equipmentSlots.weapon!;
 gear.enhanceLevel=10;
 p=g.addItem(p,'secret_immortal_wood',3).nextState;
 p.resources.spiritStone=g.unitsToMicros(10000);
 p.enhancementPity={weapon:9};
 save.state=p;db.saves.set(userId,save);
 const request=(level:number,serial:number,instanceId=gear.instanceId):g.ClientAction=>({
   kind:'growth',command:{type:'enhance',slot:'weapon',quote:{instanceId,level,serial}},
 });
 expect((await send(1,request(10,0,gear.instanceId+1),'a')).statusCode).toBe(409);
 expect((await send(1,request(10,1),'b')).statusCode).toBe(409);
 const action=request(10,0);
 const result=await send(1,action,'c');
 expect(result.statusCode,result.body).toBe(200);
 expect(result.json().actionResults[0]).toMatchObject({success:true,level:11});
 expect((await send(1,action,'c')).statusCode).toBe(200);
 expect((await send(2,request(11,1),'d')).statusCode).toBe(409);
 const current=await db.getSave(userId);
 expect(current.version).toBe(2);
 expect(g.countUnlockedItem(current.state,'secret_immortal_wood')).toBe(2);
 expect(current.state.resources.spiritStone).toBe(g.unitsToMicros(10000-2420));
});
it('单境两次重置由服务端计价，断线补领回执不重复扣费',async()=>{
 const save=await db.getSave(userId);
 save.state.resources.spiritStone=g.unitsToMicros(2000);
 save.state.immortalFate=5;
 db.saves.set(userId,save);
 const challenge=(serial:number):g.ClientAction=>({kind:'dailyRealm',command:{type:'challenge',realmId:'ice',floor:1,day,serial}});
 const reset=(serial:number,resetNo:number):g.ClientAction=>({kind:'dailyRealm',command:{type:'reset',realmId:'ice',day,serial,resetNo}});
 expect((await send(1,challenge(1),'a')).statusCode).toBe(200);
 for(const [n,key] of [[1,'b'],[2,'d']] as const){
   const serial=n*2;
   const response=await send(serial,reset(serial,n),key);
   expect(response.statusCode,response.body).toBe(200);
   const current=await db.getSave(userId);
   expect(current.state.dailyRealms?.cleared.ice).toBe(0);
   expect(current.state.immortalFate).toBe(n===1?5:0);
   expect(g.resourceUnits(current.state.resources.spiritStone)).toBe(n*150);
   expect((await send(serial,reset(serial,n),key)).statusCode).toBe(200);
   expect(await db.getSave(userId)).toEqual(current);
   expect((await send(serial+1,challenge(serial+1),n===1?'c':'e')).statusCode).toBe(200);
 }
 expect((await send(6,reset(6,1),'f')).statusCode).toBe(409);
 expect((await db.getSave(userId)).state.dailyRealms?.cleared.ice).toBe(1);
});
it('法宝秘境扫荡按本日进度结算，不能越层、伪造奖励或重复领奖',async()=>{
 const save=await db.getSave(userId);
 save.state.resources.spiritStone=g.unitsToMicros(2000);
 db.saves.set(userId,save);
 for(const floor of [1,2,3]){
   const r=await send(floor,{kind:'dailyRealm',command:{type:'challenge',realmId:'ice',day,serial:floor,floor}},'abc'[floor-1]);
   expect(r.statusCode).toBe(200);
 }
 expect((await send(4,{kind:'dailyRealm',command:{type:'reset',realmId:'ice',day,serial:4,resetNo:1}},'d')).statusCode).toBe(200);
 const command={type:'sweep',realmId:'ice',day,serial:5,from:1,floor:3} as const;
 const action={kind:'dailyRealm',command} as const;
 expect((await send(5,{...action,command:{...command,floor:6}},'e')).statusCode).toBe(409);
 expect(g.clientActionSchema.safeParse({...action,command:{...command,reward:{spiritStones:9999}}}).success).toBe(false);
 const received=await send(5,action,'f');
 expect(received.statusCode,received.body).toBe(200);
 expect(received.json().actionResults[0]).toMatchObject({sweepFrom:1,floor:3,reward:{spiritStones:400}});
 const committed=await db.getSave(userId);
 expect(g.resourceUnits(committed.state.resources.spiritStone)).toBe(800);
 expect(g.countUnlockedItem(committed.state,'secret_ice_soul')).toBe(2);
 expect((await send(5,action,'f')).json().actionResults).toEqual(received.json().actionResults);
 expect((await send(6,{...action,command:{...command,serial:6}},'a')).statusCode).toBe(409);
 expect(await db.getSave(userId)).toEqual(committed);
});
