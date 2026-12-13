/** 单笔购买的份数上限。礼包按份计，库存按实际发放件数计。 */
export const PURCHASE_LIMIT = 1000;

export function validPurchaseQuantity(quantity: number) {
  return Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= PURCHASE_LIMIT;
}
