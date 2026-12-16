import { artifactGongfa } from './artifactLife';
import { qiV2GongfaPrice, qiV2MinArray } from './qiV2Config';
import { minimumQiArrayLevel } from './qiConfig';
import { validGrowthState } from './growthState';
import { validSectState } from './sect';
import type { PlayerState, EquipmentSlot } from '../types/player';
import { EQUIPMENT_SLOT_IDS } from '../types/player';
import { clonePlayerState } from './state';
import { getGearConfig } from './skillConfig';
import { removeItem, validInventoryState, validEquipmentSlots } from './inventory';
import { rejectAction, succeedAction } from './action';
import { occupiedSlots, inventoryCapacity } from './inventory';
import { getSpiritArrayLevel } from './spiritRoot';
import {
  GONGFA_RULES, SKILL_SYSTEM_VERSION, getGongfa, getGongfaByBook, getGongfaLevel,
  meetsGongfaRealm, type GongfaCategory, type ManualTier,
} from './gongfaConfig';
import { grantGongfa, hasLegacyGongfaEntitlement, isLegacyGongfaBook, legacyBookTarget, validGongfaMigrationState } from './gongfaMigration';

export function getSkillCapacity(state: PlayerState) {
  const capacity = GONGFA_RULES.capacities[state.realm.realmId];
  return { ...capacity, active: capacity.attack, passive: capacity.defense };
}

export function getPassiveCapacityUsed(state: PlayerState) {
  return state.skills.passiveSkillIds.length;
}

export function getLearnedGongfa(state: PlayerState, id: string) {
  const progress = Object.hasOwn(state.skills.learned, id) && state.skills.learned[id];
  if (progress && progress.manualTier) return getGongfaLevel(id, progress.manualTier, progress.level);
}

export function canEquipGongfa(state: PlayerState, id: string, category: GongfaCategory) {
  const details = getLearnedGongfa(state, id);
  return !!details && details.skill.category === category &&
    (details.skill.sectId === 'common' || details.skill.sectId === state.sect.currentSectId) &&
    meetsGongfaRealm(state.realm.realmId, details.form.realmGate);
}

export function validLoadoutState(state: PlayerState): boolean {
  try {
    const s = state.skills;
    const cap = getSkillCapacity(state);
    if (state.skillSystemVersion !== SKILL_SYSTEM_VERSION || !s?.learned || typeof s.learned !== 'object' ||
        Array.isArray(s.learned) || !validInventoryState(state) || !validGrowthState(state) ||
        !validSectState(state.sect) || !validGongfaMigrationState(state))
      return false;
    for (const [id, p] of Object.entries(s.learned)) {
      const details = p && p.manualTier && getGongfaLevel(id, p.manualTier, p.level);
      if (!details || !Number.isSafeInteger(p.level) ||
          (details.skill.sectId !== 'common' &&
            (details.skill.sectId !== state.sect.currentSectId || state.sect.manuals[id]?.level !== p.level)) ||
          (p.legacyLocked !== undefined && (p.legacyLocked !== true || p.level !== 1 ||
            p.manualTier !== details.skill.manualTier || !hasLegacyGongfaEntitlement(state, id))) ||
          (details.skill.evolution && details.form.tier === 'purple' && !state.daoCodex.includes(`${id}:blue`)) ||
          (!meetsGongfaRealm(state.realm.realmId, details.form.realmGate) && !p.legacyLocked &&
            !(state.realm.realmId === 'qi' && details.form.tier === 'green')) ||
          (p.level === details.form.maxLevel && !state.daoCodex.includes(`${id}:${p.manualTier}`)))
        return false;
    }
    if (Object.keys(state.sect.manuals).some((id) => !Object.hasOwn(s.learned, id))) return false;
    if (!Array.isArray(state.daoCodex) || new Set(state.daoCodex).size !== state.daoCodex.length ||
        state.daoCodex.some((entry) => {
          if (typeof entry !== 'string') return true;
          const [id, tier, extra] = entry.split(':');
          const details = getLearnedGongfa(state, id);
          if (!details || extra !== undefined) return true;
          return !(details.form.tier === tier && details.row.level === details.form.maxLevel) &&
            !(tier === 'blue' && details.form.tier === 'purple' && details.skill.evolution);
        })) return false;
    const validList = (ids: string[], category: GongfaCategory, max: number) =>
      Array.isArray(ids) && ids.length <= max && new Set(ids).size === ids.length &&
      ids.every((id) => canEquipGongfa(state, id, category));
    return (s.originSkillId === null || canEquipGongfa(state, s.originSkillId, 'origin')) &&
      validList(s.activeSkillIds, 'attack', cap.attack) &&
      validList(s.passiveSkillIds, 'defense', cap.defense) && validEquipmentSlots(state);
  } catch {
    return false;
  }
}

