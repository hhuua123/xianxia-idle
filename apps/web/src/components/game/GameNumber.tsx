import { fmtInt } from '../../lib/format';
import { formatGameNumber } from '../../utils/formatNumber';

export function GameNumber({
  value,
  prefix = '',
  suffix = '',
}: {
  value: number;
  prefix?: string;
  suffix?: string;
}) {
  return (
    <span title={`${prefix}${fmtInt(value)}${suffix}`}>
      {prefix}
      {formatGameNumber(value)}
      {suffix}
    </span>
  );
}
