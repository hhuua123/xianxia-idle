import { validGrowthState } from './growthState';
import type { PlayerState, EquipmentSlot } from '../types/player';
import { EQUIPMENT_SLOT_IDS } from '../types/player';
import { clonePlayerState } from './state';
import { getSkillConfig, getGearConfig, SKILL_CONFIG, SKILLS } from './skillConfig';
import { removeItem, validInventoryState } from './inventory';
import { rejectAction, succeedAction } from './action';
import { ITEM_CONFIG } from './itemConfig';
export function getSkillCapacity(state: PlayerState) {
  return SKILL_CONFIG.capacity[state.realm.realmId];
}
export function getPassiveCapacityUsed(state: PlayerState) {
  return state.skills.passiveSkillIds.reduce(
    (sum, id) => sum + (getSkillConfig(id)?.capacityCost ?? 0),
    0,
  );
}
/** 验证存档与关键操作共用，防止未学装配、跨轨、重复装配、识海超载与装备双份。 */
export function validLoadoutState(state: PlayerState): boolean {
  try {
    const s = state.skills,
      cap = getSkillCapacity(state);
    if (
      !s ||
      !s.learned ||
      typeof s.learned !== 'object' ||
      Array.isArray(s.learned) ||
      !cap ||
      !validInventoryState(state) ||
      !validGrowthState(state)
    )
      return false;
    if (
      !Object.entries(s.learned).every(([id, p]) => {
        const cfg = getSkillConfig(id);
        return (
          cfg &&
          p &&
          Number.isSafeInteger(p.level) &&
          p.level >= 1 &&
          p.level <= SKILL_CONFIG.maxLevel &&
          (!cfg.sectId ||
            (cfg.sectId === state.sect.currentSectId &&
              state.sect.manuals[id]?.level === p.level))
        );
      })
    )
      return false;
    if (Object.entries(state.sect.manuals).some(([id, p]) => s.learned[id]?.level !== p.level))
      return false;
    const list = (ids: string[], track: string) =>
      Array.isArray(ids) &&
      new Set(ids).size === ids.length &&
      ids.every((id) => getSkillConfig(id)?.track === track && !!s.learned[id]);
    if (
      (s.originSkillId !== null &&
        (!s.learned[s.originSkillId] || getSkillConfig(s.originSkillId)?.track !== 'origin')) ||
      !list(s.activeSkillIds, 'active') ||
      s.activeSkillIds.length > cap.active ||
      !list(s.passiveSkillIds, 'passive') ||
      getPassiveCapacityUsed(state) > cap.passive
    )
      return false;
    const ids = new Set(state.inventory.map((i) => i.instanceId));
    if (
      !state.equipmentSlots ||
      Object.keys(state.equipmentSlots).some(
        (k) => !EQUIPMENT_SLOT_IDS.includes(k as EquipmentSlot),
      )
    )
      return false;
    for (const slot of EQUIPMENT_SLOT_IDS) {
      const e = state.equipmentSlots[slot];
      if (e === null) continue;
      if (
        !e ||
        e.quantity !== 1 ||
        getGearConfig(e.itemId)?.slot !== slot ||
        ids.has(e.instanceId) ||
        !validInventoryState({
          inventory: [e],
          inventoryNextId: state.inventoryNextId,
        })
      )
        return false;
      ids.add(e.instanceId);
    }
    return true;
  } catch {
    return false;
  }
}
export function learnSkillFromManual(state: PlayerState, itemInstanceId: number) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  const entry = state.inventory.find((i) => i.instanceId === itemInstanceId),
    cfg = entry && SKILLS.find((s) => s.manualItemId === entry.itemId);
  if (!cfg) return rejectAction(state, 'not_skill_manual');
  if (cfg.sectId && cfg.sectId !== state.sect.currentSectId)
    return rejectAction(state, 'skill_sect_required');
  if (state.skills.learned[cfg.id]) return rejectAction(state, 'skill_already_learned');
  const removed = removeItem(state, itemInstanceId, 1);
  if (!removed.ok) return removed;
  const next = removed.nextState;
  next.skills.learned[cfg.id] = { level: 1 };
  if (cfg.sectId)
    next.sect.manuals[cfg.id] = {
      sectId: cfg.sectId,
      level: 1,
      cultivationMicro: 0,
    };
  return succeedAction(next, { skillId: cfg.id });
}
export function getSkillUpgradeCost(state: PlayerState, skillId: string) {
  const level = state.skills.learned[skillId]?.level;
  return level && level < SKILL_CONFIG.maxLevel
    ? SKILL_CONFIG.upgradeQiByLevel[level - 1]
    : null;
}
export function upgradeSkill(state: PlayerState, skillId: string) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  const cost = getSkillUpgradeCost(state, skillId);
  if (cost === null) return rejectAction(state, 'skill_unlearned_or_max');
  if (!Number.isSafeInteger(state.spiritQi) || state.spiritQi < cost)
    return rejectAction(state, 'insufficient_qi');
  const next = clonePlayerState(state);
  next.spiritQi -= cost;
  next.skills.learned[skillId].level++;
  if (
    next.skills.learned[skillId].level === SKILL_CONFIG.maxLevel &&
    !next.daoCodex.includes(skillId)
  )
    next.daoCodex.push(skillId);
  if (next.sect.manuals[skillId])
    next.sect.manuals[skillId].level = next.skills.learned[skillId].level;
  return succeedAction(next, {
    skillId,
    level: next.skills.learned[skillId].level,
    qiSpent: cost,
  });
}
export function equipOriginSkill(state: PlayerState, skillId: string | null) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  if (
    skillId !== null &&
    (!state.skills.learned[skillId] || getSkillConfig(skillId)?.track !== 'origin')
  )
    return rejectAction(state, 'skill_not_learned');
  const next = clonePlayerState(state);
  next.skills.originSkillId = skillId;
  return succeedAction(next, { skillId });
}
export function setActiveSkillOrder(state: PlayerState, orderedIds: string[]) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  if (
    !Array.isArray(orderedIds) ||
    orderedIds.length > getSkillCapacity(state).active ||
    new Set(orderedIds).size !== orderedIds.length ||
    orderedIds.some((id) => !state.skills.learned[id] || getSkillConfig(id)?.track !== 'active')
  )
    return rejectAction(state, 'invalid_skill_order');
  const next = clonePlayerState(state);
  next.skills.activeSkillIds = [...orderedIds];
  return succeedAction(next, { orderedIds: [...orderedIds] });
}
export function togglePassiveSkill(state: PlayerState, skillId: string) {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_loadout');
  const cfg = getSkillConfig(skillId);
  if (!cfg || cfg.track !== 'passive' || !state.skills.learned[skillId])
    return rejectAction(state, 'skill_not_learned');
  const next = clonePlayerState(state),
    equipped = next.skills.passiveSkillIds.includes(skillId);
  if (equipped)
    next.skills.passiveSkillIds = next.skills.passiveSkillIds.filter((id) => id !== skillId);
  else {
    if (getPassiveCapacityUsed(state) + cfg.capacityCost! > getSkillCapacity(state).passive)
      return rejectAction(state, 'passive_capacity_full');
    next.skills.passiveSkillIds.push(skillId);
  }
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
  if (state.inventory.length >= ITEM_CONFIG.limits.maxEntries)
    return rejectAction(state, 'inventory_full');
  const next = clonePlayerState(state);
  next.inventory.push(next.equipmentSlots[slot]!);
  next.equipmentSlots[slot] = null;
  return succeedAction(next, { slot });
}
