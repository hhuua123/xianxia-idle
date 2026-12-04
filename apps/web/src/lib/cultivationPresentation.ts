import { CULTIVATION_MICROS_PER_POINT } from '@xianxia/shared';

type CultivationAmount = number | string;
const microsPerPoint = BigInt(CULTIVATION_MICROS_PER_POINT);
/** Display whole points without sacrificing exact engine micro-units. */
export function formatCultivationMicro(amount: CultivationAmount): string {
  return (BigInt(amount) / microsPerPoint).toLocaleString('zh-CN');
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
