import { getCultivationTutorial } from './cultivationCurve';
import { CRAFTING_CONFIG, enhancementMultiplier } from './craftingConfig';
import type { PlayerState } from '../types/player';
import {
  COMBAT_STAT_IDS,
  type CombatStats,
  type CombatStatId,
  type StatBonuses,
  type CombatUnit,
} from '../types/combat';
import { SKILL_CONFIG, getSkillConfig, getGearConfig } from './skillConfig';
import { getSpiritResonance } from './spiritRoot';
export type StatSourceKind = 'realm' | 'root' | 'gear' | 'origin' | 'passive' | 'artifact' | 'codex' | 'multiplier';
export interface StatSourceStep {
  kind: StatSourceKind;
  sourceId: string;
  operation: 'base' | 'add' | 'multiply';
  raw: number;
  factor: number;
  before: number;
  after: number;
  resonanceFactor?: number;
  decayFactor?: number;
}
type StatsResult = CombatStats & { power: number; decaying: boolean };

/** 展示可采集同一路径的中间值，结算只保留原算式及运算顺序。 */
function calculateCombatStats(state: PlayerState, record?: (key: CombatStatId, step: StatSourceStep) => void): StatsResult {
  const tutorial = getCultivationTutorial(state);
  const growth = tutorial ? Number(tutorial.combatBaseFactor) :
    1 +
    state.realm.periodIndex * SKILL_CONFIG.periodGrowth +
    (state.realm.layer - 1) * SKILL_CONFIG.layerGrowth;
  const result = Object.fromEntries(COMBAT_STAT_IDS.map((key) => {
    const raw = SKILL_CONFIG.realmBase[state.realm.realmId][key];
    const after = raw * growth;
    record?.(key, { kind: 'realm', sourceId: state.realm.realmId, operation: 'base', raw, factor: growth, before: 0, after });
    return [key, after];
  })) as CombatStats;
  const add = (kind: StatSourceKind, sourceId: string, bonus: StatBonuses, factor: number) => {
    for (const key of COMBAT_STAT_IDS) {
      const before = result[key];
      const raw = bonus[key] ?? 0;
      const amount = raw * factor;
      result[key] += amount;
      if (amount !== 0) record?.(key, { kind, sourceId, operation: 'add', raw, factor, before, after: result[key] });
    }
  };
  for (const [element, stage] of Object.entries(state.spiritRoots.stages))
    add('root', element, SKILL_CONFIG.rootPerStage[element], stage);
  for (const [slot, gear] of Object.entries(state.equipmentSlots))
    if (gear)
      add('gear', slot, getGearConfig(gear.itemId)!.statBonuses, enhancementMultiplier(gear.enhanceLevel));
  const skills = [
    { id: state.skills.originSkillId, kind: 'origin' as const },
    ...state.skills.passiveSkillIds.map((id) => ({ id, kind: 'passive' as const })),
  ];
  for (const { id, kind } of skills) {
    const learned = id && state.skills.learned[id],
      cfg = id && getSkillConfig(id);
    if (id && learned && cfg)
      add(kind, id, cfg.statBonuses, 1 + (learned.level - 1) * SKILL_CONFIG.levelStatGrowth);
  }
  if (state.natalArtifact.unlocked)
    add('artifact', 'natalArtifact', CRAFTING_CONFIG.artifact.statsPerLevel, state.natalArtifact.level);
  add('codex', 'daoCodex', CRAFTING_CONFIG.codexBonusPerSkill, state.daoCodex.length);
  const decaying = state.age >= state.lifespan.base + state.lifespan.bonusYears;
  const resonanceFactor = 1 + (getSpiritResonance(state)?.bonusRate ?? 0);
  const decayFactor = decaying ? SKILL_CONFIG.decayRate : 1;
  const multiplier = resonanceFactor * decayFactor;
  for (const key of COMBAT_STAT_IDS) {
    const before = result[key];
    result[key] = before * multiplier;
    if (resonanceFactor !== 1 || decayFactor !== 1) record?.(key, {
      kind: 'multiplier', sourceId: 'final', operation: 'multiply', raw: before,
      factor: multiplier, before, after: result[key], resonanceFactor, decayFactor,
    });
  }
  const power = SKILL_CONFIG.statMeta.reduce((sum, m) => sum + result[m.id] * m.weight, 0);
  return { ...result, power: Math.round(power), decaying };
}

export function computeCombatStats(state: PlayerState): StatsResult {
  return calculateCombatStats(state);
}

export function computeCombatStatsWithBreakdown(state: PlayerState, attribute: CombatStatId) {
  const steps: StatSourceStep[] = [];
  const stats = calculateCombatStats(state, (key, step) => {
    if (key === attribute) steps.push(step);
  });
  return { stats, steps };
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
