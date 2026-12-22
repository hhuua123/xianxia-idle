import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { injectHero } from './accountFixture';
import { beforeEach, afterEach, it, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { initialSave, privateActionSeed, SyncService } from '../src/services/sync';
import { beforeGongfa, MemoryStorage, MemoryLock } from './memory';
import cloudHistory from '../../../packages/shared/tests/fixtures/gongfa/cloud-history.json';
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
  const r = await injectHero(app,{ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'test_hero', password: 'correct-horse-battery' });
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
    headers: { 'x-game-rules': currentRules,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    payload: JSON.stringify({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, ...(body as object) }),
  });
it('安全认证、唯一账号、拒绝错误密码与失效账号，不回传密码哈希/随机密钥', async () => {
  const user = await db.getUser(userId);
  expect(user!.passwordHash).not.toContain('correct-horse');
  expect((await app.inject({ url: '/api/auth/me' })).statusCode).toBe(401);
  const auth = { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'test_hero', password: 'correct-horse-battery' };
  expect(
    (
      await injectHero(app,auth)
    ).statusCode,
  ).toBe(409);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login', headers: { 'x-game-rules': currentRules },
        payload: { ...auth, password: 'wrong-passwd' },
      })
    ).statusCode,
  ).toBe(401);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login', headers: { 'x-game-rules': currentRules },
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
    { pendingMs: 999 },
    { actions: [{ kind: 'realmBreakthrough', authoritativeRoll: 0 }] },
    { actions: [{ kind: 'testRoots', seed: 0 }] },
  ]) {
    const r = await sync({ baseVersion: 1, actions: [], ...extra });
    expect(r.statusCode).toBe(422);
    expect(await db.getSave(userId)).toEqual(before);
  }
  expect(db.flags).toHaveLength(5);
  now += 30 * 86400000;
  const r = await sync({ baseVersion: 1, actions: [] });
  expect(r.statusCode).toBe(200);
  expect(r.json().tickSummary.appliedSeconds).toBe(86400);
  expect(r.json().tickSummary.capped).toBe(true);
  expect(r.json().state.age - before.state.age).toBe(12);
  expect(r.json().state.stamina.reserve).toBe(300);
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
    ).toBe(action.kind==='map'&&action.command.type==='sweep'?409:422);
    expect(await db.getSave(userId)).toEqual(before);
  }
  expect(db.flags).toHaveLength(2);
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
  const request = { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, ...body };
  const rs = await Promise.all([service.sync(userId, request), service.sync(userId, request)]);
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
          url: '/api/auth/login', headers: { 'x-game-rules': currentRules },
          payload: { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'missing', password: 'invalid-password' },
        })
      ).statusCode,
    );
  expect(statuses).toContain(429);
});

