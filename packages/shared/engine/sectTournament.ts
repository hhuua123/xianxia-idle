/**
 * 宗门大比（设计稿：docs/sect-tournament-design-draft.md）。
 *
 * 一次报名、整场结算：给定服务端权威种子与玩家开赛快照，本模块一次性算出
 * 参赛名单、签位、每场胜者（含季军赛）与总排名。客户端只按记录逐轮播放。
 *
 * - 玩家对局走现有战斗引擎完整结算；NPC 之间按综合战力快速判定。
 * - 纯函数、零 DOM / 零 Node、无 Math.random / Date.now；同一输入永远得到同一记录，
 *   因此玩家对局战报无需存档，回放时用 {@link replayTournamentPlayerBattle} 重算即可。
 *
 * 权威种子的随机序号按用途分段（`用途 × 2^16 + 序号`），互不重叠：
 *   1 参赛名单抽取 · 2 签位洗牌 · 3 NPC 对局判定 · 4/5 玩家对局战斗种子低/高半 · 6–8 随从组合、物种和傀儡
 */
import { z } from 'zod';
import tournamentFile from '../config/sectTournament.json';
import { COMBAT_STAT_IDS, type BattleResult, type CombatUnit } from '../types/combat';
import { SECT_IDS, type RealmId, type SectId } from '../types/player';
import { runTeamBattle } from './combatEngine';
import { TOURNAMENT_SUPPORT as support } from '../config/tournamentSupport';
import { puppetRules } from '../config/puppet';
import { PET_SPECIES } from '../types/pet';
import { petForm } from './petConfig';
import { deepFreeze, expectNonNegativeInt, expectPositiveInt, expectRecord, expectString, isRecord, makeFail, type Fail } from './configValidate';
import { createRosterNpcCombatUnit, getCombatPower, getRosterNpcCombatProfile } from './npcCombat';
import { getRosterNpc, getSectTrackPool, type RosterRealmId } from './npcRoster';
import { isValidRngKeyPart, keyedUniform } from './prng';

export const TOURNAMENT_SCOPES = ['sect', 'chuanguo'] as const;
export type TournamentScope = (typeof TOURNAMENT_SCOPES)[number];
export const TOURNAMENT_TRACKS = ['qi', 'foundation', 'jindan'] as const;
export type TournamentTrack = (typeof TOURNAMENT_TRACKS)[number] & RosterRealmId;
export const TOURNAMENT_PLAYER = 'player';
export const TOURNAMENT_RECORD_VERSION = 1;
// 旧名册的战报仅展示已结算的成绩，避免按新对手重放出不同胜负。
export const TOURNAMENT_COMBAT_VERSION = 4;
export const TOURNAMENT_PUPPET_BP = support.playerPuppetBp;

export interface TournamentRewardBand {
  readonly id: string;
  readonly name: string;
  readonly maxRank: number;
}
export interface SectTournamentConfig {
  readonly version: number;
  readonly sectSparringBp: Readonly<Record<TournamentTrack, number>>;
  readonly judgeExponent: number;
  readonly upsetGapBp: number;
  readonly upsetLimitPerRound: number;
  readonly chuanguoQualifyRank: number;
  readonly scopes: Readonly<Record<TournamentScope, {
    readonly name: string;
    readonly tracks: Readonly<Partial<Record<TournamentTrack, number>>>;
    readonly homeSeats?: number;
  }>>;
  readonly rewardBands: readonly TournamentRewardBand[];
}

// ---------- 配置校验 ----------

const isTrack = (id: unknown): id is TournamentTrack => (TOURNAMENT_TRACKS as readonly unknown[]).includes(id);
const isPowerOfTwo = (n: number) => n >= 4 && (n & (n - 1)) === 0;

