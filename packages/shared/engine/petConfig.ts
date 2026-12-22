import { PET_V3, petV3Node } from './petV3';
import { qiV2Array, qiV2MinArray } from './qiV2Config';
import file from '../config/pets.json';
import { PET_REALMS, PET_SPECIES, type PetInstance, type PetRealm, type PetSpecies } from '../types/pet';
import type { RealmProgress } from '../types/player';
import { deepFreeze } from './configValidate';

export const PET_SYSTEM_VERSION = 2 as const;
export const PET_CONFIG = deepFreeze(file);
export const PET_PAVILION = {
  stones: PET_CONFIG.pavilionPetPrice,
  limit: PET_CONFIG.rewards.dailyShopLimits.petsTotal,
} as const;
export const PET_PRICE_VERSION = PET_CONFIG.stonePricing.version;
export const unboundPetItem = (species: PetSpecies) => `pet_unbound_${species}`;
export const unboundPetSpecies = (itemId: string) =>
  PET_SPECIES.find(species => unboundPetItem(species) === itemId);

export const petRealmIndex = (realm: RealmProgress['realmId']) =>
  PET_REALMS.findIndex((id) => id === realm);
export const petRealm = (pet: PetInstance) => pet.v3 ? petV3Node(pet.v3.node).realmId : PET_REALMS[pet.bloodStage - 1];
export const petForm = (species: PetSpecies, stage: PetInstance['bloodStage']) =>
  PET_CONFIG.forms.find((row) => row.speciesId === species && row.bloodStage === stage)!;
export const petSpecies = (species: PetSpecies) =>
  PET_CONFIG.combat.species.find((row) => row.speciesId === species)!;
export const petStonePrices = (realm: PetRealm) =>
  PET_CONFIG.stonePricing.route[petRealmIndex(realm)];
export const PET_QI_V2_PRICE_VERSION = 'pet-qi-cost-v3';
export const PET_QI_V2_PRICES = PET_CONFIG.qiPricing.rows.map((old,index) => {
  const row = qiV2Array([5,20,35,50][index]);
  const daily = row.perRound * 17280;
  const feedQi = Math.ceil(Math.min(12*daily/1000,15*row.capacity/100));
  const breakthroughQi = index === 3 ? null : Math.ceil(Math.min(6*daily/100,row.capacity/2));
  const minimumArrayLevelByCapacityForFeed=qiV2MinArray(feedQi);
  const minimumArrayLevelByCapacityForBreakthrough=breakthroughQi===null?null:qiV2MinArray(breakthroughQi);
  return {realmId:old.realmId,referenceArrayLevel:row.level,referenceQiCentiPer5s:row.perRound*100,
    referenceDailyQi:daily,referenceCapacity:row.capacity,feedQi,breakthroughQi,
    minimumArrayLevelByCapacityForFeed,minimumArrayLevelByCapacityForBreakthrough};
});
export const petQiPrices = (realm: PetRealm, rules?: number) =>
  (rules === 2 ? PET_QI_V2_PRICES : PET_CONFIG.qiPricing.rows)[petRealmIndex(realm)];
export const petNode = (pet: PetInstance) => {
  if(pet.v3){const node=petV3Node(pet.v3.node);return {
    petRealmId:node.realmId,petPeriodIndex:node.periodIndex,bloodStage:pet.bloodStage,
    representativeNode:node,feedRequiredToCompleteSegment:10-node.layer,
    terminal:pet.v3.node===PET_V3.gradeCaps[pet.bloodStage-1],
    crossRealmAtFull:petV3Node(Math.min(159,pet.v3.node+1)).realmId!==node.realmId,
  };}
  return PET_CONFIG.growth.realmNodes.find(node=>node.petRealmId===petRealm(pet)&&node.petPeriodIndex===pet.periodIndex)!;
};
export const petCapacity = (realm: RealmProgress['realmId']) =>
  petRealmIndex(realm) === -1 ? 0 : PET_CONFIG.growth.bagCapacityByPlayerRealm[realm as PetRealm];

if (PET_CONFIG.forms.length !== 24 ||
    PET_SPECIES.some(species => [1, 2, 3, 4].some(stage =>
      PET_CONFIG.forms.filter(form => form.speciesId === species && form.bloodStage === stage).length !== 1)) ||
    PET_REALMS.some(realm => {
      const row = petStonePrices(realm);
      return row.realmId !== realm || !Number.isSafeInteger(row.D) || row.D < 1 ||
        row.D !== row.oreStonesDaily + row.wandererGiftFloor + row.sectSalary - row.mandatoryDailyStone ||
        [row.breakthrough, row.coupon, row.essence, row.marrow]
          .some((cost, i) => cost !== Math.ceil(row.D * [10, 1, 2, 2][i] / 100));
    })) {
  throw new Error('Invalid Pet V2.1 form or price data');
}
