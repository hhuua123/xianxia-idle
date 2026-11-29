/**
 * 数据驱动配置的唯一出口：境界经验表、寿元、渡劫参数、丹药配方全部
 * 来自 packages/shared/config/*.json，严禁在任何业务代码里写死数值。
 */

import realmsFile from '../config/realms.json';
import pillsFile from '../config/pills.json';
import type { RealmId } from '../types/player';

/** 每阶段固定 10 层（小层自动无损突破的结构基准） */
export const LAYERS_PER_PERIOD = 10;

export interface TimeConstants {
  /** 现实 2 小时（7200 秒）= 游戏 1 年 */
  realSecondsPerGameYear: number;
  /** 单次离线结算上限：24 小时（86400 秒 = 12 游戏年） */
  maxOfflineSeconds: number;
}

export interface RealmTribulationConfig {
  /** 基础渡劫成功率（GDD：50%–60%） */
  baseSuccessRate: number;
  /** 渡劫失败扣除当前修为的比率（GDD：25%–30%） */
  failCultivationLossRate: number;
}

export interface RealmConfig {
  id: RealmId;
  name: string;
  /** 阶段名：锻体/练气/筑基 3 期，金丹/元婴初期 5 期，凡人过渡期 1 期 */
  periodNames: string[];
  /** 每层所需修为 */
  expPerLayer: number;
  /** 修炼效率基准：每游戏年净得修为（无任何折扣时） */
  cultivationPerYear: number;
  /** 该境界基础寿元上限 */
  baseLifespan: number;
  /** 下一个大境界 ID；null 表示当前版本终点（元婴初期） */
  nextRealmId: RealmId | null;
  /**
   * 渡劫配置：null 表示无需渡劫仪式。
   * - 凡人 → 锻体：免渡劫直接晋升（拜师引气）；
   * - 元婴初期：版本终点无下一境界。
   */
  tribulation: RealmTribulationConfig | null;
}

interface RealmsFileShape {
  timeConstants: TimeConstants;
  initial: { startAge: number };
  decay: { cultivationEfficiencyRate: number };
  injury: { healYears: number; cultivationEfficiencyRate: number };
  tribulation: { failBonusPerFail: number; maxFailBonusStacks: number };
  realms: RealmConfig[];
}

export interface LongevityPillConfig {
  id: string;
  name: string;
  /** 品阶所属境界：仅可服用与本境界同阶的延寿丹 */
  realmId: RealmId;
  effectYears: number;
  maxPerRealm: number;
}

export interface BreakthroughPillConfig {
  id: string;
  name: string;
  /** 目标境界：渡劫进入该境界时方可服用 */
  targetRealmId: RealmId;
  /** 普通丹加成 */
  bonus: number;
  /** 丹纹极品丹加成（效果更高） */
  patternedBonus: number;
}

interface PillsFileShape {
  longevityPills: LongevityPillConfig[];
  breakthroughPills: BreakthroughPillConfig[];
}

const REALMS_FILE = realmsFile as unknown as RealmsFileShape;
const PILLS_FILE = pillsFile as unknown as PillsFileShape;

/** 时间换算常量（前端首页与服务端 /health 均引用此权威值） */
export const TIME: TimeConstants = REALMS_FILE.timeConstants;
/** 初始存档参数 */
export const INITIAL = REALMS_FILE.initial;
/** 衰朽压制：寿元大限后修为获取效率折扣（GDD：降至 20%–30%） */
export const DECAY = REALMS_FILE.decay;
/** 重伤：修炼效率减半，静养 healYears 游戏年后自愈 */
export const INJURY = REALMS_FILE.injury;
/** 历劫悟道保底：每次渡劫失败 +10% 基础成功率，最多叠加 3 次 */
export const TRIBULATION = REALMS_FILE.tribulation;
/** 川国六大境界配置（有序：凡人 → 元婴初期） */
export const REALMS: readonly RealmConfig[] = REALMS_FILE.realms;
/** 延寿丹配置（按品阶与境界一一对应） */
export const LONGEVITY_PILLS: readonly LongevityPillConfig[] = PILLS_FILE.longevityPills;
/** 破境丹配置（筑基丹 / 结金丹 / 凝婴丹） */
export const BREAKTHROUGH_PILLS: readonly BreakthroughPillConfig[] = PILLS_FILE.breakthroughPills;

export function getRealmConfig(id: RealmId): RealmConfig {
  const realm = REALMS.find((r) => r.id === id);
  if (!realm) {
    throw new Error(`[shared/config] 未知的境界 ID：${id}（realms.json 缺失该境界配置）`);
  }
  return realm;
}

export function getLongevityPill(id: string): LongevityPillConfig | undefined {
  return LONGEVITY_PILLS.find((p) => p.id === id);
}

export function getBreakthroughPill(id: string): BreakthroughPillConfig | undefined {
  return BREAKTHROUGH_PILLS.find((p) => p.id === id);
}