it.each([
  { name: '2×500ms', parts: [500, 500] },
  { name: '100+200+700ms', parts: [100, 200, 700] },
  { name: '不等长分批', parts: [600, 600, 800, 1750, 250] },
  { name: '100×600ms', parts: Array.from({ length: 100 }, () => 600) },
])('毫秒余量守恒：$name 与一次整段结算相同', async ({ parts }) => {
  const before = await db.getSave(userId);
  let applied = 0,
    elapsed = 0;
  for (const [index, ms] of parts.entries()) {
    elapsed += ms;
    now = before.lastSyncAt + elapsed;
    const r = await sync({ baseVersion: index + 1, actions: [] });
    expect(r.statusCode).toBe(200);
    applied += r.json().tickSummary.appliedSeconds;
    expect(r.json().pendingMs).toBe(elapsed % 1000);
  }
  const expected = g.applyTimeTick(before.state, Math.floor(elapsed / 1000));
  const saved = await db.getSave(userId);
  expect(applied).toBe(Math.floor(elapsed / 1000));
  expect(saved.state.age).toBe(expected.nextState.age);
  expect(saved.state.realm).toEqual(expected.nextState.realm);
  expect(saved.state.resources).toEqual(expected.nextState.resources);
  expect(saved.state.spiritQi).toBe(expected.nextState.spiritQi);
  expect(saved.pendingMs).toBe(elapsed % 1000);
  expect(saved.nonce).toBe(0n);
});
it('非法批次不推进时间锚点或余量，随后重试不丢失已累计毫秒', async () => {
  const start = now;
  now = start + 600;
  expect((await sync({ baseVersion: 1, actions: [] })).json().pendingMs).toBe(600);
  const before = await db.getSave(userId);
  now = start + 900;
  const rejected = await sync({
    baseVersion: 2,
    actions: [
      { kind: 'growth', command: { type: 'usePill', instanceId: 999999 } },
    ],
  });
  expect(rejected.statusCode).toBe(422);
  expect(await db.getSave(userId)).toEqual(before);
  now = start + 1000;
  const retried = await sync({ baseVersion: 2, actions: [] });
  expect(retried.json().tickSummary.appliedSeconds).toBe(1);
  expect(retried.json().pendingMs).toBe(0);
});
it('72小时封顶丢弃超额整秒，仅保留毫秒余量，后续请求不能补领积压', async () => {
  const start = now;
  now += 600;
  await sync({ baseVersion: 1, actions: [] });
  now = start + 72 * 3600000 + 900;
  const capped = await sync({ baseVersion: 2, actions: [] });
  expect(capped.json().tickSummary.appliedSeconds).toBe(86400);
  expect(capped.json().tickSummary.capped).toBe(true);
  expect(capped.json().pendingMs).toBe(900);
  now += 100;
  const next = await sync({ baseVersion: 3, actions: [] });
  expect(next.json().tickSummary.appliedSeconds).toBe(1);
  expect(next.json().pendingMs).toBe(0);
  expect(next.json().tickSummary.capped).toBe(false);
});
it('服务端时钟倒退不产生负结算，也不重复或丢弃已保存的毫秒余量', async () => {
  const start = now;
  now += 600;
  await sync({ baseVersion: 1, actions: [] });
  now = start + 400;
  const back = await sync({ baseVersion: 2, actions: [] });
  expect(back.json().tickSummary.appliedSeconds).toBe(0);
  expect(back.json().pendingMs).toBe(600);
  expect((await db.getSave(userId)).lastSyncAt).toBe(start + 600);
  now = start + 1000;
  const forward = await sync({ baseVersion: 3, actions: [] });
  expect(forward.json().tickSummary.appliedSeconds).toBe(1);
  expect(forward.json().pendingMs).toBe(0);
});
it('称号白名单服务端重放：未解锁原子拒绝，解锁后切换且不泄露种子', async () => {
  const title = g.TITLES[1].id;
  const rejected = await sync({
    baseVersion: 1,
    actions: [{ kind: 'equipTitle', titleId: title }],
  });
  expect(rejected.statusCode).toBe(422);
  expect((await db.getSave(userId))!.version).toBe(1);
  const saved = db.saves.get(userId)!;
  saved.state.unlockedTitleIds.push(title);
  const result = await sync({
    baseVersion: 1,
    actions: [{ kind: 'equipTitle', titleId: title }],
  });
  expect(result.statusCode).toBe(200);
  expect(result.json().state.equippedTitleId).toBe(title);
  expect(result.json().rngSeed).toBeUndefined();
});

it('T4.4：服务端旧存档原子迁移，4秒不发修为，第5秒整轮入账且重试不重复迁移', async () => {
  const record = db.saves.get(userId)!;
  const legacy = structuredClone(cloudHistory['9a9e336']) as unknown as g.PlayerState;
  Reflect.deleteProperty(legacy, 'numericVersion');
  Reflect.deleteProperty(legacy, 'cultivationRoundProgressSec');
  Reflect.deleteProperty(legacy, 'cultivationRoundWork');
  legacy.realm = { ...legacy.realm, cultivationMicro: g.CULTIVATION_MICROS_PER_POINT };
  legacy.resources = { ...legacy.resources, spiritStone: g.unitsToMicros(12.75) };
  record.state = legacy;
  now += 4000;
  const first = await sync({ baseVersion: 1, actions: [] });
  expect(first.statusCode).toBe(200);
  const migrated = first.json().state as g.PlayerState;
  expect(migrated.realm.cultivationMicro).toBe(288 * g.CULTIVATION_MICROS_PER_POINT);
  expect(migrated.resources.spiritStone).toBe(g.unitsToMicros(12));
  expect(migrated.cultivationRoundProgressSec).toBe(4);
  now += 1000;
  const second = await sync({ baseVersion: 2, actions: [] });
  expect(second.statusCode).toBe(200);
  const settled = second.json().state as g.PlayerState;
  expect(settled.realm.cultivationMicro).toBe(308 * g.CULTIVATION_MICROS_PER_POINT);
  expect(settled.cultivationRoundProgressSec).toBe(0);
  expect(g.validNumericState(settled)).toBe(true);
  const duplicate = await sync({ baseVersion: 2, actions: [] });
  expect(duplicate.statusCode).toBe(409);
  expect(duplicate.json().state.realm).toEqual(settled.realm);
  expect((await db.getSave(userId)).state.realm).toEqual(settled.realm);
});

