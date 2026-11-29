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
export type ResourceId = 'spiritStone' | 'food' | 'wood' | 'iron' | 'herb' | 'rawOre';

/** 洞府五大设施：灵田/林场/矿场/药园/灵脉 */
export type CaveFacilityId = 'farm' | 'forest' | 'mine' | 'garden' | 'vein';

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
  cultivationMicro: number;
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
export interface PlayerState {
  /** 存档版本号：乐观锁防并发双花，由同步服务维护，纯引擎只读 */
  version: number;
  /** 世界层级（大晋篇预留钩子） */
  worldLayer: WorldLayer;
  /** 转世重修次数（川国篇预留字段，首版恒为 0，暂不开放） */
  reincarnationCount: number;
  realm: RealmProgress;
  /** 游戏年龄（岁，支持小数；现实 7200 秒 = 1 岁） */
  age: number;
  lifespan: LifespanState;
  injury: InjuryState;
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
  /** 聚灵法阵等级（1 起；每级提升每秒灵气产速与池上限，上限兜住 12–24 小时产出） */
  spiritArrayLevel: number;
  /** 资源存量（定点整数微单位，1 单位 = 57600 微）：灵石/灵粮/灵木/玄铁/灵草/原石 */
  resources: Record<ResourceId, number>;
  /** 洞府各设施当前灵仆数 */
  caveServants: Record<CaveFacilityId, number>;
  /**
   * 洞府停产状态（复审 B1）：灵粮耗尽时触发，非灵田设施停产并持续；
   * 仅当玩家调整洞府人力（分配/一键配平/预设）使灵粮净产出 ≥ 0 后恢复。
   * 恢复规则属确定性事件模型，结算结果不依赖调用方 tick 划分。
   */
  caveHalted: boolean;
  /** 上次同步的服务端时间戳（秒）：由同步服务写入，纯引擎严禁修改 */
  lastSyncAt: number;
}
