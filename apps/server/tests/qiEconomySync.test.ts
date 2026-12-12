import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { expect, it } from 'vitest';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { initialSave, SyncService } from '../src/services/sync';
import { MemoryLock, MemoryStorage } from './memory';

const T0 = 1_800_000_000_000;
const CUT = T0 + 2000;
const HOUR = 3_600_000;
const policy = {effectiveAt:T0-2000,rulesEffectiveAt:T0-1000,qiEffectiveAt:CUT};
const request = (baseVersion: number, actions: g.ClientAction[] = []) => ({
  baseVersion, actions, clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,
  clientTribulationRulesVersion: 1, clientNumericVersion:3, clientCultivationRulesVersion:2, clientQiEconomyRulesVersion:1,
});

it('checks the live HTTP capability, rejects old writes, CAS-migrates once and recovers a quoted transfer receipt', async () => {
  const db = new MemoryStorage();
  const locks = new MemoryLock();
  let now = T0;
  const app = await buildApp({storage:db,locks,jwtSecret:'qi-economy-integration-key-long-enough',now:()=>now,cultivation:policy});
  try {
    const old = initialSave(now, policy.effectiveAt, policy.rulesEffectiveAt);
    old.state.spiritQi = 199990;
    old.state.resources.wood = g.unitsToMicros(1200)+1;
    old.state.spiritRoots.stages.metal = 20;
    old.state.spiritRoots.affinity = ['metal'];
    old.state.spiritRoots.fateRemark = '旧命格';
    const owner = (await db.createUser('qi_owner', 'fixture', old))!;
    const token = app.jwt.sign({sub:owner.id,iss:'xianxia-idle'});
    const send = (payload: Omit<ReturnType<typeof request>, 'clientQiEconomyRulesVersion'> & {
      clientQiEconomyRulesVersion?: number;
      qiRequestId?: string;
    }) =>
      app.inject({method:'POST',url:'/api/sync/gongfa-v1',headers:{ 'x-game-rules': currentRules,authorization:'Bearer '+token},payload});
    const before = await db.getSave(owner.id);
    expect((await app.inject('/health')).json()).toMatchObject({qiEconomyCapability:1});
    expect((await app.inject('/health')).json().qiEconomyRulesVersion).toBeUndefined();
    now = CUT + 3000;
    expect((await app.inject('/health')).json().qiEconomyRulesVersion).toBe(1);
    expect(await db.cultivationEffectiveAt(undefined,5)).toBeNull();
    const {clientQiEconomyRulesVersion:_, ...legacy} = request(1,[{kind:'upgradeRoot',element:'metal'}]);
    expect((await send(legacy)).statusCode).toBe(426);
    expect(await db.getSave(owner.id)).toEqual(before);
    const queued = await send(request(1,[{kind:'upgradeRoot',element:'metal'}]));
    expect(queued.statusCode).toBe(409);
    expect(queued.json().qiEconomyRulesVersion).toBe(1);
    expect(db.flags).toEqual([]);
    const actualCommit = db.commit.bind(db);
    db.commit = async () => false;
    expect((await send(request(1))).statusCode).toBe(409);
    expect(db.qiBackups.size).toBe(0);
    expect(await db.getSave(owner.id)).toEqual(before);
    db.commit = actualCommit;
    const opened = await send(request(1));
    expect(opened.statusCode).toBe(200);
    const after = opened.json<g.SyncResponse>();
    expect(after.state).toMatchObject({
      spiritQi:1000, qiEconomy:{carry:400000, escrow:{qi:198998, wood:1}},
      migrationStudyQiCredit:0, spiritRoots:before.state.spiritRoots,
    });
    expect(db.qiBackups.get(owner.id)).toMatchObject({state:before.state,lastSyncAt:T0,version:1});
    expect(after.tickSummary?.qiIncome).toEqual({base:8,reserve:0,lost:1,produced:9});
    const missingQuote = await send(request(2,[{kind:'withdrawQi',from:'escrow',resource:'qi',amount:1}]));
    expect(missingQuote.statusCode).toBe(409);
    expect(db.logs).toHaveLength(0);
    expect(db.flags).toHaveLength(0);
    const trained = await send(request(2,[g.withQiActionQuote(after.state,{kind:'skill',command:{type:'upgrade',skillId:'gf_common_origin'}})]));
    expect(trained.statusCode).toBe(200);
    const available = trained.json<g.SyncResponse>().state;
    expect(available.spiritQi).toBe(920);
    const payload = {...request(3,[g.withQiActionQuote(available,{kind:'withdrawQi',from:'escrow',resource:'qi',amount:80})]),
      qiRequestId:'da'.repeat(16)};
    const applied = await send(payload);
    expect(applied.statusCode).toBe(200);
    expect(applied.json<g.SyncResponse>()).toMatchObject({version:4,state:{spiritQi:1000,qiEconomy:{escrow:{qi:198918}}},actionResults:[{transferred:80}]});
    const retried = await send(payload);
    expect(retried.statusCode).toBe(200);
    expect(retried.json().actionResults).toEqual(applied.json().actionResults);
    expect((await send(request(4))).statusCode).toBe(200);
    expect((await send({...payload,qiRequestId:'db'.repeat(16)})).statusCode).toBe(409);
    expect((await send({...request(3,[g.withQiActionQuote(available,{kind:'withdrawQi',from:'escrow',resource:'qi',amount:79})]),
      qiRequestId:payload.qiRequestId})).statusCode).toBe(409);
    const olderReceipt = await send(payload);
    expect(olderReceipt.statusCode).toBe(200);
    expect(olderReceipt.json()).toMatchObject({version:5,qiActionCommit:{version:4,requestId:payload.qiRequestId}});
    expect(olderReceipt.json().actionResults).toEqual(applied.json().actionResults);
    expect(db.logs).toHaveLength(2);
    expect(db.qiBackups.size).toBe(1);
    expect((await db.getSave(owner.id)).nonce).toBe(2n);
    expect((await new SyncService(db,locks,()=>now).sync(owner.id,request(5))).body.state.qiEconomy)
      .toEqual(applied.json<g.SyncResponse>().state.qiEconomy);
  } finally {
    await app.close();
  }
});

