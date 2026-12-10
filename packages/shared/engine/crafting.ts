import dailyRules from '../config/secretRealms.json';
import { EQUIPMENT_SLOT_IDS } from '../types/player';
import { SECT_PROGRESSION } from './sectProgressionConfig';
import { workshopSpiritStoneCost } from './workshopTools';
import { useRetreatToken } from './retreat';
import { ALCHEMY, consumeAttributePill } from './alchemy';
import { cultivationRewardMicro } from './numeric';
import { grantCultivation } from './cultivation';
import { getWorldCycleStatus, CYCLE_CONFIG } from './cycleConfig';
import type { PlayerState, EquipmentSlot, ResourceId } from '../types/player';
import type { BattleSeed } from '../types/combat';
import { CRAFTING_CONFIG, getMaterialDef, levelFromExperience } from './craftingConfig';
import { clonePlayerState } from './state';
import { validLoadoutState, equipGear } from './skill';
import { validSectState, realmMeets } from './sect';
import { addItem, removeItem, countUnlockedItem } from './inventory';
import { getItemConfig, ITEM_CONFIG } from './itemConfig';
import {
  unitsToMicros,
  resourceUnits,
  CULTIVATION_MICROS_PER_POINT,
  expPerLayerMicro,
} from './precision';
import { getRealmConfig, LONGEVITY_PILLS, isPojingPill } from './config';
import { isValidRngKeyPart, keyedUniform } from './prng';
import { rejectAction, succeedAction, type GameActionResult } from './action';
import { useLongevityPill } from './breakthrough';
import { CULTIVATION_SOURCE_PAUSED, isInsightPillPaused } from './cultivationPolicy';
export function hasSectWorkshop(state: PlayerState) {
  return (
    !!state.sect.currentSectId &&
    state.sect.rank !== null &&
    state.sect.rank >= CRAFTING_CONFIG.sectWorkshop.minRank &&
    realmMeets(state, CRAFTING_CONFIG.sectWorkshop.realmId)
  );
}
export function getMaterialAmount(state: PlayerState, id: string) {
  const m = getMaterialDef(id);
  return !m
    ? 0
    : m.source === 'resource'
      ? Math.floor(resourceUnits(state.resources[m.token as ResourceId]))
      : countUnlockedItem(state, m.token);
}
export function consumeCraftingMaterial(state: PlayerState, id: string, amount: number) {
  const m = getMaterialDef(id);
  if (!m || !Number.isSafeInteger(amount) || amount < 1)
    return rejectAction(state, 'invalid_material_amount');
  if (m.source === 'resource') {
    const key = m.token as ResourceId,
      cost = unitsToMicros(amount);
    if (
      !Number.isSafeInteger(state.resources[key]) ||
      state.resources[key] < 0 ||
      !Number.isSafeInteger(cost) ||
      state.resources[key] < cost
    )
      return rejectAction(state, 'insufficient_materials');
    const next = clonePlayerState(state);
    next.resources[key] -= cost;
    return succeedAction(next, { amount });
  }
  if (countUnlockedItem(state, m.token) < amount)
    return rejectAction(state, 'insufficient_materials');
  let next = state,
    remaining = amount;
  for (const entry of state.inventory.filter((i) => i.itemId === m.token && !i.locked)) {
    const n = Math.min(entry.quantity, remaining),
      r = removeItem(next, entry.instanceId, n);
    if (!r.ok) return rejectAction(state, r.reason);
    next = r.nextState;
    remaining -= n;
    if (!remaining) break;
  }
  return succeedAction(next, { amount });
}
export function getPillCraftPlan(state: PlayerState, recipeId: string, useSectFire: boolean) {
  const recipe = CRAFTING_CONFIG.recipes.find((r) => r.id === recipeId);
  if (!recipe) return undefined;
  const cycle = getWorldCycleStatus(state.age);
  const paused = isInsightPillPaused(state, recipe.outputItemId);
  const fireEligible = hasSectWorkshop(state),
    successRate =
      recipe.successRate + (useSectFire ? CRAFTING_CONFIG.sectWorkshop.successBonus : 0),
    patternable = !!getItemConfig(recipe.outputItemId + CRAFTING_CONFIG.patternedSuffix),
    patternedChance = !patternable ? 0 : Math.min(
      1,
      (useSectFire
        ? CRAFTING_CONFIG.sectWorkshop.patternedChance
        : CRAFTING_CONFIG.basePatternedChance) +
        (cycle.type === 'alchemy_day' ? CYCLE_CONFIG.alchemyPatternedBonus : 0),
    );
  return {
    recipe,
    fireEligible,
    successRate,
    patternedChance,
    paused,
    available:
      !paused &&
      realmMeets(state, recipe.realmId) &&
      (!useSectFire || fireEligible) &&
      recipe.materials.every((m) => getMaterialAmount(state, m.materialId) >= m.quantity),
  };
}
export function craftPill(
  state: PlayerState,
  recipeId: string,
  useSectFire: boolean,
  seed: BattleSeed,
) {
  if (
    !validLoadoutState(state) ||
    !validSectState(state.sect) ||
    !seed ||
    !isValidRngKeyPart(seed.keyLow) ||
    !isValidRngKeyPart(seed.keyHigh) ||
    typeof useSectFire !== 'boolean'
  )
    return rejectAction(state, 'invalid_crafting_state');
  if(recipeId.startsWith('craft_pojing_') && (state.tribulation?.version===1 || recipeId!=='craft_pojing_1')) return rejectAction(state,'use_alchemy_workshop');
  const plan = getPillCraftPlan(state, recipeId, useSectFire);
  if (!plan) return rejectAction(state, 'unknown_recipe');
  if (plan.paused) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (!realmMeets(state, plan.recipe.realmId))
    return rejectAction(state, 'recipe_realm_required');
  if (useSectFire && !plan.fireEligible) return rejectAction(state, 'sect_workshop_required');
  if (state.craftingNonce >= CRAFTING_CONFIG.maxActionNonce)
    return rejectAction(state, 'crafting_nonce_overflow');
  let next = state;
  for (const m of plan.recipe.materials) {
    const r = consumeCraftingMaterial(next, m.materialId, m.quantity);
    if (!r.ok) return rejectAction(state, r.reason);
    next = r.nextState;
  }
  next.craftingNonce++;
  const success =
    keyedUniform(seed.keyLow, seed.keyHigh, next.craftingNonce * 2) < plan.successRate;
  // 没有丹纹版本的丹药（如破境丹）丹纹率为 0，不会出丹纹。
  const patterned =
    success &&
    keyedUniform(seed.keyLow, seed.keyHigh, next.craftingNonce * 2 + 1) < plan.patternedChance;
  const itemId = plan.recipe.outputItemId + (patterned ? CRAFTING_CONFIG.patternedSuffix : '');
  const quantity = plan.recipe.outputQuantity ?? 1;
  if (success) {
    const added = addItem(next, itemId, quantity);
    if (!added.ok) return rejectAction(state, added.reason);
    next = added.nextState;
  }
  return succeedAction(next, {
    success,
    patterned,
    itemId: success ? itemId : null,
    quantity: success ? quantity : 0,
    successRate: plan.successRate,
    patternedChance: plan.patternedChance,
  });
}
export function validEnhancementPity(p:PlayerState):boolean {
  return (p.enhancementSerial===undefined||Number.isSafeInteger(p.enhancementSerial)&&p.enhancementSerial>=0&&p.enhancementSerial<100000000) &&
    (p.enhancementPity===undefined||!!p.enhancementPity&&typeof p.enhancementPity==='object'&&!Array.isArray(p.enhancementPity)&&Object.entries(p.enhancementPity).every(([slot,n])=>EQUIPMENT_SLOT_IDS.includes(slot as EquipmentSlot)&&Number.isSafeInteger(n)&&n>=0&&n<=10));
}
export function getEquipmentEnhancePlan(state: PlayerState, slot: EquipmentSlot) {
  const gear = state.equipmentSlots[slot];
  const base = gear ? CRAFTING_CONFIG.enhancement.costs[gear.enhanceLevel] : undefined;
  if(!base||!gear)return undefined;
  const baseRate=dailyRules.enhanceRates[gear.enhanceLevel],failures=state.enhancementPity?.[slot]??0;
  return {...base, iron:0, materialId:gear.enhanceLevel<5?'secret_sha_pearl':'secret_fu_stone',materialCount:1,
    baseRate,failures,successRate:Math.min(100,baseRate+failures*dailyRules.enhancePity),
    spiritStone: workshopSpiritStoneCost(state, 'forging', base.spiritStone)};
}
export function enhanceEquipment(state: PlayerState, slot: EquipmentSlot, seed?:BattleSeed) {
  if (!validLoadoutState(state)||!validEnhancementPity(state)) return rejectAction(state, 'invalid_crafting_state');
  if(!seed||!isValidRngKeyPart(seed.keyLow)||!isValidRngKeyPart(seed.keyHigh))return rejectAction(state,'invalid_seed');
  const gear = state.equipmentSlots[slot], cost = getEquipmentEnhancePlan(state, slot);
  if (!gear || !cost) return rejectAction(state, 'equipment_missing_or_max');
  const coins = unitsToMicros(cost.spiritStone);
  if (!Number.isSafeInteger(state.resources.spiritStone) || state.resources.spiritStone < coins)
    return rejectAction(state, 'insufficient_currency');
  if(countUnlockedItem(state,cost.materialId)<1)return rejectAction(state,'强化材料不足，请前往秘境');
  let next=clonePlayerState(state);
  const entry=next.inventory.find(i=>i.itemId===cost.materialId&&!i.locked&&i.quantity>0)!;
  const removed=removeItem(next,entry.instanceId,1);if(!removed.ok)return rejectAction(state,removed.reason);next=removed.nextState;
  next.resources.spiritStone -= coins;
  const serial=(state.enhancementSerial??0)+1;
  const success=keyedUniform(seed.keyLow,seed.keyHigh,serial)<cost.successRate/100;
  if(success)next.equipmentSlots[slot]!.enhanceLevel++;
  next.enhancementSerial=serial;
  next.enhancementPity={...state.enhancementPity,[slot]:success?0:cost.failures+1};
  return succeedAction(next, { slot, level: next.equipmentSlots[slot]!.enhanceLevel,success,successRate:cost.successRate,
    message:success?`装备强化 +${next.equipmentSlots[slot]!.enhanceLevel}`:`强化未成，等级不变；下次成功率 ${Math.min(100,cost.successRate+dailyRules.enhancePity)}%` });
}
/** 所有换装入口最终复用skill.ts中的同一转移规则，不存在普通换装绕过继承。 */
export const equipGearWithInherit = equipGear;
export interface ArtifactFeedReceipt {
  kind: 'artifact-feed';
  instanceIds: number[];
  iron: number;
  experience: number;
  level: number;
  beforeExperience: number;
  afterExperience: number;
  beforeLevel: number;
}
export function isArtifactFeedReceipt(value: unknown): value is ArtifactFeedReceipt {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<ArtifactFeedReceipt>;
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  const thresholds = CRAFTING_CONFIG.artifact.experienceThresholds;
  return r.kind === 'artifact-feed' && Array.isArray(r.instanceIds) &&
    r.instanceIds.length <= ITEM_CONFIG.limits.maxEntries &&
    Array.from(r.instanceIds).every((id, index, all) => whole(id) && id > (all[index - 1] ?? 0)) &&
    whole(r.iron) && (r.iron > 0 || r.instanceIds.length > 0) &&
    whole(r.experience) && r.experience > 0 &&
    whole(r.beforeExperience) && whole(r.afterExperience) &&
    r.beforeExperience + r.experience === r.afterExperience &&
    r.beforeLevel === levelFromExperience(r.beforeExperience, thresholds) &&
    r.level === levelFromExperience(r.afterExperience, thresholds);
}
export function feedNatalArtifact(
  state: PlayerState,
  itemInstanceIds: number[],
  ironAmount: number,
): GameActionResult<ArtifactFeedReceipt> {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_crafting_state');
  if (!realmMeets(state, CRAFTING_CONFIG.artifact.unlockRealm))
    return rejectAction(state, 'artifact_realm_required');
  if (
    !Array.isArray(itemInstanceIds) ||
    new Set(itemInstanceIds).size !== itemInstanceIds.length ||
    !Number.isSafeInteger(ironAmount) ||
    ironAmount < 0 ||
    (!itemInstanceIds.length && !ironAmount)
  )
    return rejectAction(state, 'invalid_artifact_feed');
  if (state.natalArtifact.level >= CRAFTING_CONFIG.artifact.experienceThresholds.length)
    return rejectAction(state, 'artifact_max_level');
  const entries = itemInstanceIds.map((id) => state.inventory.find((i) => i.instanceId === id));
  if (entries.some((i) => !i || getItemConfig(i.itemId)?.category !== 'equipment'))
    return rejectAction(state, 'not_equipment');
  if (entries.some((i) => i!.locked)) return rejectAction(state, 'item_locked');
  const experience =
    ironAmount * CRAFTING_CONFIG.artifact.ironExpPerUnit +
    entries.reduce(
      (sum, i) =>
        sum +
        CRAFTING_CONFIG.artifact.qualityExp[getItemConfig(i!.itemId)!.quality] +
        i!.enhanceLevel * CRAFTING_CONFIG.artifact.enhanceExpPerLevel,
      0,
    );
  if (
    !Number.isSafeInteger(experience) ||
    !Number.isSafeInteger(state.natalArtifact.experience + experience)
  )
    return rejectAction(state, 'resource_overflow');
  const paid = ironAmount
    ? consumeCraftingMaterial(state, 'iron', ironAmount)
    : succeedAction(clonePlayerState(state), {});
  if (!paid.ok) return rejectAction(state, paid.reason);
  const next = paid.nextState;
  next.inventory = next.inventory.filter((i) => !itemInstanceIds.includes(i.instanceId));
  next.natalArtifact.unlocked = true;
  next.natalArtifact.experience += experience;
  next.natalArtifact.level = levelFromExperience(
    next.natalArtifact.experience,
    CRAFTING_CONFIG.artifact.experienceThresholds,
  );
  return succeedAction(next, {
    kind: 'artifact-feed',
    instanceIds: [...itemInstanceIds].sort((a, b) => a - b),
    iron: ironAmount,
    experience,
    level: next.natalArtifact.level,
    beforeExperience: state.natalArtifact.experience,
    afterExperience: next.natalArtifact.experience,
    beforeLevel: state.natalArtifact.level,
  });
}
export function refineMaterialTier(state: PlayerState, materialId: string, batches: number) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_crafting_state');
  const m = getMaterialDef(materialId);
  if (
    !m?.refineRatio ||
    !m.outputItemId ||
    !Number.isSafeInteger(batches) ||
    batches < 1 ||
    !Number.isSafeInteger(batches * m.refineRatio)
  )
    return rejectAction(state, 'invalid_material_amount');
  const consumed = consumeCraftingMaterial(state, materialId, batches * m.refineRatio);
  if (!consumed.ok) return consumed;
  const added = addItem(consumed.nextState, m.outputItemId, batches);
  return added.ok
    ? succeedAction(added.nextState, { itemId: m.outputItemId, quantity: batches })
    : rejectAction(state, added.reason);
}
export function donateMaterialsToSect(state: PlayerState, materialId: string, amount: number) {
  if (!validLoadoutState(state) || !validSectState(state.sect))
    return rejectAction(state, 'invalid_crafting_state');
  if (!state.sect.currentSectId) return rejectAction(state, 'not_in_sect');
  const m = getMaterialDef(materialId);
  if (!m || !Number.isSafeInteger(amount) || amount < 1)
    return rejectAction(state, 'invalid_material_amount');
  const contribution = amount * m.contributionPerUnit;
  if (
    !Number.isSafeInteger(contribution) ||
    !Number.isSafeInteger(state.sect.contribution + contribution)
  )
    return rejectAction(state, 'resource_overflow');
  const consumed = consumeCraftingMaterial(state, materialId, amount);
  if (!consumed.ok) return consumed;
  consumed.nextState.sect.contribution += contribution;
  return succeedAction(consumed.nextState, { contribution });
}
export function useCraftedPill(state: PlayerState, instanceId: number) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_crafting_state');
  const item = state.inventory.find((i) => i.instanceId === instanceId);
  if (item && Object.hasOwn(SECT_PROGRESSION.retreat.tokens, item.itemId)) return useRetreatToken(state, instanceId);
  if(item && ALCHEMY.recipes.some(r=>r.itemId===item.itemId&&r.category==='attribute'))return consumeAttributePill(state,instanceId);
  if (!item || getItemConfig(item.itemId)?.category !== 'pill')
    return rejectAction(state, 'item_missing');
  if (isInsightPillPaused(state, item.itemId)) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (item.locked) return rejectAction(state, 'item_locked');
  const patterned = item.itemId.endsWith(CRAFTING_CONFIG.patternedSuffix),
    base = patterned
      ? item.itemId.slice(0, -CRAFTING_CONFIG.patternedSuffix.length)
      : item.itemId,
    multiplier = patterned
      ? CRAFTING_CONFIG.patternedNumerator / CRAFTING_CONFIG.patternedDenominator
      : 1;
  if (isPojingPill(base))
    return rejectAction(state, 'use_breakthrough_panel');
  let next: PlayerState;
  if (LONGEVITY_PILLS.some((p) => p.id === base)) {
    const r = useLongevityPill(state, base, patterned ? 'patterned' : 'normal');
    if (!r.ok) return rejectAction(state, r.reason!);
    next = r.nextState;
  } else if (base === 'healing_pill') {
    if (!state.injury.active) return rejectAction(state, 'not_injured');
    next = clonePlayerState(state);
    next.injury.healAtAge = Math.max(
      state.age,
      state.injury.healAtAge - CRAFTING_CONFIG.pillUses.healing_pill.healYears * multiplier,
    );
    next.injury.active = next.injury.healAtAge > state.age;
  } else if (base === 'insight_pill') {
    const granted = grantCultivation(
      state,
      cultivationRewardMicro(
        state,
        CRAFTING_CONFIG.pillUses.insight_pill.cultivationPoints *
          multiplier *
          (getWorldCycleStatus(state.age).type === 'spirit_tide'
            ? CYCLE_CONFIG.spiritTideMultiplier
            : 1),
      ),
    );
    if (!granted.cultivationGainedMicro) return rejectAction(state, 'cultivation_full');
    next = granted.nextState;
  } else return rejectAction(state, 'not_usable_pill');
  const removed = removeItem(next, instanceId, 1);
  return removed.ok
    ? succeedAction(removed.nextState, { itemId: item.itemId, patterned, multiplier })
    : rejectAction(state, removed.reason);
}
