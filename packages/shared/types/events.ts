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
  /** 按权威自然日重置的爬塔进度；缺省旧档视为今日0层。 */
  wendingDailyFloor?: number;
  wendingDayKey?: number;
  wendingSweepDay?: number;
  wendingLastRewardDay: number;
  swordArenaClearedSects: SectId[];
  dajinPortalReady: boolean;
}
