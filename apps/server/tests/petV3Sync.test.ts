import {it,expect} from 'vitest';
import * as g from '@xianxia/shared';
import {initialSave,SyncService} from '../src/services/sync';
import {MemoryLock,MemoryStorage} from './memory';
const epoch=1800000000000;
const request=(version:number,actions:g.ClientAction[]=[],v3=true)=>({baseVersion:version,actions,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientNumericVersion:3,clientTribulationRulesVersion:1,...(v3?{clientPetRulesVersion:3}:{})});
async function setup(){const record=initialSave(epoch);record.state.realm.realmId='qi';record.state.realm.layer=10;record.state.lifespan.base=g.getRealmConfig('qi').baseLifespan;record.state=g.joinSect(record.state,'qingyun').nextState;record.state.resources.spiritStone=g.unitsToMicros(100000);record.state=g.addItem(record.state,'pet_marrow',20).nextState;const db=new MemoryStorage(),locks=new MemoryLock(),user=await db.createUser('petv3','fixture',record);const service=new SyncService(db,locks,()=>epoch);return {db,locks,service,id:user!.id};}
it('capable empty sync migrates once; old clients cannot downgrade or write migrated saves',async()=>{const f=await setup();const first=await f.service.sync(f.id,request(1));expect(first.status).toBe(200);const save=await f.db.getSave(f.id);expect(save.state.pets?.rulesVersion).toBe(3);expect(g.validPlayerSaveState(save.state)).toBe(true);expect((await f.service.sync(f.id,request(save.version,[],false))).status).toBe(426);expect(await f.db.getSave(f.id)).toEqual(save);});
it('old empty-companion saves remain valid for old clients',async()=>{const f=await setup(),record=await f.db.getSave(f.id);delete record.state.pets;delete record.state.petSystemVersion;f.db.saves.set(f.id,record);expect(g.validPetSave(record.state)).toBe(true);expect((await f.service.sync(f.id,request(1,[],false))).status).toBe(200);expect(g.validPetSave((await f.db.getSave(f.id)).state)).toBe(true);});
it('private seeded refine commits once, retry returns same receipt, random result cannot precede another action',async()=>{const f=await setup();await f.service.sync(f.id,request(1));let save=await f.db.getSave(f.id);let a=g.createPetAction(save.state,{type:'starter',speciesId:'wolf'});expect((await f.service.sync(f.id,request(save.version,[a]))).status).toBe(200);save=await f.db.getSave(f.id);a=g.createPetAction(save.state,{type:'v3Refine',petId:1,quantity:10});const preview=await f.service.sync(f.id,request(save.version,[a,{kind:'preset',id:'balanced'}]));expect(preview.status).toBe(422);expect(await f.db.getSave(f.id)).toEqual(save);const first=await f.service.sync(f.id,request(save.version,[a]));expect(first.status).toBe(200);const after=await f.db.getSave(f.id);expect(after.state.pets!.owned[0].v3!.refineCount).toBeGreaterThan(0);expect(g.countUnlockedItem(after.state,'pet_marrow')).toBeLessThan(20);const retry=await f.service.sync(f.id,request(save.version,[a]));expect(retry.status).toBe(200);expect(retry.body.actionResults).toEqual(first.body.actionResults);expect(await f.db.getSave(f.id)).toEqual(after);});

it('capable explicit legacy companion migration returns V3 in the same commit',async()=>{const f=await setup(),record=await f.db.getSave(f.id);delete record.state.pets;delete record.state.petSystemVersion;record.state.companions={owned:[{id:'white_beast',level:1,experience:0,friendship:0}],activeIds:[]};expect(g.validPlayerSaveState(record.state)).toBe(true);f.db.saves.set(f.id,record);const action=g.createPetAction(record.state,{type:'migrate'}),result=await f.service.sync(f.id,request(record.version,[action]));expect(result.status).toBe(200);const saved=await f.db.getSave(f.id);expect(saved.state.pets!.rulesVersion).toBe(3);expect(saved.state.companions.owned).toEqual([]);expect(saved.state.pets!.legacy!.companions.owned).toEqual(record.state.companions.owned);expect(g.validPlayerSaveState(saved.state)).toBe(true);});

it('纳戒认主与多只解灵均使用服务端种子，重放同一次请求只结算一次', async () => {
  const f = await setup();
  await f.service.sync(f.id, request(1));
  const first = await f.db.getSave(f.id);
  const added = g.addItem(first.state, 'pet_unbound_wolf', 4);
  if (!added.ok) throw new Error(added.reason);
  first.state = added.nextState;
  f.db.saves.set(f.id, first);
  const instanceId = added.detail.instanceIds[0];
  for (const command of [
    {type:'v3Bind', instanceId},
    {type:'v3DissolveUnbound', stacks:[{instanceId, quantity:3}]},
  ] satisfies g.PetCommand[]) {
    const before = await f.db.getSave(f.id);
    const a = g.createPetAction(before.state, command);
    const invalid = await f.service.sync(f.id, request(before.version,[a,{kind:'preset',id:'balanced'}]));
    expect(invalid.status).toBe(422);
    expect(await f.db.getSave(f.id)).toEqual(before);
    const commit = await f.service.sync(f.id, request(before.version,[a]));
    expect(commit.status).toBe(200);
    const after = await f.db.getSave(f.id);
    expect(g.validPlayerSaveState(after.state)).toBe(true);
    const retry = await f.service.sync(f.id, request(before.version,[a]));
    expect(retry.status).toBe(200);
    expect(retry.body.actionResults).toEqual(commit.body.actionResults);
    expect(await f.db.getSave(f.id)).toEqual(after);
  }
  const {state} = await f.db.getSave(f.id);
  expect(state.pets!.owned).toHaveLength(1);
  expect(g.countUnlockedItem(state,'pet_unbound_wolf')).toBe(0);
  expect(g.countUnlockedItem(state,'pet_blood_wolf_wisp')).toBeGreaterThanOrEqual(9);
  expect(g.countUnlockedItem(state,'pet_blood_wolf_wisp')).toBeLessThanOrEqual(15);
});
