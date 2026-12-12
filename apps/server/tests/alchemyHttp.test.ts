import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { fetchHero } from './accountFixture';
import {afterEach,beforeEach,expect,it} from 'vitest';
import * as g from '@xianxia/shared';
import type {FastifyInstance} from 'fastify';
import {buildApp} from '../src/app';
import {MemoryStorage,MemoryLock} from './memory';
let app:FastifyInstance,db:MemoryStorage,url:string,token:string,userId:string;
beforeEach(async()=>{
 db=new MemoryStorage();app=await buildApp({storage:db,locks:new MemoryLock(),now:()=>1800000000000,jwtSecret:'alchemy-http-testing-only-012345678901'});url=await app.listen({host:'127.0.0.1',port:0});
 const r=await fetchHero(url,{clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,username:'alchemy_hero',password:'alchemy-test-password'});
 expect(r.status).toBe(200);const auth=await r.json() as {token:string;user:{id:string}};token=auth.token;userId=auth.user.id;
 const save=await db.getSave(userId);let p=save.state;p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p.alchemy={...g.freshAlchemy(),learnedRecipes:['foundation_breakthrough'],rank:1,apprenticed:true};p.resources.herb=g.unitsToMicros(6000);p.resources.spiritStone=g.unitsToMicros(10000);
 for(const id of ['lingcao_2','jingpo_2'])p=g.addItem(p,id,100).nextState;save.state=p;db.saves.set(userId,save);
});
afterEach(async()=>{await app.close();});
async function send(baseVersion:number,action:g.ClientAction,qiRequestId:string){const r=await fetch(url+'/api/sync',{method:'POST',headers:{ 'x-game-rules': currentRules,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,baseVersion,actions:[action],qiRequestId})});return {status:r.status,body:await r.json() as g.SyncResponse};}
it('HTTP authoritative furnace commits once, recovers exact receipt and rejects an unrelated stale request',async()=>{
 const before=await db.getSave(userId),intent={type:'craft' as const,recipeId:'foundation_breakthrough',batches:1};const action:g.ClientAction={kind:'growth',command:{type:'alchemy',intent,actionId:1,quote:g.alchemyQuote(before.state,intent)}};
 const r=await send(before.version,action,'1'.repeat(32));expect(r.status,JSON.stringify(r.body)).toBe(200);expect(r.body.actionResults[0]).toMatchObject({kind:'alchemy',actionId:1,batches:1});expect(r.body.qiActionCommit).toEqual({requestId:'1'.repeat(32),version:before.version+1});
 const committed=await db.getSave(userId);expect(committed.state.resources.herb).toBe(before.state.resources.herb-g.unitsToMicros(800));expect(committed.state.resources.spiritStone).toBe(before.state.resources.spiritStone-g.unitsToMicros(100));
 const retry=await send(before.version,action,'1'.repeat(32));expect(retry.status).toBe(200);expect(retry.body.actionResults).toEqual(r.body.actionResults);expect(await db.getSave(userId)).toEqual(committed);
 expect((await send(before.version,action,'2'.repeat(32))).status).toBe(409);expect(await db.getSave(userId)).toEqual(committed);
});
it('locked ingredients refuse before costs, with no anti-cheat flag for a stale inventory condition',async()=>{
 const save=await db.getSave(userId);save.state.inventory.find(i=>i.itemId==='jingpo_2')!.locked=true;db.saves.set(userId,save);
 const intent={type:'craft' as const,recipeId:'foundation_breakthrough',batches:1},a:g.ClientAction={kind:'growth',command:{type:'alchemy',intent,actionId:1,quote:g.alchemyQuote(save.state,intent)}};
 const r=await send(save.version,a,'3'.repeat(32));expect(r.status).toBe(409);expect(await db.getSave(userId)).toEqual(save);expect(db.flags).toHaveLength(0);
});
it('HTTP丹方购买与限售权威落库，原请求重试不重复扣费，越限全拒绝',async()=>{
 let save=await db.getSave(userId);save.state.alchemy!.learnedRecipes=[];db.saves.set(userId,save);
 const manual={type:'buyManual' as const,recipeId:'foundation_pet'},a:g.ClientAction={kind:'growth',command:{type:'alchemy',intent:manual,actionId:1,quote:g.alchemyQuote(save.state,manual)}};
 const result=await send(save.version,a,'4'.repeat(32));expect(result.status).toBe(200);expect(result.body.actionResults[0]).toMatchObject({command:'buyManual',quantity:1});
 const committed=await db.getSave(userId);expect(committed.state.resources.spiritStone).toBe(save.state.resources.spiritStone-g.unitsToMicros(800));expect(committed.state.alchemy!.learnedRecipes).toEqual(['foundation_pet']);
 expect((await send(save.version,a,'4'.repeat(32))).body.actionResults).toEqual(result.body.actionResults);expect(await db.getSave(userId)).toEqual(committed);
 save=committed;const intent={type:'buyPill' as const,itemId:'alchemy_foundation_pet',quantity:20},pill:g.ClientAction={kind:'growth',command:{type:'alchemy',intent,actionId:2,quote:g.alchemyQuote(save.state,intent)}};
 expect((await send(save.version,pill,'5'.repeat(32))).status).toBe(200);save=await db.getSave(userId);expect(save.state.resources.spiritStone).toBe(committed.state.resources.spiritStone-g.unitsToMicros(1700));expect(g.countUnlockedItem(save.state,'alchemy_foundation_pet')).toBe(20);
 const more={...intent,quantity:1},over:g.ClientAction={kind:'growth',command:{type:'alchemy',intent:more,actionId:3,quote:g.alchemyQuote(save.state,more)}};expect((await send(save.version,over,'6'.repeat(32))).status).toBe(409);expect(await db.getSave(userId)).toEqual(save);expect(db.flags).toHaveLength(0);
});
it('旧公共制丹请求按规则下架拒绝，不扣费、不结算、不记作弊',async()=>{
 const before=await db.getSave(userId),action:g.ClientAction={kind:'growth',command:{type:'craft',recipeId:'craft_healing_pill',useSectFire:true}};
 const result=await send(before.version,action,'7'.repeat(32));expect(result.status).toBe(409);expect(await db.getSave(userId)).toEqual(before);expect(db.flags).toHaveLength(0);
});
