import { afterEach, beforeEach, expect, it } from 'vitest';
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
  const response = await fetch(`${url}/api/auth/register`, { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'expedition_hero', password: 'expedition-test-password',
    }) });
  expect(response.status).toBe(200);
  const auth = await response.json() as { token: string; user: { id: string } }; token = auth.token; userId = auth.user.id;
  const save = await db.getSave(userId);
  // Explicit strong test fixture, not a balance claim. No progress/rewards are assigned during the route.
  save.state.realm.realmId = 'yuanying';
  save.state.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  save.state.resources.spiritStone = g.unitsToMicros(10000);
  save.state.mapProgress.currentMapNodeId = 'qingshilin';
  db.saves.set(userId, save);
});
afterEach(async () => { await app.close(); });
async function sync(version: number, commands: MapCommand[]) {
  const r = await fetch(`${url}/api/sync`, { method: 'POST', headers: {
    authorization: `Bearer ${token}`, 'content-type': 'application/json',
  }, body: JSON.stringify({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
    clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: version,
    actions: commands.map(command => ({ kind: 'map', command })),
  }) });
  return { status: r.status, body: await r.json() as { state: g.PlayerState; actionResults: g.ExploreDetail[] } };
}
it('真实 HTTP 从零开荒至50：三段、奇遇链、宝箱、落库与重试不重复发放', async () => {
  const guardians: number[] = [];
  for (let step = 1; step <= 50; step++) {
    let before = await db.getSave(userId);
    const paths = g.getExpeditionPaths(before.state, 'qingshilin');
    const path = paths ? paths.indexOf((['rest', 'encounter', 'herbSlope', 'beastDen', 'perilous'] as const).find(p => paths.includes(p))!) : undefined;
    const command: MapCommand = { type: 'explore', realmId: 'qingshilin', ...(path !== undefined && { path }) };
    const r = await sync(before.version, [command]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.state.mapProgress.realms.qingshilin.exploration).toBe(step);
    expect(r.body.state.mapProgress.dailyRunsByRealm.qingshilin).toBe(step);
    expect(r.body.state.stamina.current).toBe(before.state.stamina.current - 1);
    expect(JSON.stringify(r.body)).not.toContain(before.rngSeed);
    if ([15, 30, 50].includes(step)) {
      guardians.push(step);
      expect(r.body.actionResults[0].kind).toBe(step === 50 ? 'boss' : 'elite');
      expect(r.body.actionResults[0].battles[0].report.winner).toBe('player');
      expect(r.body.state.mapProgress.realms.qingshilin.condition).toBeUndefined();
    }
    const committed = await db.getSave(userId);
    if ([1, 15, 30, 50].includes(step)) {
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
    if ([15, 30, 50].includes(step)) {
      const current = await db.getSave(userId);
      const chest: MapCommand = { type: 'chest', realmId: 'qingshilin', milestone: step as 15 | 30 | 50 };
      expect((await sync(current.version, [chest])).status).toBe(200);
      const received = await db.getSave(userId);
      expect((await sync(received.version, [chest])).status).toBe(422);
      expect(await db.getSave(userId)).toEqual(received);
    }
  }
  expect(guardians).toEqual([15, 30, 50]);
  const final = await db.getSave(userId);
  expect(final.state.mapProgress.realms.qingshilin).toMatchObject({
    exploration: 50, bossDefeated: true, claimedMilestones: [15, 30, 50], chain: { step: 3 },
  });
  expect((await sync(final.version, [{ type: 'sweep', realmId: 'qingshilin', times: 1 }])).status).toBe(422);
  expect(await db.getSave(userId)).toEqual(final);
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
