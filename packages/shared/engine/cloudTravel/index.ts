import {gardenRewardTree} from '../garden';
import { artifactTravelWeights } from '../artifactLife';
import { z } from 'zod';
import {
  TRAVEL as C,
  goal,
  createPuzzle,
  playPuzzle,
  puzzleSchema,
  puzzleRecordsSchema,
  recordPuzzle,
  weighted,
  type Wave,
  type Roll,
} from './puzzle';
import { clonePlayerState } from '../state';
import { rejectAction, succeedAction } from '../action';
import { getMapDayKey, consumeStamina } from '../stamina';
import { keyedUniform } from '../prng';
import { realmMeets } from '../sect';
import { getItemConfig } from '../itemConfig';
import { addItem } from '../inventory';
import { creditResourceMicro } from '../qiEconomy';
import { unitsToMicros } from '../precision';
import { TIME } from '../config';
import { getCultivationLayer, getCultivationPeriodCapPoints } from '../cultivationCurve';
import { advanceCultivationLayersV3, cultivationCostMicro, getBaseV3RateMicro } from '../cultivationV3';
import { createPlayerTeam } from '../stats';
import { createEnemyUnit } from '../battleFormations';
import { getRealmBaseAttributes } from '../attributeConfig';
import { runTeamBattle } from '../combatEngine';
import type { BattleResult, BattleSeed } from '../../types/combat';
import type { PlayerState } from '../../types/player';

for (const zone of C.zones) {
  if (zone.items.some((id) => !getItemConfig(id))) throw Error('云游地区物品不存在');
}
for (const event of C.events) {
  if (
    !Number.isSafeInteger(event.weight) ||
    event.weight < 1 ||
    event.next.some((i) => !C.events[i]) ||
    C.zones.some((_, i) => !event.lines[i]?.length)
  )
    throw Error('云游事件配置无效');
}
const nat = z.number().int().nonnegative(),
  area = nat.max(C.zones.length - 1),
  eventId = nat.max(C.events.length - 1),
  gameId = nat.max(C.games.length - 1);
