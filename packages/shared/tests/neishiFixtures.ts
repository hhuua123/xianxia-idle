import { addItem, createInitialPlayerState, equipGear, getRealmConfig, type PlayerState } from '../index';

export function neishiFixtures(): Record<string, PlayerState> {
  const empty = createInitialPlayerState();
  let equipped = createInitialPlayerState();
  equipped.realm = { realmId:'foundation', periodIndex:1, layer:4, cultivationMicro:0 };
  equipped.lifespan.base = getRealmConfig('foundation').baseLifespan;
  equipped = addItem(equipped, 'gift_sword').nextState;
  equipped = equipGear(equipped, equipped.inventory[0].instanceId).nextState;
  equipped.equipmentSlots.weapon!.enhanceLevel = 3;
  equipped.spiritRoots.stages = { metal:2, wood:2, water:2, fire:2, earth:2 };
  equipped.skills.learned.manual_breath.level = 9;
  equipped.skills.learned.iron_body = { level:3 };
  equipped.skills.passiveSkillIds = ['iron_body'];
  equipped.daoCodex = ['manual_breath'];
  const active = structuredClone(equipped);
  active.natalArtifact = { ...active.natalArtifact, unlocked:true, level:2, experience:80 };
  const decayed = structuredClone(active);
  decayed.age = decayed.lifespan.base + decayed.lifespan.bonusYears;
  return { empty, equipped, active, decayed };
}
