import file from '../config/pets.json';
import { PET_REALMS, PET_SPECIES, type PetInstance, type PetRealm, type PetSpecies } from '../types/pet';
import type { RealmProgress } from '../types/player';
import { deepFreeze } from './configValidate';

export const PET_SYSTEM_VERSION = 2 as const;
export const PET_CONFIG = deepFreeze(file);
export const PET_PRICE_VERSION = PET_CONFIG.stonePricing.version;

export const petRealmIndex = (realm: RealmProgress['realmId']) =>
  PET_REALMS.findIndex((id) => id === realm);
export const petRealm = (pet: PetInstance) => PET_REALMS[pet.bloodStage - 1];
export const petForm = (species: PetSpecies, stage: PetInstance['bloodStage']) =>
  PET_CONFIG.forms.find((row) => row.speciesId === species && row.bloodStage === stage)!;
export const petSpecies = (species: PetSpecies) =>
  PET_CONFIG.combat.species.find((row) => row.speciesId === species)!;
export const petStonePrices = (realm: PetRealm) =>
  PET_CONFIG.stonePricing.route[petRealmIndex(realm)];
export const petQiPrices = (realm: PetRealm) =>
  PET_CONFIG.qiPricing.rows[petRealmIndex(realm)];
export const petNode = (pet: PetInstance) =>
  PET_CONFIG.growth.realmNodes.find((node) =>
    node.petRealmId === petRealm(pet) && node.petPeriodIndex === pet.periodIndex)!;
export const petCapacity = (realm: RealmProgress['realmId']) =>
  petRealmIndex(realm) === -1 ? 0 : PET_CONFIG.growth.bagCapacityByPlayerRealm[realm as PetRealm];

if (PET_CONFIG.forms.length !== 24 ||
    PET_SPECIES.some(species => [1, 2, 3, 4].some(stage =>
      PET_CONFIG.forms.filter(form => form.speciesId === species && form.bloodStage === stage).length !== 1)) ||
    PET_REALMS.some(realm => {
      const row = petStonePrices(realm);
      return row.realmId !== realm || !Number.isSafeInteger(row.D) || row.D < 1 ||
        row.D !== row.oreStonesDaily + row.wandererGiftFloor + row.sectSalary - row.mandatoryDailyStone ||
        [row.breakthrough, row.pet, row.coupon, row.essence, row.marrow]
          .some((cost, i) => cost !== Math.ceil(row.D * [10, 20, 1, 2, 2][i] / 100));
    })) {
  throw new Error('Invalid Pet V2.1 form or price data');
}
