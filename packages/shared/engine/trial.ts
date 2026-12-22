import { grantRenown } from './renown';
import { RENOWN, towerRenown } from '../config/renown';
import type { ArenaRealm } from '../types/events';
import { consumeProgressionItem } from './progressionSupplies';
import { getRealmNodeStatus, isRealmNodeCleared } from './explore';
import type { PlayerState, SectId } from '../types/player';
import type { BattleSeed, BattleResult } from '../types/combat';
import type { MapReward } from '../types/map';
import { TRIAL_CONFIG, type TrialEnemy } from './trialConfig';
import { validEventState } from './eventState';
import { validLoadoutState } from './skill';
import { realmMeets, validSectState } from './sect';
import { clonePlayerState } from './state';
import { runTeamBattle } from './combatEngine';
import { BATTLE_FORMATIONS, createEnemyUnit } from './battleFormations';
import { battlePortraitPath } from './portraits';
import { createPlayerTeam } from './stats';
import { grantMapReward } from './mapRewards';
import { isValidRngKeyPart } from './prng';
import { unitsToMicros } from './precision';
import { rejectAction, succeedAction, type GameActionResult } from './action';
import { getGongfaSource, matchesGongfaOffer, SKILL_SYSTEM_VERSION, type GongfaOfferQuote } from './gongfaConfig';
type TrialSource = { type: 'arena'; sectId: SectId; realmId: ArenaRealm }
  | { type: 'arenaLadder'; sectId: SectId; realmId: ArenaRealm; rank: number; streak: number; best: number; record: boolean } | { type: 'tower' | 'forbidden'; floor: number };
