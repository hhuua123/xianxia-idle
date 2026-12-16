import {petV3OwnerNode} from './petV3';
import { copyPetV3Progress, validPetV3Progress, petV3Qualified } from './petV3';
import type { PlayerState } from '../types/player';
import { PET_APTITUDES, PET_REALMS, PET_SPECIES, type PetCollection, type PetInstance, type PetLegacyArchive } from '../types/pet';
import { PET_PAVILION, PET_CONFIG, PET_SYSTEM_VERSION, petCapacity, petNode, petRealmIndex } from './petConfig';
import { CRAFTING_CONFIG, getCompanionDef, levelFromExperience } from './craftingConfig';
import { isRetiredItem } from './retiredItems';

export const pavilionPetPurchases = (day: PetCollection['day']) =>
  PET_SPECIES.reduce((sum, species) => sum + (day.purchases[species] ?? 0), 0);

export const freshPets = (): PetCollection => ({
  owned: [], nextPetId: 1, activePetId: null, pendingStarter: null, codex: [], claims: [],
  rewardEligible: {king: false, emperor: false}, day: emptyPetDay(-1), pendingHuntWins: 0, totalHuntWins: 0, actionSerial: 0,
});
export const emptyPetDay = (key: number): PetCollection['day'] =>
  ({key, rewardRealm: null, hunts: 0, purchases: {}});

export function copyPetCollection(pets: PetCollection): PetCollection {
  const archive = pets.legacy;
  return {
    ...pets, ...(pets.shopV3?{shopV3:{...pets.shopV3}}:{}), ...(pets.legacyCredits?{legacyCredits:{...pets.legacyCredits}}:{}), ...(pets.v2Archive?{v2Archive:pets.v2Archive.map(p=>({...p,aptitudes:{...p.aptitudes}}))}:{}), claims: [...pets.claims], codex: [...pets.codex],
    owned: pets.owned.map(pet => ({...pet,aptitudes:{...pet.aptitudes},...(pet.v3?{v3:copyPetV3Progress(pet.v3)}:{})})),
    rewardEligible: {...pets.rewardEligible},
    day: {...pets.day,purchases:{...pets.day.purchases}},
    ...(archive ? {legacy: {
      ...archive,
      companions: {owned: archive.companions.owned.map(pet => ({...pet})),
        activeIds: [...archive.companions.activeIds]},
      contracts: archive.contracts.map(item => ({...item})),
    }} : {}),
  };
}

