import type { PlayerState } from '../types/player';
import { REALMS } from './config';
import { SECT_IDS } from '../types/player';
import { TRIAL_CONFIG } from './trialConfig';
import {validXuanluState} from './xuanluState';
export function createInitialTrials() {
  return {
    sectForbiddenFloor: 0,
    wendingMaxFloor: 0,
    wendingDailyFloor: 0,
    wendingDayKey: -1,
    wendingSweepDay: -1,
    wendingLastRewardDay: -1,
    swordArenaClearedSects: [],
    dajinPortalReady: false,
  } as PlayerState['trials'];
}
export function validEventState(p: PlayerState) {
  try {
    const t = p.trials,
      int = (n: number, min = 0) => Number.isSafeInteger(n) && n >= min;
    return (
      !!t &&
      validXuanluState(p) &&
      int(t.sectForbiddenFloor) &&
      t.sectForbiddenFloor <= TRIAL_CONFIG.forbidden.floors.length &&
      int(t.wendingMaxFloor) &&
      t.wendingMaxFloor <= TRIAL_CONFIG.tower.floors.length &&
      (t.wendingDayKey===undefined||int(t.wendingDayKey,-1)&&t.wendingDayKey<=p.stamina.lastResetDayKey) &&
      (t.wendingDailyFloor===undefined||int(t.wendingDailyFloor)&&t.wendingDailyFloor<=t.wendingMaxFloor) &&
      (t.wendingSweepDay===undefined||int(t.wendingSweepDay,-1)&&t.wendingSweepDay<=p.stamina.lastResetDayKey) &&
      int(t.wendingLastRewardDay, -1) &&
      t.wendingLastRewardDay <= p.stamina.lastResetDayKey &&
      Array.isArray(t.swordArenaClearedSects) &&
      new Set(t.swordArenaClearedSects).size === t.swordArenaClearedSects.length &&
      t.swordArenaClearedSects.every((id) => SECT_IDS.includes(id)) &&
      (t.arenaWins === undefined || (t.arenaWins && typeof t.arenaWins === 'object' &&
        !Array.isArray(t.arenaWins) && Object.entries(t.arenaWins).every(([realm, wins]) =>
          TRIAL_CONFIG.arena.stages.some(s => s.realmId === realm) && Array.isArray(wins) &&
          new Set(wins).size === wins.length && wins.every(id => SECT_IDS.includes(id))))) &&
      (t.arenaLadder === undefined || (t.arenaLadder && typeof t.arenaLadder === 'object' &&
        !Array.isArray(t.arenaLadder) && Object.entries(t.arenaLadder).every(([realm, r]) =>
          TRIAL_CONFIG.arena.stages.some(s => s.realmId === realm) && !!r && int(r.streak) &&
          int(r.best) && r.streak <= r.best && r.best <= TRIAL_CONFIG.arena.ladder.limit &&
          REALMS.findIndex(x => x.id === p.realm.realmId) >= REALMS.findIndex(x => x.id === realm)))) &&
      TRIAL_CONFIG.arena.stages.every(s => {
        const wins = t.arenaWins?.[s.realmId]?.length ?? 0;
        const title = p.unlockedTitleIds.includes(s.title);
        if (!wins) return !title;
        const difference = REALMS.findIndex(r => r.id === p.realm.realmId) - REALMS.findIndex(r => r.id === s.realmId);
        if (difference < 0) return false;
        if (wins < SECT_IDS.length) return !title;
        // Earlier titles are retained. Finishing a lower tier after promotion grants loot only.
        return difference > 0 || title;
      }) &&
      typeof t.dajinPortalReady === 'boolean' &&
      (!t.dajinPortalReady || t.wendingMaxFloor >= TRIAL_CONFIG.portal.requiredTowerFloor)
    );
  } catch {
    return false;
  }
}
