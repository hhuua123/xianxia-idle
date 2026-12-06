/**
 * 宗门大比的展示模型：只读引擎记录，派生出对阵、轮次、榜单与播放进度。
 * 不做任何结算；播放进度只存本机，丢失时最多从头再看一遍。
 */
import {
  SECT_TOURNAMENT_CONFIG,
  TOURNAMENT_PLAYER,
  getRosterNpc,
  getSectConfig,
  getTournamentMatches,
  getTournamentRewardBand,
  getTournamentUpsets,
  type SectId,
  type TournamentMatch,
  type TournamentRecord,
  type TournamentScope,
  type TournamentTrack,
} from '@xianxia/shared';
import { formatRealmNode } from '../../lib/realmPresentation';

export const TRACK_NAMES: Record<TournamentTrack, string> = { qi: '练气场', foundation: '筑基场', jindan: '金丹场' };
export const SCOPE_NAMES: Record<TournamentScope, string> = {
  sect: SECT_TOURNAMENT_CONFIG.scopes.sect.name,
  chuanguo: SECT_TOURNAMENT_CONFIG.scopes.chuanguo.name,
};

export interface EntrantView {
  slot: number;
  id: string;
  name: string;
  isPlayer: boolean;
  sectId: SectId;
  sectName: string;
  sectBadge: string;
  avatar?: string;
  realm: string;
  style?: string;
  power: number;
}

export function describeEntrant(record: TournamentRecord, slot: number): EntrantView {
  const id = record.entrants[slot];
  const power = record.powers[slot];
  if (id === TOURNAMENT_PLAYER) {
    const sect = getSectConfig(record.sectId)!;
    return {
      slot, id, name: '你', isPlayer: true, sectId: record.sectId, sectName: sect.name, sectBadge: sect.badge,
      avatar: record.playerUnit.portrait, realm: TRACK_NAMES[record.track].replace('场', ''), power,
    };
  }
  const npc = getRosterNpc(id)!;
  const sect = getSectConfig(npc.sectId)!;
  return {
    slot, id, name: npc.name, isPlayer: false, sectId: npc.sectId, sectName: sect.name, sectBadge: sect.badge,
    avatar: npc.avatar, realm: formatRealmNode(npc.realm), style: npc.style.name, power,
  };
}

/** 轮次名：64 强 … 半决赛、决赛 */
export function roundName(size: number, round: number): string {
  const remaining = size / 2 ** round;
  return remaining === 2 ? '决赛' : remaining === 4 ? '半决赛' : `${remaining} 强`;
}
export const roundCount = (size: number) => Math.log2(size);

export function matchesByRound(record: TournamentRecord): TournamentMatch[][] {
  const rounds: TournamentMatch[][] = Array.from({ length: roundCount(record.entrants.length) }, () => []);
  for (const match of getTournamentMatches(record)) rounds[match.round].push(match);
  return rounds;
}

export const playerSlotOf = (record: TournamentRecord) => record.entrants.indexOf(TOURNAMENT_PLAYER);

/** 玩家在某轮的对局（季军赛与决赛同轮，玩家至多出现在其一）。 */
export function playerMatchIn(record: TournamentRecord, round: number): TournamentMatch | undefined {
  const slot = playerSlotOf(record);
  return matchesByRound(record)[round]?.find((m) => m.slots.includes(slot));
}

/** 玩家止步的轮次（被淘汰的那一轮）；夺冠或打到季军赛则为最后一轮。 */
export function playerExitRound(record: TournamentRecord): number {
  const slot = playerSlotOf(record);
  const loss = getTournamentMatches(record).find((m) => m.loser === slot && !m.bronze);
  return loss ? loss.round : roundCount(record.entrants.length) - 1;
}

export function exitLabel(record: TournamentRecord): string {
  const size = record.entrants.length;
  if (record.playerRank === 1) return '夺魁';
  if (record.playerRank <= 4) return `第 ${record.playerRank} 名`;
  const round = playerExitRound(record);
  return `止步${roundName(size, round).replace(' ', '')}`;
}

export function rewardBandLabel(record: TournamentRecord): string {
  const band = getTournamentRewardBand(record.playerRank, record.entrants.length);
  return band.id === 'top10' ? '前十' : band.name;
}

export function upsetsIn(record: TournamentRecord, round: number) {
  return getTournamentUpsets(record, round);
}

export function topTen(record: TournamentRecord): EntrantView[] {
  return record.ranking.slice(0, 10).map((slot) => describeEntrant(record, slot));
}

/** 宗门日序号 → 「12 月 6 日」（日序号按 UTC+8 切日，取 UTC 日历即为当地日期）。 */
export function dayLabel(dayKey: number): string {
  const date = new Date(dayKey * 86400 * 1000);
  return `${date.getUTCMonth() + 1} 月 ${date.getUTCDate()} 日`;
}

// ---------- 播放进度（本机） ----------

/** 已播完的轮数：0 = 刚抽完签；等于总轮数 = 已到颁奖 */
export interface PlaybackProgress {
  drawn: boolean;
  resolvedRounds: number;
  /** 当前轮玩家对局已打完（其余对局尚未揭晓） */
  playerDone: boolean;
}
const key = (record: TournamentRecord) => `xianxia:tournament:${record.scope}:${record.dayKey}:${record.seed[0]}`;
const FRESH: PlaybackProgress = { drawn: false, resolvedRounds: 0, playerDone: false };

export function readProgress(record: TournamentRecord): PlaybackProgress {
  try {
    const saved = JSON.parse(localStorage.getItem(key(record)) ?? 'null') as PlaybackProgress | null;
    const total = roundCount(record.entrants.length);
    if (saved && Number.isInteger(saved.resolvedRounds) && saved.resolvedRounds >= 0 && saved.resolvedRounds <= total)
      return { drawn: !!saved.drawn, resolvedRounds: saved.resolvedRounds, playerDone: !!saved.playerDone };
  } catch {
    // 进度只是观看便利，读不到就从头播放。
  }
  return FRESH;
}
export function writeProgress(record: TournamentRecord, progress: PlaybackProgress) {
  try {
    localStorage.setItem(key(record), JSON.stringify(progress));
  } catch {
    /* optional */
  }
}
export const isFinished = (record: TournamentRecord, progress: PlaybackProgress) =>
  progress.resolvedRounds >= roundCount(record.entrants.length);
