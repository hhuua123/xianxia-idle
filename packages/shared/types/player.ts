import type { SumeruState } from '../engine/sumeru';
import type { FishingState } from '../engine/fishing';
import type { ForgingState } from './forging';
import type { AlchemyState } from './alchemy';
import type { TournamentRecord } from '../engine/sectTournament';
import type { PetCollection } from './pet';
import type { TrialsState } from './events';
import type { CompanionsState } from './growth';
import type { StaminaState, MapProgress } from './map';
import type { ManualTier } from '../engine/gongfaConfig';
/**
 * 玩家存档核心类型（PlayerState）。
 *
 * 本文件是前后端共同遵守的存档契约：
 * - 前端基于它做本地视觉推演；
 * - 服务端基于它做权威结算与防作弊校验。
 * 严禁在此引入任何 DOM / Node 依赖。
 */

/** 世界层级（为大晋篇与灵界篇预留，Phase 1 固定为川国） */
export type WorldLayer = 'chuanguo' | 'dajin' | 'lingjie';

/** 川国篇六大境界 ID（与 packages/shared/config/realms.json 严格对应） */
export type RealmId = 'mortal' | 'body' | 'qi' | 'foundation' | 'jindan' | 'yuanying';

/** 五行灵根（金木水火土） */
export type ElementId = 'metal' | 'wood' | 'water' | 'fire' | 'earth';

/** 核心资源：灵石与洞府产出（原石经精炼变为灵石） */
export const RESOURCE_IDS = ['spiritStone', 'food', 'wood', 'iron', 'herb', 'rawOre'] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

/** 洞府五大设施：灵田/林场/矿场/药园/灵脉 */
export type CaveFacilityId = 'farm' | 'forest' | 'mine' | 'garden' | 'vein';

export const SECT_IDS = [
  'qingyun',
  'badao',
  'yuling',
  'zhenyue',
  'xingluo',
  'yingyue',
] as const;
export type SectId = (typeof SECT_IDS)[number];
export type SectRelation = 'neutral' | 'friendly' | 'hostile';
export interface InventoryEntry {
  instanceId: number;
  itemId: string;
  quantity: number;
  locked: boolean;
  enhanceLevel: number;
  /** 打造属性独立万分比；缺省为旧装备100%。 */
  soulMix?: number[];
  forgedRolls?: Partial<Record<import('./combat').CombatStatId, number>>;
}
export interface SectManualProgress {
  sectId: SectId;
  level: number;
  cultivationMicro: number;
}
export const SECT_DUTY_IDS = ['patrol', 'herb_care', 'copy_scripture',
  'qi_basic','qi_metal','qi_wood','qi_water','qi_fire','qi_earth',
  'foundation_basic','foundation_metal','foundation_wood','foundation_water','foundation_fire','foundation_earth',
  'jindan_basic','jindan_metal','jindan_wood','jindan_water','jindan_fire','jindan_earth',
  'yuanying_basic','yuanying_metal','yuanying_wood','yuanying_water','yuanying_fire','yuanying_earth',
] as const;
export const LEGACY_SECT_DUTY_IDS = ['patrol', 'herb_care', 'copy_scripture'] as const;
export type SectDutyId = (typeof SECT_DUTY_IDS)[number];
export type SectDutyChange = { type: 'stop' } | { type: 'switch'; nextDutyId: SectDutyId };
export interface SectDutyLog {
  dutyId: SectDutyId;
  rounds: number;
  contribution: number;
}
export interface SectDutyState {
  pendingMs?: number;
  dutyId: SectDutyId;
  elapsedSec: number;
  completedRounds: number;
  pendingAction: SectDutyChange | null;
  paused: 'offline_cap' | 'contribution_cap' | null;
  logs: SectDutyLog[];
}
export interface CommerceState {
  qixian?: { day:number; daily:Record<string,number>; lifetime:Record<string,number> };
  unlockedFloor: number;
  bribedGate: boolean;
  defeatedGolems: string[];
}
export interface SectTournamentRecords {
  sect?: TournamentRecord;
  chuanguo?: TournamentRecord;
}
export interface SectState {
  activeDuty: SectDutyState | null;
  dutyHistory: SectDutyLog[];
  /** 每个宗门一生只领一次，独立于师承/仇恨/物品是否仍在纳戒。 */
  welcomeGiftClaimed: SectId[];
  currentSectId: SectId | null;
  rank: number | null;
  contribution: number;
  reputation: number;
  sectRelations: Record<SectId, SectRelation>;
  manuals: Record<string, SectManualProgress>;
  /** 调用边界以服务端时间推进的UTC+8日序号；本地演示由适配层提供，不使用角色年龄。 */
  dayIndex: number;
  /** 领取记录跨叛门/转派保留，防止同日重复领取。 */
  salaryDay: number;
  preachDay: number;
  /** 每日闭关跨转派保留；旧存档缺省视为从未领取。 */
  retreatDay?: number;
  deepRetreat?: {
    day: number;
    floor: number;
    gains: string[];
    report: import('./combat').BattleResult;
  };
  retreatTokens?: { day: number; used: number };
  retreatReceipt?: {day:number;tier:'foundation'|'jindan'|'yuanying';gainMicro:string};
  bountyDay: number;
  completedBountyIds: string[];
  /** 宗门大比：每个范围只保留最近一次记录（上届榜单从这里读）。旧档缺省。 */
  tournaments?: SectTournamentRecords;
}

