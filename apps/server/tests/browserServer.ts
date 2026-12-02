/** Browser acceptance fixture only. Production always requires PostgreSQL and Redis. */
import { buildApp } from '../src/app';
import { MemoryStorage, MemoryLock } from './memory';
import { initialSave, privateActionSeed } from '../src/services/sync';
import { hash } from 'bcryptjs';
import {
  getRealmConfig,
  getSpiritArrayLevel,
  getCultivationStorageCap,
  keyedUniform,
  applyTimeTick,
  ENCOUNTERS,
  addItem,
  unitsToMicros,
} from '@xianxia/shared';
async function main() {
  const storage = new MemoryStorage();
  const save = initialSave(Date.now());
  save.state.realm.realmId = 'yuanying';
  save.state.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  save.state.mapProgress.realms.qingshilin.exploration = 49;
  await storage.createUser(
    'browser_battle',
    await hash('browser-battle-password', 4),
    save,
  );
  for (const account of ['browser_gongfa_locks', 'browser_gongfa_indexed', 'browser_gongfa_abort']) {
    const cloud = initialSave(Date.now());
    cloud.state.realm.realmId = 'yuanying';
    cloud.state.lifespan.base = getRealmConfig('yuanying').baseLifespan;
    await storage.createUser(account, await hash('browser-gongfa-password', 4), cloud);
  }
  const commerceSave = initialSave(Date.now());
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
    inventorySave.state = addItem(inventorySave.state, 'gift_sword', 2).nextState;
    inventorySave.state = addItem(inventorySave.state, 'low_herb', 3).nextState;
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
  const app = await buildApp({
    storage,
    locks: new MemoryLock(),
    jwtSecret: 'browser-test-only-not-a-production-secret',
    corsOrigins: ['tauri://localhost', 'http://127.0.0.1:5184'],
  });
  await app.listen({ host: '127.0.0.1', port: 3184 });
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.once(signal, () => void app.close());
}
void main();
