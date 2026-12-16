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
export type BattleSide = 'ally' | 'enemy';
export type BattleUnitKind = 'cultivator' | 'pet' | 'monster' | 'puppet';
/** 独立出手的灵兽与主人的绑定。只由引擎从 activePet 展开，外部输入不得携带。 */
export interface PetBond {
  skillSpiritCost?: number;
  ownerId: string;
  petId: number;
  speciesId: PetBattleInput['speciesId'];
  bloodStage?: PetBattleInput['bloodStage'];
}
/** 输入与运行上下文各自深拷贝。钩子只修改本场 ctx，不得修改闭包/外部状态或引入随机时间。 */
export interface CombatUnit {
  /** 仅真实修士写入。试炼投影、怪物、心魔及傀儡不按展示类别推断境界。 */
  cultivatorRealm?: RealmId;
  /** Locked at encounter creation. Temporary effects only exist inside ArtifactCombat. */
  artifact?: import('../engine/artifactRules').ArtifactBuild;
  controlImmune?: boolean;
  reviveBlocked?: boolean;
  isPlayer?: boolean;
  /** 展示用类别；缺省按修士处理。不参与结算。 */
  kind?: BattleUnitKind;
  /** 头像素材键或路径；缺省时前端显示名字印章。不参与结算。 */
  portrait?: string;
  /** 图鉴身份；历史记录仅展示，配合monsterSkillVersion时启用对应神通。 */
  monsterId?: string;
  /** 只有显式启用的实战怪物使用图鉴神通；monsterId本身仍可只作历史展示。 */
  monsterSkillVersion?: 1;
  monsterTier?: 'normal' | 'elite' | 'boss';
  petBond?: PetBond;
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
  artifact?: {
    charges: number;
    stacks: number;
    statuses: {label:string;remaining:number;value:number;charges?:number}[];
  };
  pet?: {petId: number; name: string; health: number; maxHealth: number; shield: number};
  id: string;
  name: string;
  health: number;
  spirit: number;
  maxHealth: number;
  maxSpirit: number;
  shield: number;
  buffs: CombatBuff[];
  monster?: {
    opportunity: number;
    nextSignatureAt: number;
    statuses: { label: string; remaining: number; charges?: number }[];
  };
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
  /** 本条事件作用的单位（受击/受益者）；旧战报缺省。 */
  target?: string;
  /** 多于两名参战者时，本条事件后全部参战者的快照，顺序同 BattleResult.roster。 */
  units?: UnitSnapshot[];
  /** Primary hit only. Before crit, defender resistance, reduction and shields. */
  rawBeforeTargetMitigationByType?: Record<DamageChannel, number>;
  /** Opt-in training telemetry. Omitted from existing battle reports. */
  cast?: BattleCastDetails;
  origin?: 'primary' | 'companion' | 'reflection' | 'environment' | 'artifact';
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
  /** 我方首位（旧战报的玩家）。 */
  player: UnitSnapshot;
  /** 敌方首位（旧战报的敌人）。 */
  enemy: UnitSnapshot;
}
export interface CombatContext {
  turn: number;
  /** 我方首位，兼容旧钩子。 */
  player: CombatUnit;
  /** 敌方首位，兼容旧钩子。 */
  enemy: CombatUnit;
  allies: CombatUnit[];
  enemies: CombatUnit[];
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
export interface BattleRosterEntry {
  id: string;
  name: string;
  side: BattleSide;
  /** 本方阵位，从 1 起。 */
  slot: number;
  kind: BattleUnitKind;
  /** 开战时的面板速度（不含临时增益）。 */
  speed: number;
  maxHealth: number;
  /** 0 表示无独立神识池。 */
  maxSpirit: number;
  ownerId?: string;
  petId?: number;
  speciesId?: PetBond['speciesId'];
  /** 灵兽血脉阶段（展示用）。 */
  bloodStage?: PetBond['bloodStage'];
  portrait?: string;
  monsterId?: string;
  monsterSkillVersion?: 1;
  monsterTier?: CombatUnit['monsterTier'];
}
export const TEAM_BATTLE_VERSION = 1;
export const TEAM_BATTLE_MAX_PER_SIDE = 6;
export interface BattleResult {
  petSystemVersion?: 2;
  /** 1–6 人/侧的队伍战报。旧战报缺省，只含 player/enemy 双主体。 */
  teamVersion?: typeof TEAM_BATTLE_VERSION;
  roster?: BattleRosterEntry[];
  /** 每回合开始时锁定的出手顺序（单位 ID），下标 0 为第 1 回合。 */
  order?: string[][];
  winnerSide?: BattleSide | null;
  /** 胜方首位单位 ID（兼容旧判定：我方胜为玩家 ID）。 */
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
  /** 头像素材键（见 engine/portraits.ts），仅展示。 */
  portrait?: string;
}
