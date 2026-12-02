import type { PlayerState } from "../types/player";
import { validLegacyGrowthState } from "./growthState";
import { getLegacySkillConfig as getSkillConfig, SKILL_CONFIG } from "./skillConfig";
import { validInventoryState, validEquipmentSlots } from "./inventory";

function getSkillCapacity(state: PlayerState) {
  return SKILL_CONFIG.capacity[state.realm.realmId];
}
function getPassiveCapacityUsed(state: PlayerState) {
  return state.skills.passiveSkillIds.reduce(
    (sum, id) => sum + (getSkillConfig(id)?.capacityCost ?? 0),
    0,
  );
}
/** 验证存档与关键操作共用，防止未学装配、跨轨、重复装配、识海超载与装备双份。 */
export function validLegacyLoadoutState(state: PlayerState): boolean {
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
      !validLegacyGrowthState(state)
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
    return validEquipmentSlots(state);
  } catch {
    return false;
  }
}
