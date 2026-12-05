import type { CombatStatId } from '../types/combat';
import { PET_REALMS, type PetInstance, type PetRealm, type PetSpecies } from '../types/pet';
import type { PlayerState } from '../types/player';
import { getRealmBaseAttributes } from './attributeConfig';
import { PET_CONFIG, PET_SYSTEM_VERSION, petForm, petNode, petRealm, petSpecies } from './petConfig';
import { petPermission } from './petState';

export function getPetPanel(pet: PetInstance) {
  const node = petNode(pet);
  const base = getRealmBaseAttributes({...node.representativeNode, realmId: petRealm(pet)});
  const battle = PET_CONFIG.combat;
  const shape = PET_CONFIG.growth.qualityBasisPoints[pet.bloodStage - 1] / 10000;
  const blood = 1 + PET_CONFIG.blood.maxAttackHealthBonusBp * pet.blood / 1000000;
  const king = pet.king ? PET_CONFIG.potential.king.attackHealthMultiplierBp / 10000 : 1;
  const a = pet.aptitudes;
  const aptitude = PET_CONFIG.aptitude;
  const weight = (level: number) => 1 + aptitude.attackHealthPercent[level] / 100;
  return {
    health: Math.round(base.health * battle.healthBaseBp / 10000 * shape * blood * king * weight(a.health)),
    attack: Math.round(base.attack * battle.attackBaseBp / 10000 * shape * blood * king * weight(a.attack)),
    accuracy: base.accuracy + aptitude.accuracyCritPercentagePoints[a.accuracy],
    crit: base.crit + aptitude.accuracyCritPercentagePoints[a.crit],
    physicalResist: Math.round(base.physicalResist * battle.resistanceBaseBp / 10000) + aptitude.resistanceValues[a.physicalResist],
    magicResist: Math.round(base.magicResist * battle.resistanceBaseBp / 10000) + aptitude.resistanceValues[a.magicResist],
  };
}
export function getPetAttributeSources(pet: PetInstance) {
  const node = petNode(pet);
  return {
    representativeNode: node.representativeNode,
    realmStats: getRealmBaseAttributes({...node.representativeNode, realmId: petRealm(pet)}),
    baseHealthPct: PET_CONFIG.combat.healthBaseBp / 100,
    baseAttackPct: PET_CONFIG.combat.attackBaseBp / 100,
    baseResistancePct: PET_CONFIG.combat.resistanceBaseBp / 100,
    shapeMultiplier: PET_CONFIG.growth.qualityBasisPoints[pet.bloodStage - 1] / 10000,
    bloodBonusPct: PET_CONFIG.blood.maxAttackHealthBonusBp * pet.blood / 10000,
    kingAttackHealthMultiplier: pet.king ? PET_CONFIG.potential.king.attackHealthMultiplierBp / 10000 : 1,
    aptitudeLevels: {...pet.aptitudes},
  };
}

export function getActivePet(state: PlayerState) {
  if (state.petSystemVersion !== PET_SYSTEM_VERSION) return undefined;
  const pet = state.pets?.owned.find(row => row.petId === state.pets?.activePetId);
  return pet && petPermission(state, pet.bloodStage - 1, pet.periodIndex) ? pet : undefined;
}
export function getPetAura(pet: PetInstance | undefined) {
  if (!pet?.emperor) return undefined;
  const species = petSpecies(pet.speciesId);
  const realm = PET_REALMS[pet.bloodStage - 1];
  const pp = (species.auraByPetRealm as Partial<Record<PetRealm, number>>)[realm];
  return pp === undefined ? undefined : {
    stat: species.auraStat as CombatStatId,
    value: pp,
    percent: species.auraUnit === 'percent',
  };
}
export interface PetBattleInput {
  petId: number;
  speciesId: PetSpecies;
  name: string;
  /** 血脉阶段，只用于战斗头像（同一物种按阶段换形象），不参与结算。 */
  bloodStage?: PetInstance['bloodStage'];
  stats: ReturnType<typeof getPetPanel>;
}
export function getPetBattleInput(pet: PetInstance): PetBattleInput {
  return {petId: pet.petId, speciesId: pet.speciesId, bloodStage: pet.bloodStage,
    name: pet.nickname || petForm(pet.speciesId, pet.bloodStage).formName, stats: getPetPanel(pet)};
}
