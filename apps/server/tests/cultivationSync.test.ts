import { expect, it } from 'vitest';
import * as g from '@xianxia/shared';
import { initialSave, SyncService } from '../src/services/sync';
import { MemoryLock, MemoryStorage } from './memory';
import cloudHistory from '../../../packages/shared/tests/fixtures/gongfa/cloud-history.json';
import { cultivationPolicyFromEnv } from '../src/services/cultivationPolicy';

const DAY = 86_400_000;
const START = 1_800_000_000_000;
const CUTOVER = START + 1500;
const request = (baseVersion: number, actions: g.ClientAction[] = []) =>
  ({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion, actions, clientTribulationRulesVersion: 1, clientNumericVersion: 3 });

async function fixture() {
  const db = new MemoryStorage();
  const locks = new MemoryLock();
  let now = START;
  const makeService = (policy = {effectiveAt:CUTOVER}) => new SyncService(db, locks, () => now, policy);
  const user = await db.createUser('cutover_fixture', 'fixture', initialSave(now));
  return { db, locks, id:user!.id, service:makeService(), makeService, at:(ms:number)=>{now=ms;} };
}
it('空配置不启动旧档切版，新注册要求新版客户端，UTC 切点显式启用',()=>{
  expect(cultivationPolicyFromEnv({})).toEqual({effectiveAt:undefined,rulesEffectiveAt:undefined,qiV2EffectiveAt:undefined,requireQiV2Registration:true,pauseWrites:false});
  expect(cultivationPolicyFromEnv({CULTIVATION_BALANCE_EFFECTIVE_AT:new Date(CUTOVER).toISOString()}))
    .toEqual({effectiveAt:CUTOVER,rulesEffectiveAt:undefined,qiV2EffectiveAt:undefined,requireQiV2Registration:true,pauseWrites:false});
  expect(cultivationPolicyFromEnv({QI_ECONOMY_V2_EFFECTIVE_AT:new Date(CUTOVER).toISOString()}).qiV2EffectiveAt).toBe(CUTOVER);
  expect(()=>cultivationPolicyFromEnv({CULTIVATION_BALANCE_EFFECTIVE_AT:'2026-02-30T00:00:00Z'})).toThrow();
});
it('切点前兼容旧客户端，切点以后先拒绝不兼容与旧意图，随后空同步精确迁移',async()=>{
  const f=await fixture();
  f.at(START+1250);
  const old=await f.service.sync(f.id,{clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:1,actions:[]});
  expect(old).toMatchObject({status:200,body:{economicVersion:2,pendingMs:250,state:{numericVersion:2}}});
  const before=await f.db.getSave(f.id);
  f.at(CUTOVER);
  for(const clientNumericVersion of [undefined,2,4]){
    const no=await f.service.sync(f.id,{clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:2,clientNumericVersion,actions:[{kind:'testRoots'}]});
    expect(no).toMatchObject({status:426,body:{economicVersion:3,state:{numericVersion:2}}});
    expect(await f.db.getSave(f.id)).toEqual(before);
  }
  expect(f.db.flags).toHaveLength(0);
  expect(f.db.logs).toHaveLength(0);
  expect(f.db.cultivationBackups.size).toBe(0);
  const oldIntent=await f.service.sync(f.id,request(2,[{kind:'testRoots'}]));
  expect(oldIntent).toMatchObject({status:409,body:{economicVersion:3,state:{numericVersion:2}}});
  expect(await f.db.getSave(f.id)).toEqual(before);
  const ok=await f.service.sync(f.id,request(2));
  expect(ok).toMatchObject({status:200,body:{economicVersion:3,version:3,pendingMs:0,state:{numericVersion:3,realm:{cultivationMicro:'0'}}}});
  expect(f.db.cultivationBackups.get(f.id)).toMatchObject({state:before.state,version:2,pendingMs:250,lastSyncAt:START+1250});
  expect(await Promise.all([f.service.sync(f.id,request(2)),f.service.sync(f.id,request(2))]).then(rs=>rs.map(r=>r.status)))
    .toEqual(expect.arrayContaining([409]));
  expect(f.db.cultivationBackups.size).toBe(1);
  expect((await f.db.getSave(f.id)).nonce).toBe(0n);
});
it('持久切点跨服务重建/移除配置不变，紧急暂停只拒绝写入',async()=>{
  const f=await fixture();
  const second=await f.db.createUser('not_yet_migrated','fixture',initialSave(START));
  f.at(CUTOVER);
  expect((await f.service.sync(f.id,request(1))).status).toBe(200);
  const restarted=new SyncService(f.db,f.locks,()=>CUTOVER+1,{effectiveAt:CUTOVER+DAY});
  expect((await restarted.sync(second!.id,{clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:1,actions:[]})).status).toBe(426);
  const paused=new SyncService(f.db,f.locks,()=>CUTOVER+DAY,{pauseWrites:true});
  expect((await paused.sync(second!.id,request(1))).status).toBe(503);
  expect((await f.db.getSave(second!.id)).state.numericVersion).toBe(2);
  const resumed=new SyncService(f.db,f.locks,()=>CUTOVER+DAY);
  expect((await resumed.sync(second!.id,request(1))).body.state.numericVersion).toBe(3);
  expect(await f.db.cultivationEffectiveAt()).toBe(CUTOVER);
});
it('迁移 CAS 失败保留旧档和流水；长离线修为真实走满并只发首日非修为收益',async()=>{
  const f=await fixture();
  const saved=await f.db.getSave(f.id);
  saved.state.realm={realmId:'qi',periodIndex:0,layer:1,cultivationMicro:0};
  saved.state.lifespan.base=g.getRealmConfig('qi').baseLifespan;
  f.db.saves.set(f.id,saved);
  const before=await f.db.getSave(f.id);
  const commit=f.db.commit.bind(f.db);
  f.db.commit=async()=>false;
  const now=START+36*3_600_000;
  f.at(now);
  expect((await f.service.sync(f.id,request(1))).status).toBe(409);
  expect(await f.db.getSave(f.id)).toEqual(before);
  expect(f.db.cultivationBackups.size).toBe(0);
  f.db.commit=commit;
  const synced=await f.service.sync(f.id,request(1));
  expect(synced).toMatchObject({status:200,body:{state:{numericVersion:3,age:34},tickSummary:{appliedSeconds:129600}}});
  expect(synced.body.state.spiritQi).toBe(g.getSpiritArrayLevel(1).poolCapacity);
  expect(f.db.cultivationBackups.size).toBe(1);
  const again=await f.service.sync(f.id,request(2));
  expect(again.body.state.realm).toEqual(synced.body.state.realm);
  expect(again.body.state.resources).toEqual(synced.body.state.resources);
  expect((await f.db.getSave(f.id)).lastSyncAt).toBe(now);
});