it.each([
  ['foundation', 93210, 65247],
  ['jindan', 187200, 131040],
] as const)(
  'R1：%s渡劫失败的整点余额精确重放落库，拒绝旧版重发',
  async (realmId, balance, remaining) => {
    const save = await db.getSave(userId),
      cfg = g.getRealmConfig(realmId);
    save.state.realm = {
      realmId,
      periodIndex: cfg.periodNames.length - 1,
      layer: cfg.layersPerPeriod,
      cultivationMicro: balance * g.CULTIVATION_MICROS_PER_POINT,
    };
    save.state.lifespan.base = cfg.baseLifespan;
    // Seed/nonce stay server-owned; select a deterministic failed replay without client RNG input.
    save.rngSeed = '10'.repeat(32);
    let foundFailure = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const seed = privateActionSeed(save.rngSeed, save.nonce + 1n);
      if (
        g.keyedUniform(seed.keyLow, seed.keyHigh, 0) >= cfg.tribulation!.baseSuccessRate
      ) {
        foundFailure = true;
        break;
      }
      save.nonce++;
    }
    expect(foundFailure).toBe(true);
    db.saves.set(userId, save);
    const service = new SyncService(db, locks, () => now);
    const payload = { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 1, actions: [{ kind: 'realmBreakthrough' }] };
    const r = await service.sync(userId, payload);
    expect(r.status).toBe(200);
    expect(r.body.actionResults[0]).toMatchObject({
      kind: 'realm-tribulation',
      success: false,
      consumedCultivationMicro: (balance - remaining) * g.CULTIVATION_MICROS_PER_POINT,
    });
    expect(r.body.state.realm.cultivationMicro).toBe(
      remaining * g.CULTIVATION_MICROS_PER_POINT,
    );
    const stored = await db.getSave(userId);
    expect(stored.state.realm).toEqual(r.body.state.realm);
    expect(stored.version).toBe(2);
    expect(stored.nonce).toBe(save.nonce + 1n);
    expect(db.logs[0].nonce).toBe(stored.nonce);
    const duplicate = await service.sync(userId, payload);
    expect(duplicate.status).toBe(409);
    expect((await db.getSave(userId)).state.realm).toEqual(stored.state.realm);
    expect((await db.getSave(userId)).version).toBe(2);
    expect(db.logs).toHaveLength(1);
  },
);

it('山河卷旧档保留进度，服务端拒绝越权前往与异地探索并原子回放合法行程', async () => {
  const save = await db.getSave(userId);
  save.state = beforeGongfa(save.state);
  save.state.realm.realmId = 'qi';
  save.state.realm.periodIndex = 1;
  save.state.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  save.state.mapProgress.realms.qingshilin = {
    exploration: 20,
    bossDefeated: false,
    claimedMilestones: [10, 20],
  };
  Reflect.deleteProperty(save.state.mapProgress, 'currentMapNodeId');
  Reflect.deleteProperty(save.state.mapProgress, 'dailyRunsByRealm');
  Reflect.deleteProperty(save.state.mapProgress, 'visitedRealmIds');
  Reflect.deleteProperty(save.state.sect, 'activeDuty');
  Reflect.deleteProperty(save.state.sect, 'dutyHistory');
  Reflect.deleteProperty(save.state, 'commerce');
  const legacy = ['qingshilin', 'baiyushan', 'zixiaodi', 'moyingu', 'jieyuan'];
  for (const id of Object.keys(save.state.mapProgress.realms)) {
    if (!legacy.includes(id)) Reflect.deleteProperty(save.state.mapProgress.realms, id);
  }
  db.saves.set(userId, save);
  expect((await sync({ baseVersion: 1, actions: [] })).statusCode).toBe(200);
  for (const command of [
    { type: 'travel', nodeId: 'baiyushan' },
    { type: 'travel', nodeId: 'tianqueyixu' },
    { type: 'explore', realmId: 'qingshilin', path: 0 },
  ]) {
    const denied = await sync({ baseVersion: 2, actions: [{ kind: 'map', command }] });
    expect(denied.statusCode).toBe(422);
    expect(denied.json().state.mapProgress.currentMapNodeId).toBe('tianchuan_city');
    expect(Object.keys(denied.json().state.mapProgress.realms)).toHaveLength(11);
    expect((await db.getSave(userId)).version).toBe(2);
  }

  const reply = await sync({
    baseVersion: 2,
    actions: [
      { kind: 'map', command: { type: 'travel', nodeId: 'qingshilin' } },
      { kind: 'map', command: { type: 'explore', realmId: 'qingshilin', path: 0 } },
    ],
  });
  expect(reply.statusCode).toBe(200);
  expect(reply.body).not.toContain(save.rngSeed);
  const saved = await db.getSave(userId);
  expect(saved.version).toBe(3);
  expect(saved.state.mapProgress.currentMapNodeId).toBe('qingshilin');
  expect(saved.state.mapProgress.realms.qingshilin.exploration).toBe(21);
  expect(saved.state.mapProgress.realms.qingshilin.claimedMilestones).toEqual([10, 20]);
  expect(saved.state.stamina.current).toBe(99);
});

