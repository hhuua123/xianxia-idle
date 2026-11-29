/**
 * 修为定点精度契约 —— 全引擎唯一的数值表示规则（复审整改 R2 / R2-续）。
 *
 * ## 为什么定点整数
 *
 * 旧实现的「每 tick 四舍五入到 1e-9」会丢弃收益余量：288 次 5 秒结算
 * 只得到 19.999999872 修为而无法晋层，与一次 1440 秒结算结果不一致。
 * 修为从此以整数「微修为」记账，配合数据驱动效率网格保证
 * **每秒收益恒为整数**，任何整数分批方式都不再丢失余量：
 *
 *   每秒微修为 = cultivationPerYear × 效率折扣 × 8
 *
 * 效率折扣（重伤 0.5、衰朽 0.25、二者叠加 0.125）全部落在 1/8 网格上，
 * 且 cultivationPerYear 为正整数（由配置校验强制），因此每秒收益恒为整数。
 *
 * ## 时间精度契约（R2-续 / R2-累计器）
 *
 * 引擎入口只接受**非负整数秒**（applyTimeTick 对小数秒抛错拒绝）：
 * 小数秒若被逐次舍入，60 次 1/60 秒与 1 次 1 秒会得到不同的破境资格。
 *
 * 调用方时间源统一定义为**非负整数毫秒**（Date.now() / 服务端时间戳
 * 的天然单位）：零碎毫秒经 accumulateWholeSeconds 累计，整秒由累计
 * 总毫秒 ÷ 1000 的整数除法一次性派生——全程没有浮点重复加法，
 * 十进制分批（10×100ms、100+200+700ms）与一次性 1000ms 的整秒入账
 * 完全一致；真实不足一秒绝不提前入账，余量也不截断丢弃。
 * 持有亚毫秒精度的时间源由调用方自行定义取整边界并承担该精度。
 *
 * ## 残余误差边界（如实声明）
 *
 * 整数秒输入下，无边界分段收益精确无舍入。重伤痊愈 / 寿元大限边界
 * 由浮点年龄换算为秒偏移，存在 ≤ 1e-11 秒级尘埃；该类分段收益经
 * Math.round 规整，单次边界事件损失 ≤ 1 微修为，且不随调用次数累计
 * （边界事件总量有限），远小于任何配置阈值
 * （当前最小 expPerLayer = 2 点 = 115200 微）。
 *
 * 自动晋层、满层判定、手动破境、渡劫扣修为全部使用同一微修为契约，
 * 引擎任何位置不得另行引入 epsilon 或二次舍入策略。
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
