import { expect, it } from 'vitest';
import { formatGameNumber } from '../utils/formatNumber';

it.each([
  [0, '0'],
  [288.75, '288'],
  [8640, '8,640'],
  [9999, '9,999'],
  [10000, '1万'],
  [12400, '1.24万'],
  [12345, '1.23万'],
  [120000, '12万'],
  [99999999, '9999.99万'],
  [100000000, '1亿'],
  [135900000, '1.35亿'],
  [999999999999, '9999.99亿'],
  [1000000000000, '1兆'],
  [2500000000000, '2.5兆'],
  [-12400, '-1.24万'],
  [-0.2, '0'],
  [NaN, '—'],
  [Infinity, '—'],
] as const)('游戏数值 %s 格式化为 %s', (value, expected) => {
  expect(formatGameNumber(value)).toBe(expected);
});
