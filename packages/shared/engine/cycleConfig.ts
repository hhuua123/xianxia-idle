import { isItemForSale } from './shopAvailability';
import file from '../config/cycles.json';
import { deepFreeze } from './configValidate';
import { getItemConfig } from './itemConfig';
import { getGongfaSource } from './gongfaConfig';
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
    c.order.length !== 3 ||
    new Set(c.order.map((e) => e.id)).size !== 3 ||
    !['alchemy_day', 'spirit_tide', 'tianchuan_fair'].every((id) =>
      c.order.some((e) => e.id === id && e.name && e.description),
    ) ||
    !Array.isArray(c.fairItems) ||
    !c.fairItems.length ||
    new Set(c.fairItems.map((e) => e.itemId)).size !== c.fairItems.length ||
    !c.fairItems.every(
      (e) =>
        (getItemConfig(e.itemId) || getGongfaSource(e.itemId)?.file === 'packages/shared/config/cycles.json') &&
        [e.price, e.limit, e.quantity].every(
          (n) => Number.isSafeInteger(n) && n > 0 && n < 1e6,
        ),
    )
  )
    throw new Error('[cycles.json] invalid cycle configuration');
  return deepFreeze(c);
}
// 历史限购次数仍按完整目录校验，暂停销售不影响旧存档合法性。
export const FAIR_ITEM_CATALOGUE = validateCycleFile(file).fairItems;
export const CYCLE_CONFIG = validateCycleFile({
  ...file,
  fairItems: FAIR_ITEM_CATALOGUE.filter((g) => isItemForSale(g.itemId)),
});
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
export function getNextFairYears(age: number) {
  const s = getWorldCycleStatus(age);
  if (s.type === 'tianchuan_fair') return 0;
  let id = s.cycleId;
  while (CYCLE_CONFIG.order[id % CYCLE_CONFIG.order.length].id !== 'tianchuan_fair') id++;
  return (
    id * CYCLE_CONFIG.periodYears +
    CYCLE_CONFIG.calmYears -
    gameAgeSeconds(age) / TIME.realSecondsPerGameYear
  );
}
