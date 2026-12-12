import { injectHero, testMeta, TEST_PROFILE } from './accountFixture';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient, Prisma } from '@prisma/client';
import Redis from 'ioredis';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { PrismaStorage } from '../src/services/prismaStorage';
import { RedisSyncLock } from '../src/services/redisLock';
import { initialSave, SyncService } from '../src/services/sync';
import legacyGongfaFixtures from '../../../packages/shared/tests/fixtures/gongfa/legacy-saves.json';
import preSectDutyFixture from '../../../packages/shared/tests/fixtures/gongfa/pre-sect-duty-save.json';
import cloudHistory from '../../../packages/shared/tests/fixtures/gongfa/cloud-history.json';
import { legacyDenominationCases } from '../../../packages/shared/tests/fixtures/gongfa/save-era-cases';

/** Explicit test URLs only. Each run migrates and drops its own random schema. */
async function main() {
  if (!process.env.PG_TEST_URL || !process.env.REDIS_TEST_URL)
    throw new Error('Set PG_TEST_URL and REDIS_TEST_URL to isolated test services');
  const schema = `xianxia_t41_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(process.env.PG_TEST_URL);
  url.searchParams.set('schema', schema);
  const admin = new PrismaClient({ datasourceUrl: process.env.PG_TEST_URL });
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  const redis = new Redis(process.env.REDIS_TEST_URL, { maxRetriesPerRequest: 1 });
  const storage = new PrismaStorage(db),
    locks = new RedisSyncLock(redis);
  /** 直接写库的老玩家：补上注册元数据与角色资料。 */
  const seedUser = async (...args: Parameters<typeof storage.createUser> extends [infer A, infer B, infer C, ...unknown[]] ? [A, B, C] : never) => {
    const user = await storage.createUser(args[0], args[1], args[2], testMeta(Date.now()));
    if (!user) return user;
    return db.user.update({ where: { id: user.id }, data: TEST_PROFILE });
  };
  const start = 1800000000000;
  let now = start,
    createdSchema = false;
  const app = await buildApp({
    storage,
    locks,
    jwtSecret: randomBytes(32).toString('hex'),
    now: () => now,
  });
  const keys = new Set<string>();
  const make = async (name: string) => {
    const save = initialSave(now);
    save.state = g.addItem(save.state, 'longevity_mortal', 2).nextState;
    const user = (await seedUser(name, 'unused-integration-fixture-hash', save))!;
    keys.add(`lock:sync:${user.id}`);
    return user;
  };
  const consume = (p: g.PlayerState): g.ClientAction[] => [
    { kind: 'growth', command: { type: 'usePill', instanceId: p.inventory[0].instanceId } },
  ];
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    createdSchema = true;
    await new Promise<void>((resolveRun, reject) => {
      const child = spawn('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
        cwd: resolve(__dirname, '..'),
        env: { ...process.env, DATABASE_URL: url.toString() },
        stdio: 'ignore',
      });
      child.once('error', reject);
      child.once('exit', (code) =>
        code === 0
          ? resolveRun()
          : reject(new Error(`Isolated schema migration failed (exit ${code})`)),
      );
    });
    const current = await db.$queryRaw<{ schema: string }[]>`SELECT current_schema() AS schema`;
    assert.equal(current[0].schema, schema);
    console.log('PASS isolated PostgreSQL migration');

    const auth = await injectHero(app,{ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'integration_hero', password: 'integration-disposable-password' });
    assert.equal(auth.statusCode, 200);
    const user = auth.json().user as { id: string };
    keys.add(`lock:sync:${user.id}`);
    const headers = {
      'x-game-rules': g.GAME_RULES_VERSION,
      authorization: `Bearer ${auth.json().token}`,
      'content-type': 'application/json',
    };
    const before = await storage.getSave(user.id);
    const request = (body: unknown) =>
      app.inject({ method: 'POST', url: '/api/sync', headers, payload: JSON.stringify({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, ...body as object }) });
    assert.ok((await storage.getUser(user.id))!.passwordHash.startsWith('$2b$12$'));
    assert.ok(!auth.body.includes('passwordHash'));
    now = start + 60000;
    for (const clientAttributeRulesVersion of [undefined,0,2]) {
      const denied = await request({clientAttributeRulesVersion,baseVersion:before.version,actions:[{kind:'testRoots'}]});
      assert.equal(denied.statusCode,426);
      assert.equal(denied.json().attributeRulesVersion,g.ATTRIBUTE_RULES_VERSION);
      assert.deepEqual(await storage.getSave(user.id),before);
      assert.equal(await db.antiCheatFlag.count({where:{userId:user.id}}),0);
    }
    console.log('PASS attribute protocol rejects incompatible clients before state, nonce, clock and audit writes');

    for (const extra of [
      { state: {} },
      { serverNow: now + 30 * 86400000 },
      { pendingMs: 999 },
      { actions: [{ kind: 'realmBreakthrough', authoritativeRoll: 0 }] },
    ]) {
      const r = await request({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 1, actions: [], ...extra });
      assert.equal(r.statusCode, 422);
      assert.deepEqual(r.json().state, before.state);
      assert.ok(!r.body.includes(before.rngSeed));
    }
    assert.equal(await db.antiCheatFlag.count({ where: { userId: user.id } }), 4);
    assert.deepEqual(await storage.getSave(user.id), before);
    console.log('PASS private seed / password hash isolation and persisted anti-cheat flags');

    now = start - 10000;
    assert.equal(
      (await request({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 1, actions: [] })).json().tickSummary.appliedSeconds,
      0,
    );
    now = start + 30 * 86400000;
    const capped = await request({ clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 2, actions: [] });
    assert.equal(capped.json().tickSummary.appliedSeconds, 86400);
    assert.equal(capped.json().state.age - before.state.age, 12);
    console.log('PASS server clock rollback and 24h cap');

    now = start;
    const service = new SyncService(storage, locks, () => now);
    const concurrent = await make('concurrent'),
      cs = await storage.getSave(concurrent.id);
    now += 600;
    const results = await Promise.all(
      Array.from({ length: 32 }, () =>
        service.sync(concurrent.id, { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 1, actions: consume(cs.state) }),
      ),
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.ok(results.every((r) => [200, 409, 423].includes(r.status)));
    const saved = await storage.getSave(concurrent.id);
    assert.equal(saved.state.inventory[0].quantity, 1);
    assert.equal(saved.version, 2);
    assert.equal(saved.nonce, 1n);
    assert.equal(saved.pendingMs, 600);
    assert.equal(await db.actionLog.count({ where: { userId: concurrent.id } }), 1);
    console.log('PASS 32 concurrent requests commit exactly once');

    now = start;
    const expired = await make('expired_lease'),
      es = await storage.getSave(expired.id);
    let reads = 0;
    let release!: () => void;
    const barrier = new Promise<void>((r) => {
      release = r;
    });
    const racing = new Proxy(storage, {
      get(target, prop) {
        if (prop === 'getSave')
          return async (id: string) => {
            const s = await target.getSave(id);
            if (++reads === 8) release();
            await barrier;
            return s;
          };
        const value: unknown = Reflect.get(target, prop);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const cas = new SyncService(
      racing,
      { acquire: async () => 'lost-lease', release: async () => {} },
      () => now,
    );
    const competed = await Promise.all(
      Array.from({ length: 8 }, () =>
        cas.sync(expired.id, { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 1, actions: consume(es.state) }),
      ),
    );
    assert.equal(competed.filter((r) => r.status === 200).length, 1);
    assert.equal(competed.filter((r) => r.status === 409).length, 7);
    assert.equal((await storage.getSave(expired.id)).state.inventory[0].quantity, 1);
    assert.equal(await db.actionLog.count({ where: { userId: expired.id } }), 1);
    console.log('PASS real PostgreSQL CAS after simulated lease loss');

    await db.$executeRawUnsafe(
      "CREATE FUNCTION review_fail_insert() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'integration_forced_failure'; END; $$ LANGUAGE plpgsql",
    );
    for (const table of ['action_logs', 'save_snapshots']) {
      now = start;
      const u = await make(`rollback_${table}`);
      now += 600;
      await service.sync(u.id, { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 1, actions: [] });
      const original = await storage.getSave(u.id);
      await db.$executeRawUnsafe(
        `CREATE TRIGGER fail_insert BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION review_fail_insert()`,
      );
      try {
        now += 86400000;
        await assert.rejects(() =>
          service.sync(u.id, {
            clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: original.version,
            actions: consume(original.state),
          }),
        );
        assert.deepEqual(await storage.getSave(u.id), original);
        assert.equal(await db.actionLog.count({ where: { userId: u.id } }), 0);
        assert.equal(await db.saveSnapshot.count({ where: { userId: u.id } }), 0);
        assert.equal(await redis.get(`lock:sync:${u.id}`), null);
      } finally {
        await db.$executeRawUnsafe(`DROP TRIGGER fail_insert ON "${table}"`);
      }
    }
    console.log(
      'PASS audit/snapshot failure rolls back save, version, nonce and time remainder',
    );

    now = start;
    const time = await make('time_partition');
    let applied = 0;
    for (let i = 1; i <= 100; i++) {
      now = start + i * 600;
      const r = await service.sync(time.id, { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: i, actions: [] });
      assert.equal(r.status, 200);
      applied += r.body.tickSummary!.appliedSeconds;
      assert.equal((await storage.getSave(time.id)).pendingMs, (i * 600) % 1000);
    }
    assert.equal(applied, 60);
    const final = await storage.getSave(time.id);
    const expected = g.applyTimeTick(initialSave(start).state, 60).nextState;
    // JSONB驱动可能规整末位浮点数；比较引擎的整数秒轴而非十进制尾数。
    assert.equal(g.gameAgeSeconds(final.state.age), g.gameAgeSeconds(expected.age));
    assert.deepEqual(final.state.realm, expected.realm);
    assert.equal(final.pendingMs, 0);
    for (const pendingMs of [-1, 1000])
      await assert.rejects(() =>
        db.save.update({ where: { userId: time.id }, data: { pendingMs } }),
      );
    assert.deepEqual(await storage.getSave(time.id), final);
    // Omitting the new column still gets a safe zero default (legacy creation path).
    const legacy = await db.user.create({
      data: {
        username: 'legacy_default',
        passwordHash: 'unused',
        registerDeviceId: '00000000-0000-4000-8000-000000000001',
        registerIp: '127.0.0.1',
        save: {
          create: {
            stateJson: JSON.parse(
              JSON.stringify(initialSave(start).state),
            ) as Prisma.InputJsonValue,
            lastSyncAt: new Date(start),
            rngSeed: randomBytes(32).toString('hex'),
          },
        },
      },
    });
    assert.equal((await storage.getSave(legacy.id)).pendingMs, 0);
    console.log('PASS 100x600ms = 60s, remainder range constraint and migration default');
    now = start;
    const cutover = start + 500;
    const player = await make('cultivation_cutover');
    const original = await storage.getSave(player.id);
    const v3 = new SyncService(storage, locks, () => now, {effectiveAt:cutover});
    now = cutover;
    const v3Request = {clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:1,clientTribulationRulesVersion: 1, clientNumericVersion:3,actions:[]};
    assert.equal((await v3.sync(player.id,{clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:1,actions:[]})).status,426);
    await db.$executeRawUnsafe(
      'CREATE TRIGGER fail_cultivation_snapshot BEFORE INSERT ON "cultivation_migrations" FOR EACH ROW EXECUTE FUNCTION review_fail_insert()',
    );
    try {
      await assert.rejects(() => v3.sync(player.id,v3Request));
      assert.deepEqual(await storage.getSave(player.id),original);
      assert.equal(await db.cultivationMigration.count({where:{userId:player.id}}),0);
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER fail_cultivation_snapshot ON "cultivation_migrations"');
    }
    const migrated = await Promise.all(Array.from({length:16},()=>v3.sync(player.id,v3Request)));
    assert.equal(migrated.filter((receipt)=>receipt.status===200).length,1);
    const recorded = await db.cultivationMigration.findUniqueOrThrow({where:{userId:player.id}});
    assert.equal(recorded.migratedVersion,2);
    assert.deepEqual((recorded.backupJson as unknown as {state:g.PlayerState}).state,original.state);
    const v3State = (await storage.getSave(player.id)).state;
    assert.equal(v3State.numericVersion,3);
    assert.equal(v3State.cultivationV3?.phaseMs,500);
    const sticky = new SyncService(storage,locks,()=>now);
    assert.equal((await sticky.sync(player.id,{clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:2,actions:[]})).status,426);

    // Exact JSONB and action-log SQL roundtrip, with a real manual gate and its actual outcome.
    v3State.realm = {realmId:'qi',periodIndex:2,layer:10,cultivationMicro:'9007199254740993'};
    v3State.lifespan.base = g.getRealmConfig('qi').baseLifespan;
    v3State.cultivationV3!.ledger.openingMicro = '9007199254740993';
    await db.save.update({where:{userId:player.id},data:{stateJson:JSON.parse(JSON.stringify(v3State))}});
    assert.equal((await storage.getSave(player.id)).state.realm.cultivationMicro,'9007199254740993');
    const action = await sticky.sync(player.id,{
      clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:2,clientTribulationRulesVersion: 1, clientNumericVersion:3,actions:[{kind:'realmBreakthrough'}],
    });
    assert.equal(action.status,200);
    const wire = action.body.actionResults[0] as {consumedCultivationMicro:unknown; roll:number};
    assert.equal(typeof wire.consumedCultivationMicro,'string');
    assert.equal(typeof (await storage.getSave(player.id)).state.realm.cultivationMicro,'string');
    const log = await db.actionLog.findFirstOrThrow({where:{userId:player.id}});
    const audit = log.payloadJson as unknown as {action:unknown;result:typeof wire};
    const {roll:loggedRoll,...loggedDetail} = audit.result;
    const {roll:wireRoll,...wireDetail} = wire;
    assert.deepEqual(audit.action,{kind:'realmBreakthrough'});
    assert.deepEqual(loggedDetail,wireDetail);
    // PostgreSQL JSONB can normalize the last decimal digit of a binary probability.
    // String-encoded amounts and all other receipt fields still match exactly.
    assert.ok(Math.abs(loggedRoll-wireRoll)<=Number.EPSILON);
    console.log('PASS PostgreSQL cultivation latch, atomic backup and exact JSONB / audit roundtrip');

    const oldRules = await storage.getSave(player.id);
    const rulesAt = cutover + 1234;
    const rules = new SyncService(storage, locks, () => now, {rulesEffectiveAt:rulesAt});
    now = rulesAt;
    const oldRequest = {clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:oldRules.version,clientTribulationRulesVersion: 1, clientNumericVersion:3,actions:[]};
    const newRequest = {...oldRequest,clientCultivationRulesVersion:2};
    assert.equal((await rules.sync(player.id,oldRequest)).status,426);
    assert.deepEqual(await storage.getSave(player.id),oldRules);
    await db.$executeRawUnsafe(
      'CREATE TRIGGER fail_rules_snapshot BEFORE INSERT ON "cultivation_rules_migrations" FOR EACH ROW EXECUTE FUNCTION review_fail_insert()',
    );
    try {
      await assert.rejects(() => rules.sync(player.id,newRequest));
      assert.deepEqual(await storage.getSave(player.id),oldRules);
      assert.equal(await db.cultivationRulesMigration.count({where:{userId:player.id}}),0);
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER fail_rules_snapshot ON "cultivation_rules_migrations"');
    }
    const attempted = await Promise.all(Array.from({length:16},()=>rules.sync(player.id,newRequest)));
    assert.equal(attempted.filter((receipt)=>receipt.status===200).length,1);
    const afterRules = await storage.getSave(player.id);
    assert.equal(afterRules.state.cultivationRulesVersion,2);
    assert.ok(g.validNumericState(afterRules.state));
    assert.equal(afterRules.lastSyncAt,rulesAt);
    const rulesRecord = await db.cultivationRulesMigration.findUniqueOrThrow({
      where:{userId_targetRulesVersion:{userId:player.id,targetRulesVersion:2}},
    });
    assert.equal(rulesRecord.migratedVersion,afterRules.version);
    assert.deepEqual((rulesRecord.backupJson as unknown as {state:g.PlayerState}).state,oldRules.state);
    assert.deepEqual(await db.cultivationMigration.findUniqueOrThrow({where:{userId:player.id}}),recorded);
    const stickyRules = new SyncService(storage,locks,()=>now);
    assert.equal((await stickyRules.sync(player.id,{...oldRequest,clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion:afterRules.version})).status,426);
    const nextBirth = await stickyRules.createInitialSave(now+12345);
    assert.equal(nextBirth.state.cultivationRulesVersion,2);
    assert.equal(nextBirth.state.realm.cultivationMicro,'0');
    assert.equal(nextBirth.lastSyncAt, now+12345);
    assert.equal(nextBirth.state.age,16);
    console.log('PASS PostgreSQL rules-2 latch, old protocol rejection, 16 competing requests, rollback and separate backups');

    const originalGongfa = initialSave(now, cutover, rulesAt);
    const historical = structuredClone(legacyGongfaFixtures.fullPoolLockedBooks) as g.PlayerState;
    originalGongfa.state = g.migrateCultivationRulesV2(g.migrateCultivationV3(historical, cutover), rulesAt);
    const oldPlayer = (await seedUser('legacy_gongfa', 'unused-test-hash', originalGongfa))!;
    keys.add(`lock:sync:${oldPlayer.id}`);
    const archived = await storage.getSave(oldPlayer.id);
    const migrate = { ...newRequest, baseVersion: archived.version };
    const purchase = { kind: 'skill', command: { type: 'upgrade', skillId: 'gf_common_origin' } };
    assert.equal((await stickyRules.sync(oldPlayer.id, { ...migrate, clientSkillSystemVersion: undefined, actions: [purchase] })).status, 426);
    assert.equal((await stickyRules.sync(oldPlayer.id, { ...migrate, actions: [purchase] })).status, 409);
    assert.deepEqual(await storage.getSave(oldPlayer.id), archived);
    assert.equal(await db.antiCheatFlag.count({ where: { userId: oldPlayer.id } }), 0);
    await db.$executeRawUnsafe(
      'CREATE TRIGGER fail_gongfa_snapshot BEFORE INSERT ON "gongfa_migrations" FOR EACH ROW EXECUTE FUNCTION review_fail_insert()',
    );
    try {
      await assert.rejects(() => stickyRules.sync(oldPlayer.id, migrate));
      assert.deepEqual(await storage.getSave(oldPlayer.id), archived);
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER fail_gongfa_snapshot ON "gongfa_migrations"');
    }
    const migrations = await Promise.all(Array.from({length: 16}, () => stickyRules.sync(oldPlayer.id, migrate)));
    assert.equal(migrations.filter((entry) => entry.status === 200).length, 1);
    const migratedGongfa = await storage.getSave(oldPlayer.id);
    assert.equal(migratedGongfa.state.migrationStudyQiCredit, 20960);
    assert.equal(migratedGongfa.state.spiritQi, historical.spiritQi);
    assert.deepEqual(migratedGongfa.state.inventory, archived.state.inventory);
    assert.deepEqual(migratedGongfa.state.cultivationV3, archived.state.cultivationV3);
    const entry = await db.gongfaMigration.findFirstOrThrow({ where: { userId: oldPlayer.id } });
    assert.deepEqual((entry.backupJson as unknown as {state: g.PlayerState}).state, archived.state);
    assert.equal(entry.sourceSnapshotHash, migratedGongfa.state.gongfaMigration?.sourceSnapshotHash);
    const expenses = await Promise.all(Array.from({length: 16}, () =>
      stickyRules.sync(oldPlayer.id, {...migrate, baseVersion: migratedGongfa.version, actions:[purchase]})));
    assert.equal(expenses.filter((expense) => expense.status === 200).length, 1);
    const finalGongfa = await storage.getSave(oldPlayer.id);
    assert.equal(finalGongfa.state.migrationStudyQiCredit, 20880);
    assert.equal(finalGongfa.state.spiritQi, historical.spiritQi);
    assert.equal(finalGongfa.nonce, archived.nonce + 1n);
    assert.equal(await db.gongfaMigration.count({where:{userId:oldPlayer.id}}),1);
    console.log('PASS PostgreSQL gongfa preflight, full-pool 20960 credit, rollback, migration race and no double-spend');

    const createFixture = async (name: string, state: unknown) => {
      const user = (await seedUser(name, 'unused-test-hash', { ...initialSave(now), state: state as g.PlayerState }))!;
      keys.add(`lock:sync:${user.id}`);
      const authorization = `Bearer ${app.jwt.sign({ sub: user.id, iss: 'xianxia-idle' })}`;
      return {
        ...user,
        send: (actions: unknown[] = []) => app.inject({
          method: 'POST', url: '/api/sync/gongfa-v1', headers: { authorization, 'x-game-rules': g.GAME_RULES_VERSION },
          payload: { ...newRequest, baseVersion: 1, actions },
        }),
      };
    };
    const preduty = await createFixture('pre_duty_gongfa', preSectDutyFixture);
    const predutyBefore = await storage.getSave(preduty.id);
    assert.equal((await preduty.send()).statusCode, 200);
    const predutyAfter = await storage.getSave(preduty.id);
    assert.equal(predutyAfter.version, 2);
    assert.equal(predutyAfter.state.skillSystemVersion, g.SKILL_SYSTEM_VERSION);
    assert.equal(predutyAfter.state.sect.activeDuty, null);
    assert.deepEqual(predutyAfter.state.sect.dutyHistory, []);
    assert.deepEqual(predutyAfter.state.commerce, g.createInitialCommerce());
    const predutyReceipt = await db.gongfaMigration.findFirstOrThrow({ where: { userId: preduty.id } });
    assert.deepEqual(predutyReceipt.backupJson, {
      state: predutyBefore.state, version: predutyBefore.version, lastSyncAt: predutyBefore.lastSyncAt,
      pendingMs: predutyBefore.pendingMs, sourceSnapshotHash: predutyReceipt.sourceSnapshotHash,
    });
    assert.equal(await db.antiCheatFlag.count({ where: { userId: preduty.id } }), 0);

    for (const [commit, state] of Object.entries(cloudHistory)) {
      const fixture = await createFixture(`cloud_${commit}`, state);
      const before = await storage.getSave(fixture.id);
      assert.equal((await fixture.send()).statusCode, 200, commit);
      const after = await storage.getSave(fixture.id);
      assert.equal(after.version, 2);
      assert.equal(after.state.realm.cultivationMicro, '0');
      assert.equal(after.nonce, before.nonce);
      const receipt = await db.gongfaMigration.findFirstOrThrow({ where: { userId: fixture.id } });
      assert.deepEqual((receipt.backupJson as { state: unknown }).state, before.state);
    }
    const { v2: genuineV2, withoutVersion: missingNumeric, withoutIdentity: missingIdentity } = legacyDenominationCases();
    const v2Fixture = await createFixture('balanced_v2_gongfa', genuineV2);
    assert.equal((await v2Fixture.send()).statusCode, 200);
    const v2After = await storage.getSave(v2Fixture.id);
    assert.equal(v2After.state.cultivationV3?.migration.fromVersion, 2);
    assert.equal(v2After.state.cultivationV3?.migration.oldBalanceMicro, '57600');
    assert.equal(v2After.state.realm.cultivationMicro, '2400');
    assert.equal(v2After.state.migrationStudyQiCredit, 20_960);
    const v2Receipt = await db.gongfaMigration.findFirstOrThrow({ where: { userId: v2Fixture.id } });
    assert.deepEqual((v2Receipt.backupJson as { state: unknown }).state, genuineV2);
    assert.equal((await v2Fixture.send()).statusCode, 409);
    assert.deepEqual(await storage.getSave(v2Fixture.id), v2After);

    const { rawOre: _missingOre, ...incompleteResources } = originalGongfa.state.resources;
    const { activeDuty: _missingDuty, ...incompleteSect } = historical.sect;
    const { dutyHistory: _missingHistory, ...noDuties } = incompleteSect;
    const { commerce: _missingCommerce, ...obsoleteV3 } = originalGongfa.state;
    const invalidCultivationReceipt = structuredClone(finalGongfa.state);
    Reflect.deleteProperty(invalidCultivationReceipt.cultivationV3!.migration, 'originSkillLevel');
    const corrupted = [
      { ...originalGongfa.state, resources: incompleteResources },
      { ...originalGongfa.state, resources: { ...originalGongfa.state.resources, rawOre: -1 } },
      { ...historical, sect: incompleteSect },
      { ...historical, sect: noDuties },
      obsoleteV3,
      { ...finalGongfa.state, resources: incompleteResources },
      { ...finalGongfa.state, caveFacilityLevels: { ...finalGongfa.state.caveFacilityLevels, vein: 0 } },
      invalidCultivationReceipt,
      missingNumeric,
      missingIdentity,
    ];
    for (const [index, state] of corrupted.entries()) {
      const invalid = await createFixture(`corrupt_gongfa_${index}`, state);
      const before = await storage.getSave(invalid.id);
      assert.equal((await invalid.send()).statusCode, 503, `corrupt fixture ${index}`);
      assert.equal((await invalid.send([{ kind: 'not_a_valid_action' }])).statusCode, 503);
      assert.deepEqual(await storage.getSave(invalid.id), before);
      assert.equal(await db.gongfaMigration.count({ where: { userId: invalid.id } }), 0);
      assert.equal(await db.cultivationMigration.count({ where: { userId: invalid.id } }), 0);
      assert.equal(await db.cultivationRulesMigration.count({ where: { userId: invalid.id } }), 0);
      assert.equal(await db.antiCheatFlag.count({ where: { userId: invalid.id } }), 0);
      assert.equal(await db.actionLog.count({ where: { userId: invalid.id } }), 0);
      assert.equal(await db.saveSnapshot.count({ where: { userId: invalid.id } }), 0);
    }
    console.log('PASS PostgreSQL 11 historical factory layouts, raw backup equality and V2 57600 → 2400');
    console.log(`PASS PostgreSQL ${corrupted.length} corrupted old/current fixtures reject with zero writes or flags`);

    // Qi uses the same authoritative storage path with its own persistent activation and backup.
    const qiAt = now + 2000;
    const qiOld = initialSave(now, cutover, rulesAt);
    qiOld.state.spiritQi = 199990;
    qiOld.state.resources.wood = g.unitsToMicros(1200) + 1;
    const qiUser = (await seedUser('qi_cutover_test', 'unused-test-hash', qiOld))!;
    keys.add(`lock:sync:${qiUser.id}`);
    const qiOriginal = await storage.getSave(qiUser.id);
    const qiService = new SyncService(storage, locks, () => now, {qiEffectiveAt:qiAt});
    const qiRequest = {...newRequest,clientQiEconomyRulesVersion:1,baseVersion:1,actions:[] as g.ClientAction[]};
    now = qiAt + 3000;
    assert.equal((await qiService.sync(qiUser.id, {...qiRequest,clientQiEconomyRulesVersion:undefined})).status,426);
    assert.deepEqual(await storage.getSave(qiUser.id),qiOriginal);
    const qiMigrated = await qiService.sync(qiUser.id,qiRequest);
    assert.equal(qiMigrated.status,200);
    assert.equal(qiMigrated.body.state.spiritQi,1000);
    assert.equal(qiMigrated.body.state.qiEconomy?.escrow.qi,198998);
    assert.equal(qiMigrated.body.state.qiEconomy?.escrow.wood,1);
    assert.equal(qiMigrated.body.state.qiEconomy?.carry,400000);
    const backup = await db.qiEconomyMigration.findUniqueOrThrow({where:{userId:qiUser.id}});
    assert.deepEqual(backup.backupJson,{
      state:qiOriginal.state, version:qiOriginal.version,lastSyncAt:qiOriginal.lastSyncAt,pendingMs:0,
    });
    const restartedQi = new SyncService(new PrismaStorage(db), new RedisSyncLock(redis), () => now);
    const training = await restartedQi.sync(qiUser.id,{...qiRequest,baseVersion:2,actions:[
      g.withQiActionQuote(qiMigrated.body.state,{kind:'skill',command:{type:'upgrade',skillId:'gf_common_origin'}}),
    ]});
    assert.equal(training.status,200);
    assert.equal(training.body.state.spiritQi,920);
    const quote = {...qiRequest,baseVersion:3,actions:[
      g.withQiActionQuote(training.body.state,{kind:'withdrawQi',from:'escrow',resource:'qi',amount:80}),
    ]};
    const simultaneous = await Promise.all(Array.from({length:8},()=>restartedQi.sync(qiUser.id,quote)));
    const success = simultaneous.find(response=>response.status===200);
    assert.ok(success);
    const recovered = await restartedQi.sync(qiUser.id,quote);
    assert.equal(recovered.status,200);
    assert.deepEqual(recovered.body.actionResults,success.body.actionResults);
    assert.equal(recovered.body.state.qiEconomy?.escrow.qi,198918);
    assert.equal(recovered.body.state.spiritQi,1000);
    assert.equal((await storage.getSave(qiUser.id)).nonce,2n);
    assert.equal(await db.actionLog.count({where:{userId:qiUser.id}}),2);
    assert.equal(await db.qiEconomyMigration.count({where:{userId:qiUser.id}}),1);
    assert.equal(await db.antiCheatFlag.count({where:{userId:qiUser.id}}),0);
    console.log('PASS PostgreSQL + Redis Qi cutover, migrated 199998 total Qi and one wood micro-unit, parallel transfer, durable receipt on retry');

  } finally {
    await app.close();
    await db.$disconnect();
    for (const key of keys) await redis.del(key);
    redis.disconnect();
    if (createdSchema) await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.$disconnect();
  }
}
main().catch((error: unknown) => {
  if (error instanceof assert.AssertionError || error instanceof TypeError) console.error(error);
  else console.error(error instanceof Error ? error.name : 'unknown error');
  console.error(
    'PostgreSQL/Redis integration failed; check isolated services and assertion output.',
  );
  process.exitCode = 1;
});
