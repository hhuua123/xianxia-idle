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
  /** 上次同步的服务端时间戳（秒）：由同步服务写入，纯引擎严禁修改 */
  lastSyncAt: number;
}
