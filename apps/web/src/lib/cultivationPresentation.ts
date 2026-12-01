import { CULTIVATION_MICROS_PER_POINT } from '@xianxia/shared';

type CultivationAmount = number | string;
const microsPerPoint = BigInt(CULTIVATION_MICROS_PER_POINT);
const chineseUnits = [
  [1_000_000_000_000n, '兆'],
  [100_000_000n, '亿'],
  [10_000n, '万'],
] as const;

/** Compact display, rounded down without converting the underlying amount to Number. */
export function formatCultivationMicro(amount: CultivationAmount): string {
  const micros = BigInt(amount);
  const scale = chineseUnits.find(([unit]) => micros >= unit * microsPerPoint);
  if (scale) {
    const [unit, suffix] = scale;
    const hundredths = micros * 100n / (unit * microsPerPoint);
    const fraction = (hundredths % 100n).toString().padStart(2, '0').replace(/0+$/, '');
    return `${(hundredths / 100n).toLocaleString('zh-CN')}${fraction ? `.${fraction}` : ''}${suffix}`;
  }
  const points = micros / microsPerPoint;
  const fraction = (micros % microsPerPoint * 100_000n / microsPerPoint)
    .toString().padStart(5, '0').replace(/0+$/, '');
  return `${points.toLocaleString('zh-CN')}${fraction ? `.${fraction}` : ''}`;
}

/** The tooltip distinguishes an exact balance from the abbreviated visible value. */
export function exactCultivationMicro(amount: CultivationAmount): string {
  const micros = BigInt(amount);
  const points = (micros / microsPerPoint).toLocaleString('zh-CN');
  const remainder = micros % microsPerPoint;
  return remainder ? `${points} 点 + ${remainder.toLocaleString('zh-CN')} 微修为` : points;
}

export function cultivationPointsToMicro(points: string): string {
  return (BigInt(points) * microsPerPoint).toString();
}
