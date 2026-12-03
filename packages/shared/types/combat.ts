import type { PetBattleInput } from '../engine/petStats';
import type { CompanionState } from './growth';
import type { RealmId, SectId } from './player';
import type { DamageChannel, GongfaEffectKind, ManualTier } from '../engine/gongfaConfig';
export const COMBAT_STAT_IDS = [
  'health',
  'attack',
  'spirit',
  'qiRecovery',
  'physicalResist',
  'magicResist',
  'crit',
  'accuracy',
  'critResist',
  'evade',
  'speed',
] as const;
export type CombatStatId = (typeof COMBAT_STAT_IDS)[number];
export type CombatStats = Record<CombatStatId, number>;
export type StatBonuses = Partial<CombatStats>;
export type SkillTrack = 'origin' | 'active' | 'passive';
export type CombatBuffId =
  'shield' | 'stun' | 'armorBreak' | 'defense' | 'attackUp' | 'speedUp';
export const SKILL_CARRIER_ICONS = [
  'manual_book.png',
  'manual_scroll.png',
  'manual_jade_slip.png',
  'manual_sword_manual.png',
] as const;
export interface SkillDef {
  id: string;
  name: string;
  description: string;
  lore: string;
  carrierIcon: (typeof SKILL_CARRIER_ICONS)[number];
  track: SkillTrack;
  manualItemId: string;
  sectId?: SectId;
  statBonuses: StatBonuses;
  capacityCost?: number;
  kind?: string;
  spiritCost: number;
  damageCoefficient: number;
  shieldCoefficient: number;
  spiritRestore: number;
  buff: CombatBuffId | null;
  duration: number;
  damageType: 'physical' | 'magic';
  defenseReduction?: number;
}
export interface BattleSkill {
  skillId: string;
  level: number;
  manualTier?: ManualTier;
}
/** 输入与运行上下文各自深拷贝。钩子只修改本场 ctx，不得修改闭包/外部状态或引入随机时间。 */
export interface CombatUnit {
  companions?: CompanionState[];
  petSystemVersion?: 2;
  activePet?: PetBattleInput;
  petAura?: {stat: CombatStatId; delta: number};
  skillSystemVersion?: 'chuanguo-gongfa-v1';
  defenses?: BattleSkill[];
  legacyEnemyId?: 'commerce/guard/iron';
  id: string;
  name: string;
  stats: CombatStats;
  skills: BattleSkill[];
  health: number;
  spirit: number;
  shield: number;
  buffs: CombatBuff[];
  skillCursor: number;
}
export interface CombatBuff {
  id: CombatBuffId;
  /** 剩余有效机会：防御/护盾按对方行动，眩晕按持有者行动，破甲按后续对方进攻，
   * 攻击增益按后续自身行动，加速按后续先手比较；均不在自身施放时预扣。 */
  remainingTurns: number;
  appliedTurn: number;
  sourceSkillId?: string;
  defenseReduction?: number;
}
export interface UnitSnapshot {
  pet?: {petId: number; name: string; health: number; maxHealth: number; shield: number};
  id: string;
  name: string;
  health: number;
  spirit: number;
  maxHealth: number;
  maxSpirit: number;
  shield: number;
  buffs: CombatBuff[];
  gongfa?: {
    opportunity: number;
    phase?: 'acting' | 'between';
    cooldowns: Record<string, number>;
    statuses: { kind: GongfaEffectKind; sourceSkillId: string; remaining: number; charges?: number }[];
  };
}
export interface BattleCastDetails {
  /** Zero-based index in the equipped sequence; null for an unconfigured basic attack. */
  slotIndex: number | null;
  spiritSpent: number;
  fallback: boolean;
  skipped?: { slotIndex: number; reason: 'cooldown' | 'spirit'; availableAt?: number }[];
}
export interface BattleLog {
  /** Primary hit only. Before crit, defender resistance, reduction and shields. */
  rawBeforeTargetMitigationByType?: Record<DamageChannel, number>;
  /** Opt-in training telemetry. Omitted from existing battle reports. */
  cast?: BattleCastDetails;
  origin?: 'primary' | 'companion' | 'reflection' | 'environment';
  mitigation?: {
    channel: DamageChannel;
    kind: 'incoming' | 'critical_extra';
    totalPct: number;
    sources: { skillId: string; name: string; pct: number }[];
  };
  round: number;
  actor: string;
  skillName: string;
  text: string;
  kind:
    | 'companion'
    | 'start'
    | 'cast'
    | 'damage'
    | 'critical'
    | 'miss'
    | 'shield'
    | 'buff'
    | 'recover'
    | 'control'
    | 'end';
  player: UnitSnapshot;
  enemy: UnitSnapshot;
}
export interface CombatContext {
  turn: number;
  player: CombatUnit;
  enemy: CombatUnit;
  logs: BattleLog[];
  /** 只读于输入种子派生的确定性随机源，供大晋钩子复用。 */
  random: () => number;
}
export interface CombatRuleHook {
  id: string;
  onBattleStart?(ctx: CombatContext): void;
  onTurnStart?(ctx: CombatContext, actor: CombatUnit): void;
  onBeforeSkillCast?(ctx: CombatContext, actor: CombatUnit, skill: SkillDef): void;
  onAfterDamage?(
    ctx: CombatContext,
    attacker: CombatUnit,
    target: CombatUnit,
    dmg: number,
    origin?: BattleLog['origin'],
  ): void;
  onTurnEnd?(ctx: CombatContext): void;
}
export interface BattleSeed {
  keyLow: number;
  keyHigh: number;
}
export interface BattleResult {
  petSystemVersion?: 2;
  winner: string | null;
  totalRounds: number;
  logs: BattleLog[];
  rngDraws?: number;
}
export const EMPTY_COMBAT_RULE_HOOKS: CombatRuleHook[] = [];
export interface TrainingDummy {
  id: RealmId;
  name: string;
  stats: CombatStats;
  activeSkillIds: string[];
}
