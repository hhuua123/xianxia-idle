import file from '../config/crafting.json';
import { deepFreeze } from './configValidate';
import { getItemConfig } from './itemConfig';
import { REALMS, BREAKTHROUGH_PILLS } from './config';
import { COMBAT_STAT_IDS, type StatBonuses } from '../types/combat';
import type { RealmId, ResourceId } from '../types/player';
export interface MaterialDef {
  id: string;
  name: string;
  source: 'inventory' | 'resource';
  token: string;
  refineRatio: number | null;
  outputItemId: string | null;
  contributionPerUnit: number;
}
export interface PillRecipe {
  id: string;
  name: string;
  outputItemId: string;
  realmId: RealmId;
  successRate: number;
  materials: { materialId: string; quantity: number }[];
}
export interface CompanionDef {
  id: string;
  name: string;
  contractItemId: string;
  assist: {
    kind: 'damage' | 'heal' | 'shield';
    name: string;
    intervalRounds: number;
    coefficient: number;
    levelGrowth: number;
    friendshipGrowth: number;
  };
}
export type CraftingConfig = Omit<
  typeof file,
  | 'recipes'
  | 'materials'
  | 'companions'
  | 'artifact'
  | 'codexBonusPerSkill'
  | 'pillFeed'
  | 'sectWorkshop'
