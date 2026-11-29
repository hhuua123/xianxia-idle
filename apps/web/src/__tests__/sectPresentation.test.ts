import { expect, it } from 'vitest';
import { SECT_CONFIG, SECT_RANKS, getRealmConfig } from '@xianxia/shared';
import { getSectRuleLabels, SECT_RULE_LABELS } from '../lib/sectPresentation';
it('倍率/时区/境界/职务文案由当前配置统一派生', () => {
  expect(SECT_RULE_LABELS.hostileMultiplier).toBe(
    `×${SECT_CONFIG.hostilePriceNumerator / SECT_CONFIG.hostilePriceDenominator}`,
  );
  expect(SECT_RULE_LABELS.utcOffset).toBe('UTC+8');
  expect(SECT_RULE_LABELS.intimidationRealmName).toBe(
    getRealmConfig(SECT_CONFIG.intimidationRealm).name,
  );
  expect(SECT_RULE_LABELS.preachRankName).toBe(SECT_RANKS[SECT_CONFIG.preachMinRank].name);
});
it('改变参数时不会沿用旧倍率、整点时区或元婴/内门文案', () => {
  const labels = getSectRuleLabels({
    ...SECT_CONFIG,
    hostilePriceNumerator: 3,
    hostilePriceDenominator: 2,
    dayUtcOffsetSeconds: 19800,
    intimidationRealm: 'jindan',
    preachMinRank: 0,
  });
  expect(labels).toEqual({
    hostileMultiplier: '×1.5',
    utcOffset: 'UTC+5:30',
    intimidationRealmName: getRealmConfig('jindan').name,
    preachRankName: SECT_RANKS[0].name,
  });
  expect(getSectRuleLabels({ ...SECT_CONFIG, dayUtcOffsetSeconds: -12600 }).utcOffset).toBe(
    'UTC-3:30',
  );
});
