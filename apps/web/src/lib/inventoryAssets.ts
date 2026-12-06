import { getGearConfig, getGongfaByBook, type ItemConfig } from '@xianxia/shared';
import { resolveGongfaArtwork } from './gongfaAssets';

const gearArtwork = {
  armor: 'detail_armor.webp',
  helm: 'detail_helm.webp',
  ring: 'detail_ring.webp',
  boots: 'detail_boots.webp',
  necklace: 'detail_necklace.webp',
  weapon: undefined,
};
const swordArtworkIds = new Set(['gift_sword', 'baiyushan_blade', 'zixiaodi_blade']);

export function getInventoryArtwork(item: ItemConfig): string {
  // 已交付专属图标的物品，详情与列表使用同一素材，避免回退到通用装备图或丹药瓶。
  if (item.icon.startsWith('/assets/icons/items/')) return item.icon;
  const skill = getGongfaByBook(item.id);
  if (skill) return resolveGongfaArtwork(skill.id, 'main')?.src ?? item.icon;
  if (swordArtworkIds.has(item.id)) return '/assets/inventory/qinglan_sword.webp';
  const gear = getGearConfig(item.id);
  const image = gear
    ? gearArtwork[gear.slot]
    : item.category === 'pill'
      ? 'detail_pill.webp'
      : ['refined_iron'].includes(item.id)
        ? 'detail_ore.webp'
        : item.id === 'dajin_token'
          ? 'detail_curio.webp'
          : undefined;
  return image ? `/assets/inventory/${image}` : item.icon;
}
