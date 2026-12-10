import { normalizePets } from './petState';
import type { PlayerState } from '../types/player';
import type { StaminaState } from '../types/map';
import { MAP_CONFIG } from './mapConfig';
import { SECT_CONFIG } from './sectConfig';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction } from './action';
import { rolloverSystemDay } from './systemEffects';
export function getMapDayKey(epochSeconds: number) {
  if (!Number.isSafeInteger(epochSeconds) || epochSeconds < 0)
    throw new Error('[stamina] invalid epoch');
  const day = Math.floor(
    (epochSeconds + SECT_CONFIG.dayUtcOffsetSeconds) / SECT_CONFIG.dailySeconds,
  );
  if (day > 0xffffffff) throw new Error('[stamina] day overflow');
  return day;
}
/**
 * 精力加成预留接口：精力丹、称号等系统接入后在这里汇总，返回额外的每日上限。
 * 目前没有任何加成来源，恒为 0。
 */
export function getStaminaBonus(_state: PlayerState): number {
  return 0;
}
/** 每日精力随境界提高，储蓄上限为若干天份；均为整数。 */
export function getStaminaLimits(state: PlayerState) {
  const c = MAP_CONFIG.stamina;
  const dailyMax = (c.dailyMaxByRealm[state.realm.realmId] ?? c.dailyMaxByRealm.mortal) + getStaminaBonus(state);
  return { dailyMax, reserveMax: dailyMax * c.reserveDays };
}
export function validStaminaState(s: StaminaState): boolean {
  return (
    !!s &&
    Number.isSafeInteger(s.dailyMax) &&
    s.dailyMax >= 1 &&
    Number.isSafeInteger(s.reserveMax) &&
    s.reserveMax >= 0 &&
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
/** 首次只锚定日序号；以后累计跨过的完整日，每日结余各自取整，幂等且不信任角色年龄。
 *  上限随境界变化：结余按旧上限计算，入账后换成当前境界的新上限；同日内境界变化也会同步上限。 */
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
  const prev = state.stamina,
    limits = getStaminaLimits(state);
  if (currentDayKey <= prev.lastResetDayKey) {
    if (prev.dailyMax === limits.dailyMax && prev.reserveMax === limits.reserveMax) {
      if (state.system || prev.lastResetDayKey < 0) return state;
      // 旧存档首次进入系统：按当日计数开账，不必等到次日重置。
      const opened = clonePlayerState(state);
      opened.system = rolloverSystemDay(opened, prev.lastResetDayKey);
      return opened;
    }
    const synced = clonePlayerState(state);
    if (!synced.system && prev.lastResetDayKey >= 0) synced.system = rolloverSystemDay(synced, prev.lastResetDayKey);
    synced.stamina = {
      ...prev,
      ...limits,
      current: Math.min(prev.current, limits.dailyMax),
      reserve: Math.min(prev.reserve, limits.reserveMax),
    };
    return synced;
  }
  const next = clonePlayerState(state);
  next.stamina.dailyMax = limits.dailyMax;
  next.stamina.reserveMax = limits.reserveMax;
  if (prev.lastResetDayKey >= 0) {
    const days = currentDayKey - prev.lastResetDayKey,
      c = MAP_CONFIG.stamina;
    const carry =
      Math.floor((prev.current * c.carryNumerator) / c.carryDenominator) +
      (days - 1) * Math.floor((prev.dailyMax * c.carryNumerator) / c.carryDenominator);
    next.stamina.reserve = Math.min(limits.reserveMax, prev.reserve + carry);
    next.stamina.current = limits.dailyMax;
    next.mapProgress.dailyRunsByRealm = {};
    next.mapProgress.dailySweepsByRealm = {};
    next.trials.wendingDailyFloor=0;next.trials.wendingDayKey=currentDayKey;
  } else {
    next.stamina.current = limits.dailyMax;
    next.stamina.reserve = Math.min(prev.reserve, limits.reserveMax);
  }
  next.stamina.lastResetDayKey = currentDayKey;
  next.system = rolloverSystemDay(next, currentDayKey);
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
