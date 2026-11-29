import { CRAFTING_CONFIG, enhancementMultiplier } from './craftingConfig';
import type { PlayerState } from '../types/player';
import {
  COMBAT_STAT_IDS,
  type CombatStats,
  type StatBonuses,
  type CombatUnit,
} from '../types/combat';
import { SKILL_CONFIG, getSkillConfig, getGearConfig } from './skillConfig';
import { getSpiritResonance } from './spiritRoot';
/** 顺序：境界成长→根/装备/主修/被动加算→共鸣→衰朽。百分比属性使用百分数点。 */
export function computeCombatStats(
  state: PlayerState,
): CombatStats & { power: number; decaying: boolean } {
  const growth =
    1 +
    state.realm.periodIndex * SKILL_CONFIG.periodGrowth +
    (state.realm.layer - 1) * SKILL_CONFIG.layerGrowth;
  const result = Object.fromEntries(
    COMBAT_STAT_IDS.map((k) => [k, SKILL_CONFIG.realmBase[state.realm.realmId][k] * growth]),
  ) as CombatStats;
  const add = (bonus: StatBonuses, factor = 1) => {
    for (const key of COMBAT_STAT_IDS) result[key] += (bonus[key] ?? 0) * factor;
  };
  for (const [element, stage] of Object.entries(state.spiritRoots.stages))
    add(SKILL_CONFIG.rootPerStage[element], stage);
  for (const gear of Object.values(state.equipmentSlots))
    if (gear)
      add(getGearConfig(gear.itemId)!.statBonuses, enhancementMultiplier(gear.enhanceLevel));
  for (const id of [state.skills.originSkillId, ...state.skills.passiveSkillIds]) {
    const learned = id && state.skills.learned[id],
      cfg = id && getSkillConfig(id);
    if (learned && cfg)
      add(cfg.statBonuses, 1 + (learned.level - 1) * SKILL_CONFIG.levelStatGrowth);
  }
  if (state.natalArtifact.unlocked)
    add(CRAFTING_CONFIG.artifact.statsPerLevel, state.natalArtifact.level);
  add(CRAFTING_CONFIG.codexBonusPerSkill, state.daoCodex.length);
  const decaying = state.age >= state.lifespan.base + state.lifespan.bonusYears;
  const multiplier =
    (1 + (getSpiritResonance(state)?.bonusRate ?? 0)) * (decaying ? SKILL_CONFIG.decayRate : 1);
  for (const key of COMBAT_STAT_IDS) result[key] = result[key] * multiplier;
  const power = SKILL_CONFIG.statMeta.reduce((sum, m) => sum + result[m.id] * m.weight, 0);
  return { ...result, power: Math.round(power), decaying };
}
/** 配置保证叠加后的年修为为整数，保持既有逐秒/分批结算契约。一重不改变 Phase 1 基线。 */
export function getOriginCultivationMultiplier(state: PlayerState) {
  const id = state.skills.originSkillId,
    level = id && state.skills.learned[id]?.level;
  return level
    ? 1 +
        ((level - 1) * SKILL_CONFIG.originEfficiencyNumerator) /
          SKILL_CONFIG.originEfficiencyDenominator
    : 1;
}
export function createPlayerCombatUnit(state: PlayerState): CombatUnit {
  const { power: _power, decaying: _decaying, ...stats } = computeCombatStats(state);
  return {
    id: 'player',
    companions: state.companions.activeIds.map((id) => ({
      ...state.companions.owned.find((c) => c.id === id)!,
    })),
    name: '无名散修',
    stats,
    skills: state.skills.activeSkillIds.map((skillId) => ({
      skillId,
      level: state.skills.learned[skillId].level,
    })),
    health: stats.health,
    spirit: stats.spirit,
    shield: 0,
    buffs: [],
    skillCursor: 0,
  };
}
