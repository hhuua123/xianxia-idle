import { getRealmConfig, type PlayerState } from '@xianxia/shared';

const LAYERS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
export const realmLayerText = (layer: number) => `${LAYERS[layer] ?? layer}层`;
/** 仅格式化境界；教学境界无小层，未指定层数的门槛不虚构层数。 */
export function formatRealmNode(realm: Pick<PlayerState['realm'], 'realmId' | 'periodIndex'> & { layer?: number }): string {
  const config = getRealmConfig(realm.realmId);
  if (realm.realmId === 'mortal') return config.name;
  const period = config.periodNames[realm.periodIndex] ?? '';
  return `${config.name}${period}${realm.realmId === 'body' || realm.layer === undefined ? '' : realmLayerText(realm.layer)}`;
}
