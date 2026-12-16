import type { PlayerState } from '../types/player';
import { RENOWN_RANKS } from '../config/renown';

/** 仅在结算副本上调用，保持大厅与宗门的存档字段同步。 */
export function grantRenown(next: PlayerState, amount: number): boolean {
  if (
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    !Number.isSafeInteger(next.reputation + amount) ||
    !Number.isSafeInteger(next.sect.reputation + amount)
  )
    return false;
  if (amount) {
    next.reputation += amount;
    next.sect.reputation = next.reputation;
  }
  return true;
}
export function hasTitle(p: PlayerState, id: string) {
  const rank = RENOWN_RANKS.find((r) => r.title === id);
  return rank ? rank.at > 0 && p.reputation >= rank.at : p.unlockedTitleIds.includes(id);
}