it('权威回放原子计入每日扫荡次数，已通关拒绝开荒，独立日界重置后可以再战', async () => {
  const save = await db.getSave(userId);
  save.state.realm.realmId = 'yuanying';
  save.state.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  save.state.mapProgress.currentMapNodeId = 'qingshilin';
  save.state.mapProgress.realms.qingshilin = {
    exploration: 30,
    bossDefeated: true,
    claimedMilestones: [],
  };
  save.state.mapProgress.dailySweepsByRealm = { qingshilin: 49 };
  save.state=g.addItem(save.state,'map_token',2).nextState;
  save.state.stamina.reserve = 60;
  db.saves.set(userId, save);
  const sweep = (times: number) => ({
    kind: 'map',
    command: { type: 'sweep', realmId: 'qingshilin', times },
  });
  const failed = await sync({ baseVersion: 1, actions: [sweep(2)] });
  expect(failed.statusCode).toBe(409);
  expect(db.flags).toHaveLength(0);
  expect(await db.getSave(userId)).toEqual(save);

  const last = await sync({ baseVersion: 1, actions: [sweep(1)] });
  expect(last.statusCode).toBe(200);
  expect(last.json().state.mapProgress.dailySweepsByRealm).toEqual({ qingshilin: 50 });
  // 已通关秘境不能再开荒探索，只能扫荡。
  const explore = { kind: 'map', command: { type: 'explore', realmId: 'qingshilin', path: 0 } };
  expect((await sync({ baseVersion: 2, actions: [explore] })).statusCode).toBe(422);
  expect(db.flags.at(-1)?.detail).toMatchObject({ reason: 'realm_cleared' });
  expect((await sync({ baseVersion: 2, actions: [sweep(1)] })).statusCode).toBe(409);
  expect((await db.getSave(userId)).version).toBe(2);

  now += 86_400_000;
  const tomorrow = await sync({ baseVersion: 2, actions: [sweep(1)] });
  expect(tomorrow.statusCode).toBe(200);
  expect(tomorrow.json().state.mapProgress.dailySweepsByRealm).toEqual({ qingshilin: 1 });
});

it('按明确装备实例重放出售、拒绝金额和混入材料，旧版本重试不会重复结算', async () => {
  const save = await db.getSave(userId);
  save.state = g.addItem(save.state, 'gift_sword', 2).nextState;
  save.state = g.addItem(save.state, 'yaogu_1').nextState;
  db.saves.set(userId, save);
  const [left, sold, material] = save.state.inventory;
  const sale = { kind: 'sellEquipmentInstances', instanceIds: [sold.instanceId] };
  for (const action of [
    {...sale, spiritStoneMicro: g.unitsToMicros(10000)},
    {...sale, instanceIds:[sold.instanceId, material.instanceId]},
  ]) {
    expect((await sync({baseVersion:1, actions:[action]})).statusCode).toBe(422);
    expect(await db.getSave(userId)).toEqual(save);
  }
  const request = { baseVersion: 1, actions: [sale] };
  const competing = await Promise.all([sync(request), sync(request)]);
  const committed = competing.filter((response) => response.statusCode === 200);
  expect(committed).toHaveLength(1);
  expect([409, 423]).toContain(competing.find((response) => response !== committed[0])!.statusCode);
  expect(committed[0].json().actionResults).toEqual([{
    kind:'equipment-sale', instanceIds:[sold.instanceId], soldCount:1, spiritStoneMicro:g.unitsToMicros(5),
  }]);
  const after = await db.getSave(userId);
  expect(after.state.inventory).toEqual([left, material]);
  expect(after.state.resources.spiritStone).toBe(save.state.resources.spiritStone + g.unitsToMicros(5));
  expect((await sync({baseVersion:1, actions:[sale]})).statusCode).toBe(409);
  expect((await sync({baseVersion:2, actions:[sale]})).statusCode).toBe(422);
  expect(await db.getSave(userId)).toEqual(after);
});