it('V1 按冻表晋两次数值版本，保存源档；超安全整数写回和回执均精确',async()=>{
  const f=await fixture();
  const save=await f.db.getSave(f.id);
  save.state=structuredClone(cloudHistory['9a9e336']) as unknown as g.PlayerState;
  save.state.realm={realmId:'yuanying',periodIndex:4,layer:10,cultivationMicro:57_600};
  save.state.lifespan.base=g.getRealmConfig('yuanying').baseLifespan;
  Reflect.deleteProperty(save.state,'numericVersion');
  f.db.saves.set(f.id,save);
  f.at(CUTOVER);
  const opening=await f.service.sync(f.id,request(1));
  expect(opening.status).toBe(200);
  expect(opening.body.state.cultivationV3?.migration.fromVersion).toBe(1);
  expect(f.db.cultivationBackups.get(f.id)?.state).toEqual(save.state);
  const v3=await f.db.getSave(f.id);
  v3.state.realm.cultivationMicro='9007199254740993';
  v3.state.cultivationV3!.ledger.openingMicro=v3.state.realm.cultivationMicro;
  f.db.saves.set(f.id,v3);
  const status=await f.service.sync(f.id,request(2,[{kind:'preset',id:'balanced'}]));
  expect(status.status).toBe(200);
  expect(JSON.parse(JSON.stringify(status.body)).state.realm.cultivationMicro).toBe('9007199254740993');
  expect((await f.db.getSave(f.id)).state.realm.cultivationMicro).toBe('9007199254740993');
  expect(f.db.logs).toHaveLength(1);
  expect(f.db.cultivationBackups.size).toBe(1);
});

