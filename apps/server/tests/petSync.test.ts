import * as g from '@xianxia/shared';
import { expect, it } from 'vitest';
import { initialSave, SyncService } from '../src/services/sync';
import { MemoryLock, MemoryStorage } from './memory';

const epoch = 1_800_000_000_000;
const request = (baseVersion: number, ...actions: g.ClientAction[]) => ({
  baseVersion, actions, clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
  clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, clientTribulationRulesVersion: 1, clientNumericVersion: 3,
});
async function setup() {
  const record = initialSave(epoch);
  record.state.realm.realmId = 'qi';
  record.state.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  record.state = g.joinSect(record.state,'qingyun').nextState;
  const db = new MemoryStorage(), lock = new MemoryLock();
  const user = await db.createUser('pet_fixture', 'fixture', record);
  const service = new SyncService(db, lock, () => epoch);
  return {db, service, userId: user!.id, state:record.state};
}
it('同一次初领并发仅提交一次，旧版本只能恢复同一回执，新版本重用 ID 无收益', async () => {
  const f = await setup();
  const start = g.createPetAction(f.state, {type:'starter',speciesId:'snake'});
  const replies = await Promise.all([f.service.sync(f.userId,request(1,start)), f.service.sync(f.userId,request(1,start))]);
  expect(replies.map(r=>r.status).sort()).toEqual([200,423]);
  const state = (await f.db.getSave(f.userId)).state;
  expect(state.pets!.owned).toHaveLength(1);
  const retry = await f.service.sync(f.userId,request(1,start));
  expect(retry).toMatchObject({status:200, body:{version:2, actionResults:[{kind:'pet-action', actionId:1}]}});
  const repeat = await f.service.sync(f.userId,request(2,start));
  expect(repeat).toMatchObject({status:409, body:{version:2}});
  expect(f.db.logs).toHaveLength(1);
  expect(await f.db.getSave(f.userId)).toMatchObject({version:2, state});
});
it('权威战斗回执携带首胜但拒绝伪造时间、战报、星级及过期报价', async () => {
  const f = await setup();
  const hunt = g.createPetAction(f.state,{type:'hunt'});
  for (const payload of [{worldDay:1},{report:{winner:'player'}},{bloodStage:4}]) {
    expect((await f.service.sync(f.userId,{...request(1),actions:[{...hunt,...payload}]})).status).toBe(422);
  }
  expect((await f.service.sync(f.userId,request(1,{...hunt,priceVersion:'old'}))).status).toBe(409);
  expect((await f.db.getSave(f.userId)).version).toBe(1);
  const a = await f.service.sync(f.userId,request(1,hunt));
  expect(a).toMatchObject({status:200,body:{actionResults:[{actionId:1,staminaSpent:1, report:{winner:'player'}}]}});
  expect((await f.db.getSave(f.userId)).state.pets!.pendingHuntWins).toBe(1);
  expect(f.db.logs).toHaveLength(1);
});

it('已拥有旧伙伴的权威存档保留历史快照，只能补偿迁入一次', async () => {
  const f = await setup();
  const record = await f.db.getSave(f.userId);
  const {pets: _, petSystemVersion: __, ...legacy} = record.state;
  legacy.realm.realmId = 'foundation';
  legacy.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  legacy.companions = {
    owned: ['white_beast','jade_fox','stone_puppet','cloud_crane'].map(id=>({id,level:1,experience:0,friendship:5})),
    activeIds: ['white_beast','jade_fox'],
  };
  f.db.saves.set(f.userId,{...record,state:legacy});
  const oldBattle = g.createPlayerCombatUnit(legacy);
  expect(oldBattle.companions).toHaveLength(2);
  const action = g.createPetAction(legacy,{type:'migrate'});
  const committed = await f.service.sync(f.userId,request(1,action));
  expect(committed).toMatchObject({status:200,body:{version:2,actionResults:[{claimIds:['migration:pet-v2']}] }});
  const migrated = (await f.db.getSave(f.userId)).state;
  expect(g.validPlayerSaveState(migrated)).toBe(true);
  expect(migrated.pets!.legacy?.companions).toEqual(legacy.companions);
  expect(g.countUnlockedItem(migrated,'pet_essence')).toBe(8);
  expect(g.createPlayerCombatUnit(migrated).companions).toBeUndefined();
  const duplicate = g.createPetAction(migrated,{type:'migrate'});
  expect((await f.service.sync(f.userId,request(2,duplicate))).status).toBe(409);
  expect((await f.db.getSave(f.userId)).state).toEqual(migrated);
});