export function validateSectTournamentFile(raw: unknown): SectTournamentConfig {
  const fail: Fail = makeFail('sectTournament.json');
  const r = expectRecord(raw, 'sectTournament', fail);
  const sparring = expectRecord(r.sectSparringBp, 'sectSparringBp', fail);
  const sectSparringBp = Object.fromEntries(TOURNAMENT_TRACKS.map(track => {
    const bp = expectPositiveInt(sparring[track], `sectSparringBp.${track}`, fail);
    if (bp > 10000) fail('内部切磋倍率超限');
    return [track, bp];
  })) as Record<TournamentTrack, number>;
  const judgeExponent = expectPositiveInt(r.judgeExponent, 'judgeExponent', fail);
  const upsetGapBp = expectNonNegativeInt(r.upsetGapBp, 'upsetGapBp', fail);
  const upsetLimitPerRound = expectNonNegativeInt(r.upsetLimitPerRound, 'upsetLimitPerRound', fail);
  const chuanguoQualifyRank = expectPositiveInt(r.chuanguoQualifyRank, 'chuanguoQualifyRank', fail);
  const scopesRaw = expectRecord(r.scopes, 'scopes', fail);
  const scopes = Object.fromEntries(TOURNAMENT_SCOPES.map((scope) => {
    const s = expectRecord(scopesRaw[scope], `scopes.${scope}`, fail);
    const tracksRaw = expectRecord(s.tracks, `scopes.${scope}.tracks`, fail);
    const tracks: Partial<Record<TournamentTrack, number>> = {};
    for (const [track, size] of Object.entries(tracksRaw)) {
      if (!isTrack(track)) fail(`scopes.${scope}.tracks 含未知场次 ${track}`);
      const n = expectPositiveInt(size, `scopes.${scope}.tracks.${track}`, fail);
      if (!isPowerOfTwo(n)) fail(`scopes.${scope}.tracks.${track} 须为不小于 4 的 2 的幂`);
      tracks[track] = n;
    }
    const homeSeats = s.homeSeats === undefined ? undefined : expectPositiveInt(s.homeSeats, `scopes.${scope}.homeSeats`, fail);
    return [scope, { name: expectString(s.name, `scopes.${scope}.name`, fail), tracks, ...(homeSeats ? { homeSeats } : {}) }];
  })) as SectTournamentConfig['scopes'];
  // 川国练气 / 筑基需要内部大比资格，本宗席位不能超过资格名次 + 玩家本人所占的一席。
  const homeSeats = scopes.chuanguo.homeSeats;
  if (!homeSeats || homeSeats > chuanguoQualifyRank) fail('scopes.chuanguo.homeSeats 须在 1 与 chuanguoQualifyRank 之间');
  for (const track of Object.keys(scopes.sect.tracks) as TournamentTrack[]) {
    if (!scopes.chuanguo.tracks[track]) fail(`川国大比缺少 ${track} 场`);
    if (chuanguoQualifyRank > scopes.sect.tracks[track]!) fail('chuanguoQualifyRank 超过内部大比人数');
  }
  const bandsRaw = Array.isArray(r.rewardBands) ? r.rewardBands : fail('rewardBands 必须为数组');
  const rewardBands = bandsRaw.map((b, i) => {
    const band = expectRecord(b, `rewardBands[${i}]`, fail);
    return {
      id: expectString(band.id, `rewardBands[${i}].id`, fail),
      name: expectString(band.name, `rewardBands[${i}].name`, fail),
      maxRank: expectPositiveInt(band.maxRank, `rewardBands[${i}].maxRank`, fail),
    };
  });
  if (rewardBands.some((b, i) => i > 0 && b.maxRank <= rewardBands[i - 1].maxRank)) fail('rewardBands 的 maxRank 须严格递增');
  const largest = Math.max(...TOURNAMENT_SCOPES.flatMap((scope) => Object.values(scopes[scope].tracks) as number[]));
  if (!rewardBands.length || rewardBands.at(-1)!.maxRank < largest) fail('rewardBands 末档须覆盖最大场次人数');
  return deepFreeze({
    version: expectPositiveInt(r.version, 'version', fail),
    sectSparringBp,
    judgeExponent,
    upsetGapBp,
    upsetLimitPerRound,
    chuanguoQualifyRank,
    scopes,
    rewardBands,
  });
}

export const SECT_TOURNAMENT_CONFIG = validateSectTournamentFile(tournamentFile);

// ---------- 场次与资格 ----------

/** 玩家境界对应的场次；不在任何场次内时返回 undefined。 */
export function getTournamentTrack(realmId: RealmId): TournamentTrack | undefined {
  return isTrack(realmId) ? realmId : undefined;
}

export function getTournamentSize(scope: TournamentScope, track: TournamentTrack, cfg = SECT_TOURNAMENT_CONFIG): number | undefined {
  return cfg.scopes[scope].tracks[track];
}

/** 当日川国大比资格：同一天、同一场次的内部大比进入前 N。 */
export function hasChuanguoQualification(
  sectRecord: TournamentRecord | undefined,
  track: TournamentTrack,
  dayKey: number,
): boolean {
  return !!sectRecord && sectRecord.scope === 'sect' && sectRecord.track === track &&
    sectRecord.dayKey === dayKey && sectRecord.qualifiesChuanguo === true;
}

/** 金丹场直接报名；练气 / 筑基须当日内部大比资格。 */
export function requiresChuanguoQualification(track: TournamentTrack, cfg = SECT_TOURNAMENT_CONFIG): boolean {
  return !!cfg.scopes.sect.tracks[track];
}

// ---------- 记录 ----------