it('差事同步仅使用权威时间结算，禁止客户端时长，跨9小时持续结算', async () => {
  const save = await db.getSave(userId);
  save.state.realm.realmId = 'qi';
  save.state.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  save.state = g.joinSect(save.state, 'qingyun').nextState;
  db.saves.set(userId, save);
  const command = { type: 'dutyStart', dutyId: 'patrol' };
  const start = (baseVersion: number, data: object) =>
    sync({ baseVersion, actions: [{ kind: 'sect', command: data }] });
  const denied = await start(1, { ...command, elapsedSec: 28800, contribution: 1000 });
  expect(denied.statusCode).toBe(422);
  expect(await db.getSave(userId)).toEqual(save);
  expect((await start(1, command)).statusCode).toBe(200);
  now += 600_000;
  const first = await sync({ baseVersion: 2, actions: [] });
  expect(first.json().state.sect).toMatchObject({
    contribution: 12,
    activeDuty: { completedRounds: 1 },
  });
  now += 9 * 3600_000;
  const paused = await sync({ baseVersion: 3, actions: [] });
  expect(paused.statusCode).toBe(200);
  expect(paused.json().state.sect).toMatchObject({
    contribution: 660,
    activeDuty: { paused: null, completedRounds: 55, elapsedSec: 0 },
  });
  now += 600_000;
  const noDoublePay = await sync({ baseVersion: 4, actions: [] });
  expect(noDoublePay.json().state.sect.contribution).toBe(672);
  expect((await start(5, { type: 'betray' })).json().state.sect.activeDuty).toBeNull();
});

it('宗门大比报名由服务端私有种子整场结算，拒收夹带结果，同日不可重报，必须是批次末尾', async () => {
  const save = await db.getSave(userId);
  save.state.realm.realmId = 'qi';
  save.state.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  save.state = g.joinSect(save.state, 'qingyun').nextState;
  db.saves.set(userId, save);
  const enter = { kind: 'sect', command: { type: 'tournament', scope: 'sect', track: 'qi' } };
  const forged = await sync({ baseVersion: 1, actions: [{ ...enter, command: { ...enter.command, playerRank: 1 } }] });
  expect(forged.statusCode).toBe(422);
  expect(await db.getSave(userId)).toEqual(save);
  const notLast = await sync({ baseVersion: 1, actions: [enter, { kind: 'sect', command: { type: 'salary' } }] });
  expect(notLast.statusCode).toBe(422);
  expect(await db.getSave(userId)).toEqual(save);

  const ok = await sync({ baseVersion: 1, actions: [enter] });
  expect(ok.statusCode).toBe(200);
  const record = ok.json().state.sect.tournaments.sect;
  expect(record.entrants).toHaveLength(64);
  expect(g.parseTournamentRecord(record)).toBeTruthy();
  // 记录可由动作种子重算，但下发的只是派生种子
  const stored = await db.getSave(userId);
  const seed = privateActionSeed(stored.rngSeed, stored.nonce);
  expect(record.seed).toEqual([...g.deriveTournamentSeed(seed)]);
  expect(record.seed).not.toEqual([seed.keyLow, seed.keyHigh]);
  expect(JSON.stringify(ok.json())).not.toContain(stored.rngSeed);

  const again = await sync({ baseVersion: 2, actions: [enter] });
  expect(again.statusCode).toBe(422);
  expect(again.json().state.sect.tournaments.sect).toEqual(record);
});