> & {
  sectWorkshop: Omit<typeof file.sectWorkshop, 'realmId'> & { realmId: RealmId };
  recipes: PillRecipe[];
  materials: MaterialDef[];
  companions: CompanionDef[];
  artifact: Omit<typeof file.artifact, 'statsPerLevel' | 'unlockRealm'> & {
    statsPerLevel: StatBonuses;
    unlockRealm: RealmId;
  };
  codexBonusPerSkill: StatBonuses;
  pillFeed: {
    itemId: string;
    expiresAfterRealm: RealmId;
    experience: number;
    friendship: number;
  }[];
};
export function validateCraftingFile(raw: unknown): Readonly<CraftingConfig> {
  const c = raw as CraftingConfig,
    int = (n: unknown, min = 0): n is number =>
      typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= 0xffffffff;
  const fail: (label: string) => never = (label) => {
    throw new Error(`[crafting.json] invalid ${label}`);
  };
  const realm = (id: unknown) => REALMS.some((r) => r.id === id),
    bonus = (b: StatBonuses) =>
      b &&
      Object.entries(b).every(
        ([k, n]) =>
          COMBAT_STAT_IDS.includes(k as (typeof COMBAT_STAT_IDS)[number]) &&
          typeof n === 'number' &&
          Number.isFinite(n) &&
          n >= 0 &&
          n <= 1e6,
      );
  const thresholds = (t: number[]) =>
    Array.isArray(t) &&
    t.length > 1 &&
    t[0] === 0 &&
    t.every((n, i) => int(n) && (!i || n > t[i - 1]));
  if (
    !c ||
    c.patternedNumerator !== 13 ||
    c.patternedDenominator !== 10 ||
    c.patternedSuffix !== ':patterned' ||
    !int(c.maxActionNonce, 1) ||
    c.maxActionNonce > 0x7fffffff
  )
    fail('pattern');
  if (
    !c.sectWorkshop ||
    c.sectWorkshop.realmId !== 'foundation' ||
    c.sectWorkshop.minRank !== 2 ||
    ![c.sectWorkshop.patternedChance, c.sectWorkshop.successBonus, c.basePatternedChance].every(
      (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0,
    ) ||
    c.sectWorkshop.patternedChance < 0.1 ||
    c.sectWorkshop.patternedChance > 0.15 ||
    c.sectWorkshop.successBonus < 0 ||
    c.sectWorkshop.successBonus > 1 ||
    c.basePatternedChance < 0 ||
    c.basePatternedChance > c.sectWorkshop.patternedChance
  )
    fail('sect fire');
  if (
    !Array.isArray(c.materials) ||
    !c.materials.length ||
    new Set(c.materials.map((m) => m.id)).size !== c.materials.length ||
    !c.materials.every(
      (m) =>
        m.id &&
        m.name &&
        int(m.contributionPerUnit, 1) &&
        (m.source === 'inventory'
          ? getItemConfig(m.token)?.category === 'material'
          : m.source === 'resource' && ['herb', 'iron'].includes(m.token)) &&
        (m.refineRatio === null
          ? m.outputItemId === null
          : m.refineRatio === 10 && getItemConfig(m.outputItemId!)?.category === 'material'),
    )
  )
    fail('materials');
  if (
    !Array.isArray(c.recipes) ||
    !c.recipes.length ||
    new Set(c.recipes.map((r) => r.id)).size !== c.recipes.length ||
    !c.recipes.every(
      (r) =>
        r.name &&
        realm(r.realmId) &&
        getItemConfig(r.outputItemId)?.category === 'pill' &&
        getItemConfig(r.outputItemId + c.patternedSuffix)?.category === 'pill' &&
        r.successRate > 0 &&
        r.successRate + c.sectWorkshop.successBonus <= 1 &&
        r.materials.length &&
        r.materials.every(
          (m) => c.materials.some((x) => x.id === m.materialId) && int(m.quantity, 1),
        ),
    )
  )
    fail('recipes');
  if (
    !int(c.enhancement.maxLevel, 1) ||
    c.enhancement.maxLevel > 20 ||
    c.enhancement.maxLevel !== c.enhancement.costs.length ||
    !c.enhancement.costs.every(
      (x, i) =>
        int(x.iron, 1) &&
        int(x.spiritStone, 1) &&
        Number.isFinite(x.multiplier) &&
        x.multiplier > 1 &&
        (!i || x.multiplier > c.enhancement.costs[i - 1].multiplier),
    )
  )
    fail('enhancement');
  if (
    !thresholds(c.artifact.experienceThresholds) ||
    c.artifact.unlockRealm !== 'foundation' ||
    !c.artifact.name ||
    !int(c.artifact.ironExpPerUnit, 1) ||
    !int(c.artifact.enhanceExpPerLevel) ||
    !Object.values(c.artifact.qualityExp).every((n) => int(n, 1)) ||
    !bonus(c.artifact.statsPerLevel) ||
    !bonus(c.codexBonusPerSkill)
  )
    fail('artifact/codex');
  if (
    !thresholds(c.companionExperienceThresholds) ||
    !int(c.friendshipMax, 1) ||
    !REALMS.every((r) => [1, 2].includes(c.companionCapacity[r.id]))
  )
    fail('companion progression');
  if (
    !Array.isArray(c.companions) ||
    c.companions.length < 4 ||
    new Set(c.companions.map((x) => x.id)).size !== c.companions.length ||
    !c.companions.every(
      (x) =>
        x.name &&
        getItemConfig(x.contractItemId)?.category === 'misc' &&
        ['damage', 'heal', 'shield'].includes(x.assist.kind) &&
        [2, 3].includes(x.assist.intervalRounds) &&
        [x.assist.coefficient, x.assist.levelGrowth, x.assist.friendshipGrowth].every(
          (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0,
        ),
    )
  )
    fail('companions');
  if (
    !Array.isArray(c.pillFeed) ||
    new Set(c.pillFeed.map((x) => x.itemId)).size !== c.pillFeed.length ||
    !c.pillFeed.every(
      (x) =>
        getItemConfig(x.itemId)?.category === 'pill' &&
        realm(x.expiresAfterRealm) &&
        int(x.experience, 1) &&
        int(x.friendship, 1),
    )
  )
    fail('pill feed');
  for (const p of BREAKTHROUGH_PILLS)
    if (
      Math.abs(p.patternedBonus - (p.bonus * c.patternedNumerator) / c.patternedDenominator) >
      Number.EPSILON
    )
      fail('breakthrough pattern multiplier');
  return deepFreeze(c);
}
export const CRAFTING_CONFIG = validateCraftingFile(file);
export function getMaterialDef(id: string) {
  return CRAFTING_CONFIG.materials.find((m) => m.id === id);
}
export function getCompanionDef(id: string) {
  return CRAFTING_CONFIG.companions.find((c) => c.id === id);
}
export function levelFromExperience(experience: number, thresholds: readonly number[]) {
  return thresholds.filter((n) => experience >= n).length;
}
export function enhancementMultiplier(level: number) {
  return level ? CRAFTING_CONFIG.enhancement.costs[level - 1].multiplier : 1;
}
