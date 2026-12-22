import type { SectId } from './player';
import type {MapReward} from './map';
export interface XuanluReceipt {
  source:'xuanlu';actionId:number;kind:'challenge'|'sweep';floor:number;won:boolean;
  dayKey:number;reward:MapReward;staminaSpent:number;tokensSpent:number;
}
export interface XuanluState {
  version:1;maxFloor:number;actionId:number;sweepDay:number;lastReceipt:XuanluReceipt|null;
}
export type WorldCycleKind = 'alchemy_day' | 'spirit_tide';
export const ARENA_REALMS = ['qi', 'foundation', 'jindan'] as const;
export type ArenaRealm = typeof ARENA_REALMS[number];
/** 连破论剑：streak 为当前已连破人数，best 为历史最高，首通奖励按 best 判定。 */
export interface ArenaLadderRecord { streak: number; best: number }
export interface TrialsState {
  arenaLadder?: Partial<Record<ArenaRealm, ArenaLadderRecord>>;
  /** The original, undivided arena is kept separately for old commemorative titles. */
  arenaWins?: Partial<Record<ArenaRealm, SectId[]>>;
  /** New optional feature; historical saves default to no progress. */
  xuanlu?:XuanluState;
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