/**
 * 五行灵根状态（凡人期「测灵根」后开启）。
 * stages：当前阶（0 未觉醒；1–10 下品；11–20 中品）；
 * affinity：先天亲和（测灵根确定性赋予 1–2 行，仅下品享升级折扣）；
 * fateRemark：命格评语（空串 = 尚未测灵根）。
 */
export interface SpiritRootsState {
  stages: Record<ElementId, number>;
  affinity: ElementId[];
  fateRemark: string;
}

/** 境界进度：大境界 + 阶段（前/中/后/巅峰/圆满）+ 层（1–10） */
export interface RealmProgress {
  realmId: RealmId;
  /** 当前阶段索引（0 基），指向该境界 periodNames 数组 */
  periodIndex: number;
  /** 当前层数（1–layersPerPeriod） */
  layer: number;
  /**
   * 当前层已积累的修为（定点整数，单位：微修为）。
   * 1 点修为 = CULTIVATION_MICROS_PER_POINT 微；整数记账永不丢失余量，
   * 自动晋层、满层判定与破境消耗共用同一精度契约（见 engine/precision.ts）。
   */
  cultivationMicro: number | string;
}

/**
 * 临时修炼效率 Buff（闭关奇遇奖励，GDD §2.5）：
 * 生效期间修炼效率乘以 efficiencyRate，按 remainingSeconds（整数现实秒）自然失效。
 */
export interface CultivationBuffState {
  /** 效率倍率（>1；配置校验保证与效率网格兼容，本期为 2） */
  efficiencyRate: number;
  /** 剩余生效现实秒数；新 Buff 覆盖旧 Buff，不叠乘 */
  remainingSeconds: number;
}

/** 一条待处理的闭关奇遇实例 */
export interface PendingEncounter {
  /** 全局递增实例号（同时用作确定性随机 nonce） */
  instanceId: number;
  /** encounters.json 中的奇遇配置 ID */
  encounterId: string;
  /** 触发时的累计闭关秒数（用于展示排序） */
  triggeredAtElapsedSeconds: number;
}

/** 闭关奇遇状态（触发节奏与待处理列表） */
export interface EncounterState {
  /** 待处理奇遇（上限 3 条，先进先处理） */
  pending: PendingEncounter[];
  /** 累计闭关秒数（整数，触发阈值挂在其上，与调用方分批无关） */
  elapsedCaveSeconds: number;
  /** 已触发奇遇总数（用作实例号与轮换索引） */
  triggerCount: number;
}
/**
 * 重伤状态：渡劫失败后进入，修炼效率减半，
 * 需服用疗伤丹或静养一定游戏时间恢复。
 */
