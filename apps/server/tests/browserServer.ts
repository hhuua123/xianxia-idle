/** Browser acceptance fixture only. Production always requires PostgreSQL and Redis. */
import { buildApp } from '../src/app';
import { MemoryStorage, MemoryLock } from './memory';
import { initialSave, privateActionSeed } from '../src/services/sync';
import { hash } from 'bcryptjs';
import {
  getRealmConfig,
  freshAlchemy, GUIDE_MODULES, testSpiritRoots,
  getSpiritArrayLevel,
  getCultivationStorageCap,
  keyedUniform,
  applyTimeTick,
  ENCOUNTERS,
  addItem,
  unitsToMicros,
  joinSect,
  executePetAction,
  queryPetOffer,
  type PetCommand,
  clonePlayerState,
  prepareCloudPlayerSave,
  type PlayerState,
  attemptManualTribulation,
} from '@xianxia/shared';
async function main() {
  const storage = new MemoryStorage();
  // 直接写库的预置账号（不带注册 meta）一律视为已看过序章，免得开局剧情挡住其他功能的 e2e。
  // 经接口注册的新号照常播放序章；/__e2e/seed 传 prologue:true 时走 createUserRaw 保留未看状态。
  const createUserRaw = storage.createUser.bind(storage);
  storage.createUser = (username, passwordHash, save, meta) => createUserRaw(username, passwordHash, meta ? save : {
    ...save, state: { ...save.state, story: { version: 1, completed: { prologue: 'humble', ...save.state.story?.completed } } },
  }, meta);
  const save = initialSave(Date.now());
  save.state = testSpiritRoots(save.state, 7, 19).nextState;
  save.state.mapProgress.lessons = [...GUIDE_MODULES];
  // 青石林要求炼气；更高境界会气势碾压免战、不出战报。炼气十层稳胜守关且有真实战报。
  save.state.realm.realmId = 'qi';
  save.state.realm.layer = 10;
  save.state.lifespan.base = getRealmConfig('qi').baseLifespan;
  save.state.mapProgress.realms.qingshilin.exploration = 29;
  await storage.createUser(
    'browser_battle',
    await hash('browser-battle-password', 4),
    save,
  );
  // E5 uses its own cloud character so the existing online battle smoke stays independent.
  await storage.createUser(
    'browser_expedition_e5',
    await hash('browser-battle-password', 4),
    structuredClone(save),
  );
  for (const account of ['browser_gongfa_locks', 'browser_gongfa_indexed', 'browser_gongfa_abort']) {
    const cloud = initialSave(Date.now());
    cloud.state.realm.realmId = 'yuanying';
    cloud.state.lifespan.base = getRealmConfig('yuanying').baseLifespan;
    await storage.createUser(account, await hash('browser-gongfa-password', 4), cloud);
  }
  const commerceSave = initialSave(Date.now());
  commerceSave.state = testSpiritRoots(commerceSave.state, 7, 19).nextState;
  commerceSave.state.mapProgress.lessons = [...GUIDE_MODULES];
  commerceSave.state.realm.realmId = 'yuanying';
  commerceSave.state.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  await storage.createUser(
    'browser_commerce',
    await hash('browser-commerce-password', 4),
    commerceSave,
  );
  const encounterSave = initialSave(Date.now());
  encounterSave.state = applyTimeTick(
    encounterSave.state,
    ENCOUNTERS.intervalSeconds,
  ).nextState;
  await storage.createUser(
    'browser_encounter',
    await hash('browser-encounter-password', 4),
    encounterSave,
  );
  const tribulationSave = initialSave(Date.now());
  const realm = getRealmConfig('foundation');
  tribulationSave.state.realm = {
    realmId: 'foundation',
    periodIndex: realm.periodNames.length - 1,
    layer: realm.layersPerPeriod,
    cultivationMicro: 0,
  };
  tribulationSave.state.realm.cultivationMicro = getCultivationStorageCap(
    tribulationSave.state,
  );
  tribulationSave.state.lifespan.base = realm.baseLifespan;
  // 已测灵根才显示渡劫入口。
  tribulationSave.state.spiritRoots.fateRemark = '金骨天成';
  tribulationSave.state.mapProgress.lessons = [...GUIDE_MODULES];
  if (tribulationSave.state.qiV2) tribulationSave.state.qiV2.rootTested = true;
  tribulationSave.rngSeed = '10'.repeat(32);
  while (true) {
    const key = privateActionSeed(tribulationSave.rngSeed, tribulationSave.nonce + 1n);
    if (keyedUniform(key.keyLow, key.keyHigh, 0) >= realm.tribulation!.baseSuccessRate)
      break;
    tribulationSave.nonce++;
  }
  await storage.createUser(
    'browser_tribulation',
    await hash('browser-tribulation-password', 4),
    tribulationSave,
  );
  for (const account of ['browser_inventory_retry', 'browser_inventory_lost']) {
    const inventorySave = initialSave(Date.now());
    inventorySave.state = testSpiritRoots(inventorySave.state, 7, 19).nextState;
    inventorySave.state.mapProgress.lessons = [...GUIDE_MODULES];
    inventorySave.state = addItem(inventorySave.state, 'gift_sword', 2).nextState;
    inventorySave.state = addItem(inventorySave.state, 'lingcao_1', 3).nextState;
    await storage.createUser(account, await hash('browser-inventory-password', 4), inventorySave);
  }
  for (const account of ['browser_nurture_retry', 'browser_nurture_lost']) {
    const nurtureSave = initialSave(Date.now());
    nurtureSave.state.realm.realmId = 'foundation';
    nurtureSave.state.lifespan.base = getRealmConfig('foundation').baseLifespan;
    nurtureSave.state.resources.iron = unitsToMicros(100);
    nurtureSave.state = addItem(nurtureSave.state, 'gift_sword', 2).nextState;
    await storage.createUser(account, await hash('browser-nurture-password', 4), nurtureSave);
  }
  for (const account of ['browser_linggen', 'browser_linggen_lobby']) {
    const rootsSave = initialSave(Date.now());
    rootsSave.state.spiritQi = getSpiritArrayLevel(rootsSave.state.spiritArrayLevel).poolCapacity;
    await storage.createUser(account, await hash('browser-linggen-password', 4), rootsSave);
  }
  // 灵兽待核对故障注入：筑基、已入宗。buy_* 只备灵石；evolve_* 已领狼并培养/吸纳到可突破。
  const petBase = () => {
    const pet = initialSave(Date.now());
    pet.state.realm.realmId = 'foundation';
    pet.state.lifespan.base = getRealmConfig('foundation').baseLifespan;
    pet.state = joinSect(pet.state, 'qingyun').nextState;
    pet.state.mapProgress.lessons = [...GUIDE_MODULES];
    pet.state.spiritArrayLevel = 8;
    pet.state.spiritQi = getSpiritArrayLevel(8).poolCapacity;
    pet.state.resources.spiritStone = unitsToMicros(1000);
    return pet;
  };
  const petAccounts = ['buy_375', 'buy_1280', 'buy_dark375', 'buy_dark1280', 'buy_switch', 'buy_other', 'buy_codes', 'buy_auth', 'buy_busy'];
  for (const name of petAccounts)
    await storage.createUser(`browser_pet_${name}`, await hash('browser-pet-password', 4), petBase());
  for (const name of ['evolve_375', 'evolve_1280']) {
    const pet = petBase();
    for (const [id, count] of Object.entries({ pet_feed_qi: 12, pet_essence: 10, pet_fragment: 6, pet_break_qi: 2 }))
      pet.state = addItem(pet.state, id, count).nextState;
    for (const command of [
      { type: 'starter', speciesId: 'wolf' }, { type: 'active', petId: 1 },
      { type: 'train', petId: 1, quantity: 12 }, { type: 'absorb', petId: 1, quantity: 10 },
    ] satisfies PetCommand[]) {
      const result = executePetAction(pet.state, queryPetOffer(pet.state, command).action);
      if (!result.ok) throw new Error(`pet fixture ${command.type}: ${result.reason}`);
      pet.state = result.nextState;
    }
    await storage.createUser(`browser_pet_${name}`, await hash('browser-pet-password', 4), pet);
  }
  const freshAt=Date.now();
  const qiV2=initialSave(freshAt,freshAt,freshAt,undefined,freshAt);
  qiV2.state.spiritQi=150;
  qiV2.state.resources.food=unitsToMicros(250);
  await storage.createUser('browser_qi_v2',await hash('browser-qiv2-password',4),qiV2);
  // Isolated joint-economy browser fixture; never used by runtime saves.
  const joint=initialSave(freshAt,freshAt,freshAt,undefined,freshAt);
  joint.state.realm={...joint.state.realm,realmId:'foundation',periodIndex:0,layer:1};
  joint.state.lifespan.base=220;joint.state.spiritArrayLevel=20;joint.state.spiritQi=100;
  joint.state.caveServants={farm:0,forest:0,mine:0,garden:0,vein:0};
  joint.state.mapProgress.lessons=[...GUIDE_MODULES];joint.state.qiV2!.rootTested=true;joint.state.qiV2!.pool='1000';
  joint.state.caveFacilityLevels.forest=joint.state.caveFacilityLevels.mine=joint.state.caveFacilityLevels.garden=25;
  joint.state.resources={...joint.state.resources,wood:unitsToMicros(9245),iron:unitsToMicros(6164),
    herb:unitsToMicros(6164),spiritStone:unitsToMicros(505)};
  await storage.createUser('browser_joint_economy',await hash('browser-joint-password',4),joint);
  const alchemySave=initialSave(Date.now());
  alchemySave.state.realm.realmId='foundation';alchemySave.state.lifespan.base=getRealmConfig('foundation').baseLifespan;
  alchemySave.state=joinSect(alchemySave.state,'qingyun').nextState;
  alchemySave.state.mapProgress.lessons=[...GUIDE_MODULES];
  if(alchemySave.state.qiV2)alchemySave.state.qiV2.rootTested=true;
  alchemySave.state.alchemy={...freshAlchemy(),learnedRecipes:['foundation_breakthrough'],rank:1,apprenticed:true};
  alchemySave.state.resources.herb=unitsToMicros(6000);alchemySave.state.resources.spiritStone=unitsToMicros(10000);
  for(const id of ['lingcao_2','jingpo_2'])alchemySave.state=addItem(alchemySave.state,id,100).nextState;
  await storage.createUser('browser_alchemy',await hash('browser-alchemy-password',4),alchemySave);
  const app = await buildApp({
    storage,
    locks: new MemoryLock(),
    jwtSecret: 'browser-test-only-not-a-production-secret',
    corsOrigins: ['tauri://localhost', 'http://127.0.0.1:5184', 'http://127.0.0.1:5186', ...(process.env.E2E_WEB_ORIGIN ? [process.env.E2E_WEB_ORIGIN] : [])],
    // e2e 从同一 IP 注册大量账号，关闭防刷号上限（上限本身由 account.test.ts 覆盖）。
    registerLimits: { enabled: false, devicePerLifetime: 10, ipPerDay: 10 },
    // e2e 每个用例都建号登录并频繁同步，放宽限流（限流本身由服务端单测覆盖）。
    rateLimits: { globalMax: 6000, authMax: 1000 },
  });
  // 仅限浏览器验收：用指定存档建一个已创角的账号（MemoryStorage 直接建号自动带测试角色）。
  let seedNo = 0;
  /**
   * 测试夹具常用 createInitialPlayerState() 直接改字段，旧本地模式读档时会先补齐迁移，云端读档则严格校验。
   * 这里复刻旧本地读档：原样能读就原样入库；否则先走结构/数值迁移链（clonePlayerState）再试；仍不行返回原因。
   */
  const cloudReady = (player: PlayerState): PlayerState => {
    try { prepareCloudPlayerSave(player); return player; } catch { /* 走迁移链再试 */ }
    const migrated = clonePlayerState(player);
    prepareCloudPlayerSave(migrated);
    return migrated;
  };
  app.post('/__e2e/seed', async (request, reply) => {
    const body = (request.body ?? {}) as {
      player?: typeof save.state;
      /** 依次预置之后第 i 个云端操作的权威随机值（如渡劫）：roll < rate 是否成立。
       *  带 tribulation 时按真实渡劫（含大境界心魔战）整体判定成败。 */
      rolls?: { rate: number; success: boolean; tribulation?: { pillCount: number; demonPillCount: number } }[];
      /** 离线时长：把云端最后结算时间前移，替代旧的本地 savedAtMs 跳时。 */
      awayMs?: number;
      /** 剧情 e2e 传 true：保留未看序章的状态。 */
      prologue?: boolean;
      /** 指定存档随机种子（64 位十六进制），让 e2e 能在建号前推算云端结果。 */
      rngSeed?: string;
    };
    const seeded = initialSave(Date.now());
    if (body.rngSeed !== undefined) {
      if (!/^[0-9a-f]{64}$/.test(body.rngSeed)) return reply.code(400).send({ error: 'rngSeed 须为 64 位十六进制' });
      seeded.rngSeed = body.rngSeed;
    }
    if (body.player) {
      try { seeded.state = cloudReady(body.player); }
      catch (error) { return reply.code(400).send({ error: `夹具存档云端无法读取：${(error as Error).message}` }); }
    }
    if (body.awayMs && body.awayMs > 0) {
      seeded.lastSyncAt = Date.now() - body.awayMs;
      seeded.state.lastSyncAt = Math.floor(seeded.lastSyncAt / 1000);
    }
    const rolls = body.rolls ?? [];
    if (rolls.length) {
      const matches = () => rolls.every(({ rate, success, tribulation }, i) => {
        const key = privateActionSeed(seeded.rngSeed, seeded.nonce + BigInt(i + 1));
        const roll = keyedUniform(key.keyLow, key.keyHigh, 0);
        if (!tribulation) return (roll < rate) === success;
        const r = attemptManualTribulation(seeded.state, { ...tribulation, battleSeed: key, authoritativeRoll: roll });
        return r.ok && r.detail?.kind === 'realm-tribulation' && r.detail.success === success;
      });
      let tries = 0;
      while (!matches()) {
        if (++tries > 1_000_000) throw new Error('无法预置指定的随机结果');
        seeded.nonce++;
      }
    }
    const username = `e2e_seed_${Date.now().toString(36)}_${++seedNo}`;
    const password = 'e2e-seed-password';
    await (body.prologue ? createUserRaw : storage.createUser)(username, await hash(password, 4), seeded);
    // rngSeed/nonce 供 e2e 按服务端同样的 HMAC 推算第 k 个动作的随机种子（仅测试服暴露）。
    return { username, password, rngSeed: seeded.rngSeed, nonce: seeded.nonce.toString() };
  });
  // 端口可由 E2E_API_PORT 覆盖，便于多个工作树并行跑 e2e。
  await app.listen({ host: '127.0.0.1', port: Number(process.env.E2E_API_PORT ?? 3184) });
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.once(signal, () => void app.close());
}
void main();
