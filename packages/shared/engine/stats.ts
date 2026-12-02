import { getRealmBaseAttributes } from './attributeConfig';
import { validCultivationRealm } from './cultivationMoney';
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
  gear?: { component: 'base' | 'enhancement'; itemId: string; instanceId: number; enhanceLevel: number };
}
type StatsResult = CombatStats & { power: number; decaying: boolean };

/** 同一装备数值供结算、来源和预览读取。 */
export function getEquipmentStatContribution(itemId: string, enhanceLevel: number) {
  const base = getGearConfig(itemId)?.statBonuses;
  if (!base) throw new RangeError(`Unknown equipment ${itemId}`);
  const factor = enhancementMultiplier(enhanceLevel) - 1;
  const enhancement: StatBonuses = {};
  const total: StatBonuses = {};
  for (const id of COMBAT_STAT_IDS) {
    const value = base[id];
    if (value === undefined) continue;
    const increment = value * factor;
    enhancement[id] = increment;
    total[id] = value + increment;
  }
  return { base, enhancement, total };
}

function calculateCombatStats(state: PlayerState, record?: (key: CombatStatId, step: StatSourceStep) => void): StatsResult {
  const { realm } = state;
  // 历史成长规则允许教学层数。对应期仍使用同一个静态教学节点。
  const historicalTeaching = state.cultivationRulesVersion !== 2 &&
    (realm.realmId === 'mortal' || realm.realmId === 'body') && validCultivationRealm(state);
  const base = getRealmBaseAttributes(historicalTeaching ? { ...realm, layer: 1 } : realm);
  const result = { ...base };
  for (const key of COMBAT_STAT_IDS)
    record?.(key, { kind: 'realm', sourceId: realm.realmId, operation: 'base', raw: base[key], factor: 1, before: 0, after: base[key] });

  const add = (kind: StatSourceKind, sourceId: string, bonus: StatBonuses, factor: number, gear?: StatSourceStep['gear']) => {
    for (const key of COMBAT_STAT_IDS) {
      const before = result[key];
      const raw = bonus[key] ?? 0;
      const amount = raw * factor;
      result[key] += amount;
      if (amount !== 0) record?.(key, { kind, sourceId, operation: 'add', raw, factor, before, after: result[key], gear });
    }
  };
  for (const [element, stage] of Object.entries(state.spiritRoots.stages))
    add('root', element, SKILL_CONFIG.rootPerStage[element], stage);
  for (const [slot, gear] of Object.entries(state.equipmentSlots))
    if (gear) {
      const contribution = getEquipmentStatContribution(gear.itemId, gear.enhanceLevel);
      const { itemId, instanceId, enhanceLevel } = gear;
      add('gear', slot, contribution.base, 1, { component: 'base', itemId, instanceId, enhanceLevel });
      add('gear', slot, contribution.enhancement, 1, { component: 'enhancement', itemId, instanceId, enhanceLevel });
    }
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
