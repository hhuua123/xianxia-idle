import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as g from '../packages/shared';

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

function audit(raw: Buffer) {
  const decoded: unknown = JSON.parse(raw.toString('utf8'));
  if (!record(decoded) || ('player' in decoded && 'state' in decoded))
    return {status:'unsupported-export'};
  const saved = decoded.player ?? decoded.state ?? decoded;
  if (!record(saved) || !record(saved.companions) || !Array.isArray(saved.companions.owned) ||
      !Array.isArray(saved.companions.activeIds))
    return {status:'missing-companion-fields'};

  const versions = {saveVersion:Number.isSafeInteger(saved.version) ? saved.version : null,
    numericVersion:Number.isSafeInteger(saved.numericVersion) ? saved.numericVersion : null,
    petSystemVersion:Number.isSafeInteger(saved.petSystemVersion) ? saved.petSystemVersion : null};
  const unknownIds = new Set<string>();
  for (const pet of saved.companions.owned) {
    if (!record(pet) || typeof pet.id !== 'string') return {status:'malformed-companion',...versions};
    if (!g.getCompanionDef(pet.id)) unknownIds.add(digest(pet.id));
  }
  for (const id of saved.companions.activeIds) {
    if (typeof id !== 'string') return {status:'malformed-companion',...versions};
    if (!g.getCompanionDef(id)) unknownIds.add(digest(id));
  }
  if (unknownIds.size) return {status:'unknown-companion-ids',unknownIdSha256:[...unknownIds].sort(),...versions};

  let old: g.PlayerState;
  try {
    old = g.prepareCloudPlayerSave(saved as unknown as g.PlayerState).state;
  } catch {
    return {status:'unsupported-or-invalid-save',...versions};
  }
  if (saved.petSystemVersion === g.PET_SYSTEM_VERSION)
    return {status:'already-v2',...versions};
  const archive = g.legacyPetArchive(old);
  const amounts = {oldCompanions:archive.companions.owned.length,oldActive:archive.companions.activeIds.length,
    oldContracts:archive.contracts.length,protectedContracts:archive.contracts.filter(item=>item.locked).length,
    expectedCompensationEssence:archive.compensationEssence};
  const seed = {keyLow:1,keyHigh:2};

  if (archive.companions.owned.length === 0) {
    assert.equal(old.petSystemVersion,g.PET_SYSTEM_VERSION);
    assert.deepEqual(old.pets?.legacy,archive);
    assert.deepEqual(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(old))).state,old);
    const repeat = g.executePetAction(old,g.createPetAction(old,{type:'migrate'}));
    assert(!repeat.ok);
    assert.equal(repeat.nextState,old);
    return {status:'verified-empty-auto-migration',...versions,...amounts,actualCompensationEssence:0,singleSettlement:true};
  }

  assert.equal(old.petSystemVersion,undefined);
  const action = g.createPetAction(old,{type:'migrate'});
  const result = g.replayAction(old,action,seed);
  if (!result.ok && result.reason === 'inventory_full') {
    assert.equal(result.nextState,old);
    return {status:'verified-full-inventory-rollback',...versions,...amounts,actualCompensationEssence:0};
  }
  assert(result.ok,result.reason);
  const current = g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(result.nextState))).state;
  assert.deepEqual(current.pets?.legacy,archive);
  assert.deepEqual(current.resources,old.resources);
  assert.equal(current.spiritQi,old.spiritQi);
  assert.deepEqual(current.qiEconomy,old.qiEconomy);
  assert.deepEqual(current.equipmentSlots,old.equipmentSlots);
  assert.deepEqual(current.companions,{owned:[],activeIds:[]});
  assert.deepEqual(current.inventory.filter(item=>item.itemId!=='pet_essence'),old.inventory.filter(item=>item.itemId!=='pet_essence'));
  const paid = g.countUnlockedItem(current,'pet_essence')-g.countUnlockedItem(old,'pet_essence');
  assert.equal(paid,archive.compensationEssence);
  const repeat = g.replayAction(current,action,seed);
  assert(!repeat.ok);
  assert.equal(repeat.nextState,current);
  const newIntent = g.executePetAction(current,g.createPetAction(current,{type:'migrate'}));
  assert(!newIntent.ok);
  assert.equal(newIntent.nextState,current);
  return {status:'verified-explicit-migration',...versions,...amounts,actualCompensationEssence:paid,singleSettlement:true};
}

const files = process.argv.slice(2);
if (!files.length) throw new Error('Provide one or more explicitly authorized, local legacy save samples');
for (const [index,file] of files.entries()) {
  let sourceSha256: string | undefined;
  try {
    const raw = readFileSync(file);
    sourceSha256 = digest(raw);
    const result = audit(raw);
    if (!result.status.startsWith('verified-') && result.status !== 'already-v2') process.exitCode = 1;
    console.log(JSON.stringify({sample:index+1,sourceSha256,...result}));
  } catch {
    process.exitCode = 1;
    console.log(JSON.stringify({sample:index+1,sourceSha256,status:'read-parse-or-invariant-failed'}));
  }
}
