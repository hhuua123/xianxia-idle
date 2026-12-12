import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { fetchHero } from './accountFixture';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as g from '@xianxia/shared';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { MemoryStorage, MemoryLock } from './memory';

type MapCommand = Extract<g.ClientAction, { kind: 'map' }>['command'];
let app: FastifyInstance, db: MemoryStorage, url: string, token: string, userId: string;
const now = 1800000000000;
beforeEach(async () => {
  db = new MemoryStorage();
  app = await buildApp({ storage: db, locks: new MemoryLock(), now: () => now,
    jwtSecret: 'expedition-http-test-only-secret-0123456789' });
  url = await app.listen({ host: '127.0.0.1', port: 0 });
  const response = await fetchHero(url,{
      clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'expedition_hero', password: 'expedition-test-password',
    });
  expect(response.status).toBe(200);
  const auth = await response.json() as { token: string; user: { id: string } }; token = auth.token; userId = auth.user.id;
  const save = await db.getSave(userId);
  // Explicit strong test fixture, not a balance claim. No progress/rewards are assigned during the route.
  save.state.realm.realmId = 'yuanying';
  save.state.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  save.state.resources.spiritStone = g.unitsToMicros(10000);
  save.state.mapProgress.currentMapNodeId = 'qingshilin';
  save.state=g.addItem(save.state,'map_token',10).nextState;
  db.saves.set(userId, save);
});
afterEach(async () => { await app.close(); });
async function sync(version: number, commands: MapCommand[]) {
  const r = await fetch(`${url}/api/sync`, { method: 'POST', headers: { 'x-game-rules': currentRules,
    authorization: `Bearer ${token}`, 'content-type': 'application/json',
  }, body: JSON.stringify({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
    clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: version,
    actions: commands.map(command => ({ kind: 'map', command })),
  }) });
  return { status: r.status, body: await r.json() as { state: g.PlayerState; actionResults: g.ExploreDetail[] } };
}
it('真实 HTTP 从零开荒至30：三段、奇遇链、宝箱、落库与重试不重复发放', async () => {
  const guardians: number[] = [];
  for (let step = 1; step <= 30; step++) {
    let before = await db.getSave(userId);
    const paths = g.getExpeditionPaths(before.state, 'qingshilin');
    // 调息不推进轮数；本用例逐轮验证通关，不选择额外调息行动。
    const path = paths ? paths.indexOf(paths.includes('encounter') ? 'encounter' : paths.find(p => p !== 'rest')!) : undefined;
    const command: MapCommand = { type: 'explore', realmId: 'qingshilin', ...(path !== undefined && { path }) };
    const r = await sync(before.version, [command]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.state.mapProgress.realms.qingshilin.exploration).toBe(step);
    expect(r.body.state.mapProgress.dailyRunsByRealm.qingshilin).toBe(step);
    expect(r.body.state.stamina.current).toBe(before.state.stamina.current - 1);
    expect(JSON.stringify(r.body)).not.toContain(before.rngSeed);
    if ([10, 20, 30].includes(step)) {
      guardians.push(step);
      expect(r.body.actionResults[0].kind).toBe(step === 30 ? 'boss' : 'elite');
      expect(r.body.actionResults[0].domination).toBe(true);
      expect(r.body.actionResults[0].battles).toEqual([]);
      expect(r.body.state.mapProgress.realms.qingshilin.condition).toBeUndefined();
    }
    const committed = await db.getSave(userId);
    if ([1, 10, 20, 30].includes(step)) {
      const duplicate = await sync(before.version, [command]);
      expect([200, 409]).toContain(duplicate.status);
      expect(await db.getSave(userId)).toEqual(committed);
    }
    before = committed;
    const pending = before.state.mapProgress.pendingSecretEncounter;
    if (pending) {
      const found = g.getSecretEncounter(pending.realmId, pending.encounterId)!;
      const index = found.encounter.choices.findIndex(c => c.advance);
      const choice = await sync(before.version, [{ type: 'choice', choiceIndex: index < 0 ? 0 : index }]);
      expect(choice.status, JSON.stringify(choice.body)).toBe(200);
      expect(choice.body.state.mapProgress.pendingSecretEncounter).toBeNull();
    }
    if ([10, 20, 30].includes(step)) {
      const current = await db.getSave(userId);
      const chest: MapCommand = { type: 'chest', realmId: 'qingshilin', milestone: step as 10 | 20 | 30 };
      expect((await sync(current.version, [chest])).status).toBe(200);
      const received = await db.getSave(userId);
      expect((await sync(received.version, [chest])).status).toBe(422);
      expect(await db.getSave(userId)).toEqual(received);
    }
  }
  expect(guardians).toEqual([10, 20, 30]);
  const final = await db.getSave(userId);
  expect(final.state.mapProgress.realms.qingshilin).toMatchObject({
    exploration: 30, bossDefeated: true, claimedMilestones: [10, 20, 30], chain: { step: 3 },
  });
  expect((await sync(final.version, [{ type: 'sweep', realmId: 'qingshilin', times: 1 }])).status).toBe(200);
  expect((await db.getSave(userId)).state.mapProgress.dailySweepsByRealm?.qingshilin).toBe(1);
}, 30000);

