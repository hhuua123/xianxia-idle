import { ITEMS, getItemConfig, puppetRules, type ItemGroup } from '@xianxia/shared';

// 纳戒按用途陈列。物品自身的 category 仍用于服用、研习、出售等规则。
export const inventoryCategories = [
  { id: 'equipment', name: '装备', icon: getItemConfig('starter_1_armor')!.icon },
  { id: 'pill', name: '丹药', icon: getItemConfig('pojing_pill_4')!.icon },
  { id: 'manual', name: '功法', icon: '/assets/ui/manual_book.png' },
  { id: 'mifa', name: '秘法', icon: getItemConfig('mifa_sun_1')!.icon },
  { id: 'blueprint', name: '图纸', icon: getItemConfig(puppetRules.drawing.itemId)!.icon },
  { id: 'pet', name: '灵兽', icon: '/assets/pets/v3/emblem-wolf.png' },
  { id: 'material', name: '材料', icon: getItemConfig('lingcao_1')!.icon },
  { id: 'misc', name: '道具', icon: getItemConfig('sack_1')!.icon },
] as const;

export type InventoryCategory = ItemGroup;
const placements = new Map(ITEMS.map(({id,group,purpose}) => [id, {category:group, purpose}]));
export const inventoryPlacement = (itemId: string) => placements.get(itemId);

export const inventoryPurposes = new Map<InventoryCategory, Set<string>>();
for (const { category, purpose } of placements.values()) {
  if (!purpose) continue;
  if (!inventoryPurposes.has(category)) inventoryPurposes.set(category, new Set());
  inventoryPurposes.get(category)!.add(purpose);
}
