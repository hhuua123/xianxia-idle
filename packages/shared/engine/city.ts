import { validPurchaseQuantity } from './purchase';
import { moduleUnlocked } from './guide';
import { CULTIVATION_SOURCE_PAUSED, isInsightPillPaused } from './cultivationPolicy';
import { isItemForSale } from './shopAvailability';
import type { PlayerState, SectId } from '../types/player';
import type { MapReward } from '../types/map';
import { MAP_CONFIG } from './mapConfig';
import { validMapState } from './mapState';
import { grantMapReward } from './mapRewards';
import { clonePlayerState } from './state';
import { appeaseSectHostility, validSectState } from './sect';
import { unitsToMicros } from './precision';
import { rejectAction, succeedAction } from './action';
import { getGongfaSource, matchesGongfaOffer, SKILL_SYSTEM_VERSION, type GongfaOfferQuote } from './gongfaConfig';
export function getDailyWanderer(state: PlayerState) {
  const day = state.stamina.lastResetDayKey;
  return day >= 0 ? MAP_CONFIG.wanderers[day % MAP_CONFIG.wanderers.length] : undefined;
}
function purchase(state: PlayerState, itemId: string, unitPrice: number, quantity = 1) {
  if (!validPurchaseQuantity(quantity)) return rejectAction(state, 'invalid_quantity');
  const total = unitsToMicros(unitPrice) * quantity;
  if (!Number.isSafeInteger(total)) return rejectAction(state, 'invalid_quantity');
  if (!isItemForSale(itemId)) return rejectAction(state, 'unknown_goods');
  if (isInsightPillPaused(state, itemId)) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (
    !Number.isSafeInteger(state.resources.spiritStone) ||
    state.resources.spiritStone < total
  )
    return rejectAction(state, 'insufficient_currency');
  const next = clonePlayerState(state);
  next.resources.spiritStone -= total;
  const reward: MapReward = { spiritStones: 0, items: [{ itemId, quantity }] },
    grant = grantMapReward(next, reward);
  return grant.ok
    ? succeedAction(grant.nextState, { text: '钱货两讫，所购已入纳戒。', reward })
    : rejectAction(state, grant.reason);
}
export function buyCityItem(state: PlayerState, itemId: string, inheritance?: GongfaOfferQuote, quantity = 1) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  if (state.mapProgress.currentRoomId !== 'market' && !moduleUnlocked(state, 'market'))
    return rejectAction(state, 'wrong_city_room');
  const item = MAP_CONFIG.cityShop.find((g) => g.itemId === (inheritance?.offerId ?? itemId));
  if (!item) return rejectAction(state, 'city_item_missing');
  const offerId = item.itemId;
  if (!getGongfaSource(offerId)) return inheritance ? rejectAction(state, 'stale_skill_offer') : purchase(state, itemId, item.price, quantity);
  if (!inheritance || itemId !== inheritance.itemId || !matchesGongfaOffer(state, offerId, inheritance))
    return rejectAction(state, 'stale_skill_offer');
  const bought = purchase(state, itemId, item.price, quantity);
  return bought.ok ? succeedAction(bought.nextState, {
    ...bought.detail, ...inheritance, skillSystemVersion: SKILL_SYSTEM_VERSION, sourceClaimId: 'city/market',
  }) : bought;
}
export function claimWandererGift(state: PlayerState) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  const guest = getDailyWanderer(state);
  if (!guest || (guest.roomId !== state.mapProgress.currentRoomId && !moduleUnlocked(state, 'market')))
    return rejectAction(state, 'wanderer_not_here');
  if (state.mapProgress.wandererGiftDay === state.stamina.lastResetDayKey)
    return rejectAction(state, 'wanderer_already_claimed');
  const grant = grantMapReward(state, guest.reward);
  if (!grant.ok) return grant;
  grant.nextState.mapProgress.wandererGiftDay = state.stamina.lastResetDayKey;
  return succeedAction(grant.nextState, {
    text: `${guest.name}与你交换见闻，留下一份薄礼。`,
    reward: guest.reward,
  });
}
export function buyWandererTrade(state: PlayerState, inheritance?: GongfaOfferQuote) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  const guest = getDailyWanderer(state);
  if (!guest || (guest.roomId !== state.mapProgress.currentRoomId && !moduleUnlocked(state, 'market')))
    return rejectAction(state, 'wanderer_not_here');
  if (state.mapProgress.wandererTradeDay === state.stamina.lastResetDayKey)
    return rejectAction(state, 'wanderer_trade_exhausted');
  const offerId = guest.trade.itemId;
  const alternate = getGongfaSource(offerId);
  if (alternate ? !matchesGongfaOffer(state, offerId, inheritance) : !!inheritance)
    return rejectAction(state, 'stale_skill_offer');
  const bought = purchase(state, inheritance?.itemId ?? offerId, guest.trade.price);
  if (!bought.ok) return bought;
  bought.nextState.mapProgress.wandererTradeDay = state.stamina.lastResetDayKey;
  return inheritance ? succeedAction(bought.nextState, {
    ...bought.detail, ...inheritance, skillSystemVersion: SKILL_SYSTEM_VERSION,
    sourceClaimId: `wanderer/${guest.id}/${state.stamina.lastResetDayKey}`,
  }) : bought;
}
export function appeaseCitySect(
  state: PlayerState,
  sectId: SectId,
  method: 'compensation' | 'intimidation',
) {
  if (!validMapState(state) || !validSectState(state.sect))
    return rejectAction(state, 'invalid_map_state');
  if (state.mapProgress.currentRoomId !== 'gate' && !moduleUnlocked(state, 'market')) return rejectAction(state, 'wrong_city_room');
  return appeaseSectHostility(state, sectId, method);
}
