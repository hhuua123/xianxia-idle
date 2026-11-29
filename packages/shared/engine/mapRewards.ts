import type { PlayerState } from '../types/player';
import type { MapReward } from '../types/map';
import { clonePlayerState } from './state';
import { addItem, validInventoryState } from './inventory';
import { unitsToMicros } from './precision';
import { rejectAction, succeedAction } from './action';
/** 所有掉落/宝箱/奇遇/NPC收益只走此事务；背包满或溢出时整笔回滚。 */
export function grantMapReward(state: PlayerState, reward: MapReward) {
  if (
    !validInventoryState(state) ||
    !Number.isSafeInteger(reward.spiritStones) ||
    reward.spiritStones < 0 ||
    !Number.isSafeInteger(state.resources.spiritStone) ||
    state.resources.spiritStone < 0
  )
    return rejectAction(state, 'invalid_reward');
  const balance = state.resources.spiritStone + unitsToMicros(reward.spiritStones);
  if (!Number.isSafeInteger(balance)) return rejectAction(state, 'resource_overflow');
  let next = clonePlayerState(state);
  for (const item of reward.items) {
    const result = addItem(next, item.itemId, item.quantity);
    if (!result.ok) return rejectAction(state, result.reason);
    next = result.nextState;
  }
  next.resources.spiritStone = balance;
  return succeedAction(next, {
    reward: { spiritStones: reward.spiritStones, items: reward.items.map((i) => ({ ...i })) },
  });
}