export interface InjuryState {
  active: boolean;
  /** 伤愈时刻的游戏年龄（岁，支持小数） */
  healAtAge: number;
}

/** 寿元：基础上限随大境界突破提升，延寿丹提供额外年限 */
export interface LifespanState {
  /** 当前境界基础寿元上限（数据来自 realms.json） */
  base: number;
  /** 延寿丹累计增加的年限 */
  bonusYears: number;
}

/** 玩家唯一权威存档（对应服务端 saves.stateJson） */
export const EQUIPMENT_SLOT_IDS = [
  'weapon',
  'armor',
  'helm',
  'ring',
  'boots',
  'necklace',
] as const;
export type EquipmentSlot = (typeof EQUIPMENT_SLOT_IDS)[number];
export interface SkillsState {
  learned: Record<string, { level: number; manualTier?: ManualTier; legacyLocked?: true }>;
  originSkillId: string | null;
  activeSkillIds: string[];
  passiveSkillIds: string[];
}
export interface CultivationRemainder {
  numerator: string;
  denominator: string;
}

export interface CultivationV3State {
  /** Completed randomized rounds; no secret material is serialized. Missing old-save value means zero. */
  randomRound?: number;
  /** Fixed title points × elapsed milliseconds in this incomplete round. */
  soulFixedWork?: number;
  titlePointMs?: number;
  artifactTitleBpMs?: number;
  phaseMs: number;
  work: string;
  remainder: CultivationRemainder;
  nonCultivationPendingMs: number;
  ledger: {
    openingMicro: string;
    naturalMicro: string;
    encounterMicro?: string;
    retreatMicro?: string;
    spentMicro: string;
    lostMicro: string;
    rebalanceCreditMicro?: string;
    rebalanceDebitMicro?: string;
  };
  rulesMigration?: {
    effectiveAt: number;
    fromRulesVersion: 1;
    targetRulesVersion: 2;
    fromRealm: RealmProgress;
    toRealm: RealmProgress;
    oldCostPoints: string;
    newCostPoints: string;
    oldRemainder: CultivationRemainder;
    newRemainder: CultivationRemainder;
    phaseMs: number;
    work: string;
  };
  migration: {
    effectiveAt: number;
    fromVersion: 1 | 2;
    sourceV1BalanceMicro?: string;
    oldBalanceMicro: string;
    oldCostPoints: string;
    newReferenceCostPoints: string;
    initialRemainder: CultivationRemainder;
    phaseMs: number;
    work: string;
    originSkillId: string | null;
    originSkillLevel: number;
    cultivationBuff: CultivationBuffState | null;
  };
}

export type QiEscrowResource = 'qi' | 'reserve' | 'wood' | 'iron' | 'herb' | 'food' | 'rawOre';
type LegacyQiEscrowResource = Exclude<QiEscrowResource, 'food' | 'rawOre'>;

/** Material amounts are in the ordinary wallet's exact micro-units. */
export interface QiEconomyState {
  reserve: number;
  roundWork: number;
  carry: number;
  lost: string;
  escrow: Record<LegacyQiEscrowResource, number>;
  migration: {
    effectiveAt: number;
    arrayLevel: number;
    rootStages: Record<ElementId, number>;
    facilityLevels: Record<CaveFacilityId, number>;
    source: Record<LegacyQiEscrowResource, number>;
  };
}

