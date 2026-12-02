import { formatGameNumber } from '../../utils/formatNumber';

const visible = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const exact = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });

export const exactAttribute = (value: number) => exact.format(value);

export function formatAttribute(value: number, compact = true) {
  const magnitude = Math.abs(value);
  if (magnitude > 0 && magnitude < 0.01) return value < 0 ? '−<0.01' : '<0.01';
  return compact && magnitude >= 10000 ? formatGameNumber(value) : visible.format(value);
}

export function AttributeNumber({value, signed = false, prefix = '', suffix = '', compact = true, showExact = false, className}: {
  value: number; signed?: boolean; prefix?: string; suffix?: string; compact?: boolean; showExact?: boolean; className?: string;
}) {
  const sign = prefix || (signed && value > 0 ? '+' : '');
  return <span className={className} title={sign + exactAttribute(value) + suffix}>
    {sign}{showExact ? exactAttribute(value) : formatAttribute(value, compact)}{suffix}
  </span>;
}