const safe = (n: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;

const essenceCompensation = (owned: PetLegacyArchive['companions']['owned']) =>
  owned.reduce((sum, pet) => sum + pet.level + Math.floor(pet.friendship / 5), 0);

export function getLegacyPetAccess(state: PlayerState) {
  if (state.petSystemVersion === PET_SYSTEM_VERSION) {
    const archive = state.pets?.legacy;
    if (!archive || (!archive.companions.owned.length && !archive.contracts.length)) return null;
    return {mode: 'archive' as const, data: copyPetCollection(state.pets!).legacy!, activeSlots: 0};
  }
  if (!state.companions.owned.length) return null;
  return {mode: 'active' as const, data: legacyPetArchive(state),
    activeSlots: CRAFTING_CONFIG.companionCapacity[state.realm.realmId]};
}

export function legacyPetArchive(state: PlayerState): PetLegacyArchive {
  return {
    companions: {
      owned: state.companions.owned.map(pet => ({...pet})),
      activeIds: [...state.companions.activeIds],
    },
    // 旧版兽契已整体下架（见 config/retiredItems.json），档案不再记录契约。
    contracts: [],
    // Preserve paid progress without minting spendable qi.
    compensationEssence: essenceCompensation(state.companions.owned),
  };
}

export const petPermission = (state: PlayerState, index: number, period: number) => {
  const owner = petRealmIndex(state.realm.realmId);
  return owner > index || (owner === index && period <= state.realm.periodIndex);
};
export function hasPetPotential(state: PlayerState, pet: PetInstance, potential: 'king' | 'emperor') {
  if(pet.v3)return petV3Qualified(pet.v3,potential);
  const minimum = potential === 'king' ? 1 : 2;
  const aptitudes = PET_APTITUDES.map(id => pet.aptitudes[id]);
  return pet.bloodStage - 1 >= minimum && petRealmIndex(state.realm.realmId) >= minimum &&
    aptitudes.every(level => level >= 1) &&
    (potential === 'king' || (pet.king && aptitudes.filter(level => level === 2).length >= 4));
}

export function normalizePets(state: PlayerState, allowAutoMigration = true): PlayerState {
  if (allowAutoMigration && state.petSystemVersion === undefined && state.companions.owned.length === 0) {
    return {...state, petSystemVersion: PET_SYSTEM_VERSION, pets: {...freshPets(), legacy: legacyPetArchive(state)}};
  }
  if (state.petSystemVersion !== PET_SYSTEM_VERSION || !state.pets) return state;
  const pets = state.pets;
  const owned = pets.owned.map(pet => {
    if(pet.v3)return pet;
    const node = petNode(pet);
    const index = pet.bloodStage - 1;
    if (node && !node.terminal && !node.crossRealmAtFull && pet.progress === node.feedRequiredToCompleteSegment &&
        petPermission(state, index, pet.periodIndex + 1))
      return {...pet, periodIndex: pet.periodIndex + 1, progress: 0};
    return pet;
  });
  const rewardEligible = {
    king: pets.rewardEligible.king || owned.some(pet => hasPetPotential(state, pet, 'king')),
    emperor: pets.rewardEligible.emperor || owned.some(pet => hasPetPotential(state, pet, 'emperor')),
  };
  const day = pets.day.key < state.stamina.lastResetDayKey
    ? emptyPetDay(state.stamina.lastResetDayKey) : pets.day;
  if (day === pets.day && owned.every((pet, i) => pet === pets.owned[i]) &&
    rewardEligible.king === pets.rewardEligible.king && rewardEligible.emperor === pets.rewardEligible.emperor)
    return state;
  return {...state, pets: {...pets, owned, rewardEligible, day, ...(day!==pets.day?{shopV3:{}}:{})}};
}

function validLegacyArchive(archive: PetLegacyArchive | undefined): boolean {
  if (archive === undefined) return true;
  const companions = archive?.companions;
  const contracts = archive?.contracts;
  if (!Array.isArray(companions?.owned) || !Array.isArray(companions.activeIds) ||
      !Array.isArray(contracts) || companions.owned.length > CRAFTING_CONFIG.companions.length ||
      new Set(companions.owned.map(pet => pet.id)).size !== companions.owned.length ||
      companions.activeIds.length > 2 || new Set(companions.activeIds).size !== companions.activeIds.length ||
      !companions.activeIds.every(id => companions.owned.some(pet => pet.id === id)) ||
      contracts.length > 500 || new Set(contracts.map(item => item.instanceId)).size !== contracts.length)
    return false;
  return companions.owned.every(pet => getCompanionDef(pet.id) && safe(pet.experience) &&
    pet.level === levelFromExperience(pet.experience, CRAFTING_CONFIG.companionExperienceThresholds) &&
    safe(pet.friendship, 0, CRAFTING_CONFIG.friendshipMax)) &&
    contracts.every(item => safe(item.instanceId, 1) && safe(item.quantity, 1) &&
      typeof item.locked === 'boolean' && isRetiredItem(item.itemId)) &&
    archive.compensationEssence === essenceCompensation(companions.owned);
}

export function validPetSave(state: PlayerState): boolean {
  try {
    return validatePetSave(state);
  } catch {
    return false;
  }
}

function validatePetSave(state: PlayerState): boolean {
  const pets = state.pets;
  if (state.petSystemVersion === undefined) return pets === undefined;
  if (state.petSystemVersion !== PET_SYSTEM_VERSION || !pets || !Array.isArray(pets.owned) ||
      !Array.isArray(state.companions.owned) || state.companions.owned.length !== 0 ||
      !Array.isArray(state.companions.activeIds) || state.companions.activeIds.length !== 0 ||
      !validLegacyArchive(pets.legacy) ||
      pets.owned.length > petCapacity(state.realm.realmId) || !safe(pets.nextPetId, 1) || !safe(pets.actionSerial) ||
      new Set(pets.owned.map(p => p.petId)).size !== pets.owned.length ||
      (pets.activePetId !== null && !pets.owned.some(p => p.petId === pets.activePetId)) ||
      (pets.pendingStarter !== null && !PET_SPECIES.slice(0, 3).includes(pets.pendingStarter)) ||
      !Array.isArray(pets.claims) || pets.claims.length > 20 ||
      pets.claims.some(id => typeof id !== 'string' ||
        !(['starter','join','foundation','jindan','yuanying','king','emperor','v3Gift'].includes(id) ||
          /^sect:[0-9]+$/.test(id))) ||
      new Set(pets.claims).size !== pets.claims.length ||
      !Array.isArray(pets.codex) || pets.codex.length > 24 ||
      new Set(pets.codex).size !== pets.codex.length ||
      pets.codex.some(key => !PET_CONFIG.forms.some(form => key === `${form.speciesId}:${form.bloodStage}`)) ||
      typeof pets.rewardEligible.king !== 'boolean' || typeof pets.rewardEligible.emperor !== 'boolean' ||
      !safe(pets.day.key, -1, state.stamina.lastResetDayKey) || !safe(pets.day.hunts, 0, 2) ||
      !safe(pets.totalHuntWins) || !safe(pets.pendingHuntWins, 0, pets.totalHuntWins) ||
      (pets.day.rewardRealm !== null && !PET_REALMS.includes(pets.day.rewardRealm)) ||
      Object.entries(pets.day.purchases).some(([key,n]) =>
        !(PET_SPECIES as readonly string[]).includes(key) &&
          !['pet_coupon','pet_essence','pet_marrow','pet_orb'].includes(key) ||
        !safe(n, 0, (PET_SPECIES as readonly string[]).includes(key) ? PET_PAVILION.limit : key === 'pet_coupon' ? 4 : ['pet_essence','pet_marrow'].includes(key) ? 2 : 1)) ||
      pavilionPetPurchases(pets.day) > PET_PAVILION.limit)
    return false;
  if(pets.rulesVersion!==undefined&&pets.rulesVersion!==3)return false;
  if(pets.rulesVersion===3&&(!Array.isArray(pets.v2Archive??[])||Object.values(pets.shopV3??{}).some(n=>!safe(n,0,1000))||Object.values(pets.legacyCredits??{}).some(n=>!safe(n))))return false;
  // The preserved V2 archive is read-only, but must still be a valid old pet collection.
  if(pets.rulesVersion===3&&pets.v2Archive&&!validPetSave({...state,pets:{...pets,rulesVersion:undefined,owned:pets.v2Archive,activePetId:null}}))return false;
  return pets.owned.every(pet => {
    if(pets.rulesVersion===3)return !!pet.v3&&validPetV3Progress(pet.v3,pet.bloodStage)&&pet.v3.node<=petV3OwnerNode(state.realm)&&safe(pet.petId,1,pets.nextPetId-1)&&PET_SPECIES.includes(pet.speciesId)&&typeof pet.locked==='boolean'&&typeof pet.nickname==='string'&&pet.nickname.length<=40&&pets.codex.includes(`${pet.speciesId}:${pet.bloodStage}`);
    if(pet.v3)return false;
    if (!safe(pet.petId, 1, pets.nextPetId - 1) || !PET_SPECIES.includes(pet.speciesId) ||
      !safe(pet.bloodStage, 1, 4) || !safe(pet.periodIndex, 0, pet.bloodStage === 4 ? 1 : 2) ||
      typeof pet.nickname !== 'string' || pet.nickname.length > 40 ||
      typeof pet.locked !== 'boolean' || typeof pet.king !== 'boolean' || typeof pet.emperor !== 'boolean' ||
      (pet.emperor && !pet.king) ||
      !PET_APTITUDES.every(id => safe(pet.aptitudes[id], 0, 2))) return false;
    const stage = pet.bloodStage - 1;
    return petPermission(state, stage, pet.periodIndex) &&
      (!pet.king || stage >= 1 && PET_APTITUDES.every(id => pet.aptitudes[id] >= 1)) &&
      (!pet.emperor || stage >= 2 && PET_APTITUDES.filter(id => pet.aptitudes[id] === 2).length >= 4) &&
      pets.codex.includes(`${pet.speciesId}:${pet.bloodStage}`) &&
      safe(pet.progress, 0, petNode(pet).feedRequiredToCompleteSegment) &&
      safe(pet.paidEssence, 0, PET_CONFIG.blood.essenceToFull[stage]) &&
      pet.blood === Math.min(100, pet.paidEssence * PET_CONFIG.blood.progressPerEssence[stage]);
  });
}