it('第二切点要求规则能力、空同步与独立备份，先后时段共享一个收益窗口', async () => {
  const f = await fixture();
  const rulesAt = START + DAY + 1234;
  const service = new SyncService(f.db,f.locks,() => now,{effectiveAt:CUTOVER,rulesEffectiveAt:rulesAt});
  let now = CUTOVER;
  const legacy = await f.db.getSave(f.id);
  expect((await service.sync(f.id,request(1))).body.state.numericVersion).toBe(3);
  const v3 = await f.db.getSave(f.id);
  now = rulesAt + DAY;
  expect((await service.sync(f.id,request(2))).status).toBe(426);
  expect(await f.db.getSave(f.id)).toEqual(v3);
  const oldIntent = await service.sync(f.id,{...request(2,[{kind:'testRoots'}]),clientCultivationRulesVersion:2});
  expect(oldIntent).toMatchObject({status:409,body:{economicRulesVersion:2,version:2}});
  expect(await f.db.getSave(f.id)).toEqual(v3);
  const latest = await service.sync(f.id,{...request(2),clientCultivationRulesVersion:2});
  expect(latest).toMatchObject({status:200,body:{economicRulesVersion:2,state:{cultivationRulesVersion:2},
    tickSummary:{nonCultivationElapsedMs:DAY}}});
  expect(f.db.cultivationBackups.get(f.id)?.state).toEqual(legacy.state);
  expect(f.db.rulesBackups.get(f.id)?.state).toEqual(v3.state);
  const newborn = await service.createInitialSave(now);
  expect(newborn).toMatchObject({lastSyncAt:now,state:{age:16,numericVersion:3,cultivationRulesVersion:2,
    realm:{realmId:'mortal',cultivationMicro:'0'}}});
});

it('新云籍走权威 24 分钟教学与首次入宗，测试丹药参数不改变存档', async () => {
  const db = new MemoryStorage();
  let now = START + DAY;
  const service = new SyncService(db, new MemoryLock(), () => now, {
    effectiveAt: START, rulesEffectiveAt: START + 1234,
  });
  const user = (await db.createUser('tutorial_route', 'fixture', await service.createInitialSave(now)))!;
  let version = 1;
  const act = async (action: g.ClientAction) => {
    const result = await service.sync(user.id, {...request(version,[action]),clientCultivationRulesVersion:2});
    if (result.status === 200) version = result.body.version;
    return result;
  };
  expect((await act({kind:'testRoots'})).status).toBe(200);
  expect((await act({kind:'testRoots'})).status).toBe(422);
  for (const [seconds, kind, realmId, periodIndex] of [
    [60,'realmBreakthrough','body',0], [240,'midBreakthrough','body',1],
    [420,'midBreakthrough','body',2], [720,'realmBreakthrough','qi',0],
  ] as const) {
    now += seconds * 1000;
    if (kind === 'realmBreakthrough') {
      const before = await db.getSave(user.id);
      expect((await act({kind,pillQuality:'normal'})).status).toBe(422);
      expect(await db.getSave(user.id)).toEqual(before);
    }
    expect(await act({kind})).toMatchObject({status:200,body:{state:{
      realm:{realmId,periodIndex,layer:1,cultivationMicro:'0'},injury:{active:false},
    }}});
  }
  expect((await db.getSave(user.id)).state).toMatchObject({age:16.2,cultivationV3:{ledger:{spentMicro:'518400000'}}});
  expect(await act({kind:'sect',command:{type:'join',sectId:'qingyun'}})).toMatchObject({status:200,
    body:{state:{sect:{currentSectId:'qingyun'},inventory:[{itemId:'gift_sword'}]}}});
});
