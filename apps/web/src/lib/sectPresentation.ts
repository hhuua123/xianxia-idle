import { SECT_CONFIG, SECT_RANKS, getRealmConfig } from '@xianxia/shared';
type SectRuleConfig = Pick<
  typeof SECT_CONFIG,
  | 'hostilePriceNumerator'
  | 'hostilePriceDenominator'
  | 'dayUtcOffsetSeconds'
  | 'intimidationRealm'
  | 'preachMinRank'
>;
/** 展示只转换配置，不另设倍率、时区或境界阈值；集中供商品/关系录/确认窗消费。 */
export function getSectRuleLabels(config: SectRuleConfig) {
  const offset = config.dayUtcOffsetSeconds,
    absolute = Math.abs(offset);
  const hours = Math.floor(absolute / 3600),
    minutes = Math.floor((absolute % 3600) / 60),
    seconds = absolute % 60;
  const suffix =
    minutes || seconds
      ? `:${String(minutes).padStart(2, '0')}${seconds ? `:${String(seconds).padStart(2, '0')}` : ''}`
      : '';
  return {
    hostileMultiplier: `×${config.hostilePriceNumerator / config.hostilePriceDenominator}`,
    utcOffset: `UTC${offset < 0 ? '-' : '+'}${hours}${suffix}`,
    intimidationRealmName: getRealmConfig(config.intimidationRealm).name,
    preachRankName: SECT_RANKS[config.preachMinRank].name,
  };
}
export const SECT_RULE_LABELS = getSectRuleLabels(SECT_CONFIG);