export interface PlayerState {
  forging?: ForgingState;
  dailySupplies?: { dayKey: number; counts: Record<string, number> };
  skillSystemVersion?: 'chuanguo-gongfa-v1';
  migrationStudyQiCredit?: number;
  gongfaMigration?: {
    id: string;
    sourceSnapshotHash: string;
    investments: Record<string, number>;
    pendingBySkill: Record<string, SectId | null>;
    legacyOriginLevel: number;
    legacyOriginSkillId: string | null;
  };
  legacyBookAllowance?: Record<string, { itemId: string; quantity: number }>;
  numericVersion: 2 | 3;
  cultivationRulesVersion?: 1 | 2;
  cultivationV3?: CultivationV3State;
  cultivationRoundProgressSec: number;
  /** Integer work numerator for the unfinished round; never spendable. */
  cultivationRoundWork: number;
  immortalFate: number;
  reputation: number;
  equippedTitleId: string;
  unlockedTitleIds: string[];
  trials: TrialsState;
  artifacts: import('../engine/artifactRules').ArtifactsState;
  companions: CompanionsState;
  petSystemVersion?: 2;
  pets?: PetCollection;
  /** 遭遇图鉴；旧档按冻结的旧物种与权威战报做一次历史补录。 */
  bestiary?: { version:1; seenIds:string[]; historyVersion?:1 };
  craftingNonce: number;
  readWorldLetters?: import("../engine/worldLetters").WorldLetterId[];
  foundry?: import('../engine/foundry').FoundryState;
  mifa?: import('../engine/mifaRules').MifaState;
  estate?: import("./estate").Estate;
  alchemy?: AlchemyState;
  stamina: StaminaState;
  mapProgress: MapProgress;
  equipmentSlots: Record<EquipmentSlot, InventoryEntry | null>;
  skills: SkillsState;
  /** 存档版本号：乐观锁防并发双花，由同步服务维护，纯引擎只读 */
  version: number;
  inventory: InventoryEntry[];
  /** 单调递增，出售/移除后不复用实例号。 */
  inventoryNextId: number;
  sect: SectState;
  commerce: CommerceState;
  travel?: import("../engine/cloudTravel").TravelState;
  disciples?: import("./disciples").DiscipleBook;
  spiritEyes?: import('../engine/spiritEyes').SpiritEyes;
  sumeru?: SumeruState;
  fishing?: FishingState;
  /** 剧情完成记录（服务端写入）；未看过任何剧情时缺省。 */
  story?: import('../engine/story').StoryState;
  /** 系统（随身天机）：子系统、抽奖、回收与日常任务。 */
  system?: import('../engine/systemEffects').SystemState;
  dailyRealms?: import("../engine/secretRealms").DailyRealmState;
  enhancementPity?: Partial<Record<EquipmentSlot, number>>;
  enhancementSerial?: number;
  /** 永久记录，不随秘境每日重置或卸装清除。 */
  shaFirstClearClaimed?: boolean;
  resonancePeak?: { three:number; six:number };
  /** 世界层级（大晋篇预留钩子） */
  worldLayer: WorldLayer;
  /** 转世重修次数（川国篇预留字段，首版恒为 0，暂不开放） */
  reincarnationCount: number;
  realm: RealmProgress;
  /** 游戏年龄（岁，支持小数；现实 7200 秒 = 1 岁） */
  age: number;
  lifespan: LifespanState;
  injury: InjuryState;
  /** Whole-encounter manual tribulations; real elapsed ms, independent of age/injury. */
  tribulation?: { version: 1; escaped?: boolean; weaknessRemainingMs: number; demonBattle?: import('./combat').BattleResult };
  /**
   * 当前大境界渡劫连续失败次数（历劫悟道保底）：
   * 每次失败为本次渡劫永久叠加 +10% 基础成功率，最多叠加 3 次；
   * 渡劫成功后清零，进入下一大境界重新计算。
   */
  breakthroughFailCount: number;
  /** 每个大境界已服用延寿丹次数（key 为 RealmId，每个大境界限 3 次） */
  pillsUsedByRealm: Partial<Record<RealmId, number>>;
  /** 五行灵根：各阶进度、先天亲和与命格评语 */
  spiritRoots: SpiritRootsState;
  /** 灵气池当前值（聚灵阵产出，封顶于当前等级池容量，消耗于灵根升级） */
  spiritQi: number;
  qiEconomyRulesVersion?: 1 | 2;
  qiV2?: {
    artifactWork?: number;
    artifactCaveWork?: number[];
    /** Absent means the historical 40%-per-level warehouse curve. Food is independent. */
    warehouseRulesVersion?: 1;
    /** Joint cave/array prices, staffing and capped withdrawable reserve. */
    balanceVersion?: 1 | 2;
    poolEscrow?: string;
    /** Version 1 → 2 (灵粮约束版): warehouse amounts above the new capacity moved into escrow. */
    balanceV2Migration?: {
      sourceBalances: Record<Exclude<QiEscrowResource, 'qi'|'reserve'>,number>;
      transferred: Record<Exclude<QiEscrowResource, 'qi'|'reserve'>,number>;
    };
    balanceMigration?: {
      sourceBalances: Record<Exclude<QiEscrowResource, 'qi'|'reserve'>,number>;
      sourceEscrow: Record<Exclude<QiEscrowResource, 'qi'|'reserve'>,number>;
      transferred: Record<Exclude<QiEscrowResource, 'qi'|'reserve'>,number>;
      sourceAssignments: Record<CaveFacilityId,number>;
      returnedToIdle: Record<CaveFacilityId,number>;
      sourcePool: string;
      sourceFrozen: string;
    };
    warehouseMigration?: {
      sourceBalances: Record<'wood'|'iron'|'herb'|'rawOre', number>;
      sourceEscrow: Record<'wood'|'iron'|'herb'|'rawOre', number>;
      transferred: Record<'wood'|'iron'|'herb'|'rawOre', number>;
    };
    pool: string;
    frozen: string;
    lost: string;
    rootTested: boolean;
    rootAllowance: number;
    recruited: number;
    cavePhaseMs: number;
    lastPayroll: { wages: number; paid: boolean } | null;
    warehouseEscrow: Record<Exclude<QiEscrowResource, 'qi' | 'reserve'>, number>;
    exchange: { day: number; counts: Partial<Record<'healing_pill' | 'insight_pill', number>> };
    migration: {
      effectiveAt: number;
      sourceRules: 0 | 1;
      sourceQi: number;
      sourceReserve: number;
      sourceFrozen: string;
      sourceWarehouses: Record<Exclude<QiEscrowResource, 'qi' | 'reserve'>, number>;
      sourceWarehouseEscrow: Record<Exclude<QiEscrowResource, 'qi' | 'reserve'>, number>;
      sourceRootStages: Record<ElementId, number>;
      sourceFacilities: Record<CaveFacilityId, number>;
      sourceArrayLevel: number;
      transferredHistorical: string;
    };
  };
  qiEconomy?: QiEconomyState;
  /** 聚灵法阵等级（1 起；每级提升每秒灵气产速与池上限，上限兜住 12–24 小时产出） */
  spiritArrayLevel: number;
  /** 资源存量（定点整数微单位，1 单位 = 57600 微）：灵石/灵粮/灵木/玄铁/灵草/原石 */
  resources: Record<ResourceId, number>;
  /** 洞府各设施当前灵仆数 */
  caveServants: Record<CaveFacilityId, number>;
  /** 洞府各设施等级（1 起；产速随等级线性提升，耗粮不变） */
  caveFacilityLevels: Record<CaveFacilityId, number>;
  /**
   * 洞府停产状态（复审 B1）：灵粮耗尽时触发，非灵田设施停产并持续；
   * 仅当玩家调整洞府人力（分配/一键配平/预设）使灵粮净产出 ≥ 0 后恢复。
   * 恢复规则属确定性事件模型，结算结果不依赖调用方 tick 划分。
   */
  caveHalted: boolean;
  /** 临时修炼效率 Buff（闭关奇遇奖励；null = 未生效） */
  cultivationBuff: CultivationBuffState | null;
  /** 闭关奇遇：触发节奏与待处理列表 */
  encounter: EncounterState;
  /** 上次同步的服务端时间戳（秒）：由同步服务写入，纯引擎严禁修改 */
  lastSyncAt: number;
}
