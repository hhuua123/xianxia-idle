import file from '../config/shopAvailability.json';

const suspended = new Set<string>(file.suspendedItemIds);

/** 暂时下架的物品不再出售或兑换；保留物品定义和旧库存。丹纹品随普通品下架。 */
export function isItemForSale(itemId: string): boolean {
  const base = itemId.endsWith(':patterned')
    ? itemId.slice(0, -':patterned'.length)
    : itemId;
  return !suspended.has(base);
}
