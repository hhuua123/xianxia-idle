import type { SectId } from './player';
export type WorldCycleKind = 'alchemy_day' | 'spirit_tide' | 'tianchuan_fair';
export interface FairPurchases {
  cycleId: number;
  counts: Record<string, number>;
}
export interface TrialsState {
  /** 个人终身进度，不因叛门或重新入门重置。 */
  sectForbiddenFloor: number;
  wendingMaxFloor: number;
  wendingLastRewardDay: number;
  swordArenaClearedSects: SectId[];
  dajinPortalReady: boolean;
}
