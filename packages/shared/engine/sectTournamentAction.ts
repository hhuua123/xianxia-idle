import { grantRenown } from './renown';
import { tournamentRenown } from '../config/renown';
/**
 * 宗门大比报名动作（设计稿 3.1）：报名即整场结算，结果写入 `sect.tournaments`。
 *
 * - 种子：由调用边界注入的私有动作种子按固定用途派生出大比种子后写入记录。
 *   记录会下发给客户端用于回放，派生值不暴露动作种子本身（keyed PRF）。
 * - 日序号只读 `sect.dayIndex`（服务端以权威时间推进），不采信客户端时间。
 * - 每个范围每天一次；川国练气 / 筑基须当日同场次内部大比前 8，
 *   且按资格场次参赛（期间突破境界仍打原场次，用当前属性出战）；金丹场直接报名。
 */
import type { BattleSeed } from '../types/combat';
import type { PlayerState } from '../types/player';
import { rejectAction, succeedAction, type GameActionResult } from './action';
import { isValidRngKeyPart, keyedUniform } from './prng';
import { validSectState } from './sect';
import {
  SECT_TOURNAMENT_CONFIG,
  getTournamentSize,
  getTournamentTrack,
  hasChuanguoQualification,
  requiresChuanguoQualification,
  runSectTournament,
  type TournamentScope,
  type TournamentTrack,
  type TournamentPrize,
} from './sectTournament';
import { clonePlayerState } from './state';
import { tournamentPrizeRows } from './tournamentPrizes';
import { addItem } from './inventory';
import { unitsToMicros } from './precision';
import { createPlayerTeam } from './stats';

/** 大比种子派生用途号（与其他模块的 nonce 互不相干：输入是一次性动作种子） */
const SEED_DOMAIN = 0x54524e00;

export function deriveTournamentSeed(seed: BattleSeed): readonly [number, number] {
  return [
    Math.floor(keyedUniform(seed.keyLow, seed.keyHigh, SEED_DOMAIN) * 2 ** 32),
    Math.floor(keyedUniform(seed.keyLow, seed.keyHigh, SEED_DOMAIN + 1) * 2 ** 32),
  ];
}

export type TournamentEntryBlock =
  | 'invalid_sect_state'
  | 'not_in_sect'
  | 'tournament_track_unavailable'
  | 'tournament_already_entered'
  | 'chuanguo_not_qualified';

/** 报名前置检查（界面与动作共用）。 */
export function getTournamentEntryPlan(
  state: PlayerState,
  scope: TournamentScope,
  track: TournamentTrack,
): { ok: true } | { ok: false; reason: TournamentEntryBlock } {
  if (!validSectState(state.sect)) return { ok: false, reason: 'invalid_sect_state' };
  const sectId = state.sect.currentSectId;
  if (!sectId) return { ok: false, reason: 'not_in_sect' };
  if (!getTournamentSize(scope, track)) return { ok: false, reason: 'tournament_track_unavailable' };
  const dayKey = state.sect.dayIndex;
  const records = state.sect.tournaments ?? {};
  if (records[scope]?.dayKey === dayKey) return { ok: false, reason: 'tournament_already_entered' };
  const current = getTournamentTrack(state.realm.realmId);
  if (scope === 'chuanguo' && requiresChuanguoQualification(track)) {
    const sectRecord = records.sect;
    if (!hasChuanguoQualification(sectRecord, track, dayKey) || sectRecord!.sectId !== sectId)
      return { ok: false, reason: 'chuanguo_not_qualified' };
  } else if (current !== track) {
    return { ok: false, reason: 'tournament_track_unavailable' };
  }
  return { ok: true };
}

export function enterSectTournament(
  state: PlayerState,
  scope: TournamentScope,
  track: TournamentTrack,
  seed: BattleSeed,
): GameActionResult<{ scope: TournamentScope; track: TournamentTrack; playerRank: number; prize: TournamentPrize; qualifiesChuanguo?: boolean }> {
  const plan = getTournamentEntryPlan(state, scope, track);
  if (!plan.ok) return rejectAction(state, plan.reason);
  if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh))
    return rejectAction(state, 'invalid_seed');
  const [playerUnit,...playerPuppets] = createPlayerTeam(state);
  const record = runSectTournament({
    scope,
    track,
    sectId: state.sect.currentSectId!,
    seed: deriveTournamentSeed(seed),
    dayKey: state.sect.dayIndex,
    playerUnit, playerPuppets,
    ...(scope === 'chuanguo' && state.sect.tournaments?.sect ? { sectRecord: state.sect.tournaments.sect } : {}),
  }, SECT_TOURNAMENT_CONFIG);
  const basePrize = tournamentPrizeRows(scope, track, state.realm.realmId)
    .find(row => record.playerRank <= row.to)?.prize;
  if (!basePrize) return rejectAction(state, 'tournament_track_unavailable');
  const prize = {...basePrize,reputation:tournamentRenown(scope,record.playerRank)};
  // Keep the daily slot, the qualification and the entire award atomic.
  let next = clonePlayerState(state);
  const stones = state.resources.spiritStone + unitsToMicros(prize.stones);
  if (!Number.isSafeInteger(stones)) return rejectAction(state, 'resource_overflow');
  for (const { itemId, quantity } of prize.items) {
    const added = addItem(next, itemId, quantity);
    if (!added.ok) return rejectAction(state, added.reason);
    next = added.nextState;
  }
  if(!grantRenown(next,prize.reputation)) return rejectAction(state,'resource_overflow');
  next.resources.spiritStone = stones;
  next.sect.tournaments = { ...state.sect.tournaments, [scope]: { ...record, prize } };
  return succeedAction(next, {
    scope,
    track,
    playerRank: record.playerRank,
    prize,
    ...(record.qualifiesChuanguo !== undefined ? { qualifiesChuanguo: record.qualifiesChuanguo } : {}),
  });
}
