import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { injectHero } from './accountFixture';
import { MemoryLock, MemoryStorage } from './memory';

let app: FastifyInstance, db: MemoryStorage, token: string, userId: string, now: number;
beforeEach(async () => {
  now = 1800000000000;
  db = new MemoryStorage();
  app = await buildApp({ storage: db, locks: new MemoryLock(), jwtSecret: 'test-fishing-secret-0123456789012345678', now: () => now });
  const r = await injectHero(app, { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'fishing_test', password: 'correct-horse-battery' });
  token = r.json().token;
  userId = r.json().user.id;
  const save = await db.getSave(userId);
  save.state.realm = { ...save.state.realm, realmId: 'qi', periodIndex: 0, layer: 1 };
  save.state.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  db.saves.set(userId, save);
});
afterEach(() => app.close());
const send = (baseVersion: number, commands: g.FishingCommand[], id: string) => app.inject({
  method: 'POST', url: '/api/sync',
  headers: { 'x-game-rules': g.GAME_RULES_VERSION, authorization: `Bearer ${token}` },
  payload: { baseVersion, actions: commands.map(command => ({ kind: 'fishing', command })), qiRequestId: id.repeat(32),
    clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION },
});
const cast: g.FishingCommand = { type: 'cast', spotId: 'lingxi', serial: 1 };

it('重复抛竿不重抽，重复结算不多发奖，提前上报被拒绝', async () => {
  const both = await Promise.all([send(1, [cast], 'a'), send(1, [cast], 'b')]);
  expect(both.map(r => r.statusCode).sort()).toEqual([200, 409]);
  const id = both[0].statusCode === 200 ? 'a' : 'b';
  const replay = await send(1, [cast], id);
  const session = replay.json().state.fishing.session as g.FishingSession;
  expect(session).toEqual((await db.getSave(userId)).state.fishing!.session);
  const before = (await db.getSave(userId)).state.resources.spiritStone;
  const finish: g.FishingCommand = { type: 'finish', runId: 1, taps: [] };
  expect((await send(2, [finish], 'c')).statusCode).toBe(409);
  now += 20000;
  for (let i = 0; i < 2; i++) {
    const done = await send(2, [finish], 'd');
    expect(done.statusCode).toBe(200);
    expect(done.json().state.fishing.receipt).toMatchObject({ result: 'late', stones: 10 });
  }
  const save = await db.getSave(userId);
  expect(save.state.resources.spiritStone - before).toBe(g.unitsToMicros(10));
  expect(save.version).toBe(3);
  expect((await send(3, [finish], 'e')).statusCode).toBe(409);
});

it('抛竿不能与后续操作打包，以免借失败回滚重抽', async () => {
  const r = await send(1, [cast, { type: 'finish', runId: 1, taps: [], leave: true }], 'a');
  expect(r.statusCode).not.toBe(200);
  expect((await db.getSave(userId)).state.fishing).toBeUndefined();
});
