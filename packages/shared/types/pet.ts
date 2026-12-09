import type { PetV3Progress } from '../engine/petV3';
import type { CompanionsState } from './growth';
import type { RealmId } from './player';

export const PET_SPECIES = ['wolf', 'snake', 'ape', 'tiger', 'turtle', 'peng'] as const;
export const PET_APTITUDES = ['attack', 'health', 'accuracy', 'crit', 'physicalResist', 'magicResist'] as const;
export const PET_REALMS = ['qi', 'foundation', 'jindan', 'yuanying'] as const satisfies readonly RealmId[];
export const PET_SHOP_MATERIALS = ['pet_coupon', 'pet_essence', 'pet_marrow'] as const;
export type PetRealm = typeof PET_REALMS[number];
export type PetSpecies = typeof PET_SPECIES[number];
export type PetAptitude = typeof PET_APTITUDES[number];
export type AptitudeLevel = 0 | 1 | 2;
export type PetPotential = 'king' | 'emperor';
export type PetShopMaterial = typeof PET_SHOP_MATERIALS[number];

export interface PetInstance {
  v3?: PetV3Progress;
  petId: number;
  speciesId: PetSpecies;
  nickname: string;
  bloodStage: 1 | 2 | 3 | 4;
  periodIndex: number;
  progress: number;
  blood: number;
  paidEssence: number;
  aptitudes: Record<PetAptitude, AptitudeLevel>;
  king: boolean;
  emperor: boolean;
  locked: boolean;
}

export interface PetDay {
  key: number;
  rewardRealm: PetRealm | null;
  hunts: number;
  purchases: Partial<Record<PetSpecies | PetShopMaterial | 'pet_orb', number>>;
}
export interface PetLegacyArchive {
  companions: CompanionsState;
  contracts: { instanceId: number; itemId: string; quantity: number; locked: boolean }[];
  compensationEssence: number;
}
export interface PetCollection {
  rulesVersion?: 3;
  v2Archive?: PetInstance[];
  legacyCredits?: Record<string, number>;
  shopV3?: Record<string, number>;
  owned: PetInstance[];
  nextPetId: number;
  activePetId: number | null;
  pendingStarter: PetSpecies | null;
  codex: string[];
  claims: string[];
  rewardEligible: Record<PetPotential, boolean>;
  day: PetDay;
  pendingHuntWins: number;
  totalHuntWins: number;
  actionSerial: number;
  legacy?: PetLegacyArchive;
}
