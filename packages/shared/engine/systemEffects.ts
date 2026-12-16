import { checkinMonth, MAKEUP_LIMIT } from './checkin';
import balance from '../config/balanceV021.json';
/**
 * 系统（随身天机）存档结构与只读效果。
 * 本文件只依赖配置与类型，供属性、洞府、渡劫、每日重置等底层模块引用，避免循环依赖。
 */
import type { PlayerState } from '../types/player';
import {
  SYSTEM_CONFIG, SYSTEM_COUNTER_IDS, curveValue, getSubsystem,
  type SystemCounterId, type SystemCurrencyId, type SystemItemId, type SystemPoolId, type SystemTierId,
} from './systemConfig';

export interface SystemSubsystemProgress { tier: SystemTierId; level: number }
export type SystemDrawResult =
  | { type: 'fragment'; system: string; tier: SystemTierId }
  | { type: 'exp'; amount: number }
  | { type: 'item'; item: SystemItemId; count: number };
export interface SystemDailyState {
  day: number;
  checkin: boolean;
  makeups?: number;
  /** 今日已抽次数（含免费十连）。 */
  draws: number;
  freeTenUsed: number;
  recycles: number;
  /** 各资源子系统今日常规领取次数。 */
  claims: Record<string, number>;
  /** 各资源子系统今日已用领取次数卡。 */
  cards: Record<string, number>;
  /** 已领取的活跃宝箱序号。 */
  chests: number[];
  /** 当日首刻的累计计数快照，日常任务进度 = 当前计数 − 快照。 */
  base: Record<SystemCounterId, number>;
}
export interface SystemState {
  version: 1;
  points: Record<SystemCurrencyId, number>;
  exp: number;
  taskPoints: number;
  subsystems: Record<string, SystemSubsystemProgress>;
  /** 键为 `${子系统}:${阶}`。 */
  fragments: Record<string, number>;
  items: Record<SystemItemId, number>;
  /** 抽奖随机数序号，单调递增。 */
  serial: number;
  daily: SystemDailyState;
  checkinDays?: number[];
  lastDraw: { poolId: SystemPoolId; serial: number; free: boolean; results: SystemDrawResult[] } | null;
}

export const fragmentKey = (system: string, tier: SystemTierId) => `${system}:${tier}`;

const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const v of values) total += Number.isFinite(v) ? v : 0;
  return total;
};

/** 日常任务用的单调计数：只读取既有存档字段，不改动任何玩法。 */
export function systemCounters(state: PlayerState): Record<SystemCounterId, number> {
  return {
    gongfa: sum(Object.values(state.skills.learned).map((p) => (p.level ?? 0) + 1)),
    cave: sum(Object.values(state.caveFacilityLevels)) + (state.qiV2?.recruited ?? 0),
    roots: sum(Object.values(state.spiritRoots.stages)) + state.spiritArrayLevel,
    alchemy: sum(Object.values(state.alchemy?.crafted ?? {})),
    forging: state.forging?.actionId ?? 0,
    enhance: state.enhancementSerial ?? 0,
  };
}

export function freshSystemDaily(state: PlayerState, day: number): SystemDailyState {
  return {
    day, checkin: false, draws: 0, freeTenUsed: 0, recycles: 0,
    claims: {}, cards: {}, chests: [], base: systemCounters(state),
  };
}

export function createInitialSystemState(state: PlayerState, day: number): SystemState {
  return {
    version: 1,
    points: { gold: 0, cyan: 0, red: 0 },
    exp: 0,
    taskPoints: 0,
    subsystems: {},
    fragments: {},
    items: { claimCard: 0, bloodChest: 0, artifactChest: 0 },
    serial: 0,
    daily: freshSystemDaily(state, day),
    lastDraw: null,
  };
}

/** 每日重置时调用：没有系统存档就建档，跨日则重开当日记录并记下计数快照。 */
export function rolloverSystemDay(state: PlayerState, day: number): SystemState {
  const current = state.system;
  if (!current) return createInitialSystemState(state, day);
  if (current.daily.day === day) return current;
  const { start } = checkinMonth(day);
  const signed = new Set(current.checkinDays);
  if (current.daily.checkin) signed.add(current.daily.day);
  return { ...current, daily: freshSystemDaily(state, day), checkinDays: [...signed].filter(d => d >= start && d < day) };
}

export function copySystemState(s: SystemState): SystemState {
  return {
    ...s,
    ...(s.checkinDays && { checkinDays: [...s.checkinDays] }),
    points: { ...s.points },
    subsystems: Object.fromEntries(Object.entries(s.subsystems).map(([id, p]) => [id, { ...p }])),
    fragments: { ...s.fragments },
    items: { ...s.items },
    daily: {
      ...s.daily,
      claims: { ...s.daily.claims },
      cards: { ...s.daily.cards },
      chests: [...s.daily.chests],
      base: { ...s.daily.base },
    },
    lastDraw: s.lastDraw ? { ...s.lastDraw, results: s.lastDraw.results.map((r) => ({ ...r })) } : null,
  };
}

function effectOf(state: PlayerState, id: string) {
  const progress = state.system?.subsystems[id];
  const sub = getSubsystem(id);
  if (!progress || !sub) return null;
  const effect = sub.tiers[progress.tier];
  return effect ? { sub, effect, level: progress.level } : null;
}