it('商盟权威回放校验入阁、整笔交易和战斗顺序，不采信客户端上报结果', async () => {
  const save = await db.getSave(userId);
  save.state.resources.spiritStone = g.unitsToMicros(100_000);
  save.state.realm.realmId = 'yuanying';
  save.state.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  db.saves.set(userId, save);
  const firstFloor = g.COMMERCE_CONFIG.floors[1];
  const good = firstFloor.goods[0];
  const admission = { kind: 'commerce', command: { type: 'bribe' } };
  const buy = {
    kind: 'commerce',
    command: { type: 'buy', locationId: firstFloor.id, itemId: good.itemId },
  };
  const fight = { kind: 'commerce', command: { type: 'challenge', golemId: 'iron' } };
  for (const bad of [buy, fight, { ...admission, command: { type: 'bribe', price: 0 } }]) {
    expect((await sync({ baseVersion: 1, actions: [bad] })).statusCode).toBe(422);
    expect(await db.getSave(userId)).toEqual(save);
  }
  const admitted = await sync({ baseVersion: 1, actions: [admission] });
  expect(admitted.statusCode).toBe(200);
  expect(admitted.json().state.commerce).toMatchObject({
    unlockedFloor: 1,
    bribedGate: true,
    defeatedGolems: [],
  });
  expect(admitted.json().state.resources.spiritStone).toBe(
    save.state.resources.spiritStone -
      g.unitsToMicros(g.COMMERCE_CONFIG.bribeSpiritStones),
  );
  expect((await sync({ baseVersion: 1, actions: [admission] })).statusCode).toBe(409);
  expect((await sync({ baseVersion: 2, actions: [fight, buy] })).statusCode).toBe(422);
  const battle = await sync({ baseVersion: 2, actions: [fight] });
  expect(battle.statusCode).toBe(200);
  expect(battle.json().actionResults[0]).toMatchObject({
    kind: 'commerce_golem',
    won: true,
    golemId: 'iron',
  });
  expect(battle.json().state.commerce).toMatchObject({
    unlockedFloor: 2,
    bribedGate: true,
    defeatedGolems: ['iron'],
  });
  expect(battle.body).not.toContain(save.rngSeed);
});

async function fundArtifact() {
  const save=await db.getSave(userId);
  save.state.realm.realmId='jindan';
  save.state.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  save.state.resources.spiritStone=g.unitsToMicros(10000);
  for(const id of g.ART.raw)save.state=g.addItem(save.state,id,g.ART.craftSets*2).nextState;
  db.saves.set(userId,save);
  return save;
}
const craftArtifact={kind:'artifact',serial:1,
  intent:{type:'craft',form:0,prefix:0,middle:0}} as const;
it('法宝随机动作必须置末，拒绝旧喂养、伪造器纹与未领悟神通，失败不写档',async()=>{
  const save=await fundArtifact();
  const before=structuredClone(save);
  for(const actions of [
    [craftArtifact,{kind:'preset',id:'balanced'}],
    [{kind:'artifact',serial:1,intent:{type:'strength',id:1,raw:[1,0,0,0]}},{kind:'preset',id:'balanced'}],
    [{kind:'growth',command:{type:'artifact',instanceIds:[1],iron:10}}],
    [{...craftArtifact,intent:{...craftArtifact.intent,runes:[{id:0,grade:5}]}}],
  ]){
    expect((await sync({baseVersion:1,actions})).statusCode).toBe(422);
    expect(await db.getSave(userId)).toEqual(before);
  }
  const unavailable=await sync({baseVersion:1,actions:[{...craftArtifact,intent:{...craftArtifact.intent,skill:3}}]});
  expect(unavailable.statusCode).toBe(422);
  expect(await db.getSave(userId)).toEqual(before);
});
it('法宝炼制只扣一次，丢包恢复原回执；过期序号与复用请求号不能重复入账',async()=>{
  const save=await fundArtifact();
  const body={baseVersion:1,qiRequestId:'1'.repeat(32),actions:[{kind:'preset',id:'balanced'},craftArtifact]};
  const result=await sync(body);
  expect(result.statusCode,result.body.slice(0,120)).toBe(200);
  const data=result.json();
  expect(data.actionResults[1]).toMatchObject({type:'craft',serial:1,stones:g.ART.craftPrice});
  expect(data.state.artifacts.list).toHaveLength(1);
  expect(data.state.artifacts.list[0]).toMatchObject({id:1,grade:0,plus:0,skill:-1,passive:-1,level:0,passiveLevel:0,runes:[]});
  expect(data.state.resources.spiritStone).toBe(g.unitsToMicros(10000-g.ART.craftPrice));
  expect(g.artifactStock(data.state)).toEqual([3,3,3,3]);
  expect(result.body).not.toContain(save.rngSeed);
  const retry=await sync(body);
  expect(retry.statusCode).toBe(200);
  expect(retry.json().actionResults).toEqual(data.actionResults);
  expect(retry.json().state.artifacts).toEqual(data.state.artifacts);
  expect((await sync({...body,actions:[craftArtifact]})).statusCode).toBe(409);
  const stale=await sync({...body,baseVersion:2,qiRequestId:'2'.repeat(32)});
  expect(stale.statusCode).toBe(409);
  expect(stale.json().message).toContain('法宝状态已变');
  expect((await db.getSave(userId)).state.artifacts).toEqual(data.state.artifacts);
});
it('法宝按服务端时间温养，佩戴冷却到期前拒绝，恰好到点可以卸下',async()=>{
  await fundArtifact();
  const first=await sync({baseVersion:1,actions:[craftArtifact]});
  expect(first.statusCode).toBe(200);
  const equip={kind:'artifact',serial:2,intent:{type:'equip',id:1}};
  const worn=await sync({baseVersion:2,actions:[equip]});
  expect(worn.statusCode).toBe(200);
  expect(worn.json().state.artifacts.nextSwitchAt).toBe(now+g.ART.cooldownMs);
  const change={baseVersion:3,actions:[{...equip,serial:3}]};
  now+=g.ART.cooldownMs-1;
  const early=await sync(change);
  expect(early.statusCode).toBe(409);
  expect(early.json().message).toBe('法宝切换尚在冷却');
  expect((await db.getSave(userId)).state.artifacts.equipped).toBe(1);
  now+=1;
  const removed=await sync(change);
  expect(removed.statusCode).toBe(200);
  const state=removed.json().state;
  expect(state.artifacts.equipped).toBeNull();
  expect(state.artifacts.list[0].warmMs).toBe(g.ART.cooldownMs);
  now+=10000;
  expect((await sync({baseVersion:4,actions:[]})).json().state.artifacts.list[0].warmMs).toBe(g.ART.cooldownMs);
});

