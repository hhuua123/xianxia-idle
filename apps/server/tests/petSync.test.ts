import * as g from '@xianxia/shared';
import { expect, it } from 'vitest';
import { initialSave, SyncService } from '../src/services/sync';
import { MemoryLock, MemoryStorage } from './memory';

const epoch = 1_800_000_000_000;
const request = (baseVersion: number, ...actions: g.ClientAction[]) => ({
  baseVersion, actions, clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
  clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, clientNumericVersion: 3,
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
