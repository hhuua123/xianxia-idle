import type { PlayerState } from '../types/player';
import { SECT_IDS } from '../types/player';
import { CYCLE_CONFIG, getWorldCycleStatus } from './cycleConfig';
import { getGongfaSource } from './gongfaConfig';
import { TRIAL_CONFIG } from './trialConfig';
export function createInitialFairPurchases() {
  return { cycleId: -1, counts: {} as Record<string, number> };
}
export function createInitialTrials() {
  return {
    sectForbiddenFloor: 0,
    wendingMaxFloor: 0,
    wendingLastRewardDay: -1,
    swordArenaClearedSects: [],
    dajinPortalReady: false,
  } as PlayerState['trials'];
}
export function validEventState(p: PlayerState) {
  try {
    const f = p.fairPurchases,
      t = p.trials,
      int = (n: number, min = 0) => Number.isSafeInteger(n) && n >= min;
    return (
      !!f &&
      int(f.cycleId, -1) &&
      f.cycleId <= getWorldCycleStatus(p.age).cycleId &&
      (f.cycleId === -1 ||
        CYCLE_CONFIG.order[f.cycleId % CYCLE_CONFIG.order.length].id === 'tianchuan_fair') &&
      !!f.counts &&
      typeof f.counts === 'object' &&
      !Array.isArray(f.counts) &&
      Object.entries(f.counts).every(([id, n]) => {
        const def = CYCLE_CONFIG.fairItems.find((g) => (getGongfaSource(g.itemId)?.legacyItemId ?? g.itemId) === id);
        return !!def && int(n) && n <= def.limit;
      }) &&
      (f.cycleId !== -1 || !Object.keys(f.counts).length) &&
      !!t &&
      int(t.sectForbiddenFloor) &&
      t.sectForbiddenFloor <= TRIAL_CONFIG.forbidden.floors.length &&
      int(t.wendingMaxFloor) &&
      t.wendingMaxFloor <= TRIAL_CONFIG.tower.floors.length &&
      int(t.wendingLastRewardDay, -1) &&
      t.wendingLastRewardDay <= p.stamina.lastResetDayKey &&
      Array.isArray(t.swordArenaClearedSects) &&
      new Set(t.swordArenaClearedSects).size === t.swordArenaClearedSects.length &&
      t.swordArenaClearedSects.every((id) => SECT_IDS.includes(id)) &&
      typeof t.dajinPortalReady === 'boolean' &&
      (!t.dajinPortalReady || t.wendingMaxFloor >= TRIAL_CONFIG.portal.requiredTowerFloor)
    );
  } catch {
    return false;
  }
}