// Only the action writes a receipt. Old matches and simulated brackets have none.
// Preserve actual credits in history even when the prize schedule changes.
const tournamentPrizeSchema = z.strictObject({
  reputation: z.number().int().positive().optional(),
  pillRealm: z.enum(['qi', 'foundation', 'jindan', 'yuanying']),
  stones: z.number().int().positive(),
  items: z.array(z.strictObject({
    itemId: z.string().min(1).max(64), quantity: z.number().int().positive(),
  })).max(2),
});
export type TournamentPrize = z.infer<typeof tournamentPrizeSchema>;

export interface TournamentRecord {
  readonly version: typeof TOURNAMENT_RECORD_VERSION;
  readonly combatVersion?: number;
  readonly scope: TournamentScope;
  readonly track: TournamentTrack;
  readonly sectId: SectId;
  readonly dayKey: number;
  /** 服务端权威种子 [低半, 高半] */
  readonly seed: readonly [number, number];
  /** 签位顺序；玩家记为 'player'，其余为名册 npcId */
  readonly entrants: readonly string[];
  /** 开赛快照，用于回放玩家对局 */
  readonly playerUnit: CombatUnit;
  readonly playerPuppets?: readonly CombatUnit[];
  /** 开赛战力（玩家按快照计算），与 entrants 同序 */
  readonly powers: readonly number[];
  /**
   * 每场胜者签位。主赛按轮次、轮内按签位顺序展开（共 人数 − 1 场，最后一场是决赛），
   * 末尾追加季军赛胜者。
   */
  readonly winners: readonly number[];
  /** 总排名：签位号，下标 0 为第 1 名 */
  readonly ranking: readonly number[];
  readonly playerRank: number;
  readonly prize?: TournamentPrize;
  /** 仅内部大比：玩家是否取得当日川国大比资格 */
  readonly qualifiesChuanguo?: boolean;
}

export interface TournamentMatch {
  /** 在 winners 中的下标 */
  readonly index: number;
  /** 轮次，从 0 起；季军赛与决赛同为最后一轮 */
  readonly round: number;
  readonly bronze: boolean;
  readonly slots: readonly [number, number];
  readonly winner: number;
  readonly loser: number;
}

const roundsOf = (size: number) => Math.log2(size);

/** 由记录还原每一场对局（含季军赛）。 */
export function getTournamentMatches(record: Pick<TournamentRecord, 'entrants' | 'winners'>): TournamentMatch[] {
  const size = record.entrants.length;
  const matches: TournamentMatch[] = [];
  let alive = record.entrants.map((_, slot) => slot);
  let index = 0;
  const semifinalLosers: number[] = [];
  for (let round = 0; alive.length > 1; round++) {
    const next: number[] = [];
    for (let m = 0; m < alive.length / 2; m++, index++) {
      const slots = [alive[2 * m], alive[2 * m + 1]] as const;
      const winner = record.winners[index];
      const loser = winner === slots[0] ? slots[1] : slots[0];
      matches.push({ index, round, bronze: false, slots, winner, loser });
      if (alive.length === 4) semifinalLosers.push(loser);
      next.push(winner);
    }
    alive = next;
  }
  const bronzeWinner = record.winners[size - 1];
  const slots = [semifinalLosers[0], semifinalLosers[1]] as const;
  matches.push({
    index: size - 1,
    round: roundsOf(size) - 1,
    bronze: true,
    slots,
    winner: bronzeWinner,
    loser: bronzeWinner === slots[0] ? slots[1] : slots[0],
  });
  return matches;
}

// ---------- 随机 ----------

const LANE = { entrants: 1, draw: 2, judge: 3, battleLow: 4, battleHigh: 5, support: 6, species: 7, seat: 8 } as const;
type Seed = readonly [number, number];
const roll = (seed: Seed, lane: number, index: number) => keyedUniform(seed[0], seed[1], lane * 2 ** 16 + index);

