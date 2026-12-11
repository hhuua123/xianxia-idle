// 同一份同步回执里，玄炉、问鼎碑、自动历练等页面会自己弹出战报；
// 页面登记已接手的回执，全局「天道回执」便不再重复弹出同一场战斗。
const claimed = new WeakSet<object>();

export function claimReceipt(value: unknown): void {
  if (value && typeof value === 'object') claimed.add(value);
}

export function isReceiptClaimed(value: unknown): boolean {
  return !!value && typeof value === 'object' && claimed.has(value);
}
