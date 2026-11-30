import { expect, it } from 'vitest';
import { fmtCultivation } from '../lib/format';
it.each([
  [0, '0'],
  [9999, '9,999'],
  [10000, '10,000'],
  [12345, '12,345'],
  [115200, '115,200'],
  [8928000, '8,928,000'],
] as const)('修为%s按完整整数显示为%s', (value, expected) => {
  expect(fmtCultivation(value)).toBe(expected);
  expect(fmtCultivation(value)).not.toMatch(/[.万亿]/);
});
