import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { PrismaStorage } from '../src/services/prismaStorage';
import { inboxAttention } from '../src/ops/routes';
import { readCatalog } from '../src/ops/catalog';
import { MemoryLock } from './memory';
import { injectHero } from './accountFixture';

async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  if (url.host !== '127.0.0.1:55491' || url.username !== 'sandbox') throw Error('请运行 pnpm dev:ops --test');
  const schema = 'ops_test_' + randomUUID().replaceAll('-', '');
  const control = new PrismaClient({ datasourceUrl: url.toString() });
  url.searchParams.set('schema', schema);
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  const root = mkdtempSync(join(tmpdir(), 'ops-test-'));
  try {
    await control.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: url.toString() },
    });
    assert.equal((await db.$queryRaw<{ name: string }[]>`SELECT current_schema() AS name`)[0].name, schema);
    const { privateKey: key, publicKey } = generateKeyPairSync('ed25519');
    const dist = join(root, 'game'),
      dir = join(root, 'catalog');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<script src="assets/game.js"></script>');
    writeFileSync(join(dist, 'assets/game.js'), 'document.title="川国"');
    const release = await import(resolve('../../scripts/hot-update/release.mjs'));
    for (const version of ['0.2.1', '0.2.2']) release.pack({ dist, out: dir, version, channel: 'dev', key });
    const catalog = {
      dir,
      publicKey: Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('hex'),
      channel: 'dev' as const,
      publicVersion: '0.2.1',
    };
    const oldPath = join(dir, 'dev-0.1.0.json');
    writeFileSync(oldPath, JSON.stringify({ payload: '{}', signature: '0'.repeat(128) }));
    assert.throws(() => readCatalog(catalog), /签名/);
    const payload = JSON.stringify({
      ...JSON.parse(readCatalogWithoutOld().payload),
      version: '0.1.0',
      rules: '0.1.0',
    });
    function readCatalogWithoutOld() {
      rmSync(oldPath);
      return JSON.parse(readCatalog(catalog).releases.get('0.2.1')!.raw);
    }
    writeFileSync(
      oldPath,
      JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), key).toString('hex') }),
    );
    assert.equal(readCatalog(catalog).releases.size, 2);
    const storage = new PrismaStorage(db),
      origin = 'https://console.example.test';
    const operators = (['admin', 'operator', 'viewer'] as const).map((role) => ({
      actor: role,
      key: randomBytes(32).toString('hex'),
      role,
    }));
    const cultivation = { pauseWrites: false };
    const app = await buildApp({
      storage,
      locks: new MemoryLock(),
      jwtSecret: randomBytes(32).toString('hex'),
      cultivation,
      operations: { db, origin, operators, catalog },
      rateLimits: { globalMax: 500, authMax: 50 },
    });
    const ids: string[] = [],
      tokens: string[] = [];
    for (let i = 0; i < 4; i++) {
      const result = await injectHero(app, {
        username: 'ops_test_' + i,
        password: randomBytes(16).toString('hex'),
        clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
        clientQiV2: 2,
      });
      assert.equal(result.statusCode, 200);
      ids.push(result.json().user.id);
      tokens.push(result.json().token);
    }
    const call = (url: string, token = '', body?: object, source = origin) =>
      app.inject({
        method: body ? 'POST' : 'GET',
        url,
        headers: {
          origin: source,
          authorization: 'Bearer ' + token,
          'x-ops-client': 'console',
          'x-game-rules': g.GAME_RULES_VERSION,
        },
        payload: body,
      });
    const login = async (key: string) => (await call('/api/ops/login', '', { key })).json().token;
    const [admin, operator, viewer] = await Promise.all(operators.map((o) => login(o.key)));
    assert.equal((await call('/api/ops/report', tokens[0])).statusCode, 401);
    assert.equal((await call('/api/inbox', admin)).statusCode, 401);
    assert.equal(
      (await call('/api/ops/report', admin, undefined, 'https://untrusted.example.test')).statusCode,
      403,
    );
    const report = (await call('/api/ops/report', viewer)).json();
    assert.deepEqual(
      report.packages.map((p: { version: string }) => p.version),
      ['0.2.2'],
    );
    for (const path of ['players', 'players/10001', 'report']) {
      const r = await call('/api/ops/' + path, viewer);
      assert.equal(r.statusCode, 200);
      assert.doesNotMatch(r.body, /passwordHash|rngSeed|nonce|registerIp|registerDeviceId|Authorization/);
    }
    const reason = '集成验证';
    const base = {
      title: '测试信件',
      body: '确认仅一次领取',
      audience: { type: 'range', from: 10001, to: 10003 },
      reason,
    };
    const mail = {
      ...base,
      action: 'mail',
      gifts: [
        { id: 'spiritStone', quantity: 23 },
        { id: 'lingcao_1', quantity: 2 },
      ],
      days: 1,
    };
    const preview = (c: object, user = admin) => call('/api/ops/preview', user, c);
    const approve = (p: g.ReviewPlan, user = admin) =>
      call('/api/ops/commit', user, { token: p.token, count: p.count });
    async function perform(c: object) {
      const p = await preview(c);
      assert.equal(p.statusCode, 200, p.body);
      const r = await approve(p.json());
      assert.equal(r.statusCode, 200, r.body);
      return r.json().id as string;
    }
    assert.equal((await preview(mail, viewer)).statusCode, 403);
    assert.equal((await preview({ ...mail, gifts: [{ id: 'spiritStone', quantity: -2 }] })).statusCode, 400);
    const p = (await preview(mail, operator)).json();
    assert.equal(p.count, 3);
    assert.equal((await approve(p, admin)).statusCode, 409);
    const sent = await approve(p, operator);
    assert.equal(sent.statusCode, 200);
    assert.equal((await approve(p, operator)).statusCode, 409);
    const letter = (await call('/api/inbox', tokens[0])).json()[0];
    assert.deepEqual((await call('/api/inbox', tokens[3])).json(), []);
    assert.equal(await inboxAttention(db, ids[0]), true);
    assert.equal(await inboxAttention(db, ids[3]), false);
    assert.equal((await call('/api/inbox/' + letter.id + '/read', tokens[0], {})).statusCode, 200);
    assert.equal(await inboxAttention(db, ids[0]), true);
    const before = await storage.getSave(ids[0]);
    const path = '/api/inbox/' + letter.id + '/claim';
    const request = {
      baseVersion: before.version,
      actions: [],
      clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
      clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION,
      clientQiV2: 2,
      clientPetRulesVersion: 3,
      clientTribulationRulesVersion: 1,
      clientNumericVersion: g.CULTIVATION_NUMERIC_VERSION,
      clientCultivationRulesVersion: g.CULTIVATION_RULES_VERSION,
    };
    assert.equal((await call(path, tokens[2], request)).statusCode, 409);
    assert.equal((await call(path, tokens[0], { ...request, gifts: [] })).statusCode, 400);
    const revoke = { action: 'revoke', reason, id: sent.json().id, revision: 1 };
    const previous = (await preview(revoke)).json();
    cultivation.pauseWrites = true;
    assert.equal((await call(path, tokens[0], request)).statusCode, 503);
    cultivation.pauseWrites = false;
    const parallel = await Promise.all(Array.from({ length: 6 }, () => call(path, tokens[0], request)));
    assert.equal(
      parallel.filter((r) => r.statusCode === 200).length,
      1,
      parallel.map((r) => r.body.slice(0, 130)).join(' '),
    );
    assert.equal(await inboxAttention(db, ids[0]), false);
    const after = await storage.getSave(ids[0]);
    assert.equal(after.version, before.version + 1);
    assert.equal(after.state.resources.spiritStone, before.state.resources.spiritStone + g.unitsToMicros(23));
    assert.equal((await call(path, tokens[0], { ...request, baseVersion: after.version })).statusCode, 409);
    assert.equal((await approve(previous)).statusCode, 409);
    await perform(revoke);
    assert.deepEqual((await call('/api/inbox', tokens[1])).json(), []);
    const freeze = { action: 'freeze', reason, playerNo: 10001 };
    assert.equal((await preview(freeze, operator)).statusCode, 403);
    await perform(freeze);
    assert.equal((await call('/api/inbox', tokens[0])).statusCode, 401);
    assert.equal(await storage.commit(after.version, after, [], null), false);
    await perform({ ...freeze, action: 'unfreeze' });
    const rollout = { ...base, action: 'release', version: '0.2.2', percent: 25, audience: { type: 'all' } };
    assert.equal((await preview({ ...rollout, version: '0.2.1' })).statusCode, 409);
    const id = await perform(rollout);
    const tickets = async () =>
      Promise.all(tokens.map(async (t) => (await call('/api/updates/ticket', t)).json().ticket as string | null));
    const batch = await tickets();
    assert.equal(batch.filter(Boolean).length, 1);
    const feed = async (ticket = '') => {
      const r = await app.inject({
        method: 'GET',
        url: '/api/updates/dev.json',
        headers: { 'x-rollout-ticket': ticket },
      });
      assert.equal(r.statusCode, 200, r.body.slice(0, 100));
      return JSON.parse(r.json().payload);
    };
    assert.equal((await feed()).version, '0.2.1');
    const first = batch.find(Boolean)!;
    const offer = await feed(first);
    assert.equal(offer.version, '0.2.2');
    assert.equal((await call('/api/updates/objects/' + offer.files[0].hash)).statusCode, 200);
    await perform({ id, action: 'expand', revision: 1, percent: 50, reason });
    const second = await tickets();
    assert.equal(second.filter(Boolean).length, 2);
    assert.ok(second[batch.indexOf(first)]);
    await perform({ id, action: 'pause', revision: 2, reason });
    assert.equal((await feed(first)).version, '0.2.1');
    assert.equal((await tickets()).filter(Boolean).length, 0);
    await perform({ id, action: 'resume', revision: 3, reason });
    assert.equal((await tickets()).filter(Boolean).length, 2);
    assert.equal(
      (await call('/api/ops/report', admin)).json().campaigns.find((c: g.OpsCampaignView) => c.id === id).offered,
      1,
    );
    const deletion = { action: 'deleteAccount', playerNo: 10001, username: 'ops_test_0', reason };
    for (const role of [viewer, operator]) assert.equal((await preview(deletion, role)).statusCode, 403);
    assert.equal((await preview({ ...deletion, username: 'ops_test_1' })).statusCode, 409);
    const otherAdmin = await login(operators[0].key);
    const stale = (await preview(deletion, otherAdmin)).json();
    const check = (await preview(deletion)).json();
    const remove = (token: string, confirmUsername: string, actor = admin) =>
      call('/api/ops/commit', actor, { token, count: 1, confirmUsername });
    assert.equal((await approve(check)).statusCode, 400);
    assert.equal((await remove(check.token, 'ops_test_1')).statusCode, 400);
    assert.ok(await db.user.findUnique({ where: { id: ids[0] } }));
    assert.equal((await remove(check.token, deletion.username)).statusCode, 200);
    assert.equal((await remove(check.token, deletion.username)).statusCode, 409);
    const previousSession = await call('/api/auth/me', tokens[0]);
    assert.equal(previousSession.statusCode, 401);
    assert.equal(previousSession.json().code, 'ACCOUNT_DELETED');
    assert.equal(await db.save.count({ where: { userId: ids[0] } }), 0);
    assert.equal(await db.opsDelivery.count({ where: { userId: ids[0] } }), 0);
    assert.equal(await db.opsAudit.count({ where: { action: '永久删除账号' } }), 1);
    const fresh = await app.inject({ method: 'POST', url: '/api/auth/register',
      headers: { 'x-game-rules': g.GAME_RULES_VERSION },
      payload: { username: deletion.username, password: randomBytes(16).toString('hex'),
        deviceId: randomUUID(), clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientQiV2: 2 } });
    assert.equal(fresh.statusCode, 200);
    const newUser = fresh.json().user;
    assert.notEqual(newUser.id, ids[0]);
    assert.notEqual(newUser.playerNo, deletion.playerNo);
    assert.equal(fresh.json().profile, null);
    assert.equal((await remove(stale.token, deletion.username, otherAdmin)).statusCode, 409);
    assert.equal((await call('/api/auth/me', fresh.json().token)).statusCode, 200);
    const pending = (await preview({ ...deletion, playerNo: newUser.playerNo })).json();
    assert.equal((await remove(pending.token, deletion.username)).statusCode, 200);
    await call('/api/ops/logout', admin, {});
    assert.equal((await call('/api/ops/report', admin)).statusCode, 401);
    await app.close();
    console.log(
      'PASS · 删号与同名重注册、角色隔离、来源、预览确认、冻结、并发领取、暂停写入、撤回、签名包、公共兜底、扩批与暂停恢复',
    );
  } finally {
    await db.$disconnect();
    await control.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    await control.$disconnect();
    rmSync(root, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
