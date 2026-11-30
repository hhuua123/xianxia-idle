/** 展示层格式化工具：引擎内部一律整数微单位，仅在此换算为人类可读 */

export function fmtInt(value: number): string {
  return Math.floor(value).toLocaleString('zh-CN');
}

/** 微修为 → 整点（千分位展示） */
export function fmtPoints(micros: number, perMicro: number): string {
  return fmtInt(micros / perMicro);
}

/** 微资源 → 单位（取整展示） */
export function fmtUnits(micros: number, perMicro: number): string {
  return fmtInt(micros / perMicro);
}

export function fmtPercent(ratio: number): string {
  return `${Math.floor(ratio * 1000) / 10}%`;
}

/** 剩余寿元占总寿元比例（< 15% 触发朱砂警示，GDD §9） */
export function lifespanRemainingRatio(age: number, cap: number): number {
  if (cap <= 0) return 0;
  return Math.max(0, (cap - age) / cap);
}

/** 倍率最多两位小数，避免将浮点运算尾数直接显示给玩家。 */
export function fmtMultiplier(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 2, useGrouping: false });
}

/** 大修为用万/亿缩写，完整整数仍可在悬停说明中读取。 */
export function fmtCultivation(value: number): string {
  const whole = Math.floor(value);
  return whole < 10000
    ? fmtInt(whole)
    : new Intl.NumberFormat('zh-CN', {
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(whole);
}