it('丹成九转单炉仅服务端保存随机值，登录同步与请求恢复不泄露随机值',async()=>{
  const save=await fundArtifact();
  let p=g.joinSect(save.state,'qingyun').nextState;
  p.resources.spiritStone=g.unitsToMicros(30000);
  for(const id of g.ART.raw)p=g.addItem(p,id,80).nextState;
  const apply=(intent:g.ArtifactIntent)=>{
    const r=g.executeArtifact(p,p.artifacts.serial+1,intent,{keyLow:1,keyHigh:2},now);
    expect(r.ok,r.reason).toBe(true);
    p=r.nextState;
  };
  apply(craftArtifact.intent);
  for(let i=1;i<=10;i++)apply({type:'strength',id:1,raw:g.artifactStrengthMaterials(p.artifacts.list[0])});
  apply({type:'awaken',id:1,slot:'skill',choice:14});
  p.artifacts.learned.push(12);
  apply({type:'reshape',id:1,form:0,prefix:0,middle:0,skill:12,passive:-1,trigger:-1,branch:-1,raw:g.selectArtifactMaterials(p,2)});
  apply({type:'equip',id:1});
  expect(p.artifacts.equipped).toBe(1);
  const recipeId='foundation_breakthrough';
  p.alchemy={...g.freshAlchemy(),learnedRecipes:[recipeId],rank:1,apprenticed:true};
  p.resources.herb=g.unitsToMicros(8000);
  for(const material of g.getAlchemyPlan(p,recipeId)!.materials)
    p=g.addItem(p,material.itemId,material.quantity*4).nextState;
  save.state=p;
  db.saves.set(userId,save);
  const craft={type:'craft' as const,recipeId,batches:1};
  const command={type:'alchemy',intent:craft,quote:g.alchemyQuote(p,craft),actionId:1};
  const body={baseVersion:1,actions:[{kind:'growth',command}],qiRequestId:'c'.repeat(32)};
  const opened=await sync(body);
  expect(opened.statusCode).toBe(200);
  const stored=(await db.getSave(userId)).state.alchemy!.job!.reserve!.rolls;
  expect(stored).toHaveLength(1);
  expect(stored.some(roll=>roll!==0)).toBe(true);
  for(const response of [opened,await sync(body),await sync({baseVersion:2,actions:[]})]){
    expect(response.statusCode).toBe(200);
    expect(response.json().state.alchemy.job.reserve.rolls).toEqual([0]);
  }
  expect((await db.getSave(userId)).state.alchemy!.job!.reserve!.rolls).toEqual(stored);
});

