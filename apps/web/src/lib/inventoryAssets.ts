import { getGearConfig, type ItemConfig } from '@xianxia/shared';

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
  if (swordArtworkIds.has(item.id)) return '/assets/inventory/qinglan_sword.webp';
  const gear = getGearConfig(item.id);
  const image = gear
    ? gearArtwork[gear.slot]
    : item.category === 'pill'
      ? 'detail_pill.webp'
      : ['ore_fragment', 'refined_iron'].includes(item.id)
        ? 'detail_ore.webp'
        : item.id === 'dajin_token'
          ? 'detail_curio.webp'
          : undefined;
  return image ? `/assets/inventory/${image}` : item.icon;
}
