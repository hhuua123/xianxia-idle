import { ART, executeArtifact, unitsToMicros, addItem, createInitialPlayerState, equipGear, getRealmConfig, type PlayerState } from '../index';

export function neishiFixtures(): Record<string, PlayerState> {
  const empty = createInitialPlayerState();
  let equipped = createInitialPlayerState();
  equipped.realm = { realmId:'foundation', periodIndex:1, layer:4, cultivationMicro:0 };
  equipped.lifespan.base = getRealmConfig('foundation').baseLifespan;
  equipped = addItem(equipped, 'gift_sword').nextState;
  equipped = equipGear(equipped, equipped.inventory[0].instanceId).nextState;
  equipped.equipmentSlots.weapon!.enhanceLevel = 3;
  equipped.spiritRoots.stages = { metal:2, wood:2, water:2, fire:2, earth:2 };
  equipped.skills.learned.gf_common_origin.level = 3;
  equipped.skills.learned.gf_common_defense.level = 3;
  equipped.daoCodex = ['gf_common_origin:white', 'gf_common_defense:white'];
  let prepared=structuredClone(equipped);
  prepared.realm.realmId='jindan';
  prepared.lifespan.base=getRealmConfig('jindan').baseLifespan;
  prepared.resources.spiritStone=unitsToMicros(ART.craftPrice);
  for(const id of ART.raw)prepared=addItem(prepared,id,ART.craftSets).nextState;
  const seed={keyLow:1,keyHigh:2};
  const crafted=executeArtifact(prepared,1,{type:'craft',form:0,prefix:0,middle:0},seed,1);
  if(!crafted.ok)throw Error(crafted.reason);
  const worn=executeArtifact(crafted.nextState,2,{type:'equip',id:1},seed,1);
  if(!worn.ok)throw Error(worn.reason);
  const active=worn.nextState;
  const decayed = structuredClone(active);
  decayed.age = decayed.lifespan.base + decayed.lifespan.bonusYears;
  return { empty, equipped, active, decayed };
}
