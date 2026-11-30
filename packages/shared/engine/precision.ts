/**
 * 定点存储契约：1 点修为/灵石保留 57600 微单位以兼容历史存档和资源接口。
 * T4.4 起修为与灵石余额必须是完整点数，只有洞府材料允许微单位余量。
 * 修炼每满 5 整秒才结算，轮内努力由 tickEngine 独立累计；每轮收益向下取整。
 * 调用方先以 accumulateWholeSeconds 累计整数毫秒，不丢失未满秒/未满轮时间。
 * 年龄、重伤、衰朽、Buff 和天象边界按同一秒轴分段，整批和整数分批一致。
 */

import { TIME, type RealmConfig } from './config';

/**
 * 修为定点刻度（数据驱动派生）：
 * 1 点修为 = realSecondsPerGameYear × 8 微修为（7200 × 8 = 57600）。
 */
export const CULTIVATION_MICROS_PER_POINT: number = TIME.realSecondsPerGameYear * 8;

/** 微修为 → 点（仅用于展示层换算，不参与引擎判定） */
export function cultivationPoints(micros: number): number {
  return micros / CULTIVATION_MICROS_PER_POINT;
}

/** 某境界每层满修为所需的微修为（整数） */
export function expPerLayerMicro(realm: RealmConfig): number {
  return realm.expPerLayer * CULTIVATION_MICROS_PER_POINT;
}

/**
 * 资源定点刻度（与修为同网格，数据驱动派生）：
 * 1 单位资源（灵石/灵粮/灵木/玄铁/灵草/原石）= realSecondsPerGameYear × 8 微。
 * 洞府产率按「每游戏年」配置，经 ×8 网格转为精确整数每秒微收益，
 * 整数秒分批与整批逐微一致（与修为同一精度契约）。
 */
export const RESOURCE_MICROS_PER_UNIT: number = TIME.realSecondsPerGameYear * 8;

/** 微 → 单位（仅展示层换算，不参与引擎判定） */
export function resourceUnits(micros: number): number {
  return micros / RESOURCE_MICROS_PER_UNIT;
}

/** 单位 → 微（用于资源扣减校验；入参须为整数单位） */
export function unitsToMicros(units: number): number {
  return Math.round(units * RESOURCE_MICROS_PER_UNIT);
}