export function learnSkillFromManual(state: PlayerState, itemInstanceId: number) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  const item = state.inventory.find((entry) => entry.instanceId === itemInstanceId);
  if (!item) return rejectAction(state, 'item_missing');
  const old = isLegacyGongfaBook(item.itemId);
  const target = old ? legacyBookTarget(item.itemId, state.sect.currentSectId) : undefined;
  const skill = target ? getGongfa(target) : getGongfaByBook(item.itemId);
  if (!skill) return rejectAction(state, old ? 'skill_sect_required' : 'not_skill_manual');
  if (skill.sectId !== 'common' && skill.sectId !== state.sect.currentSectId)
    return rejectAction(state, 'skill_sect_required');
  if (state.skills.learned[skill.id]) return rejectAction(state, 'skill_already_learned');
  if (!meetsGongfaRealm(state.realm.realmId, skill.forms[0].realmGate)) return rejectAction(state, 'skill_realm_required');
  const removed = removeItem(state, itemInstanceId, 1);
  if (!removed.ok) return removed;
  grantGongfa(removed.nextState, skill.id);
  return succeedAction(removed.nextState, { skillId: skill.id, itemId: item.itemId, manualTier: skill.manualTier });
}

export function getSkillUpgradeCost(state: PlayerState, skillId: string) {
  return getLearnedGongfa(state, skillId)?.row.upgradeToNextQiCost ?? null;
}

export function getGongfaPayment(state: PlayerState, cost: number, upgrade = true) {
  if (state.qiV2) cost = qiV2GongfaPrice(cost);
  const fullCost = cost;
  if (upgrade) cost = artifactGongfa(state, cost).paid;
  const creditSpent = Math.min(state.migrationStudyQiCredit ?? 0, cost);
  const qiSpent = cost - creditSpent;
  const poolCapacity = getSpiritArrayLevel(state.spiritArrayLevel, state.qiEconomyRulesVersion).poolCapacity;
  const capacityCost = state.qiEconomyRulesVersion ? cost : qiSpent;
  const capacityBlocked = capacityCost > poolCapacity;
  return { cost, savedQi: fullCost - cost, creditSpent, qiSpent, poolCapacity, capacityBlocked,
    requiredArrayLevel: state.qiV2 ? qiV2MinArray(cost) : state.qiEconomyRulesVersion ? minimumQiArrayLevel(cost) : null,
    affordable: !capacityBlocked && state.spiritQi >= qiSpent };
}

function improveGongfa(
  state: PlayerState, skillId: string, cost: number, level: number, manualTier: ManualTier, contribution = 0,
) {
  const { creditSpent, qiSpent, capacityBlocked, savedQi } = getGongfaPayment(state, cost, state.skills.learned[skillId].manualTier === manualTier);
  if (capacityBlocked) return rejectAction(state, 'skill_spirit_pool_required');
  if (!Number.isSafeInteger(state.spiritQi) || state.spiritQi < qiSpent) return rejectAction(state, 'insufficient_qi');
  if (state.sect.contribution < contribution) return rejectAction(state, 'insufficient_currency');
  const next = clonePlayerState(state);
  next.spiritQi -= qiSpent;
  next.migrationStudyQiCredit = next.migrationStudyQiCredit! - creditSpent;
  next.sect.contribution -= contribution;
  next.skills.learned[skillId] = { level, manualTier };
  const mirror = next.sect.manuals[skillId];
  if (mirror) mirror.level = level;
  const collection = `${skillId}:${manualTier}`;
  if (level === getGongfaLevel(skillId, manualTier, level)!.form.maxLevel && !next.daoCodex.includes(collection))
    next.daoCodex.push(collection);
  return succeedAction(next, { skillId, level, manualTier, qiSpent, creditSpent, contributionSpent: contribution, ...(savedQi && {savedQi}) });
}

