import type { PlayerState } from '../types/player';
import { CRAFTING_CONFIG, getCompanionDef, levelFromExperience } from './craftingConfig';
import { getLegacySkillConfig, SKILL_CONFIG } from './skillConfig';
import { REALMS } from './config';
export function meetsGrowthRealm(state: PlayerState, realm: string) {
  return (
    REALMS.findIndex((r) => r.id === state.realm.realmId) >=
      REALMS.findIndex((r) => r.id === realm) && REALMS.some((r) => r.id === realm)
  );
}
export function validGrowthState(state: PlayerState): boolean {
  try {
    const int = (n: unknown): n is number =>
      typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    const a = state.natalArtifact,
      c = state.companions;
    if (
      !a ||
      typeof a.unlocked !== 'boolean' ||
      a.name !== CRAFTING_CONFIG.artifact.name ||
      !int(a.experience) ||
      a.level !==
        levelFromExperience(a.experience, CRAFTING_CONFIG.artifact.experienceThresholds) ||
      (a.unlocked
        ? !meetsGrowthRealm(state, CRAFTING_CONFIG.artifact.unlockRealm)
        : a.experience !== 0)
    )
      return false;
    if (!state.skillSystemVersion && !validLegacyCodex(state)) return false;
    if (
      !int(state.craftingNonce) ||
      state.craftingNonce > CRAFTING_CONFIG.maxActionNonce ||
      !c ||
      !Array.isArray(c.owned) ||
      new Set(c.owned.map((x) => x.id)).size !== c.owned.length ||
      !c.owned.every(
        (x) =>
          getCompanionDef(x.id) &&
          int(x.experience) &&
          x.level ===
            levelFromExperience(x.experience, CRAFTING_CONFIG.companionExperienceThresholds) &&
          int(x.friendship) &&
          x.friendship <= CRAFTING_CONFIG.friendshipMax,
      )
    )
      return false;
    if (
      !Array.isArray(c.activeIds) ||
      new Set(c.activeIds).size !== c.activeIds.length ||
      c.activeIds.length > CRAFTING_CONFIG.companionCapacity[state.realm.realmId] ||
      c.activeIds.some((id) => !c.owned.some((x) => x.id === id))
    )
      return false;
    return true;
  } catch {
    return false;
  }
}

function validLegacyCodex(state: PlayerState) {
  return Array.isArray(state.daoCodex) &&
    new Set(state.daoCodex).size === state.daoCodex.length &&
    state.daoCodex.every((id) => {
      const cfg = getLegacySkillConfig(id);
      return cfg && state.skills.learned[id]?.level === SKILL_CONFIG.maxLevel &&
        (!cfg.sectId || cfg.sectId === state.sect.currentSectId);
    }) &&
    Object.entries(state.skills.learned).every(([id, p]) =>
      p.level !== SKILL_CONFIG.maxLevel || state.daoCodex.includes(id));
}

export function validLegacyGrowthState(state: PlayerState) {
  return !state.skillSystemVersion && validGrowthState(state);
}
