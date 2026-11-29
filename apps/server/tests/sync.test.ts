import { beforeEach, afterEach, it, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { initialSave, privateActionSeed, SyncService } from '../src/services/sync';
import { MemoryStorage, MemoryLock } from './memory';
let db: MemoryStorage,
  locks: MemoryLock,
  app: FastifyInstance,
  now: number,
  userId: string,
  token: string;
beforeEach(async () => {
  now = 1800000000000;
  db = new MemoryStorage();
  locks = new MemoryLock();
  app = await buildApp({
    storage: db,
    locks,
    jwtSecret: 'test-only-secret-012345678901234567890',
    now: () => now,
  });
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username: 'test_hero', password: 'correct-horse-battery' },
  });
  expect(r.statusCode).toBe(200);
  userId = r.json().user.id;
  token = r.json().token;
});
afterEach(async () => {
  await app.close();
});
const sync = (body: unknown) =>
  app.inject({
    method: 'POST',
    url: '/api/sync',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    payload: JSON.stringify(body),
  });
it('安全认证、唯一账号、拒绝错误密码与失效账号，不回传密码哈希/随机密钥', async () => {
  const user = await db.getUser(userId);
  expect(user!.passwordHash).not.toContain('correct-horse');
  expect((await app.inject({ url: '/api/auth/me' })).statusCode).toBe(401);
  const auth = { username: 'test_hero', password: 'correct-horse-battery' };
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: auth,
      })
    ).statusCode,
  ).toBe(409);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { ...auth, password: 'wrong-passwd' },
      })
    ).statusCode,
  ).toBe(401);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: auth,
      })
    ).statusCode,
  ).toBe(200);
  const r = await sync({ baseVersion: 1, actions: [] });
  expect(r.body).not.toContain((await db.getSave(userId)).rngSeed);
  expect(r.body).not.toContain('passwordHash');
  db.users.get(userId)!.status = 'disabled';
  expect((await sync({ baseVersion: 2, actions: [] })).statusCode).toBe(401);
});
it('伪造客户端时间/新state/结果/seed拒绝入库并记风控；真实离线30天只入账24h', async () => {
  const before = await db.getSave(userId);
  for (const extra of [
    { serverNow: now + 30 * 86400000 },
    { stateJson: { spiritStone: 99999 } },
    { actions: [{ kind: 'realmBreakthrough', authoritativeRoll: 0 }] },
    { actions: [{ kind: 'testRoots', seed: 0 }] },
  ]) {
    const r = await sync({ baseVersion: 1, actions: [], ...extra });
    expect(r.statusCode).toBe(422);
    expect(await db.getSave(userId)).toEqual(before);
  }
  expect(db.flags).toHaveLength(4);
  now += 30 * 86400000;
  const r = await sync({ baseVersion: 1, actions: [] });
  expect(r.statusCode).toBe(200);
  expect(r.json().tickSummary.appliedSeconds).toBe(86400);
  expect(r.json().tickSummary.capped).toBe(true);
  expect(r.json().state.age - before.state.age).toBe(12);
  expect(r.json().state.stamina.reserve).toBe(60);
  expect(db.snapshots).toHaveLength(1);
  const next = await sync({ baseVersion: 2, actions: [] });
  expect(next.json().tickSummary.appliedSeconds).toBe(0);
  expect(db.snapshots).toHaveLength(1);
});
it('灵石不足/越阶吃丹/未通关扫荡整批回滚并记风控', async () => {
  let save = await db.getSave(userId);
  save.state = g.addItem(save.state, 'longevity_qi').nextState;
  save.state.mapProgress.currentRoomId = 'market';
  db.saves.set(userId, save);
  const before = structuredClone(save);
  const bad: g.ClientAction[] = [
    { kind: 'map', command: { type: 'cityBuy', itemId: 'healing_pill' } },
    {
      kind: 'growth',
      command: {
        type: 'usePill',
        instanceId: save.state.inventory[0].instanceId,
      },
    },
    {
      kind: 'map',
      command: { type: 'sweep', realmId: 'qingshilin', times: 1 },
    },
  ];
  for (const action of bad) {
    expect(
      (
        await sync({
          baseVersion: 1,
          actions: [{ kind: 'preset', id: 'balanced' }, action],
        })
      ).statusCode,
    ).toBe(422);
    expect(await db.getSave(userId)).toEqual(before);
  }
  expect(db.flags).toHaveLength(3);
  expect(db.logs).toHaveLength(0);
});
it('同版本并发消费最多成功一次，锁冲突与旧版本都不双花', async () => {
  const save = await db.getSave(userId);
  save.state = g.addItem(save.state, 'longevity_mortal', 2).nextState;
  db.saves.set(userId, save);
  const body = {
    baseVersion: 1,
    actions: [
      {
        kind: 'growth',
        command: {
          type: 'usePill',
          instanceId: save.state.inventory[0].instanceId,
        },
      },
    ],
  };
  const rs = await Promise.all([sync(body), sync(body)]);
  expect(rs.filter((r) => r.statusCode === 200)).toHaveLength(1);
  expect((await db.getSave(userId)).state.inventory[0].quantity).toBe(1);
  expect((await sync(body)).statusCode).toBe(409);
  expect((await db.getSave(userId)).state.inventory[0].quantity).toBe(1);
});
it('Redis租约同时失效时数据库CAS仍只提交一次', async () => {
  const save = await db.getSave(userId);
  save.state = g.addItem(save.state, 'longevity_mortal', 2).nextState;
  db.saves.set(userId, save);
  const body = {
    baseVersion: 1,
    actions: [
      {
        kind: 'growth',
        command: { type: 'usePill', instanceId: save.state.inventory[0].instanceId },
      },
    ],
  };
  const service = new SyncService(
    db,
    { acquire: async () => 'expired-lease', release: async () => {} },
    () => now,
  );
  const rs = await Promise.all([service.sync(userId, body), service.sync(userId, body)]);
  expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await db.getSave(userId)).version).toBe(2);
  expect((await db.getSave(userId)).state.inventory[0].quantity).toBe(1);
  expect(db.logs).toHaveLength(1);
});
it('正常登录→离线→测根→破境严格增版，审计nonce与突破快照落库', async () => {
  now += 7200000;
  const r = await sync({ baseVersion: 1, actions: [{ kind: 'testRoots' }] });
  expect(r.statusCode).toBe(200);
  expect(r.json().version).toBe(2);
  const saved = await db.getSave(userId);
  expect(saved.nonce).toBe(1n);
  expect(db.logs[0].nonce).toBe(1n);
  const up = await sync({
    baseVersion: 2,
    actions: [{ kind: 'realmBreakthrough' }],
  });
  expect(up.statusCode).toBe(200);
  expect(up.json().version).toBe(3);
  expect(up.json().state.realm.realmId).toBe('body');
  expect(db.snapshots.at(-1)!.version).toBe(3);
  expect(privateActionSeed(saved.rngSeed, 1n)).toEqual(
    privateActionSeed(saved.rngSeed, 1n),
  );
  expect(privateActionSeed(saved.rngSeed, 1n)).not.toEqual(
    privateActionSeed(saved.rngSeed, 2n),
  );
});
it('随机动作后续故意失败不能成为无成本探测结果的批次', async () => {
  const before = await db.getSave(userId);
  const r = await sync({
    baseVersion: 1,
    actions: [{ kind: 'testRoots' }, { kind: 'midBreakthrough' }],
  });
  expect(r.statusCode).toBe(422);
  expect(await db.getSave(userId)).toEqual(before);
  expect(r.json().state.spiritRoots).toEqual(before.state.spiritRoots);
  expect(r.json().actionResults).toEqual([]);
});
it('账号接口限流防暴力刷取', async () => {
  const statuses = [];
  for (let i = 0; i < 12; i++)
    statuses.push(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { username: 'missing', password: 'invalid-password' },
        })
      ).statusCode,
    );
  expect(statuses).toContain(429);
});