export function upgradeSkill(state: PlayerState, skillId: string) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  const details = getLearnedGongfa(state, skillId);
  if (!details || details.row.upgradeToNextQiCost === null) return rejectAction(state, 'skill_unlearned_or_max');
  if (!meetsGongfaRealm(state.realm.realmId, details.form.realmGate)) return rejectAction(state, 'skill_realm_required');
  return improveGongfa(state, skillId, details.row.upgradeToNextQiCost, details.row.level + 1, details.form.tier);
}

export function evolveGongfa(state: PlayerState, skillId: string) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  const details = getLearnedGongfa(state, skillId);
  const evolution = details?.skill.evolution;
  if (!details || !evolution || details.form.tier !== evolution.requiredTier || details.row.level !== evolution.requiredLevel)
    return rejectAction(state, 'skill_evolution_required');
  if (!meetsGongfaRealm(state.realm.realmId, evolution.realmGate)) return rejectAction(state, 'skill_realm_required');
  return improveGongfa(state, skillId, evolution.spiritQi, evolution.targetLevel, evolution.targetTier, evolution.contribution);
}

export function equipOriginSkill(state: PlayerState, skillId: string | null) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  if (skillId !== null && !canEquipGongfa(state, skillId, 'origin'))
    return rejectAction(state, 'skill_not_learned');
  const next = clonePlayerState(state);
  next.skills.originSkillId = skillId;
  return succeedAction(next, { skillId });
}

export function setActiveSkillOrder(state: PlayerState, orderedIds: string[]) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  if (!Array.isArray(orderedIds) || orderedIds.length > getSkillCapacity(state).attack ||
      new Set(orderedIds).size !== orderedIds.length || orderedIds.some((id) => !canEquipGongfa(state, id, 'attack')))
    return rejectAction(state, 'invalid_skill_order');
  const next = clonePlayerState(state);
  next.skills.activeSkillIds = [...orderedIds];
  return succeedAction(next, { orderedIds: [...orderedIds] });
}

export function togglePassiveSkill(state: PlayerState, skillId: string) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  if (!canEquipGongfa(state, skillId, 'defense')) return rejectAction(state, 'skill_not_learned');
  const equipped = state.skills.passiveSkillIds.includes(skillId);
  if (!equipped && getPassiveCapacityUsed(state) >= getSkillCapacity(state).defense)
    return rejectAction(state, 'passive_capacity_full');
  const next = clonePlayerState(state);
  next.skills.passiveSkillIds = equipped ? next.skills.passiveSkillIds.filter((id) => id !== skillId)
    : [...next.skills.passiveSkillIds, skillId].sort();
  return succeedAction(next, { skillId, equipped: !equipped });
}

export function equipGear(state: PlayerState, itemInstanceId: number) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  const item = state.inventory.find((i) => i.instanceId === itemInstanceId),
    gear = item && getGearConfig(item.itemId);
  if (!item || !gear) return rejectAction(state, 'not_equipment');
  const previousLevel = state.equipmentSlots[gear.slot]?.enhanceLevel ?? 0;
  if (previousLevel > 0 && item.enhanceLevel > 0)
    return rejectAction(state, 'enhancement_inherit_conflict');
  // 锁定阻止出售/消耗；穿戴只移动实例、不销毁，锁定状态全程保留。
  const next = clonePlayerState(state),
    previous = next.equipmentSlots[gear.slot];
  next.inventory = next.inventory.filter((i) => i.instanceId !== itemInstanceId);
  next.equipmentSlots[gear.slot] = {
    ...item,
    enhanceLevel: Math.max(item.enhanceLevel, previousLevel),
  };
  if (previous) next.inventory.push({ ...previous, enhanceLevel: 0 });
  return succeedAction(next, { slot: gear.slot, itemId: item.itemId });
}
export function unequipGear(state: PlayerState, slot: EquipmentSlot) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  if (!EQUIPMENT_SLOT_IDS.includes(slot) || !state.equipmentSlots[slot])
    return rejectAction(state, 'empty_gear_slot');
  if (occupiedSlots(state) >= inventoryCapacity(state))
    return rejectAction(state, 'inventory_full');
  const next = clonePlayerState(state);
  next.inventory.push(next.equipmentSlots[slot]!);
  next.equipmentSlots[slot] = null;
  return succeedAction(next, { slot });
}