const words = z.string().max(180);
const history = z.strictObject({
  zone: area,
  path: z.array(eventId).min(1).max(C.maxSegments),
  loot: z.array(words).max(24),
  result: words,
});
const trip = history.extend({
  artifactEligible: z.literal(true).optional(),
  line: words,
  turn: nat.max(3),
  next: eventId.nullable(),
  game: gameId.nullable(),
  puzzle: puzzleSchema.nullable(),
  settlement: z.strictObject({
    status: z.enum(['won', 'lost', 'timeout']),
    tier: nat.max(C.tiers.length - 1),
    loot: z.array(words).max(2),
    capped: z.boolean(),
    ms: nat.max(C.durationMs).optional(),
    record: z.literal(true).optional(),
  }).optional(),
});
const save = z.strictObject({
  seq: nat,
  day: nat,
  extra: nat.max(C.extraLimit),
  normal: nat.max(C.normalLimit).multipleOf(5),
  hard: nat,
  trips: nat,
  wins: z.array(nat).length(C.games.length * 3),
  records: puzzleRecordsSchema.optional(),
  seen: z.array(eventId).max(C.events.length),
  active: trip.nullable(),
  recent: z.array(history).max(C.historyLimit),
});
export type TravelState = z.infer<typeof save>;
type Trip = z.infer<typeof trip>;
export const travelCommand = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('start'), zone: area }),
  z.strictObject({ type: z.literal('choose'), option: nat.max(2) }),
  z.strictObject({ type: z.literal('begin'), tier: nat.max(2) }),
  z.strictObject({ type: z.literal('input'), cell: nat.max(24) }),
  z.strictObject({ type: z.literal('continue') }),
  z.strictObject({ type: z.literal('again') }),
  z.strictObject({ type: z.literal('finish') }),
  z.strictObject({ type: z.literal('abandon') }),
]);
export type TravelCommand = z.infer<typeof travelCommand>;
export function validTravel(t: TravelState | undefined) {
  if (t === undefined) return true;
  if (!save.safeParse(t).success) return false;
  const a = t.active;
  if (!a) return true;
  const q = a.puzzle;
  if (
    q &&
    (!canPlayTier(t, q.game, q.tier) ||
      q.showAt >= q.deadline ||
      q.errors > 1 ||
      (q.game === 0 ? q.energy === 0 : q.energy !== 0) ||
      (q.game < 2 && Math.max(...q.board) >= goal(q)))
  )
    return false;
  const e = a.path[a.path.length - 1];
  return (
    (!a.settlement || (!!a.result && !q && a.game !== null &&
      a.loot.slice(a.loot.length - a.settlement.loot.length).join('、') === a.settlement.loot.join('、'))) &&
    (!a.puzzle ||
      (a.game === a.puzzle.game &&
        a.puzzle.status === 'playing' &&
        !a.result &&
        a.puzzle.step < (a.game === 4 ? goal(a.puzzle) : a.puzzle.board.length))) &&
    (a.game === null || (e === 8 ? a.game < 5 : e === 4 ? a.game === 5 : e === 5 && a.game === 6)) &&
    (a.next === null || (!!a.result && a.path.length < C.maxSegments && C.events[e].next.includes(a.next)))
  );
}
export function travelState(p: PlayerState, day = p.stamina.lastResetDayKey): TravelState {
  const t = p.travel;
  if (!t)
    return {
      seq: 0,
      day,
      extra: 0,
      normal: 0,
      hard: 0,
      trips: 0,
      wins: Array(C.games.length * 3).fill(0),
      seen: [],
      active: null,
      recent: [],
    };
  return day > t.day ? { ...t, day, extra: 0, normal: 0, hard: 0 } : t;
}
export function travelFate(t: TravelState, tier: number) {
  return tier === 0 && t.normal >= C.normalLimit ? 0 : C.fate[tier];
}
export function canPlayTier(t: TravelState, game: number, tier: number) {
  return tier === 0 || (game < 2 && t.wins[game * 3 + tier - 1] >= C.unlocks[tier]);
}
export const currentEvent = (a: Trip) => a.path[a.path.length - 1];
export function travelChoices(a: Trip) {
  return currentEvent(a) === 7
    ? C.zones[a.zone].items.map((id) => getItemConfig(id)!.name)
    : C.events[currentEvent(a)].choices;
}
const pick = <T>(list: T[], roll: Roll) => list[Math.floor(roll() * list.length)];
function enter(a: Trip, t: TravelState, id: number, roll: Roll) {
  a.path.push(id);
  if (!t.seen.includes(id)) t.seen.push(id);
  a.line = pick(C.events[id].lines[a.zone], roll);
  a.turn = 0;
  delete a.settlement;
  a.result = '';
  a.next = null;
  a.game = id === 8 ? weighted(C.caveWeights, roll) : null;
}
function archive(t: TravelState, a: Trip, completed?: PlayerState) {
  if (completed && a.artifactEligible && a.result) {
    completed.artifacts.trips = Math.min(20, completed.artifacts.trips + 1);
  }
  if(completed && a.result && gardenRewardTree(completed,'wisdom')) a.result+='，带回悟道古茶树幼苗';
  const { zone, path, loot, result } = a;
  t.recent.unshift({ zone, path, loot, result: result || '途中回程' });
  t.recent.length = Math.min(t.recent.length, C.historyLimit);
  t.active = null;
}
function stones(p: PlayerState, a: Trip, count: number) {
  const { credited } = creditResourceMicro(p, p.resources, 'spiritStone', unitsToMicros(count));
  if (credited) a.loot.push('灵石 ×' + credited / unitsToMicros(1));
}
function puzzleResult(p: PlayerState, t: TravelState, a: Trip, now: number, roll?: Roll) {
  const q = a.puzzle!,
    won = q.status === 'won';
  if (q.status === 'playing') throw Error('游历尚未结束');
  const before = a.loot.length;
  const capped = won && q.tier === 0 && !travelFate(t, q.tier);
  const label =
    C.games[q.game].name + ' · ' + C.tiers[q.tier] + (q.game < 2 ? ' · 最高 ' + Math.max(...q.board) : '');
  a.result = label + ' · ' + (won ? '成功' : q.status === 'timeout' ? '时间已到' : '未能破解');
  a.puzzle = null;
  const outcome = recordPuzzle(t.records, q, now);
  t.records = outcome.records;
  if (won) {
    t.wins[q.game * 3 + q.tier]++;
    const fate = travelFate(t, q.tier);
    if(!roll)throw Error('缺少游历结算种子');
    const token = (!fate || roll() < C.tokenChance) && addItem(p,'retreat_1h',1);
    if (token && token.ok) {
      p.inventory=token.nextState.inventory;
      p.inventoryNextId=token.nextState.inventoryNextId;
      a.loot.push('1小时闭关令 ×1');
    } else if (fate) {
      if (q.tier) t.hard += fate;
      else t.normal += fate;
      p.immortalFate += fate;
      a.loot.push('仙缘 ×' + fate);
    } else stones(p, a, C.stones.bonus * C.zones[a.zone].scale);
  } else if (q.game < 5) stones(p, a, C.stones.consolation);
  // Preserve the actual credits for this game across a reconnect, apart from earlier encounters.
  a.settlement = { status: q.status, tier: q.tier, loot: a.loot.slice(before), capped,
    ...(won ? { ms: outcome.ms } : {}), ...(outcome.fastest ? { record: true as const } : {}) };
}
export function refreshTravel(state: PlayerState, now: number) {
  if (!state.travel) return state;
  const day = getMapDayKey(Math.floor(now / 1000)),
    q = state.travel.active?.puzzle;
  const expired = q && q.deadline <= now;
  if (!expired && day <= state.travel.day) return state;
  const next = clonePlayerState(state),
    t = travelState(next, day);
  next.travel = t;
  if (expired) {
    const a = t.active!;
    a.puzzle!.status = 'timeout';
    puzzleResult(next, t, a, now);
    t.seq++;
  }
  return next;
}
function insight(p: PlayerState, a: Trip, seconds: number) {
  if (p.numericVersion !== 3 || !p.cultivationV3) return false;
  const rate = getBaseV3RateMicro(p, getCultivationLayer(p.realm, p.cultivationRulesVersion).basePerRoundPoints);
  const before = BigInt(p.realm.cultivationMicro),
    room = cultivationCostMicro(getCultivationPeriodCapPoints(p)) - before;
  const amount = (rate * BigInt(seconds)) / BigInt(TIME.cultivationRoundSeconds);
  const gain = room < amount ? room : amount;
  if (gain <= 0n) return false;
  p.realm.cultivationMicro = String(before + gain);
  const ledger = p.cultivationV3.ledger;
  ledger.encounterMicro = String(BigInt(ledger.encounterMicro ?? 0) + gain);
  advanceCultivationLayersV3(p);
  a.loot.push(gain === amount ? '修为 · ' + seconds + ' 秒' : '修为 · 补至上限');
  return true;
}
export function executeTravel(
  state: PlayerState,
  seq: number,
  cmd: TravelCommand,
  seed: BattleSeed,
  now?: number,
) {
  if (
    !travelCommand.safeParse(cmd).success ||
    now === undefined ||
    !Number.isSafeInteger(now) ||
    now < 0 ||
    !validTravel(state.travel)
  )
    return rejectAction(state, 'invalid_travel');
  const fresh = refreshTravel(state, now);
  if (fresh.travel?.seq !== state.travel?.seq) return succeedAction(fresh, { expired: true });
  let p = clonePlayerState(fresh);
  const t = travelState(p, getMapDayKey(Math.floor(now / 1000)));
  if (seq !== t.seq) return rejectAction(state, 'travel_stale');
  let lane = 0;
  const roll = () => keyedUniform(seed.keyLow, seed.keyHigh, lane++);
  const a = t.active,
    waves: Wave[] = [];
  let report: BattleResult | undefined;
  const invalid = () => rejectAction(state, 'travel_unavailable');
  if (cmd.type === 'start' || cmd.type === 'again') {
    if (cmd.type === 'again' && (!a?.result || a.next !== null)) return invalid();
    if (cmd.type === 'start' && a) return invalid();
    const zone = cmd.type === 'start' ? cmd.zone : a!.zone;
    if (!realmMeets(p, C.zones[zone].realm)) return invalid();
    if (a) archive(t, a, p);
    const spent = consumeStamina(p, C.cost);
    if (!spent.ok) return rejectAction(state, spent.reason);
    p = spent.nextState;
    t.trips++;
    t.active = {
      ...(realmMeets(p, 'jindan') ? {artifactEligible:true as const} : {}),
      zone,
      path: [],
      line: '',
      loot: [],
      turn: 0,
      game: null,
      next: null,
      result: '',
      puzzle: null,
    };
    enter(
      t.active,
      t,
      weighted(
        artifactTravelWeights(p, C.events.map((e) => e.weight)),
        roll,
      ),
      roll,
    );
  } else if (!a) return invalid();
  else if (cmd.type === 'abandon') archive(t, a);
  else if (cmd.type === 'finish') {
    if (!a.result) return invalid();
    archive(t, a, p);
  } else if (cmd.type === 'continue') {
    if (!a.result || a.next === null || t.extra >= C.extraLimit || a.path.length >= C.maxSegments)
      return invalid();
    t.extra++;
    enter(a, t, a.next, roll);
  } else if (a.result) return invalid();
  else if (cmd.type === 'begin') {
    if (a.game === null || a.puzzle || !canPlayTier(t, a.game, cmd.tier)) return invalid();
    a.puzzle = createPuzzle(a.game, cmd.tier, now, roll);
  } else if (cmd.type === 'input') {
    if (!a.puzzle) return invalid();
    const q = playPuzzle(a.puzzle, cmd.cell, now, roll, waves);
    if (q === a.puzzle) return invalid();
    a.puzzle = q;
    if (q.status !== 'playing') puzzleResult(p, t, a, now, roll);
  } else {
    const e = currentEvent(a),
      ev = C.events[e],
      z = C.zones[a.zone],
      o = cmd.option,
      S = C.stones;
    if (a.game !== null || o >= travelChoices(a).length) return invalid();
    const give = (n: number) => stones(p, a, n * z.scale);
    function item(index: number) {
      const id = z.items[index],
        added = addItem(p, id, 1);
      if (added.ok) {
        p = added.nextState;
        a!.loot.push(getItemConfig(id)!.name + ' ×1');
      } else give(S.bonus);
    }
    let clue = true;
    switch (e) {
      case 0: {
        if (o) {
          a.result = '绕过山道，平安归来';
          clue = false;
          break;
        }
        const stats = getRealmBaseAttributes({ realmId: a.zone ? 'qi' : 'body', periodIndex: 0, layer: 1 });
        report = runTeamBattle(
          {
            allies: createPlayerTeam(p),
            enemies: [createEnemyUnit({ name: z.enemy, stats, activeSkillIds: [] }, 0, { scaleBp: z.power, portrait: z.portrait })],
          },
          seed,
        );
        clue = report.winner === 'player';
        a.result = clue ? '击退了' + z.enemy : '暂避锋芒，安然撤回';
        if (clue) {
          give(S.fight);
          item(1);
        }
        break;
      }
      case 1: {
        const key = (['herb', 'wood', 'iron'] as const)[o];
        const { credited } = creditResourceMicro(p, p.resources, key, unitsToMicros(C.gather * z.scale));
        if (credited) a.loot.push(['灵草', '灵木', '玄铁'][o] + ' ×' + credited / unitsToMicros(1));
        else give(S.maze);
        a.result = credited ? '采集归来' : '仓库已满，换得灵石';
        break;
      }
      case 2:
        give(o ? S.fight : S.gift);
        a.result = o ? '道友临行赠你一袋灵石' : '茶尽兴散，道友留下了盘缠';
        break;
      case 3: {
        if (o === 2) {
          a.result = '循原路回程';
          clue = false;
          break;
        }
        const leftRich = a.turn !== 1;
        if ((o === 0) === leftRich) item(0);
        else give(S.maze);
        a.turn++;
        if (a.turn === 3) a.result = '迷雾消散，你走出了石阵';
        else
          a.line = a.turn === 1 ? '右边药香渐浓，左侧碎石间闪着光。' : '左侧绿意盎然，右侧似乎埋着旧钱袋。';
        break;
      }
      case 4:
        give(S.chest);
        if (o) a.game = 5;
        else a.result = '木匣里藏着一串灵石';
        break;
      case 5:
        if (o) a.result = '拱手告辞';
        else a.game = 6;
        break;
      case 6:
        if (insight(p, a, C.insight[a.zone][weighted(C.insightWeights, roll)]))
          a.result = '心有所悟，修为精进';
        else {
          give(S.gift);
          a.result = '修为暂未增长，拾得灵石';
        }
        break;
      case 7:
        item(o);
        a.result = '收下行商的赠礼';
        break;
      case 8:
        return invalid();
      case 9:
        give(S.rare);
        item(2);
        a.result = '遗藏重见天日';
        break;
    }
    if (a.result && clue && ev.next.length && roll() < C.clueChance) {
      if (t.extra < C.extraLimit && a.path.length < C.maxSegments) a.next = pick(ev.next, roll);
      else item(0);
    }
  }
  t.seq++;
  p.travel = t;
  if (!Number.isSafeInteger(p.immortalFate) || !validTravel(t)) return invalid();
  return succeedAction(p, { waves, ...(report ? { report } : {}) });
}
