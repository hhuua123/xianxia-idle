import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { GAME_RULES_VERSION, getPlayerAvatars, REALMS, unitsToMicros, addItem } from '@xianxia/shared';
import { MemoryLock } from '../../tests/memory';
import { buildApp } from '../app';
import { PrismaStorage } from '../services/prismaStorage';
import { initialSave } from '../services/sync';
import { commandSchema, execute, json, plan } from './commands';
import { readCatalog } from './catalog';

const dir = join(homedir(), '.local', 'share', 'xianxia-ops-sandbox');
const credential = readFileSync(join(dir, 'password'), 'utf8').trim();
const url = 'postgresql://sandbox:' + credential + '@127.0.0.1:55491/postgres?schema=public';
if (process.env.DATABASE_URL !== url) throw Error('只能在隔离数据库上启动');
const db = new PrismaClient({ datasourceUrl: url });
const origin = 'http://localhost:5191';
const demo = { username: 'demo_001', password: randomBytes(20).toString('hex') };
const catalog = {
  dir: join(dir, 'releases', GAME_RULES_VERSION),
  publicKey: readFileSync(join(dir, 'releases', GAME_RULES_VERSION, 'public'), 'utf8'),
  channel: 'dev' as const,
};
const names =
  '沈青岚 云知微 陆长风 顾晚舟 江月白 林见鹿 青玄子 苏若竹 叶行舟 许清河 月照寒 闻溪 长宁 沐尘 楚云深 落星辞 宁无涯 谢听澜 沈砚 白鹤归 远山 容止 南宫雪 萧怀瑾 鹿鸣 桑榆 落梅 听雨 墨千山 昭阳 断水流 顾念 司空明 云澈 星河 叶知秋 沈照 苏子衿 林渡 秦晚歌 沈南衣 徐长卿 白芷 玄清 澄心 陆遥 清欢 江行'.split(
    ' ',
  );
async function seed() {
  const loginHash = await hash(demo.password, 10);
  if (await db.user.count()) {
    await db.user.update({ where: { username: demo.username }, data: { passwordHash: loginHash } });
    return;
  }
  const passwordHash = await hash(randomBytes(24).toString('hex'), 10);
  const now = Date.now(),
    day = 86400000,
    midnight = Math.floor((now + 28800000) / day) * day - 28800000;
  await db.$transaction(async (tx) => {
    for (const [i, name] of names.entries()) {
      const gender = i % 2 ? 'female' : 'male',
        profile = i < 46;
      const days = [0, 1, 2, 3, 4, 5, 6, 8, 12, 15, 18, 22][
        [0, 5, 13, 17, 24, 27, 32, 36, 40, 42, 44, 46].filter((n) => n <= i).length - 1
      ];
      const createdAt = new Date(midnight - days * day + Math.floor(((now - midnight) * (i % 7)) / 9));
      const last = Math.max(createdAt.getTime(), now - (i === 0 ? 0 : i * i * 182000));
      const save = initialSave(last);
      const realm = REALMS[[2, 3, 1, 4, 2, 0, 1, 5, 2][i % 9]];
      save.state.realm = {
        ...save.state.realm,
        realmId: realm.id,
        layer: 1 + (i % realm.layersPerPeriod),
        periodIndex: i % realm.periodNames.length,
      };
      save.state.lifespan.base = realm.baseLifespan;
      save.state.story = { version: 1, completed: { prologue: 'humble' } };
      save.state.resources.spiritStone = unitsToMicros(2860 + ((i * 2817) % 16700));
      save.state.immortalFate = 10 + i;
      for (const item of ['lingcao_1', 'jingpo_1', 'yaogu_1', 'refined_iron']) {
        const result = addItem(save.state, item, (i % 13) + 3);
        if (result.ok) save.state = result.nextState;
      }
      await tx.user.create({
        data: {
          username: 'demo_' + String(i + 1).padStart(3, '0'),
          passwordHash: i ? passwordHash : loginHash,
          createdAt,
          status: i === 39 || i === 43 ? 'frozen' : 'active',
          registerDeviceId: 'sandbox-' + i,
          registerIp: '127.0.0.1',
          ...(profile
            ? {
                displayName: name,
                avatarId: getPlayerAvatars(gender)[Math.floor(i / 2) % 16],
                gender,
                profileCreatedAt: createdAt,
              }
            : {}),
          save: {
            create: { version: 1, stateJson: json(save.state), rngSeed: save.rngSeed, lastSyncAt: new Date(last) },
          },
        },
      });
    }
  });
  const packages = readCatalog(catalog);
  const who = { actor: '沙盒初始化', role: 'admin' as const };
  const audience = { type: 'all' };
  for (const entry of [
    {
      action: 'notice',
      title: '青岚问道 · 版本前瞻',
      body: '青石林外，灵雾初散。新一期问道试炼将分批开放，欢迎诸位道友前来体验。',
    },
    {
      action: 'mail',
      title: '仙途初见礼',
      body: '青山不改，云海相逢。赠道友灵石与灵草，愿你此去仙途，步步生花。',
      gifts: [
        { id: 'spiritStone', quantity: 200 },
        { id: 'lingcao_1', quantity: 5 },
      ],
    },
    {
      action: 'release',
      title: '青岚问道',
      version: '0.2.4',
      percent: 25,
      body: '首批开放新版本体验，验证更新下载和游戏邮箱。',
    },
  ]) {
    const cmd = commandSchema.parse({
      ...entry,
      audience,
      reason: '初始化本地试玩',
      ...(entry.action !== 'release' ? { days: 30 } : {}),
    });
    await execute(db, packages, who, await plan(db, packages, who, cmd));
  }
}
async function start() {
  await seed();
  const app = await buildApp({
    storage: new PrismaStorage(db),
    locks: new MemoryLock(),
    jwtSecret: randomBytes(40).toString('hex'),
    corsOrigins: [origin],
    requireGameRules: true,
    rateLimits: { globalMax: 1000, authMax: 60 },
    operations: { db, origin, operators: [], demo, catalog },
  });
  await app.listen({ host: '127.0.0.1', port: 3191 });
  console.log('本地运营沙盒  ' + origin + '/admin.html');
}
start().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
