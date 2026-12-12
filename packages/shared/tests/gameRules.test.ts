import { expect, it } from 'vitest';
import { matchesGameRules } from '../version';

it('缺少规则头或健康检查字段只在首版过渡期兼容，升级后双向拒绝', () => {
  expect(matchesGameRules(undefined, false, '0.2.0')).toBe(true);
  expect(matchesGameRules(undefined, true, '0.2.0')).toBe(false);
  expect(matchesGameRules(undefined, false, '0.2.1')).toBe(false);
  expect(matchesGameRules('0.2.0', false, '0.2.1')).toBe(false);
  expect(matchesGameRules('0.2.1', true, '0.2.1')).toBe(true);
  expect(matchesGameRules(null, false, '0.2.0')).toBe(false);
});
