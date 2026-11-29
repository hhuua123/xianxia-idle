/**
 * 修为统一精度规则 —— 全引擎唯一的浮点尘埃处理点。
 *
 * 所有修为入账、满层阈值与破境判定，一律基于 quantizeCultivation
 * 规整后的数值；引擎任何位置不得另行引入各自的 epsilon 或舍入策略。
 *
 * 量子取 1e-9：足以抹平时间分段与年龄边界引入的 1e-13 级浮点误差，
 * 又远小于任何配置阈值（当前最小 expPerLayer = 2），不会吞掉真实差距。
 */

/** 修为最小刻度：1e-9（以 1e9 为缩放因子做整数化取整） */
const CULTIVATION_SCALE = 1e9;

/** 将修为规整到统一精度刻度（Math.round 消除半移偏差） */
export function quantizeCultivation(value: number): number {
  return Math.round(value * CULTIVATION_SCALE) / CULTIVATION_SCALE;
}