export interface TrialDetail {
  trial?: TrialSource;
  report?: BattleResult;
  won: boolean;
  reward: MapReward;
  reputation: number;
  title?: string;
  inheritance?: GongfaOfferQuote & { skillSystemVersion: typeof SKILL_SYSTEM_VERSION; sourceClaimId: string };
}
const empty = (): MapReward => ({ spiritStones: 0, items: [] });
function valid(p: PlayerState) {
  return validEventState(p) && validLoadoutState(p) && validSectState(p.sect);
}
function fight(p: PlayerState, e: TrialEnemy, seed: BattleSeed) {
  const f = BATTLE_FORMATIONS.trial;
  const enemies = [createEnemyUnit(e, 0, {
    kind: 'cultivator', scaleBp: f.escortNames.length ? f.leaderScaleBp : 10000, portrait: battlePortraitPath(e.portrait),
  }),
  ...f.escortNames.map((name, i) => createEnemyUnit(e, i + 1, {
    name, kind: 'cultivator', scaleBp: f.escortScaleBp, portrait: battlePortraitPath(f.escortPortraits[i]),
  }))];
  return runTeamBattle({ allies: createPlayerTeam(p), enemies }, seed);
}
function challenge(
  state: PlayerState,
  e: TrialEnemy,
  reward: MapReward,
  seed: BattleSeed,
  trial: TrialSource,
  update: (p: PlayerState) => void,
  rep = 0,
  title?: string,
  duel = fight,
): GameActionResult<TrialDetail> {
  if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh))
    return rejectAction(state, 'invalid_seed');
  const report = duel(state, e, seed),
    won = report.winner === 'player';
  if (!won)
    return succeedAction(clonePlayerState(state), {
      report, trial,
      won: false,
      reward: empty(),
      reputation: 0,
    });
  if (!Number.isSafeInteger(state.sect.reputation + rep))
    return rejectAction(state, 'resource_overflow');
  const grant = grantMapReward(state, reward);
  if (!grant.ok) return rejectAction(state, grant.reason);
  const next = grant.nextState;
  update(next);
  if (!grantRenown(next,rep)) return rejectAction(state, 'resource_overflow');
  if (title && !next.unlockedTitleIds.includes(title)) next.unlockedTitleIds.push(title);
  return succeedAction(next, { report, trial, won: true, reward, reputation: rep, title });
}
export function challengeSectForbidden(
  state: PlayerState,
  floor: number,
  seed: BattleSeed,
  inheritance?: GongfaOfferQuote,
) {
  if (!valid(state)) return rejectAction(state, 'invalid_event_state');
  const c = TRIAL_CONFIG.forbidden;
  if (!state.sect.currentSectId) return rejectAction(state, 'not_in_sect');
  if (!realmMeets(state, c.requiredRealm) || (state.sect.rank ?? -1) < c.minRank)
    return rejectAction(state, 'forbidden_locked');
  const f = c.floors.find((f) => f.floor === floor);
  if (!f || floor !== state.trials.sectForbiddenFloor + 1)
    return rejectAction(state, 'trial_floor_order');
  const alternate = f.reward.items.find((item) => getGongfaSource(item.itemId));
  if (alternate ? !matchesGongfaOffer(state, alternate.itemId, inheritance) : !!inheritance)
    return rejectAction(state, 'stale_skill_offer');
  const reward = inheritance ? { ...f.reward, items: f.reward.items.map((item) =>
    item === alternate ? { ...item, itemId: inheritance.itemId } : item) } : f.reward;
  const result = challenge(state, f.enemy, reward, seed, {type:'forbidden',floor}, (p) => {
    p.trials.sectForbiddenFloor = floor;
  }, RENOWN.forbidden[floor-1]);
  if (!result.ok || !result.detail.won || !inheritance) return result;
  return succeedAction(result.nextState, {
    ...result.detail, inheritance: { ...inheritance, skillSystemVersion: SKILL_SYSTEM_VERSION,
      sourceClaimId: `forbidden/${floor}` },
  });
}
export const getWendingDailyFloor=(p:PlayerState)=>p.trials.wendingDayKey===p.stamina.lastResetDayKey?p.trials.wendingDailyFloor??0:0;
export function challengeWendingTower(state: PlayerState, floor: number, seed: BattleSeed) {
  if (!valid(state)) return rejectAction(state, 'invalid_event_state');
  if (!realmMeets(state, TRIAL_CONFIG.tower.requiredRealm))return rejectAction(state, 'trial_realm_required');
  const f=TRIAL_CONFIG.tower.floors.find(f=>f.floor===floor);
  if(!f||floor!==getWendingDailyFloor(state)+1)return rejectAction(state,'trial_floor_order');
  const first=floor>state.trials.wendingMaxFloor;
  const daily=f.dailyReward!,reward={spiritStones:daily.spiritStones+(first?f.reward.spiritStones:0),items:[...daily.items,...(first?f.reward.items:[])]};
  return challenge(state,f.enemy,reward,seed,{type:'tower',floor},p=>{
    p.trials.wendingMaxFloor=Math.max(p.trials.wendingMaxFloor,floor);
    p.trials.wendingDailyFloor=floor;p.trials.wendingDayKey=p.stamina.lastResetDayKey;
  }, first?towerRenown(floor):0);
}
/** Once daily, sweep the next N floors up to lifetime best. First-win prizes are never repeated. */
export function sweepWendingTower(state:PlayerState,floors:number) {
  if(!valid(state))return rejectAction(state,'invalid_event_state');
  if(!realmMeets(state,TRIAL_CONFIG.tower.requiredRealm))return rejectAction(state,'trial_realm_required');
  const day=state.stamina.lastResetDayKey,start=getWendingDailyFloor(state);
  if(day<0)return rejectAction(state,'trial_day_mismatch');
  if(state.trials.wendingSweepDay===day)return rejectAction(state,'tower_sweep_claimed');
  if(!Number.isSafeInteger(floors)||floors<1||start+floors>state.trials.wendingMaxFloor)return rejectAction(state,'tower_sweep_floor');
  const spent=consumeProgressionItem(state,'tower_token',floors);if(!spent.ok)return spent;
  const reward=TRIAL_CONFIG.tower.floors.slice(start,start+floors).reduce<MapReward>((sum,f)=>({spiritStones:sum.spiritStones+f.dailyReward!.spiritStones,items:[...sum.items,...f.dailyReward!.items]}),empty());
  const grant=grantMapReward(spent.nextState,reward);if(!grant.ok)return rejectAction(state,grant.reason);
  const next=grant.nextState;next.trials.wendingDailyFloor=start+floors;next.trials.wendingDayKey=day;next.trials.wendingSweepDay=day;
  return succeedAction(next,{won:true,reward,reputation:0} as TrialDetail);
}
export function claimWendingDailyReward(state:PlayerState,_currentDayKey:number) {
  return rejectAction(state,'tower_salary_retired');
}
export function challengeSwordArena(state: PlayerState, sectId: SectId, seed: BattleSeed, realmId: ArenaRealm) {
  if (!valid(state)) return rejectAction(state, 'invalid_event_state');
  const { stages, projections } = TRIAL_CONFIG.arena;
  const stage = stages.find(s => s.realmId === realmId);
  if (!stage || !realmMeets(state, stage.realmId)) return rejectAction(state, 'trial_realm_required');
  const projection = projections.find(e => e.sectId === sectId);
  if (!projection) return rejectAction(state, 'unknown_sect');
  const wins = state.trials.arenaWins?.[realmId] ?? [];
  if (wins.includes(sectId)) return rejectAction(state, 'arena_first_win_claimed');
  return challenge(
    state,
    { ...projection.enemy, stats: stage.stats[sectId] },
    stage.reward,
    seed,
    { type: 'arena', sectId, realmId },
    (p) => {
      p.trials.arenaWins ??= {};
      p.trials.arenaWins[realmId] = [...wins, sectId];
    },
    stage.reputation,
    state.realm.realmId === realmId && wins.length + 1 === projections.length ? stage.title : undefined,
  );
}
const emptyLadder = { streak: 0, best: 0 };
/** 下一位对手：六派轮换，功力逐位递增；败北退回本轮首位。 */
export function getArenaLadder(state: PlayerState, realmId: ArenaRealm) {
  const { ladder, projections, stages } = TRIAL_CONFIG.arena;
  const { streak, best } = state.trials.arenaLadder?.[realmId] ?? emptyLadder;
  const stage = stages.find(s => s.realmId === realmId)!;
  const place = streak % projections.length;
  return {
    streak, best, place, lap: Math.floor(streak / projections.length) + 1,
    lapStart: streak - place,
    complete: streak >= ladder.limit,
    projection: projections[place],
    powerBp: ladder.startBp + streak * ladder.stepBp,
    milestones: ladder.milestones.map(m => ({
      wins: m.wins, claimed: best >= m.wins,
      spiritStones: Math.floor(stage.reward.spiritStones * m.shareBp / 10000),
      reputation: Math.floor(stage.reputation * m.shareBp / 10000),
    })),
  };
}
/** 连破论剑：不耗精力、不限次数。streak 核对客户端所见的对手，重复请求不会多算。 */
export function challengeArenaLadder(state: PlayerState, realmId: ArenaRealm, streak: number, seed: BattleSeed) {
  if (!valid(state)) return rejectAction(state, 'invalid_event_state');
  const stage = TRIAL_CONFIG.arena.stages.find(s => s.realmId === realmId);
  if (!stage || !realmMeets(state, stage.realmId)) return rejectAction(state, 'trial_realm_required');
  const now = getArenaLadder(state, realmId);
  if (now.complete) return rejectAction(state, 'arena_ladder_complete');
  if (streak !== now.streak) return rejectAction(state, 'arena_ladder_stale');
  const { sectId, enemy } = now.projection;
  const won = streak + 1, record = won > now.best;
  const prize = record ? now.milestones.find(m => m.wins === won) : undefined;
  const trial = { type: 'arenaLadder', sectId, realmId, rank: won } as const;
  const result = challenge(
    state, { ...enemy, stats: stage.stats[sectId] },
    { spiritStones: prize?.spiritStones ?? 0, items: [] }, seed,
    { ...trial, streak: won, best: Math.max(won, now.best), record },
    p => { (p.trials.arenaLadder ??= {})[realmId] = { streak: won, best: Math.max(won, now.best) }; },
    prize?.reputation ?? 0, undefined,
    (p, e, s) => runTeamBattle({ allies: createPlayerTeam(p), enemies: [createEnemyUnit(e, 0, {
      kind: 'cultivator', scaleBp: now.powerBp, portrait: battlePortraitPath(e.portrait),
    })] }, s),
  );
  if (!result.ok || result.detail.won) return result;
  const next = result.nextState;
  (next.trials.arenaLadder ??= {})[realmId] = { streak: now.lapStart, best: now.best };
  return succeedAction(next, { ...result.detail,
    trial: { ...trial, streak: now.lapStart, best: now.best, record: false } });
}
/** 信物只核验持有，不消耗。仅扣除配置灵石；本期不更改 worldLayer。 */
export function getDajinPortalRequirements(state: PlayerState) {
  const c = TRIAL_CONFIG.portal;
  return [
    {
      id: 'realm',
      label: `${c.requiredRealm}境界`,
      met:
        realmMeets(state, c.requiredRealm) &&
        (state.realm.realmId !== c.requiredRealm ||
          state.realm.periodIndex > c.requiredPeriod ||
          (state.realm.periodIndex === c.requiredPeriod && state.realm.layer >= c.requiredLayer)),
    },
    {
      id: 'token',
      label: c.tokenItemId,
      met: state.inventory.some((i) => i.itemId === c.tokenItemId && i.quantity >= 1),
    },
    {
      id: 'tower',
      label: `问鼎碑 ${c.requiredTowerFloor} 层`,
      met: state.trials.wendingMaxFloor >= c.requiredTowerFloor,
    },
    {
      id: 'frontier',
      label: '通关界渊古阵',
      met:
        getRealmNodeStatus(state, 'jieyuan') === 'unlocked' &&
        isRealmNodeCleared(state, 'jieyuan'),
    },
    {
      id: 'coins',
      label: `${c.spiritStoneCost} 灵石`,
      met:
        Number.isSafeInteger(state.resources.spiritStone) &&
        state.resources.spiritStone >= unitsToMicros(c.spiritStoneCost),
    },
  ];
}
export function prepareDajinPortal(state: PlayerState) {
  if (!valid(state)) return rejectAction(state, 'invalid_event_state');
  if (state.trials.dajinPortalReady) return rejectAction(state, 'portal_already_ready');
  if (!getDajinPortalRequirements(state).every((r) => r.met))
    return rejectAction(state, 'portal_requirements_missing');
  const next = clonePlayerState(state);
  next.resources.spiritStone -= unitsToMicros(TRIAL_CONFIG.portal.spiritStoneCost);
  next.trials.dajinPortalReady = true;
  return succeedAction(next, { won: true, reward: empty(), reputation: 0 } as TrialDetail);
}