/** 战斗子系统的固定属性加成（与装备、功法同属固定来源，参与灵根百分比放大）。 */
export function effectiveSystemStat(realm: PlayerState['realm']['realmId'], raw:number, stat: string | undefined) {
  const realmShare = stat === 'attack' || stat === 'health' ? balance.systemAttackHealthPercent : balance.systemStatPercent;
  return Math.round(raw * realmShare[realm] / 100);
}
export function systemStatBonuses(state: PlayerState): Partial<Record<'attack' | 'health' | 'physicalResist' | 'magicResist', number>> {
  const out: Partial<Record<'attack' | 'health' | 'physicalResist' | 'magicResist', number>> = {};
  for (const sub of SYSTEM_CONFIG.subsystems) {
    if (sub.kind !== 'stat' || !sub.stat) continue;
    const e = effectOf(state, sub.id);
    if (e) out[sub.stat] = (out[sub.stat] ?? 0) + effectiveSystemStat(state.realm.realmId, curveValue(e.effect.stat, e.level), sub.stat);
  }
  return out;
}

export function systemQiBp(state: Pick<PlayerState, 'system'>): number {
  const progress = state.system?.subsystems.qi_aid;
  const effect = progress && getSubsystem('qi_aid')?.tiers[progress.tier];
  return effect ? curveValue(effect.outputPct, progress.level) * 100 : 0;
}

/** 洞府辅助：对应设施每轮产出的百分比加成。 */
export function systemCaveOutputPct(state: Pick<PlayerState, 'system'>, facility: string): number {
  const sub = SYSTEM_CONFIG.subsystems.find((s) => s.kind === 'cave' && s.facility === facility);
  const progress = sub && state.system?.subsystems[sub.id];
  const effect = progress && sub.tiers[progress.tier];
  return effect ? curveValue(effect.outputPct, progress.level) : 0;
}

/** 渡劫堪破：成功率加成（小数）。 */
export function systemTribulationBonus(state: PlayerState): number {
  const e = effectOf(state, 'tribulation');
  return e ? Math.round(curveValue(e.effect.ratePct, e.level) * 100) / 10_000 : 0;
}

/** 炼丹大师：材料消耗减免百分比（向下取整由调用方处理）。 */
export function systemAlchemyDiscountPct(state: PlayerState): number {
  const e = effectOf(state, 'alchemy');
  return e ? curveValue(e.effect.discountPct, e.level) : 0;
}

const isWhole = (n: unknown, max = Number.MAX_SAFE_INTEGER): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function validSystemState(state: PlayerState): boolean {
  const s = state.system;
  if (s === undefined) return true;
  if (!isRecord(s) || s.version !== 1 || !isRecord(s.points) || !isRecord(s.subsystems) || !isRecord(s.fragments) ||
    !isRecord(s.items) || !isRecord(s.daily) || !isWhole(s.exp) || !isWhole(s.taskPoints) || !isWhole(s.serial)) return false;
  if (!(['gold', 'cyan', 'red'] as const).every((c) => isWhole(s.points[c]))) return false;
  if (!(['claimCard', 'bloodChest', 'artifactChest'] as const).every((i) => isWhole(s.items[i]))) return false;
  for (const [id, p] of Object.entries(s.subsystems)) {
    const sub = getSubsystem(id);
    if (!sub || !isRecord(p) || !sub.tiers[p.tier as SystemTierId] || !isWhole(p.level, SYSTEM_CONFIG.maxLevel) || p.level < 1) return false;
  }
  for (const [key, n] of Object.entries(s.fragments)) {
    const [id, tier] = key.split(':');
    if (!getSubsystem(id)?.tiers[tier as SystemTierId] || !isWhole(n, 10_000)) return false;
  }
  const d = s.daily;
  if (!Number.isSafeInteger(d.day) || d.day < -1 || typeof d.checkin !== 'boolean' ||
    !isWhole(d.draws, SYSTEM_CONFIG.dailyDrawLimit) || !isWhole(d.freeTenUsed, SYSTEM_CONFIG.freeTenPullsPerDay) ||
    !isWhole(d.recycles) || !isRecord(d.claims) || !isRecord(d.cards) || !Array.isArray(d.chests) || !isRecord(d.base)) return false;
  if (d.makeups !== undefined && !isWhole(d.makeups, MAKEUP_LIMIT)) return false;
  if (s.checkinDays !== undefined) {
    const days = s.checkinDays;
    const { start } = checkinMonth(d.day);
    if (!Array.isArray(days) || days.length > 31 || new Set(days).size !== days.length ||
      !days.every(n => Number.isSafeInteger(n) && n >= start && n <= d.day) ||
      days.includes(d.day) !== d.checkin || days.length < (d.makeups ?? 0) + Number(d.checkin)) return false;
  } else if (d.makeups) return false;
  if (!Object.entries(d.claims).every(([id, n]) => getSubsystem(id) && isWhole(n, 100))) return false;
  if (!Object.entries(d.cards).every(([id, n]) => getSubsystem(id) && isWhole(n, SYSTEM_CONFIG.claimCardDailyPerSystem))) return false;
  if (!d.chests.every((i) => isWhole(i, SYSTEM_CONFIG.activity.chests.length - 1)) || new Set(d.chests).size !== d.chests.length) return false;
  if (!SYSTEM_COUNTER_IDS.every((c) => Number.isSafeInteger(d.base[c]))) return false;
  if (s.lastDraw !== null && (!isRecord(s.lastDraw) || !Array.isArray(s.lastDraw.results) || s.lastDraw.results.length > 10)) return false;
  return true;
}