it('GET health 与认证声明属性规则；旧或未知客户端在读档、时间和动作写入之前收到 426', async () => {
  const h = await app.inject({url:'/health'});
  expect(h.json()).toMatchObject({attributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, status:'ok'});
  expect(h.headers['cache-control']).toBe('no-store');
  const before = structuredClone(await db.getSave(userId));
  const logsBefore = db.logs.length;
  now += 60 * 60 * 1000;
  for (const clientAttributeRulesVersion of [undefined,0,1,3,'2']) {
    const denied = await sync({clientAttributeRulesVersion, baseVersion:before.version,
      actions:[{kind:'testRoots'}]});
    expect(denied.statusCode).toBe(426);
    expect(denied.json()).toMatchObject({attributeRulesVersion:2,version:before.version,actionResults:[]});
    expect(await db.getSave(userId)).toEqual(before);
    expect(db.flags).toHaveLength(0);
    expect(db.logs).toHaveLength(logsBefore);
  }
  const current = await sync({baseVersion:before.version,actions:[{kind:'testRoots'}]});
  expect(current.statusCode).toBe(200);
  expect(current.json().attributeRulesVersion).toBe(2);
  expect((await db.getSave(userId)).version).toBe(before.version+1);
});

it('祈仙阶按服务端定价，同一笔购买重复提交不重复扣费发货',async()=>{
  const save=await db.getSave(userId);
  save.state.immortalFate=300;
  db.saves.set(userId,save);
  const command={type:'buy',locationId:'qixian',itemId:'secret_rainbow_stone',quantity:5};
  const body={baseVersion:1,actions:[{kind:'commerce',command}],qiRequestId:'9'.repeat(32)};
  expect((await sync({...body,actions:[{kind:'commerce',command:{...command,price:0}}]})).statusCode).toBe(422);
  for(let i=0;i<2;i++){
    const response=await sync(body);
    expect(response.statusCode).toBe(200);
    expect(response.json().state.immortalFate).toBe(275);
    expect(response.json().state.commerce.qixian.daily.secret_rainbow_stone).toBe(5);
  }
  expect(g.countUnlockedItem((await db.getSave(userId)).state,'secret_rainbow_stone')).toBe(5);
});

it('道徒云存档按服务器时间驻守，掉落先寄存，领取断线重试不会发两次',async()=>{
  const save=await db.getSave(userId);
  save.state.realm.realmId='jindan';
  save.state.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  save.state.mapProgress.realms.qingshilin={exploration:30,bossDefeated:true,claimedMilestones:[]};
  save.state=g.addItem(save.state,'disciple_recruit_blue',10).nextState;
  db.saves.set(userId,save);
  const day=save.state.stamina.lastResetDayKey;
  function submit(baseVersion:number,serial:number,command:g.DiscipleCommand){
    return sync({baseVersion,qiRequestId:String(serial+1).repeat(32),actions:[{kind:'disciples',serial,day,command}]});
  }
  const draw=await submit(1,0,{type:'recruit',tier:'blue',count:10});
  expect(draw.statusCode).toBe(200);
  const station=await submit(2,1,{type:'station',id:1,realmId:'qingshilin'});
  expect(station.statusCode).toBe(200);
  const start=station.json().state;
  now+=g.DISCIPLE_RULES.roundMs*3+100;
  const away=await sync({baseVersion:3,actions:[]});
  expect(away.statusCode).toBe(200);
  const p=away.json().state,u=p.disciples.units[0];
  expect(u.pending).toBe(3);
  expect(u.depot.spiritStones).toBeGreaterThan(0);
  expect(p.mapProgress.dailySweepsByRealm).toEqual({qingshilin:3});
  expect(p.stamina.current).toBe(start.stamina.current);
  expect(g.countUnlockedItem(p,'map_token')).toBe(0);
  const claim=()=>submit(4,2,{type:'claim',id:1});
  const first=await claim();
  expect(first.statusCode).toBe(200);
  expect(first.json().state.resources.spiritStone).toBe(p.resources.spiritStone+g.unitsToMicros(u.depot.spiritStones));
  expect(first.json().state.disciples.units[0].pending).toBe(0);
  const retry=await claim();
  expect(retry.statusCode).toBe(200);
  expect(retry.json().state).toEqual(first.json().state);
  expect((await db.getSave(userId)).version).toBe(5);
});
