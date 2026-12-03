import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as g from '../packages/shared';

function audit(file: string) {
  const raw = readFileSync(file);
  const decoded = JSON.parse(raw.toString('utf8')) as {player?: g.PlayerState} & Partial<g.PlayerState>;
  const {state: old} = g.prepareCloudPlayerSave((decoded.player ?? decoded) as g.PlayerState);
  assert.equal(old.petSystemVersion,undefined,'Expected an unmigrated save with old companions');
  const archive = g.legacyPetArchive(old);
  const action = g.createPetAction(old,{type:'migrate'});
  const result = g.replayAction(old,action,{keyLow:1,keyHigh:2});
  assert(result.ok,result.reason);
  const current = g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(result.nextState))).state;
  assert(g.validPlayerSaveState(current));
  assert.deepEqual(current.pets?.legacy,archive);
  assert.deepEqual(current.resources,old.resources);
  assert.equal(current.spiritQi,old.spiritQi);
  assert.deepEqual(current.companions,{owned:[],activeIds:[]});
  assert.deepEqual(current.inventory.filter(item=>item.itemId!=='pet_essence'),old.inventory.filter(item=>item.itemId!=='pet_essence'));
  assert.equal(g.countUnlockedItem(current,'pet_essence')-g.countUnlockedItem(old,'pet_essence'),archive.compensationEssence);
  for (const contract of archive.contracts) {
    const item = current.inventory.find(row=>row.instanceId===contract.instanceId);
    assert(item);
    const {instanceId,itemId,quantity,locked}=item;
    assert.deepEqual({instanceId,itemId,quantity,locked},contract);
  }
  const repeat = g.replayAction(current,action,{keyLow:1,keyHigh:2});
  assert(!repeat.ok);
  assert.equal(repeat.nextState,current);
  const newIntent = g.executePetAction(current,g.createPetAction(current,{type:'migrate'}));
  assert(!newIntent.ok);
  assert.equal(newIntent.nextState,current);
  return {sourceSha256:createHash('sha256').update(raw).digest('hex'),saveVersion:old.version,
    numericVersion:old.numericVersion ?? null,oldCompanions:archive.companions.owned.length,
    oldActive:archive.companions.activeIds.length,oldContracts:archive.contracts.length,
    protectedContracts:archive.contracts.filter(item=>item.locked).length,
    compensationEssence:archive.compensationEssence,singleSettlement:true};
}
const files=process.argv.slice(2);
if (!files.length) throw new Error('Provide one or more explicitly authorized, local legacy save samples');
for (const file of files) console.log(JSON.stringify(audit(file)));
