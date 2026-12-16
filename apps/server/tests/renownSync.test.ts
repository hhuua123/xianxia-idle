import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { injectHero } from './accountFixture';
import { beforeEach, afterEach, it, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { MemoryStorage, MemoryLock } from './memory';
let app: FastifyInstance, db: MemoryStorage, token: string, userId: string, now: number, day: number;
beforeEach(async () => {
  now = 1800000000000;
  day = g.getMapDayKey(Math.floor(now / 1000));
  db = new MemoryStorage();
  app = await buildApp({
    storage: db,
    locks: new MemoryLock(),
    jwtSecret: 'renown-tests-01234567890123456789',
    now: () => now,
  });
  const r = await injectHero(app, {
    clientQiV2: 2,
    clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
    username: 'renown_hero',
    password: 'correct-horse-battery',
  });
  expect(r.statusCode).toBe(200);
  token = r.json().token;
  userId = r.json().user.id;
  const save = await db.getSave(userId);
  save.state.realm = { ...save.state.realm, realmId: 'foundation', periodIndex: 0, layer: 1 };
  save.state.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  save.state.qiV2!.rootTested = true;
  save.state.mapProgress.lessons = [...g.GUIDE_MODULES];
  save.state.reputation = save.state.sect.reputation = 600;
  db.saves.set(userId, save);
});
afterEach(async () => {
  await app.close();
});
const send = (baseVersion: number, action: g.ClientAction, id: string) =>
  app.inject({
    method: 'POST',
    url: '/api/sync',
    headers: { 'x-game-rules': currentRules, authorization: `Bearer ${token}` },
    payload: {
      clientQiV2: 2,
      clientTribulationRulesVersion: 1,
      clientNumericVersion: 3,
      clientCultivationRulesVersion: 2,
      baseVersion,
      actions: [action],
      qiRequestId: id.repeat(32),
      clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
      clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION,
    },
  });
function act(revision: number, intent: g.EstateIntent): g.ClientAction {
  return { kind: 'growth', command: { type: 'estate', revision, intent } };
}
it('两端同时拆帖和回帖只结算一次，超时重试恢复原回执', async () => {
  const open = act(0, { type: 'visit', day, action: { op: 'open' } });
  const a = await send(1, open, 'a');
  expect(a.statusCode, a.body.slice(-220)).toBe(200);
  const entries = a.json().state.estate.visitors.entries;
  expect(entries).toHaveLength(2);
  expect((await send(1, open, 'a')).json().state.estate.visitors.entries).toEqual(entries);
  expect((await send(1, open, 'b')).statusCode).toBe(409);
  const tea = act(1, { type: 'visit', day, action: { op: 'tea', id: entries[0].id } });
  const both = await Promise.all([send(2, tea, 'c'), send(2, tea, 'd')]);
  expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  const save = await db.getSave(userId);
  expect(save.state.reputation).toBe(605);
  expect(save.state.sect.reputation).toBe(605);
  expect(g.waitingGuests(save.state)).toBe(1);
  expect(save.version).toBe(3);
  now += 86400000;
  const late = act(2, { type: 'visit', day, action: { op: 'accept', id: entries[1].id } });
  expect((await send(3, late, 'e')).statusCode).toBe(409);
});
it('服务器拒绝客户端指定来客、奖励、拍品或越权求购', async () => {
  const forged = act(0, { type: 'visit', day, action: { op: 'open' } });
  const invalid = {
    ...forged,
    command: {
      type: 'estate',
      revision: 0,
      intent: { type: 'visit', day, action: { op: 'open', id: 'elder', fame: 9000 } },
    },
  };
  expect((await send(1, invalid as g.ClientAction, 'a')).statusCode).toBe(422);
  const open = act(0, { type: 'auction', op: 'open', day, price: 0, index: 0 });
  const b = await send(1, open, 'b');
  expect(b.statusCode, b.body.slice(-220)).toBe(200);
  const book = b.json().state.estate.auction;
  expect(book.vip).toBeTruthy();
  expect(book.rare).toBeUndefined();
  const forgedPrice = act(1, { type: 'auction', op: 'buy', day, price: 1, index: 8 });
  expect((await send(2, forgedPrice, 'c')).statusCode).toBe(409);
  const wish = act(1, {
    type: 'auction',
    op: 'wish',
    day,
    price: 0,
    index: 0,
    request: { kind: '装备' },
  });
  expect((await send(2, wish, 'd')).statusCode).toBe(409);
  expect((await db.getSave(userId)).state.estate?.auction).toEqual(book);
});
