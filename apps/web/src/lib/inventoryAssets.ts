import { getGongfaByBook, type ItemConfig } from '@xianxia/shared';
import { resolveGongfaArtwork } from './gongfaAssets';

// 仅功法书册有同版高清封面，其他物品在各个尺寸、各个场景均使用登记图。
export function getInventoryArtwork(item: ItemConfig): string {
  const skill = getGongfaByBook(item.id);
  return skill ? resolveGongfaArtwork(skill.id, 'main')?.src ?? item.icon : item.icon;
}
