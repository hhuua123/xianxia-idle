import { validPurchaseQuantity } from './purchase';
import { CULTIVATION_SOURCE_PAUSED, isInsightPillPaused } from './cultivationPolicy';
import type { PlayerState } from '../types/player';
import { CYCLE_CONFIG, getWorldCycleStatus } from './cycleConfig';
import { validEventState } from './eventState';
import { validInventoryState, addItem } from './inventory';
import { clonePlayerState } from './state';
import { unitsToMicros } from './precision';
import { rejectAction, succeedAction } from './action';
import { getGongfaSource, matchesGongfaOffer, SKILL_SYSTEM_VERSION, type GongfaOfferQuote } from './gongfaConfig';
export function buyTianchuanFairItem(state: PlayerState, itemId: string, inheritance?: GongfaOfferQuote, batches = 1) {
  if (!validPurchaseQuantity(batches)) return rejectAction(state, 'invalid_quantity');
  if (!validEventState(state) || !validInventoryState(state))
    return rejectAction(state, 'invalid_event_state');
  const status = getWorldCycleStatus(state.age),
    good = CYCLE_CONFIG.fairItems.find((g) => g.itemId === (inheritance?.offerId ?? itemId));
  if (status.type !== 'tianchuan_fair') return rejectAction(state, 'fair_not_open');
  if (!good) return rejectAction(state, 'unknown_fair_item');
  const alternate = getGongfaSource(good.itemId);
  if (alternate ? itemId !== inheritance?.itemId || !matchesGongfaOffer(state, good.itemId, inheritance) : !!inheritance)
    return rejectAction(state, 'stale_skill_offer');
  const counterKey = alternate?.legacyItemId ?? itemId;
  if (isInsightPillPaused(state, itemId)) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  const count =
    state.fairPurchases.cycleId === status.cycleId
      ? (state.fairPurchases.counts[counterKey] ?? 0)
      : 0;
  if (count + batches > good.limit) return rejectAction(state, 'fair_limit_reached');
  const price = unitsToMicros(good.price) * batches;
  if (!Number.isSafeInteger(state.resources.spiritStone) || state.resources.spiritStone < price)
    return rejectAction(state, 'insufficient_currency');
  const paid = clonePlayerState(state);
  paid.resources.spiritStone -= price;
  const added = addItem(paid, itemId, good.quantity * batches);
  if (!added.ok) return rejectAction(state, added.reason);
  added.nextState.fairPurchases = {
    cycleId: status.cycleId,
    counts: {
      ...(state.fairPurchases.cycleId === status.cycleId ? state.fairPurchases.counts : {}),
      [counterKey]: count + batches,
    },
  };
  return succeedAction(added.nextState, {
    itemId,
    quantity: good.quantity * batches,
    price,
    remaining: good.limit - count - batches,
    ...(inheritance ? { ...inheritance, skillSystemVersion: SKILL_SYSTEM_VERSION,
      sourceClaimId: `fair/${status.cycleId}` } : {}),
  });
}
