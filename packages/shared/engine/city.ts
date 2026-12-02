import { CULTIVATION_SOURCE_PAUSED, isInsightPillPaused } from './cultivationPolicy';
import type { PlayerState, SectId } from '../types/player';
import type { MapReward } from '../types/map';
import { MAP_CONFIG } from './mapConfig';
import { validMapState } from './mapState';
import { grantMapReward } from './mapRewards';
import { clonePlayerState } from './state';
import { appeaseSectHostility, validSectState } from './sect';
import { unitsToMicros } from './precision';
import { rejectAction, succeedAction } from './action';
export function getDailyWanderer(state: PlayerState) {
  const day = state.stamina.lastResetDayKey;
  return day >= 0 ? MAP_CONFIG.wanderers[day % MAP_CONFIG.wanderers.length] : undefined;
}
function purchase(state: PlayerState, itemId: string, price: number) {
  if (isInsightPillPaused(state, itemId)) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (
    !Number.isSafeInteger(state.resources.spiritStone) ||
    state.resources.spiritStone < unitsToMicros(price)
  )
    return rejectAction(state, 'insufficient_currency');
  const next = clonePlayerState(state);
  next.resources.spiritStone -= unitsToMicros(price);
  const reward: MapReward = { spiritStones: 0, items: [{ itemId, quantity: 1 }] },
    grant = grantMapReward(next, reward);
  return grant.ok
    ? succeedAction(grant.nextState, { text: '钱货两讫，所购已入纳戒。', reward })
    : rejectAction(state, grant.reason);
}
export function buyCityItem(state: PlayerState, itemId: string) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  if (state.mapProgress.currentRoomId !== 'market')
    return rejectAction(state, 'wrong_city_room');
  const item = MAP_CONFIG.cityShop.find((g) => g.itemId === itemId);
  if (!item) return rejectAction(state, 'city_item_missing');
  return purchase(state, item.itemId, item.price);
}
export function claimWandererGift(state: PlayerState) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  const guest = getDailyWanderer(state);
  if (!guest || guest.roomId !== state.mapProgress.currentRoomId)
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
export function buyWandererTrade(state: PlayerState) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  const guest = getDailyWanderer(state);
  if (!guest || guest.roomId !== state.mapProgress.currentRoomId)
    return rejectAction(state, 'wanderer_not_here');
  if (state.mapProgress.wandererTradeDay === state.stamina.lastResetDayKey)
    return rejectAction(state, 'wanderer_trade_exhausted');
  const bought = purchase(state, guest.trade.itemId, guest.trade.price);
  if (!bought.ok) return bought;
  bought.nextState.mapProgress.wandererTradeDay = state.stamina.lastResetDayKey;
  return bought;
}
export function appeaseCitySect(
  state: PlayerState,
  sectId: SectId,
  method: 'compensation' | 'intimidation',
) {
  if (!validMapState(state) || !validSectState(state.sect))
    return rejectAction(state, 'invalid_map_state');
  if (state.mapProgress.currentRoomId !== 'gate') return rejectAction(state, 'wrong_city_room');
  return appeaseSectHostility(state, sectId, method);
}