it('无效路口整批回滚；回城保留奖励与精力；旧版本不能再次推进', async () => {
  const before = await db.getSave(userId);
  const invalid = await sync(before.version, [
    { type: 'travel', nodeId: 'tianchuan_city' },
    { type: 'explore', realmId: 'qingshilin', path: 0 },
  ]);
  expect(invalid.status).toBe(422);
  expect(await db.getSave(userId)).toEqual(before);
  expect(db.flags.length).toBe(1);
  const paths = g.getExpeditionPaths(before.state, 'qingshilin')!;
  const path = paths.findIndex(p => p !== 'encounter');
  expect((await sync(before.version, [{ type: 'explore', realmId: 'qingshilin', path }])).status).toBe(200);
  const progressed = await db.getSave(userId);
  expect((await sync(progressed.version, [{ type: 'retreat', realmId: 'qingshilin' }])).status).toBe(200);
  const back = await db.getSave(userId);
  expect(back.state.mapProgress.realms.qingshilin.exploration).toBe(0);
  expect(back.state.stamina).toEqual(progressed.state.stamina);
  expect(back.state.inventory).toEqual(progressed.state.inventory);
  expect(back.state.resources.spiritStone).toBe(progressed.state.resources.spiritStone);
  expect((await sync(before.version, [{ type: 'explore', realmId: 'qingshilin', path }])).status).toBe(409);
  expect(await db.getSave(userId)).toEqual(back);
});

it('图鉴见闻随权威战斗和历练落库，旧档缺省、重复请求与整批失败均安全',async()=>{
  const old=await db.getSave(userId);old.state.realm.realmId='qi';old.state.realm.periodIndex=2;old.state.realm.layer=10;old.state.lifespan.base=g.getRealmConfig('qi').baseLifespan;delete old.state.bestiary;old.state.mapProgress.realms.qingshilin.exploration=g.MAP_CONFIG.explorationMax-1;db.saves.set(userId,old);
  const command:MapCommand={type:'explore',realmId:'qingshilin'};
  const fought=await sync(old.version,[command]);expect(fought.status).toBe(200);
  const ids=g.getBattleMonsterIds(fought.body.actionResults[0].battles[0].report);expect(ids).toHaveLength(3);
  const recovered=[...new Set([...ids,...g.BESTIARY_HISTORY.realms[0].enemies])].sort();
  expect(fought.body.state.bestiary).toEqual({version:1,seenIds:recovered,historyVersion:1});
  const committed=await db.getSave(userId);expect(committed.state.bestiary).toEqual(fought.body.state.bestiary);
  const duplicate=await sync(old.version,[command]);expect([200,409]).toContain(duplicate.status);expect(await db.getSave(userId)).toEqual(committed);
  const rejected=await sync(committed.version,[{type:'sweep',realmId:'qingshilin',times:1},{type:'explore',realmId:'qingshilin',path:0}]);
  expect(rejected.status).toBe(422);expect(await db.getSave(userId)).toEqual(committed);
  const swept=await sync(committed.version,[{type:'sweep',realmId:'qingshilin',times:5}]);expect(swept.status).toBe(200);
  const sightings=swept.body.actionResults[0].bestiarySightings!;expect(sightings.seenIds.length).toBeGreaterThan(0);expect(sightings.seenIds.length).toBeLessThanOrEqual(5);
  expect(swept.body.state.bestiary?.seenIds).toEqual([...new Set([...recovered,...sightings.seenIds])].sort());
  const saved=await db.getSave(userId);expect(saved.state.bestiary).toEqual(swept.body.state.bestiary);
  const reconnect=await sync(saved.version,[]);expect(reconnect.status).toBe(200);expect(reconnect.body.state.bestiary).toEqual(saved.state.bestiary);
  expect(JSON.stringify(swept.body)).not.toContain(saved.rngSeed);
});

it('历史战报精确补录，隔离其他账号、拒绝请求不落库，成功后只执行一次',async()=>{
  const first=await db.getSave(userId);first.state.realm.realmId='qi';first.state.lifespan.base=g.getRealmConfig('qi').baseLifespan;first.state.mapProgress.realms.qingshilin.exploration=g.MAP_CONFIG.explorationMax-1;db.saves.set(userId,first);
  const fought=await sync(first.version,[{type:'explore',realmId:'qingshilin'}]);expect(fought.status).toBe(200);
  const ids=g.getBattleMonsterIds(fought.body.actionResults[0].battles[0].report);
  const source=await db.getSave(userId);
  const other=await db.createUser('other_history','test-only',{version:source.version,state:source.state,
    lastSyncAt:source.lastSyncAt,pendingMs:source.pendingMs,rngSeed:source.rngSeed,nonce:source.nonce});
  const foreign=await db.getSave(other!.id);
  await db.commit(foreign.version,{...foreign,version:foreign.version+1},[{action:{kind:'map',command:{type:'sweep',realmId:'qingshilin',times:5}},nonce:1n,
    result:{battles:[{report:{roster:[{side:'enemy',monsterId:'CGM_120'}]}}]}}],null);
  const legacy=await db.getSave(userId);delete legacy.state.bestiary;
  legacy.state.mapProgress.realms.qingshilin={exploration:0,bossDefeated:false,claimedMilestones:[]};db.saves.set(userId,legacy);
  const scan=vi.spyOn(db,'historicalBestiaryIds');
  const rejected=await sync(legacy.version,[{type:'sweep',realmId:'qingshilin',times:1}]);expect(rejected.status).toBe(409);
  expect(await db.getSave(userId)).toEqual(legacy);
  const restored=await sync(legacy.version,[]);expect(restored.status).toBe(200);
  expect(restored.body.state.bestiary).toEqual({version:1,seenIds:ids,historyVersion:1});
  expect(restored.body.state.bestiary?.seenIds).not.toContain('CGM_120');
  const count=scan.mock.calls.length,committed=await db.getSave(userId);
  expect(committed.state.inventory).toEqual(legacy.state.inventory);expect(committed.state.resources).toEqual(legacy.state.resources);expect(committed.nonce).toBe(legacy.nonce);
  expect((await sync(committed.version,[])).status).toBe(200);expect(scan).toHaveBeenCalledTimes(count);
});
