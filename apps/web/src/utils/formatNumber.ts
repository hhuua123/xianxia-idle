const whole = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 2,
  useGrouping: false,
});
const scales = [
  [1_000_000_000_000, '兆'],
  [100_000_000, '亿'],
  [10_000, '万'],
] as const;

/** 截去多余位数，避免把实际未达到的数量显示为已达到。 */
export function formatGameNumber(num: number): string {
  if (!Number.isFinite(num)) return '—';
  const value = Math.trunc(num);
  const magnitude = Math.abs(value);
  const scale = scales.find(([unit]) => magnitude >= unit);
  if (!scale) return whole.format(value || 0);
  const [unit, suffix] = scale;
  const hundredths = Math.trunc(magnitude / (unit / 100));
  return `${value < 0 ? '-' : ''}${compact.format(hundredths / 100)}${suffix}`;
}