/** Fisher–Yates：返回新数组，原数组不变。 */
function shuffle<T>(items: readonly T[], seed: Seed, lane: number): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(roll(seed, lane, i) * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** 从池中无放回随机抽 count 人（池按 id 排序后洗牌，结果与池的输入顺序无关）。 */
function sample(pool: readonly string[], count: number, seed: Seed, lane: number): string[] {
  if (pool.length < count) throw new Error(`[tournament] 报名池不足：需 ${count} 人，仅 ${pool.length} 人`);
  return shuffle([...pool].sort(), seed, lane).slice(0, count);
}

/** 玩家对局的战斗种子，由权威种子按对局编号派生。 */
export function getTournamentBattleSeed(seed: Seed, matchIndex: number) {
  return {
    keyLow: Math.floor(roll(seed, LANE.battleLow, matchIndex) * 2 ** 32),
    keyHigh: Math.floor(roll(seed, LANE.battleHigh, matchIndex) * 2 ** 32),
  };
}

// ---------- 参赛名单 ----------

export interface TournamentEntryInput {
  readonly scope: TournamentScope;
  readonly track: TournamentTrack;
  readonly sectId: SectId;
  readonly seed: Seed;
  readonly dayKey: number;
  /** 报川国练气 / 筑基时必填：当日的内部大比记录 */
  readonly sectRecord?: TournamentRecord;
}

/** 参赛名单（未抽签）：玩家在首位，其余为名册 npcId。 */
export function selectTournamentEntrants(input: TournamentEntryInput, cfg = SECT_TOURNAMENT_CONFIG): string[] {
  const size = getTournamentSize(input.scope, input.track, cfg);
  if (!size) throw new Error(`[tournament] ${input.scope} 不设 ${input.track} 场`);
  const pool = (sectIds: readonly SectId[]) =>
    sectIds.flatMap((sectId) => getSectTrackPool(sectId, input.track).map((npc) => npc.id));

  if (input.scope === 'sect') {
    return [TOURNAMENT_PLAYER, ...sample(pool([input.sectId]), size - 1, input.seed, LANE.entrants)];
  }
  if (!requiresChuanguoQualification(input.track, cfg)) {
    return [TOURNAMENT_PLAYER, ...sample(pool(SECT_IDS), size - 1, input.seed, LANE.entrants)];
  }
  const record = input.sectRecord;
  if (!hasChuanguoQualification(record, input.track, input.dayKey) || record!.sectId !== input.sectId)
    throw new Error('[tournament] 未取得当日川国大比资格');
  // 本宗席位：玩家 + 当日内部大比排名最靠前的同门。
  const home = record!.ranking
    .map((slot) => record!.entrants[slot])
    .filter((id) => id !== TOURNAMENT_PLAYER)
    .slice(0, cfg.scopes.chuanguo.homeSeats! - 1);
  const others = sample(pool(SECT_IDS.filter((id) => id !== input.sectId)), size - 1 - home.length, input.seed, LANE.entrants);
  return [TOURNAMENT_PLAYER, ...home, ...others];
}

// ---------- 判定 ----------

/** 快速判定中 A 的胜率：P_A^k / (P_A^k + P_B^k)。 */
export function getQuickJudgeWinRate(powerA: number, powerB: number, cfg = SECT_TOURNAMENT_CONFIG): number {
  if (powerA <= 0 && powerB <= 0) return 0.5;
  if (powerB <= 0) return 1;
  if (powerA <= 0) return 0;
  return 1 / (1 + (powerB / powerA) ** cfg.judgeExponent);
}

/** 战斗结果是否判玩家胜：胜负已分按胜方；回合用尽按全队剩余气血比例，持平判负（挑战者须击败对手）。 */
function playerWon(result: BattleResult): boolean {
  if (result.winnerSide) return result.winnerSide === 'ally';
  const last = result.logs.at(-1);
  if (last?.units && result.roster) {
    const remaining = (side:'ally'|'enemy') => {
      const ids = new Set(result.roster!.filter(unit=>unit.side===side).map(unit=>unit.id));
      const team = last.units!.filter(unit=>ids.has(unit.id));
      return team.reduce((sum,unit)=>sum+unit.health,0) / team.reduce((sum,unit)=>sum+unit.maxHealth,0);
    };
    return remaining('ally')>remaining('enemy');
  }
  if (!last?.player || !last.enemy) return false;
  return last.player.health / last.player.maxHealth > last.enemy.health / last.enemy.maxHealth;
}

const PLAYER_UNIT_ID = 'player';
const OPPONENT_UNIT_ID = 'enemy-0';

/** 同门切磋留力。实际对阵、快速判定、赛前展示与回放共用同一攻血折算。 */
function tournamentStats(stats: CombatUnit['stats'], {scope, track}: Pick<TournamentRecord, 'scope' | 'track'>, cfg: SectTournamentConfig) {
  if (scope !== 'sect') return stats;
  const factor = cfg.sectSparringBp[track] / 10000;
  return {...stats, health: stats.health * factor, attack: stats.attack * factor};
}

type TournamentBattle = Pick<TournamentRecord, 'seed' | 'entrants' | 'playerUnit' | 'playerPuppets' | 'scope' | 'track'>;

// 每局每个签位单独抽取，结算、看台、战报复用，同一弟子下轮可以换阵。
export function tournamentSupport(record: Pick<TournamentRecord,'seed'|'track'|'scope'>, index:number, slot:number) {
  const key = index * 256 + slot;
  const pick = roll(record.seed,LANE.support,key) * 10000;
  const singleKind = support.singleKindBp[record.scope];
  const both = pick >= 2*singleKind;
  const tier = support.tiers[record.track];
  const species = PET_SPECIES[Math.floor(roll(record.seed,LANE.species,key)*PET_SPECIES.length)];
  const seat = puppetRules.seats[Math.floor(roll(record.seed,LANE.seat,key)*puppetRules.seats.length)];
  const pet = both || pick < singleKind ? {speciesId:species, name:petForm(species,tier).formName} : null;
  const puppet = both || !pet ? {name:'营造傀儡·'+seat.name, portrait:'/assets/puppet/grade-'+tier+'.svg'} : null;
  return {pet, puppet, tier, share:both?support.double:support.single};
}

function scaled(stats:CombatUnit['stats'],bp:number) {
  return {...stats, health:Math.max(1,Math.round(stats.health*bp/10000)), attack:stats.attack*bp/10000};
}

function opponentTeam(record:TournamentBattle, index:number, slot:number, cfg:SectTournamentConfig) {
  const leader=createRosterNpcCombatUnit(record.entrants[slot], OPPONENT_UNIT_ID);
  if(!leader) throw new Error('[tournament] 对手不在名册中');
  const base=tournamentStats(leader.stats,record,cfg);
  const {pet,puppet,tier,share}=tournamentSupport(record,index,slot);
  leader.stats=scaled(base,share.leader);
  leader.health=leader.stats.health;
  if(pet){
    leader.petSystemVersion=2;
    leader.activePet={...pet,petId:slot+1,bloodStage:tier,stats:scaled(base,share.each)};
  }
  const team=[leader];
  if(puppet){
    const stats=scaled(base,share.each);
    team.push({...puppet,id:'enemy-artisan',kind:'puppet',stats,health:stats.health,spirit:stats.spirit,
      skills:[],shield:0,buffs:[],skillCursor:0});
  }
  return team;
}

// 名册战力仍用于同轮排名。快速判定用本场主将和随从的合计攻血，不重复计算抗性、速度。
export function tournamentMatchPower(record: TournamentBattle, index:number, slot:number, cfg=SECT_TOURNAMENT_CONFIG) {
  if (record.entrants[slot]===TOURNAMENT_PLAYER) {
    const stats={...record.playerUnit.stats};
    for (const ally of [record.playerUnit.activePet,...(record.playerPuppets??[])]) {
      if (ally) {stats.health+=ally.stats.health; stats.attack+=ally.stats.attack;}
    }
    return getCombatPower(stats);
  }
  return npcMatchPower(record,index,slot,cfg);
}
function npcMatchPower(record:Pick<TournamentBattle,'entrants'|'scope'|'track'|'seed'>,index:number,slot:number,cfg=SECT_TOURNAMENT_CONFIG){
  const {share,pet,puppet}=tournamentSupport(record,index,slot);
  const base=tournamentStats(getRosterNpcCombatProfile(record.entrants[slot])!.stats,record,cfg);
  const leader=scaled(base,share.leader), helper=scaled(base,share.each);
  const count=pet&&puppet?2:1;
  return getCombatPower({...leader,health:leader.health+helper.health*count,attack:leader.attack+helper.attack*count});
}

/** 重算玩家某场对局的完整战报（结算与回放同一入口，结果逐帧一致）。 */
export function replayTournamentPlayerBattle(
  record: TournamentBattle,
  match: Pick<TournamentMatch, 'index' | 'slots'>,
  cfg = SECT_TOURNAMENT_CONFIG,
): BattleResult {
  const opponentSlot = record.entrants[match.slots[0]] === TOURNAMENT_PLAYER ? match.slots[1] : match.slots[0];
  if (record.entrants[match.slots[0]] !== TOURNAMENT_PLAYER && record.entrants[match.slots[1]] !== TOURNAMENT_PLAYER)
    throw new Error('[tournament] 该场不是玩家对局');
  const player: CombatUnit = { ...record.playerUnit, id: PLAYER_UNIT_ID };
  return runTeamBattle({
    allies:[player,...(record.playerPuppets??[])],
    enemies:opponentTeam(record,match.index,opponentSlot,cfg),
  },getTournamentBattleSeed(record.seed,match.index));
}

// ---------- 整场结算 ----------

export interface TournamentRunInput extends TournamentEntryInput {
  readonly playerUnit: CombatUnit;
  readonly playerPuppets?: readonly CombatUnit[];
}

/** 纯函数：报名即整场结算，返回可直接写入存档的记录。 */
export function runSectTournament(input: TournamentRunInput, cfg = SECT_TOURNAMENT_CONFIG): TournamentRecord {
  if (!isValidRngKeyPart(input.seed[0]) || !isValidRngKeyPart(input.seed[1])) throw new Error('[tournament] invalid seed');
  if (!Number.isInteger(input.dayKey) || input.dayKey < 0) throw new Error('[tournament] invalid dayKey');
  const entrants = shuffle(selectTournamentEntrants(input, cfg), input.seed, LANE.draw);
  // 报名时保存擂台实际属性，回放和读档不再重复折算。
  const playerPuppets = input.playerPuppets?.map(unit => {
    const stats=scaled(unit.stats,TOURNAMENT_PUPPET_BP);
    return {...unit,stats,health:stats.health};
  });
  const playerPower = getCombatPower(input.playerUnit.stats);
  const powers = entrants.map((id) => (id === TOURNAMENT_PLAYER ? playerPower : getCombatPower(tournamentStats(getRosterNpcCombatProfile(id)!.stats, input, cfg))));
  const size = entrants.length;
  const base = { scope: input.scope, track: input.track, seed: input.seed, entrants, playerUnit: input.playerUnit, playerPuppets };

  const decide = (index: number, a: number, b: number): number => {
    if (entrants[a] === TOURNAMENT_PLAYER || entrants[b] === TOURNAMENT_PLAYER) {
      const won = playerWon(replayTournamentPlayerBattle(base, { index, slots: [a, b] }, cfg));
      const playerSlot = entrants[a] === TOURNAMENT_PLAYER ? a : b;
      return won ? playerSlot : playerSlot === a ? b : a;
    }
    return roll(input.seed, LANE.judge, index) < getQuickJudgeWinRate(tournamentMatchPower(base,index,a,cfg), tournamentMatchPower(base,index,b,cfg), cfg) ? a : b;
  };

  const { winners,ranking } = resolveBracket(entrants,powers,decide);
  const playerRank = ranking.indexOf(entrants.indexOf(TOURNAMENT_PLAYER)) + 1;
  return deepFreeze({
    version: TOURNAMENT_RECORD_VERSION,
    combatVersion: TOURNAMENT_COMBAT_VERSION,
    scope: input.scope,
    track: input.track,
    sectId: input.sectId,
    dayKey: input.dayKey,
    seed: [input.seed[0], input.seed[1]] as const,
    entrants,
    playerUnit: structuredCloneUnit(input.playerUnit),
    ...(playerPuppets?.length ? {playerPuppets:playerPuppets.map(structuredCloneUnit)} : {}),
    powers,
    winners,
    ranking,
    playerRank,
    ...(input.scope === 'sect' ? { qualifiesChuanguo: playerRank <= cfg.chuanguoQualifyRank } : {}),
  });
}

const structuredCloneUnit = (unit: CombatUnit): CombatUnit => JSON.parse(JSON.stringify(unit)) as CombatUnit;

// ---------- 总排名 ----------

/**
 * 总排名：决赛定 1、2，季军赛定 3、4；其余按淘汰轮次分组，组内依次比较
 * 「击败自己者的名次（越高越前）→ 开赛战力（高者前）→ 签位号（小者前）」。
 */
export function rankTournament(record: Pick<TournamentRecord, 'entrants' | 'winners' | 'powers'>): number[] {
  const matches = getTournamentMatches(record);
  const final = matches[record.entrants.length - 2];
  const bronze = matches[record.entrants.length - 1];
  const ranking = [final.winner, final.loser, bronze.winner, bronze.loser];
  const rankOf = new Map(ranking.map((slot, i) => [slot, i]));
  const lastRound = roundsOf(record.entrants.length) - 1;
  for (let round = lastRound - 2; round >= 0; round--) {
    const group = matches
      .filter((m) => !m.bronze && m.round === round)
      .sort((x, y) =>
        rankOf.get(x.winner)! - rankOf.get(y.winner)! ||
        record.powers[y.loser] - record.powers[x.loser] ||
        x.loser - y.loser);
    for (const m of group) {
      rankOf.set(m.loser, ranking.length);
      ranking.push(m.loser);
    }
  }
  return ranking;
}

/** 名次对应的奖励档；某档上限不小于参赛人数时（如金丹 32 人场的三十二强）并入末档。 */
export function getTournamentRewardBand(rank: number, size: number, cfg = SECT_TOURNAMENT_CONFIG): TournamentRewardBand {
  const last = cfg.rewardBands.at(-1)!;
  return cfg.rewardBands.find((band) => band !== last && band.maxRank < size && rank <= band.maxRank) ?? last;
}

// ---------- 展示：爆冷 ----------

export interface TournamentUpset {
  readonly match: TournamentMatch;
  /** 败者战力 / 胜者战力 − 1，万分比 */
  readonly gapBp: number;
}

/** 某一轮的爆冷（只看 NPC 之间、低战力者胜且差距达到阈值），按差距从大到小，最多 N 条。 */
export function getTournamentUpsets(
  record: TournamentRecord,
  round: number,
  cfg = SECT_TOURNAMENT_CONFIG,
): TournamentUpset[] {
  return getTournamentMatches(record)
    .filter((m) => m.round === round &&
      record.entrants[m.winner] !== TOURNAMENT_PLAYER && record.entrants[m.loser] !== TOURNAMENT_PLAYER)
    .map((match) => {
      const power = (slot:number) => record.combatVersion===TOURNAMENT_COMBAT_VERSION
        ? tournamentMatchPower(record,match.index,slot,cfg) : record.powers[slot];
      const winner = power(match.winner);
      return {match, gapBp:winner>0 ? Math.round((power(match.loser)/winner-1)*10000) : 0};
    })
    .filter((u) => u.gapBp >= cfg.upsetGapBp && u.gapBp > 0)
    .sort((a, b) => b.gapBp - a.gapBp || a.match.index - b.match.index)
    .slice(0, cfg.upsetLimitPerRound);
}

// ---------- 存档校验 ----------

const isScope = (v: unknown): v is TournamentScope => (TOURNAMENT_SCOPES as readonly unknown[]).includes(v);
const isIntIn = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

function isCombatUnitSnapshot(v: unknown): v is CombatUnit {
  if (!isRecord(v) || typeof v.name !== 'string' || typeof v.id !== 'string' || !isRecord(v.stats)) return false;
  const stats = v.stats;
  return COMBAT_STAT_IDS.every((id) => typeof stats[id] === 'number' && Number.isFinite(stats[id])) &&
    Array.isArray(v.skills) && typeof v.health === 'number' && typeof v.spirit === 'number';
}

/**
 * 存档入口校验：结构合法且内部自洽（胜者属于对阵、排名与胜者一致、名次与资格一致）。
 * 不重跑战斗；权威性由服务端结算保证。非法时返回 undefined。
 */
export function parseTournamentRecord(raw: unknown, cfg = SECT_TOURNAMENT_CONFIG): TournamentRecord | undefined {
  if (!isRecord(raw) || raw.version !== TOURNAMENT_RECORD_VERSION) return undefined;
  const { scope, track, sectId, dayKey, seed, entrants, playerUnit, powers, winners, ranking, playerRank, combatVersion } = raw;
  if (combatVersion !== undefined && !isIntIn(combatVersion, 1, TOURNAMENT_COMBAT_VERSION)) return undefined;
  if (!isScope(scope) || !isTrack(track) || !(SECT_IDS as readonly unknown[]).includes(sectId)) return undefined;
  const size = cfg.scopes[scope].tracks[track];
  if (!size || !isIntIn(dayKey, 0, Number.MAX_SAFE_INTEGER)) return undefined;
  if (!Array.isArray(seed) || seed.length !== 2 || !seed.every(isValidRngKeyPart)) return undefined;
  if (!Array.isArray(entrants) || entrants.length !== size || new Set(entrants).size !== size) return undefined;
  if (entrants.filter((id) => id === TOURNAMENT_PLAYER).length !== 1) return undefined;
  if (!entrants.every((id) => id === TOURNAMENT_PLAYER ||
    (typeof id === 'string' && getRosterNpc(id)?.realm.realmId === track))) return undefined;
  if (!isCombatUnitSnapshot(playerUnit)) return undefined;
  const {playerPuppets}=raw;
  if(playerPuppets!==undefined && (!Array.isArray(playerPuppets)||playerPuppets.length>puppetRules.seats.length||
    !playerPuppets.every(u=>isCombatUnitSnapshot(u)&&u.kind==='puppet'&&!u.activePet&&!u.petBond&&/^artisan(-[2-4])?$/.test(u.id))||
    new Set(playerPuppets.map(u=>u.id)).size!==playerPuppets.length)) return undefined;
  if (!Array.isArray(powers) || powers.length !== size || !powers.every((p) => typeof p === 'number' && Number.isFinite(p) && p >= 0)) return undefined;
  if (!Array.isArray(winners) || winners.length !== size || !winners.every((w) => isIntIn(w, 0, size - 1))) return undefined;
  if (!Array.isArray(ranking) || ranking.length !== size) return undefined;
  const shape = { entrants: entrants as string[], winners: winners as number[], powers: powers as number[] };
  const matches = getTournamentMatches(shape);
  if (!matches.every((m) => m.slots.includes(m.winner))) return undefined;
  const expected = rankTournament(shape);
  if (expected.some((slot, i) => slot !== ranking[i])) return undefined;
  const rank = expected.indexOf(entrants.indexOf(TOURNAMENT_PLAYER)) + 1;
  if (playerRank !== rank) return undefined;
  const prize = tournamentPrizeSchema.optional().safeParse(raw.prize);
  if (!prize.success) return undefined;
  if (scope === 'sect' && raw.qualifiesChuanguo !== rank <= cfg.chuanguoQualifyRank) return undefined;
  if (scope === 'chuanguo' && raw.qualifiesChuanguo !== undefined) return undefined;
  return deepFreeze({
    version: TOURNAMENT_RECORD_VERSION,
    ...(typeof combatVersion === "number" ? {combatVersion} : {}),
    scope,
    track,
    sectId: sectId as SectId,
    dayKey,
    seed: [seed[0], seed[1]] as const,
    entrants: [...shape.entrants],
    playerUnit: structuredCloneUnit(playerUnit),
    ...(playerPuppets?.length ? {playerPuppets:playerPuppets.map(structuredCloneUnit)} : {}),
    powers: [...shape.powers],
    winners: [...shape.winners],
    ranking: [...expected],
    playerRank: rank,
    ...(prize.data ? { prize: prize.data } : {}),
    ...(scope === 'sect' ? { qualifiesChuanguo: rank <= cfg.chuanguoQualifyRank } : {}),
  });
}

/** 存档中的大比记录集合是否合法（缺省视为合法）。 */
export function validSectTournaments(value: unknown, cfg = SECT_TOURNAMENT_CONFIG): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || Object.keys(value).some((key) => !isScope(key))) return false;
  return TOURNAMENT_SCOPES.every((scope) => value[scope] === undefined ||
    parseTournamentRecord(value[scope], cfg)?.scope === scope);
}

