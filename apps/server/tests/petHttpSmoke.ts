import assert from 'node:assert/strict';
import { hash } from 'bcryptjs';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { initialSave } from '../src/services/sync';
import { MemoryLock, MemoryStorage } from './memory';

async function main() {
  const now = Date.now();
  const storage = new MemoryStorage();
  const record = initialSave(now);
  record.state.realm.realmId = 'foundation';
  record.state.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  record.state = g.joinSect(record.state,'qingyun').nextState;
  record.state = g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(record.state,0),1),2);
  record.state.spiritArrayLevel = 25;
  record.state.spiritQi = g.getQiArrayLevel(25).baseCapacity;
  for (const [id, count] of Object.entries({pet_feed_qi:12,pet_essence:10,pet_fragment:6,pet_break_qi:2})) {
    const result = g.addItem(record.state,id,count);
    assert(result.ok,result.reason);
    record.state = result.nextState;
  }
  record.state.resources.spiritStone = g.unitsToMicros(1000);
  assert(g.validPlayerSaveState(record.state));
  const user = await storage.createUser('pet_http_fixture',await hash('fixture-password',4),record);
  assert(user);
  const app = await buildApp({storage,locks:new MemoryLock(),
    jwtSecret:'isolated-pet-test-only-not-a-production-secret',corsOrigins:[]});
  try {
    const base = await app.listen({host:'127.0.0.1',port:0});
    const auth = await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({username:'pet_http_fixture',password:'fixture-password',
        clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientQiEconomyRulesVersion:1})});
    assert.equal(auth.status,200,await auth.clone().text());
    const {token} = await auth.json() as {token:string};
    let current = record.state;
    const results = [];
    for (const command of [
      {type:'starter',speciesId:'wolf'}, {type:'train',petId:1,quantity:12},
      {type:'absorb',petId:1,quantity:10}, {type:'breakthrough',petId:1,sacrifice:{type:'fragments'}}, {type:'hunt'},
    ] satisfies g.PetCommand[]) {
      const action = g.createPetAction(current,command);
      const requestId = action.actionId.toString(16).padStart(32,'0');
      const send = () => fetch(base+'/api/sync/gongfa-v1',{method:'POST',headers:{
        'content-type':'application/json',authorization:'Bearer '+token},
        body:JSON.stringify({baseVersion:current.version,actions:[action],qiRequestId:requestId,
          clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,
          clientTribulationRulesVersion: 1, clientNumericVersion:3,clientCultivationRulesVersion:2,clientQiEconomyRulesVersion:1})});
      const lost = await send();
      assert.equal(lost.status,200,await lost.clone().text());
      // Discard the successful body and recover from the original version and request ID.
      await lost.arrayBuffer();
      const recovered = await send();
      assert.equal(recovered.status,200,await recovered.clone().text());
      const response = await recovered.json() as g.SyncResponse;
      assert.equal(response.version,current.version+1);
      assert.equal(response.state.pets?.actionSerial,action.actionId);
      assert.equal(response.qiActionCommit?.requestId,requestId);
      assert.equal(storage.logs.length,action.actionId);
      assert.deepEqual(response.actionResults[0],JSON.parse(JSON.stringify(storage.logs.at(-1)?.result)));
      const detail = response.actionResults[0] as ReturnType<typeof g.executePetAction>['detail'];
      assert(detail);
      assert.equal(detail.command,command.type);
      assert.equal(detail.petQuote,action.petQuote);
      if (command.type==='train') assert.equal(detail.count,12);
      if (command.type==='breakthrough') assert.equal(response.state.pets?.owned[0].bloodStage,2);
      if (command.type==='hunt') assert(detail.report?.logs.length);
      results.push({command:command.type,status:lost.status,recovery:recovered.status,version:response.version,
        actionId:detail.actionId,count:detail.count,cost:detail.cost});
      current=response.state;
    }
    console.log(JSON.stringify({node:process.version,results},null,2));
  } finally {
    await app.close();
  }
}

void main().catch(error=>{console.error(error);process.exitCode=1;});