it('carries one non-Qi window across historical cutovers and advances a full 48 hours of active Qi', async () => {
  const db = new MemoryStorage();
  const locks = new MemoryLock();
  const now = CUT + 48*HOUR;
  const service = new SyncService(db,locks,()=>now,policy);
  const original = initialSave(T0 - 10000);
  original.state.caveServants.farm = 3;
  const user = (await db.createUser('qi_multicut','fixture',original))!;
  const result = await service.sync(user.id,request(1));
  expect(result.status).toBe(200);
  expect(result.body.tickSummary).toMatchObject({
    qiV1ElapsedMs:48*HOUR, legacyQiElapsedMs:12000, qiCutover:true,
    nonCultivationElapsedMs:24*HOUR, qiIncome:{base:1000,reserve:0,lost:68167,produced:69167},
  });
  expect(result.body.state.spiritQi).toBe(1000);
  expect(result.body.state.encounter.elapsedCaveSeconds).toBe(86400);
  expect(result.body.state.cultivationV3?.phaseMs).toBe(2000);
  expect(db.cultivationBackups.size).toBe(1);
  expect(db.rulesBackups.size).toBe(1);
  expect(db.qiBackups.size).toBe(1);
});

it('rejects a stale mixed quote atomically and recovers the retained prefix after another sync', async () => {
  const db = new MemoryStorage();
  let now = CUT;
  const service = new SyncService(db, new MemoryLock(), () => now, policy);
  const save = initialSave(now, policy.effectiveAt, policy.rulesEffectiveAt);
  save.state.spiritQi = 1200;
  save.state = g.migrateQiEconomyV1(save.state, CUT);
  save.state.spiritQi = 900;
  const user = (await db.createUser('qi_mixed','fixture',save))!;
  const assign: g.ClientAction = {kind:'assign',facility:'mine',amount:1};
  const withdraw = g.withQiActionQuote(save.state,{kind:'withdrawQi',from:'escrow',resource:'qi',amount:100});
  const qiRequestId = 'ab'.repeat(16);
  const before = await db.getSave(user.id);
  now += 5000;
  const stale = await service.sync(user.id,{...request(1,[assign,withdraw]),qiRequestId});
  expect(stale.status).toBe(409);
  expect(stale.body.qiQuoteRefresh).toBe(true);
  expect(await db.getSave(user.id)).toEqual(before);
  expect(db.logs).toHaveLength(0);

  const prefix = {...request(1,[assign]),qiRequestId};
  const committed = await service.sync(user.id,prefix);
  expect(committed.status).toBe(200);
  expect(committed.body.qiActionCommit).toEqual({version:2,requestId:qiRequestId});
  expect(await service.sync(user.id,request(2))).toMatchObject({status:200});
  const recovered = await service.sync(user.id,prefix);
  expect(recovered.body).toMatchObject({version:3,qiActionCommit:committed.body.qiActionCommit,
    actionResults:committed.body.actionResults,state:{spiritQi:902,caveServants:{mine:1}}});
  expect(await service.sync(user.id,{...prefix,actions:[{...assign,amount:2}]})).toMatchObject({status:409});
  expect((await service.sync(user.id,{...prefix,baseVersion:3})).body).toMatchObject({
    version:3,qiActionCommit:committed.body.qiActionCommit,actionResults:committed.body.actionResults,
  });
  expect(await service.sync(user.id,{...prefix,baseVersion:3,actions:[assign,withdraw]})).toMatchObject({
    status:409,body:{version:3,qiQuoteRefresh:true,qiActionCommit:committed.body.qiActionCommit,actionResults:[]},
  });
  expect((await db.getSave(user.id)).nonce).toBe(1n);
  expect(db.logs).toHaveLength(1);
  expect(await service.sync(user.id,{...prefix,baseVersion:3,qiRequestId:'cd'.repeat(16)})).toMatchObject({
    status:200,body:{version:4,qiActionCommit:{version:4,requestId:'cd'.repeat(16)}},
  });
});