/** 读档清理：丢弃无法再校验通过的旧记录（如名册版本升级后弟子已不存在），不让整份存档失效。 */
export function dropInvalidSectTournaments<T extends { sect: { tournaments?: unknown } }>(state: T): T {
  const value = state?.sect?.tournaments;
  if (value === undefined || validSectTournaments(value)) return state;
  const kept = isRecord(value)
    ? Object.fromEntries(TOURNAMENT_SCOPES.flatMap((scope) => {
      const record = parseTournamentRecord(value[scope]);
      return record?.scope === scope ? [[scope, record]] : [];
    }))
    : {};
  return { ...state, sect: { ...state.sect, tournaments: kept } };
}

function resolveBracket(
  entrants: readonly string[],
  powers: readonly number[],
  decide: (i: number, a: number, b: number) => number,
) {
  const size = entrants.length;
  const winners: number[] = [];
  let alive = entrants.map((_, slot) => slot);
  const semifinalLosers: number[] = [];
  while (alive.length > 1) {
    const next: number[] = [];
    for (let m = 0; m < alive.length / 2; m++) {
      const [a, b] = [alive[2 * m], alive[2 * m + 1]];
      const winner = decide(winners.length, a, b);
      winners.push(winner);
      if (alive.length === 4) semifinalLosers.push(winner === a ? b : a);
      next.push(winner);
    }
    alive = next;
  }
  winners.push(decide(size - 1, semifinalLosers[0], semifinalLosers[1]));

  const ranking = rankTournament({ entrants, winners, powers });
  return { winners, ranking };
}

