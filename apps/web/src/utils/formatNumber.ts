/** Resource presentation only: preserve exact economy values, display whole units. */
export function formatGameNumber(num: number): string {
  return Number.isFinite(num) ? (Math.trunc(num) || 0).toLocaleString('zh-CN') : '—';
}

const COMPACT_UNITS: readonly [bigint, string][] = [
  [10n ** 12n, '万亿'],
  [10n ** 8n, '亿'],
  [10n ** 4n, '万'],
];

/**
 * 紧凑展示（万 / 亿 / 万亿）：一万以下照常千分位，以上最多 4 位有效数字。
 * 一律向零截断而非四舍五入，避免显示得比实际拥有的多；需要精确值时放在 title 里。
 */
function toBig(value: number | bigint | string): bigint | null {
  if (typeof value === 'number') return Number.isFinite(value) ? BigInt(Math.trunc(value)) : null;
  return BigInt(value);
}

function pickUnit(abs: bigint) {
  return COMPACT_UNITS.find(([u]) => abs >= u);
}

/** 按指定单位格式化（无单位时千分位）。 */
function formatInUnit(n: bigint, unit: readonly [bigint, string] | undefined, withName: boolean): string {
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const sign = neg ? '−' : '';
  if (!unit) return sign + abs.toLocaleString('zh-CN');
  const [size, name] = unit;
  const whole = abs / size;
  const decimals = whole >= 1000n ? 0 : whole >= 100n ? 1 : 2;
  const scale = 10n ** BigInt(decimals);
  const scaled = (abs * scale) / size;
  const intPart = scaled / scale;
  const frac = decimals ? (scaled % scale).toString().padStart(decimals, '0').replace(/0+$/, '') : '';
  return `${sign}${intPart.toLocaleString('zh-CN')}${frac ? `.${frac}` : ''}${withName ? name : ''}`;
}

export function formatCompactNumber(value: number | bigint | string): string {
  const n = toBig(value);
  if (n === null) return '—';
  return formatInUnit(n, pickUnit(n < 0n ? -n : n), true);
}

/** 区间两端统一用较大一端的单位，如 9,337–10,200 → 0.93–1.02万。 */
export function formatCompactRange(min: number | bigint | string, max: number | bigint | string): string {
  const lo = toBig(min), hi = toBig(max);
  if (lo === null || hi === null) return '—';
  const unit = pickUnit(hi < 0n ? -hi : hi);
  return `${formatInUnit(lo, unit, false)}–${formatInUnit(hi, unit, true)}`;
}
