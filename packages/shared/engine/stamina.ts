import { normalizePets } from './petState';
import type { PlayerState } from '../types/player';
import type { StaminaState } from '../types/map';
import { MAP_CONFIG } from './mapConfig';
import { SECT_CONFIG } from './sectConfig';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction } from './action';
export function getMapDayKey(epochSeconds: number) {
  if (!Number.isSafeInteger(epochSeconds) || epochSeconds < 0)
    throw new Error('[stamina] invalid epoch');
  const day = Math.floor(
    (epochSeconds + SECT_CONFIG.dayUtcOffsetSeconds) / SECT_CONFIG.dailySeconds,
  );
  if (day > 0xffffffff) throw new Error('[stamina] day overflow');
  return day;
}
export function validStaminaState(s: StaminaState): boolean {
  return (
    !!s &&
    s.dailyMax === MAP_CONFIG.stamina.dailyMax &&
    s.reserveMax === MAP_CONFIG.stamina.reserveMax &&
    Number.isSafeInteger(s.current) &&
    s.current >= 0 &&
    s.current <= s.dailyMax &&
    Number.isSafeInteger(s.reserve) &&
    s.reserve >= 0 &&
    s.reserve <= s.reserveMax &&
    Number.isSafeInteger(s.lastResetDayKey) &&
    s.lastResetDayKey >= -1 &&
    s.lastResetDayKey <= 0xffffffff
  );
}
/** 首次只锚定日序号；以后累计跨过的完整日，每日结余各自取整，幂等且不信任角色年龄。 */
export function applyDailyStaminaReset(
  state: PlayerState,
  currentDayKey: number,
): PlayerState {
  if (
    !validStaminaState(state.stamina) ||
    !Number.isSafeInteger(currentDayKey) ||
    currentDayKey < 0 ||
    currentDayKey > 0xffffffff
  )
    throw new Error('[stamina] invalid reset');
  const prev = state.stamina;
  if (currentDayKey <= prev.lastResetDayKey) return state;
  const next = clonePlayerState(state);
  if (prev.lastResetDayKey >= 0) {
    const days = currentDayKey - prev.lastResetDayKey,
      c = MAP_CONFIG.stamina;
    const carry =
      Math.floor((prev.current * c.carryNumerator) / c.carryDenominator) +
      (days - 1) * Math.floor((c.dailyMax * c.carryNumerator) / c.carryDenominator);
    next.stamina.reserve = Math.min(prev.reserveMax, prev.reserve + carry);
    next.stamina.current = prev.dailyMax;
    next.mapProgress.dailyRunsByRealm = {};
  }
  next.stamina.lastResetDayKey = currentDayKey;
  return normalizePets(next, false);
}
export function consumeStamina(state: PlayerState, cost: number) {
  if (!validStaminaState(state.stamina) || !Number.isSafeInteger(cost) || cost < 0)
    return rejectAction(state, 'invalid_stamina_cost');
  if (cost > state.stamina.current + state.stamina.reserve)
    return rejectAction(state, 'insufficient_stamina');
  const next = clonePlayerState(state),
    today = Math.min(next.stamina.current, cost);
  next.stamina.current -= today;
  next.stamina.reserve -= cost - today;
  return succeedAction(next, { todaySpent: today, reserveSpent: cost - today });
}