/** 同组共用签表，跳过播放，沿用门内、川国 NPC 随从与季军赛规则。 */
export function discipleBracket(
  scope: TournamentScope,
  track: 'qi' | 'foundation',
  sectId: SectId,
  seed: Seed,
  team: readonly number[],
  home: readonly string[],
) {
  const size = getTournamentSize(scope, track)!;
  const pool = (scope === 'sect' ? [sectId] : SECT_IDS.filter((id) => id !== sectId)).flatMap((id) =>
    getSectTrackPool(id, track).map((n) => n.id),
  );
  const seats =
    scope === 'sect' ? [] : home.slice(0, SECT_TOURNAMENT_CONFIG.scopes.chuanguo.homeSeats! - team.length);
  const entrants = shuffle(
    [
      ...team.map((_, i) => '@' + i),
      ...seats,
      ...sample(pool, size - team.length - seats.length, seed, LANE.entrants),
    ],
    seed,
    LANE.draw,
  );
  const record = { scope, track, seed, entrants };
  const powers = entrants.map((id) =>
    id.startsWith('@')
      ? team[Number(id.slice(1))]
      : getCombatPower(tournamentStats(getRosterNpcCombatProfile(id)!.stats, record, SECT_TOURNAMENT_CONFIG)),
  );
  const power = (i: number, s: number) =>
    entrants[s].startsWith('@') ? powers[s] : npcMatchPower(record, i, s);
  const { ranking } = resolveBracket(entrants, powers, (i, a, b) =>
    roll(seed, LANE.judge, i) < getQuickJudgeWinRate(power(i, a), power(i, b)) ? a : b,
  );
  const order = ranking.map((s) => entrants[s]);
  return {
    ranks: team.map((_, i) => order.indexOf('@' + i) + 1),
    home: order
      .filter((id) => !id.startsWith('@'))
      .slice(0, SECT_TOURNAMENT_CONFIG.scopes.chuanguo.homeSeats),
  };
}
