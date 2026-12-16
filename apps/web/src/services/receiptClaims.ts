import { useLayoutEffect } from 'react';

// 同一份同步回执里，玄炉、问鼎碑、自动历练等页面会自己弹出战报；
// 页面登记已接手的回执，全局「天道回执」便不再重复弹出同一场战斗。
const claimed = new WeakSet<object>();

export function claimReceipt(value: unknown): void {
  if (value && typeof value === 'object') claimed.add(value);
}

export function isReceiptClaimed(value: unknown): boolean {
  return !!value && typeof value === 'object' && claimed.has(value);
}

// A receipt may outlive the scene, even if the player later returns to the
// same tab. This is presentation state only, never part of a save or request.
let scene = 0;
const background = new WeakSet<object>();
export function leaveBattleScene() { scene++; }
// 只在玩家明确开启连战时保留切后台途中的回执。真正离开场景或换档仍使回执失效。
let autoBattles = 0;
export function useAutoBattle(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    autoBattles++;
    return () => { autoBattles--; };
  }, [active]);
}
export function hideBattleScene() {
  if (!autoBattles) leaveBattleScene();
}
export function currentBattleScene() { return scene; }
export function useBattleScene(key: string | boolean) {
  useLayoutEffect(() => leaveBattleScene, [key]);
}
export function backgroundReceipt(response: object) { background.add(response); }
export function isBackgroundReceipt(response: object) { return background.has(response); }
