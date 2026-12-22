import file from '../config/cycles.json';
import { deepFreeze } from './configValidate';
import { TIME } from './config';
import type { WorldCycleKind } from '../types/events';
export type CycleConfig = Omit<typeof file, 'order'> & {
  order: { id: WorldCycleKind; name: string; description: string }[];
};
export function validateCycleFile(raw: unknown): Readonly<CycleConfig> {
  const c = raw as CycleConfig;
  if (
    !c ||
    c.periodYears !== 12 ||
    c.calmYears !== 9 ||
    c.alchemyPatternedBonus !== 0.15 ||
    c.spiritTideMultiplier !== 2 ||
    !Array.isArray(c.order) ||
    c.order.length !== 2 ||
    !['alchemy_day', 'spirit_tide'].every((id, i) =>
      c.order[i]?.id === id && c.order[i].name && c.order[i].description,
    )
  )
    throw new Error('[cycles.json] invalid cycle configuration');
  return deepFreeze(c);
}
export const CYCLE_CONFIG = validateCycleFile(file);
/** 消除整数秒推演累计年龄的浮点尘埃；不把真实的分数秒提前到下一周期。 */
export function gameAgeSeconds(years: number) {
  const seconds = years * TIME.realSecondsPerGameYear;
  if (
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    seconds > Number.MAX_SAFE_INTEGER - CYCLE_CONFIG.periodYears * TIME.realSecondsPerGameYear
  )
    throw new Error('[cycle] invalid game age');
  return Math.abs(seconds - Math.round(seconds)) < 1e-6 ? Math.round(seconds) : seconds;
}
export function getWorldCycleStatus(gameAgeYears: number) {
  const seconds = gameAgeSeconds(gameAgeYears),
    period = CYCLE_CONFIG.periodYears * TIME.realSecondsPerGameYear,
    calm = CYCLE_CONFIG.calmYears * TIME.realSecondsPerGameYear;
  const cycleId = Math.floor(seconds / period),
    elapsed = seconds - cycleId * period,
    event = CYCLE_CONFIG.order[cycleId % CYCLE_CONFIG.order.length],
    active = elapsed >= calm;
  const remainingYears = ((active ? period : calm) - elapsed) / TIME.realSecondsPerGameYear;
  const nextEvent = active
    ? CYCLE_CONFIG.order[(cycleId + 1) % CYCLE_CONFIG.order.length]
    : event;
  return {
    type: active ? event.id : ('calm' as const),
    cycleId,
    remainingYears,
    event,
    nextEvent,
    untilNextEventYears: active ? remainingYears + CYCLE_CONFIG.calmYears : remainingYears,
  };
}
