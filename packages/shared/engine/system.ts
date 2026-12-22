import {soulCapacity} from './soulEffects';
/**
 * 系统（随身天机）玩法：子系统开启与升级、每日领取、抽奖、回收、日常任务与任务商店。
 * 纯函数：随机只来自调用方提供的私有种子，日序号只读存档内的 stamina.lastResetDayKey。
 */
import type { PlayerState } from '../types/player';
import type { BattleSeed } from '../types/combat';
import { REALMS } from './config';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction, type GameActionResult } from './action';
import { checkinCalendar, MAKEUP_COST } from './checkin';
import { getItemConfig } from './itemConfig';
import { addItem } from './inventory';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { caveV2Capacity } from './qiV2';
import { qiV2Array } from './qiV2Config';
import { unitsToMicros, RESOURCE_MICROS_PER_UNIT, CULTIVATION_MICROS_PER_POINT } from './precision';
import { debitCultivationV3 } from './cultivationV3';
import { parseCultivationAmount } from './cultivationMoney';
import {
  SYSTEM_CONFIG, curveValue, getSubsystem, getSystemItem, getSystemPool, getSystemTier, subsystemTiers, tierRank,
  type PoolEntry, type SubsystemConfig, type SystemItemId, type SystemPoolConfig, type SystemPoolId, type SystemTaskConfig, type SystemTierId,
} from './systemConfig';
import {
  copySystemState, fragmentKey, freshSystemDaily, rolloverSystemDay, systemCounters,
  type SystemDrawResult, type SystemState,
} from './systemEffects';

export type SystemCommand =
  | { type: 'checkin'; day?: number }
  | { type: 'makeup'; day: number }
  | { type: 'draw'; pool: SystemPoolId; count: 1 | 10 }
  | { type: 'synthesize'; system: string }
  | { type: 'levelUp'; system: string; times?: number }
  | { type: 'claim'; system: string; pick?: string; card?: boolean }
  | { type: 'recycle'; source: 'cultivation' | 'spiritStone'; points: number }
  | { type: 'openChest'; item: 'bloodChest' | 'artifactChest'; pick: string }
  | { type: 'activityChest'; index: number }
  | { type: 'shop'; item: 'immortalFate'; quantity: number };

const realmIndex = (id: string) => REALMS.findIndex((r) => r.id === id);
const realmReached = (state: PlayerState, id: string) => realmIndex(state.realm.realmId) >= realmIndex(id);
const today = (state: PlayerState) => state.stamina.lastResetDayKey;
const MAX = SYSTEM_CONFIG.maxLevel;

/** 读取系统存档；当日记录过期时按当前计数补开一页（只在每日重置未跑到时兜底）。 */
export function getSystemState(state: PlayerState): SystemState {
  const day = today(state);
  const s = state.system ? (state.system.daily.day === day ? state.system : rolloverSystemDay(state, day)) : rolloverSystemDay(state, day);
  return s;
}

function prepare(state: PlayerState): { next: PlayerState; sys: SystemState } {
  const next = clonePlayerState(state);
  const sys = copySystemState(getSystemState(state));
  if (sys.daily.day !== today(state)) sys.daily = freshSystemDaily(state, today(state));
  next.system = sys;
  return { next, sys };
}

// ———————————————————————— 子系统 ————————————————————————

/** 子系统下一阶：未开启时为首阶，已开启时为当前阶之后的一阶。 */
export function nextSubsystemTier(state: PlayerState, sub: SubsystemConfig): SystemTierId | null {
  const tiers = subsystemTiers(sub);
  const progress = getSystemState(state).subsystems[sub.id];
  if (!progress) return tiers[0] ?? null;
  return tiers[tiers.indexOf(progress.tier) + 1] ?? null;
}

export function subsystemLockReason(state: PlayerState, sub: SubsystemConfig): string | null {
  if (sub.minRealm && !realmReached(state, sub.minRealm)) return `${REALMS[realmIndex(sub.minRealm)]?.name ?? ''}后可用`;
  if (sub.requiresSect && !state.sect.currentSectId) return '拜入宗门后可用';
  return null;
}

/** 当前等级的每日领取量（单位：资源整数、物品个数或贡献）。 */
export function getSubsystemClaimAmount(state: PlayerState, id: string): number {
  const sub = getSubsystem(id);
  const progress = getSystemState(state).subsystems[id];
  const effect = progress && sub?.tiers[progress.tier];
  if (!sub || !effect || !progress) return 0;
  if (sub.kind === 'cave') {
    if (!state.qiV2 || !sub.warehouse) return 0;
    const capUnits = Math.floor(caveV2Capacity(state, sub.warehouse) / RESOURCE_MICROS_PER_UNIT);
    return Math.floor(capUnits * curveValue(effect.claimPct, progress.level) / 100);
  }
  if (sub.kind === 'qi') {
    if (!state.qiV2) return 0;
    return Math.floor(qiV2Array(state.spiritArrayLevel).capacity * curveValue(effect.claimPct, progress.level) / 100);
  }
  return Math.floor(curveValue(effect.amount, progress.level));
}

/** 溢出上限：仓容 × 倍数；领取可超过仓容，但不超过这条线。 */
export function getSubsystemOverflowCeiling(state: PlayerState, id: string): number | null {
  const sub = getSubsystem(id);
  if (sub?.kind === 'cave' && sub.warehouse && state.qiV2)
    return Math.floor(caveV2Capacity(state, sub.warehouse) / RESOURCE_MICROS_PER_UNIT) * SYSTEM_CONFIG.overflowCapacityMultiplier;
  if (sub?.kind === 'qi' && state.qiV2) return soulCapacity(state,qiV2Array(state.spiritArrayLevel).capacity) * SYSTEM_CONFIG.overflowCapacityMultiplier;
  return null;
}

export function getSubsystemClaimStatus(state: PlayerState, id: string) {
  const sys = getSystemState(state);
  const sub = getSubsystem(id);
  const opened = !!sys.subsystems[id];
  const baseUsed = sys.daily.claims[id] ?? 0;
  const cardsUsed = sys.daily.cards[id] ?? 0;
  const lock = sub ? subsystemLockReason(state, sub) : 'unknown';
  return {
    opened, lock, baseUsed, baseLimit: 1, cardsUsed, cardLimit: SYSTEM_CONFIG.claimCardDailyPerSystem,
    cardsHeld: sys.items.claimCard,
    canClaim: opened && !lock && baseUsed < 1,
    canUseCard: opened && !lock && baseUsed >= 1 && cardsUsed < SYSTEM_CONFIG.claimCardDailyPerSystem && sys.items.claimCard > 0,
    amount: getSubsystemClaimAmount(state, id),
    ceiling: getSubsystemOverflowCeiling(state, id),
  };
}

export const systemLevelCost = (tier: SystemTierId, level: number) =>
  (getSystemTier(tier)?.expPerLevel ?? 0) * level;

// ———————————————————————— 抽奖 ————————————————————————

/** 只检查该档的碎片对应阶位是否激活，经验、道具和等级不参与。 */
export function isSystemPoolComplete(state: PlayerState, poolId: SystemPoolId, rules: 1 | 2 = 2): boolean {
  const pool = getSystemPool(poolId);
  if (!pool || !pool.entries.length) return false;
  const sys = getSystemState(state);
  return pool.entries.every((e) => {
    if (e.type !== 'fragment') return true;
    const p = sys.subsystems[e.system];
    return !!p && (tierRank(p.tier) > tierRank(e.tier) ||
      (p.tier === e.tier && (rules === 2 || p.level >= MAX)));
  });
}

export type SystemPoolStatus = 'open' | 'locked' | 'hidden' | 'future';
/** 保留世界层开放范围，境界和上一档激活进度共同决定抽奖资格。 */
export function getSystemPoolStatus(state: PlayerState, pool: SystemPoolConfig, rules: 1 | 2 = 2): SystemPoolStatus {
  const prevDone = pool.requires === null || isSystemPoolComplete(state, pool.requires, rules);
  if (!pool.worldLayers.includes(state.worldLayer)) return prevDone ? 'future' : 'hidden';
  if (!prevDone) return 'hidden';
  if (rules === 2 && pool.minRealm && !realmReached(state, pool.minRealm)) return 'locked';
  return pool.id==='bronze' || state.commerce.qixian?.lifetime['fragment_'+pool.id]===1 ? 'open':'locked';
}

function entryEligible(sys: SystemState, e: PoolEntry): boolean {
  if (e.type !== 'fragment') return true;
  const p = sys.subsystems[e.system];
  if (p && tierRank(p.tier) >= tierRank(e.tier)) return false;
  return (sys.fragments[fragmentKey(e.system, e.tier)] ?? 0) < SYSTEM_CONFIG.fragmentsPerTier;
}

/** 当前可出的奖项及其概率（展示用，与结算同一规则）。 */
export function getSystemPoolOdds(state: PlayerState, poolId: SystemPoolId) {
  const pool = getSystemPool(poolId);
  if (!pool) return [];
  const sys = getSystemState(state);
  const live = pool.entries.filter((e) => entryEligible(sys, e));
  const total = live.reduce((n, e) => n + e.weight, 0);
  return live.map((e) => ({ entry: e, chance: total ? e.weight / total : 0 }));
}

export function getSystemDrawPlan(state: PlayerState, poolId: SystemPoolId, count: 1 | 10) {
  const pool = getSystemPool(poolId);
  const sys = getSystemState(state);
  const free = count === 10 && sys.daily.freeTenUsed < SYSTEM_CONFIG.freeTenPullsPerDay;
  const cost = pool ? (free ? 0 : pool.cost * count) : 0;
  const remaining = SYSTEM_CONFIG.dailyDrawLimit - sys.daily.draws;
  return { pool, free, cost, currency: pool?.currency ?? 'gold', remaining, held: pool ? sys.points[pool.currency] : 0 };
}

// ———————————————————————— 回收 ————————————————————————

export function getSystemRecycleRate(state: PlayerState, source: 'cultivation' | 'spiritStone', rules: 1 | 2 = SYSTEM_CONFIG.recycle.spiritStoneRules): number {
  if (source === 'spiritStone' && rules === 1) return SYSTEM_CONFIG.recycle.gold.legacySpiritStonePerPoint[state.realm.realmId] ?? 0;
  const table = source === 'cultivation' ? SYSTEM_CONFIG.recycle.gold.cultivationPerPoint : SYSTEM_CONFIG.recycle.gold.spiritStonePerPoint;
  return table[state.realm.realmId] ?? 0;
}

/** 当前余额最多可兑换的金色系统点。 */
export function getSystemRecycleMax(state: PlayerState, source: 'cultivation' | 'spiritStone', rules: 1 | 2 = SYSTEM_CONFIG.recycle.spiritStoneRules): number {
  const rate = getSystemRecycleRate(state, source, rules);
  if (!rate) return 0;
  let max = 0;
  if (source === 'cultivation') {
    if (!state.cultivationV3) return 0;
    max = Number(parseCultivationAmount(state.realm.cultivationMicro) / (BigInt(rate) * BigInt(CULTIVATION_MICROS_PER_POINT)));
  } else max = Math.floor(state.resources.spiritStone / unitsToMicros(rate));
  return Math.min(max, SYSTEM_CONFIG.recycle.maxPointsPerAction);
}

// ———————————————————————— 日常任务 ————————————————————————

const total = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((n, v) => n + v, 0);

export function systemTaskProgress(state: PlayerState, task: SystemTaskConfig): number {
  const sys = getSystemState(state);
  const d = sys.daily, day = d.day;
  switch (task.kind) {
    case 'checkin': return d.checkin ? 1 : 0;
    case 'draw': return d.draws;
    case 'recycle': return d.recycles;
    case 'claim': return total(d.claims) + total(d.cards);
    case 'counter': return task.counter ? Math.max(0, systemCounters(state)[task.counter] - (d.base[task.counter] ?? 0)) : 0;
    case 'explore': return total(state.mapProgress.dailyRunsByRealm);
    case 'sweep': return total(state.mapProgress.dailySweepsByRealm);
    case 'sectSalary': return state.sect.currentSectId && state.sect.salaryDay === state.sect.dayIndex ? 1 : 0;
    case 'sectBounty': return state.sect.bountyDay === state.sect.dayIndex ? state.sect.completedBountyIds.length : 0;
    case 'sectRetreat': return state.sect.retreatDay === state.sect.dayIndex ? 1 : 0;
    case 'wanderer': return state.mapProgress.wandererGiftDay === day ? 1 : 0;
    case 'wending': return state.trials.wendingDayKey === day ? state.trials.wendingDailyFloor ?? 0 : 0;
    case 'xuanlu': return state.trials.xuanlu?.sweepDay === day ? 1 : 0;
    case 'dailyRealm': return state.dailyRealms?.day === day ? Object.keys(state.dailyRealms.cleared).length : 0;
    case 'sumeru': return Object.values(state.sumeru?.used ?? {}).filter((d2) => d2 === day).length;
  }
}

export function systemTaskLock(state: PlayerState, task: SystemTaskConfig): string | null {
  if (!realmReached(state, task.minRealm)) return `${REALMS[realmIndex(task.minRealm)]?.name ?? ''}开放`;
  if (task.requires === 'sect' && !state.sect.currentSectId) return '拜入宗门后开放';
  if (task.requires === 'pet' && !(state.pets?.owned.length)) return '收服灵兽后开放';
  if (task.requires === 'resourceSystem' &&
    !SYSTEM_CONFIG.subsystems.some((s) => s.category === 'resource' && getSystemState(state).subsystems[s.id]))
    return '开启资源子系统后开放';
  return null;
}

export const systemTaskPoints = (state: PlayerState, task: SystemTaskConfig) =>
  task.focusRealm === state.realm.realmId && task.focusPoints ? task.focusPoints : task.points;

/** 当前境界可见的日常任务：境界未到的不出现，条件未满足的显示为待开放。 */
export function getSystemTasks(state: PlayerState) {
  return SYSTEM_CONFIG.tasks
    .filter((t) => realmReached(state, t.minRealm))
    .map((task) => {
      const lock = systemTaskLock(state, task);
      const progress = lock ? 0 : Math.min(task.target, systemTaskProgress(state, task));
      return { task, lock, progress, done: !lock && progress >= task.target, points: systemTaskPoints(state, task),
        focus: task.focusRealm === state.realm.realmId };
    });
}

export function getSystemActivity(state: PlayerState): number {
  const points = getSystemTasks(state).reduce((n, t) => n + (t.done ? t.points : 0), 0);
  return Math.min(SYSTEM_CONFIG.activity.max, points);
}

export function getActivityChestReward(state: PlayerState, index: number) {
  const chest = SYSTEM_CONFIG.activity.chests[index];
  if (!chest) return null;
  const base = SYSTEM_CONFIG.activity.chestStoneBase[state.realm.realmId] ?? 0;
  return { spiritStones: base * chest.stoneMultiplier, taskPoints: chest.taskPoints, threshold: chest.threshold };
}

/** 有可领取内容时小精灵亮起提示。 */
export function getSystemAttention(state: PlayerState) {
  const sys = getSystemState(state);
  const activity = getSystemActivity(state);
  const chests = SYSTEM_CONFIG.activity.chests.filter((c, i) => activity >= c.threshold && !sys.daily.chests.includes(i)).length;
  const claims = SYSTEM_CONFIG.subsystems.filter((s) => s.category === 'resource' && getSubsystemClaimStatus(state, s.id).canClaim).length;
  const free = sys.daily.freeTenUsed < SYSTEM_CONFIG.freeTenPullsPerDay;
  const synth = SYSTEM_CONFIG.subsystems.filter((s) => {
    const tier = nextSubsystemTier(state, s);
    const p = sys.subsystems[s.id];
    return tier && (!p || p.level >= MAX) && (sys.fragments[fragmentKey(s.id, tier)] ?? 0) >= SYSTEM_CONFIG.fragmentsPerTier;
  }).length;
  return { checkin: !sys.daily.checkin, chests, claims, free, synth,
    total: (sys.daily.checkin ? 0 : 1) + chests + claims + (free ? 1 : 0) + synth };
}

// ———————————————————————— 结算 ————————————————————————

type SystemResult = GameActionResult<{ command: SystemCommand['type']; message: string; draw?: SystemDrawResult[]; amount?: number }>;

const ok = (next: PlayerState, command: SystemCommand['type'], message: string, extra: { draw?: SystemDrawResult[]; amount?: number } = {}): SystemResult =>
  succeedAction(next, { command, message, ...extra });

function grantItem(next: PlayerState, itemId: string, quantity: number): PlayerState | string {
  const r = addItem(next, itemId, quantity);
  return r.ok ? r.nextState : r.reason;
}

export function executeSystem(state: PlayerState, command: SystemCommand, seed: BattleSeed): SystemResult {
  if (state.stamina.lastResetDayKey < 0) return rejectAction(state, 'system_day_pending');
  switch (command.type) {
    case 'checkin':
    case 'makeup': {
      const { next, sys } = prepare(state);
      const { days, today, remaining } = checkinCalendar(sys);
      const paid = command.type === 'makeup';
      const target = days.find(d => d.day === (paid ? command.day : command.day ?? today));
      if (!target || (paid ? target.day >= today : target.day !== today))
        return rejectAction(state, 'checkin_date_invalid');
      if (target.claimed) return rejectAction(state, 'system_checked_in');
      if (paid) {
        if (!remaining) return rejectAction(state, 'makeup_limit');
        if (next.immortalFate < MAKEUP_COST) return rejectAction(state, 'makeup_fate');
        next.immortalFate -= MAKEUP_COST;
        sys.daily.makeups = (sys.daily.makeups ?? 0) + 1;
      } else sys.daily.checkin = true;
      sys.checkinDays = days.filter(d => d.claimed || d === target).map(d => d.day);
      const reward = target.reward;
      const message = (name: string) => `${target.date}日${paid ? '补签' : '签到'}，获得${name} × ${reward.amount}`;
      if (reward.kind === 'material') {
        const granted = grantItem(next, reward.itemId, reward.amount);
        if (typeof granted === 'string') return rejectAction(state, granted);
        return ok(granted, command.type, message(getItemConfig(reward.itemId)!.name));
      }
      if (reward.kind === 'fate') next.immortalFate += reward.amount;
      else next.resources.spiritStone += unitsToMicros(reward.amount);
      return ok(next, command.type, message(reward.kind === 'fate' ? '仙缘' : '灵石'));
    }
    case 'synthesize': {
      const sub = getSubsystem(command.system);
      if (!sub) return rejectAction(state, 'unknown_subsystem');
      const tier = nextSubsystemTier(state, sub);
      if (!tier) return rejectAction(state, 'subsystem_max_tier');
      const { next, sys } = prepare(state);
      const current = sys.subsystems[sub.id];
      if (current && current.level < MAX) return rejectAction(state, 'subsystem_level_required');
      const key = fragmentKey(sub.id, tier);
      const held = sys.fragments[key] ?? 0;
      if (held < SYSTEM_CONFIG.fragmentsPerTier) return rejectAction(state, 'insufficient_fragments');
      const left = held - SYSTEM_CONFIG.fragmentsPerTier;
      if (left) sys.fragments[key] = left; else delete sys.fragments[key];
      sys.subsystems[sub.id] = { tier, level: 1 };
      const tierName = getSystemTier(tier)?.name ?? '';
      return ok(next, 'synthesize', current ? `${sub.name}晋为${tierName}阶` : `${tierName}阶${sub.name}已开启`);
    }
    case 'levelUp': {
      const sub = getSubsystem(command.system);
      const times = command.times ?? 1;
      if (!sub || !Number.isSafeInteger(times) || times < 1 || times > MAX) return rejectAction(state, 'invalid_system_action');
      const { next, sys } = prepare(state);
      const p = sys.subsystems[sub.id];
      if (!p) return rejectAction(state, 'subsystem_closed');
      if (p.level >= MAX) return rejectAction(state, 'subsystem_max_level');
      let done = 0;
      while (done < times && p.level < MAX) {
        const cost = systemLevelCost(p.tier, p.level);
        if (sys.exp < cost) break;
        sys.exp -= cost;
        p.level++;
        done++;
      }
      if (!done) return rejectAction(state, 'insufficient_system_exp');
      return ok(next, 'levelUp', `${sub.name}升至 ${p.level} 级`);
    }
    case 'claim': {
      const sub = getSubsystem(command.system);
      if (!sub || sub.category !== 'resource') return rejectAction(state, 'unknown_subsystem');
      const status = getSubsystemClaimStatus(state, sub.id);
      if (!status.opened) return rejectAction(state, 'subsystem_closed');
      if (status.lock) return rejectAction(state, 'subsystem_locked');
      if (command.card ? !status.canUseCard : !status.canClaim) return rejectAction(state, command.card ? 'claim_card_unavailable' : 'system_claimed');
      const amount = status.amount;
      if (amount <= 0) return rejectAction(state, 'system_claim_empty');
      let { next, sys } = prepare(state);
      let credited = amount, message = '';
      if (sub.kind === 'cave' && sub.warehouse) {
        const ceiling = unitsToMicros(status.ceiling ?? 0);
        const room = ceiling - next.resources[sub.warehouse];
        const add = Math.min(unitsToMicros(amount), room);
        if (add <= 0) return rejectAction(state, 'system_overflow_full');
        next.resources[sub.warehouse] += add;
        credited = Math.floor(add / RESOURCE_MICROS_PER_UNIT);
        message = `${sub.resourceName} +${credited}`;
      } else if (sub.kind === 'qi') {
        const room = (status.ceiling ?? 0) - next.spiritQi;
        const add = Math.min(amount, room);
        if (add <= 0) return rejectAction(state, 'system_overflow_full');
        next.spiritQi += add;
        credited = add;
        message = `灵气 +${add}`;
      } else if (sub.kind === 'contribution') {
        if (!next.sect.currentSectId) return rejectAction(state, 'subsystem_locked');
        next.sect.contribution += amount;
        message = `宗门贡献 +${amount}`;
      } else if (sub.kind === 'pick') {
        if (!command.pick || !sub.picks?.includes(command.pick)) return rejectAction(state, 'invalid_system_pick');
        const granted = grantItem(next, command.pick, amount);
        if (typeof granted === 'string') return rejectAction(state, granted);
        next = granted;
        sys = next.system!;
        message = `领取 ${amount} 份`;
      } else return rejectAction(state, 'unknown_subsystem');
      if (command.card) {
        sys.items.claimCard--;
        sys.daily.cards[sub.id] = (sys.daily.cards[sub.id] ?? 0) + 1;
      } else sys.daily.claims[sub.id] = (sys.daily.claims[sub.id] ?? 0) + 1;
      return ok(next, 'claim', message, { amount: credited });
    }
    case 'draw': {
      const pool = getSystemPool(command.pool);
      if (!pool || (command.count !== 1 && command.count !== 10)) return rejectAction(state, 'invalid_system_action');
      if (!isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh)) return rejectAction(state, 'invalid_seed');
      if (getSystemPoolStatus(state, pool) !== 'open') return rejectAction(state, 'system_pool_locked');
      const plan = getSystemDrawPlan(state, pool.id, command.count);
      if (plan.remaining < command.count) return rejectAction(state, 'system_draw_limit');
      const { next, sys } = prepare(state);
      if (!plan.free && sys.points[pool.currency] < plan.cost) return rejectAction(state, 'insufficient_system_points');
      if (plan.free) sys.daily.freeTenUsed++;
      else sys.points[pool.currency] -= plan.cost;
      const results: SystemDrawResult[] = [];
      for (let i = 0; i < command.count; i++) {
        const live = pool.entries.filter((e) => entryEligible(sys, e));
        const weight = live.reduce((n, e) => n + e.weight, 0);
        sys.serial++;
        let roll = keyedUniform(seed.keyLow, seed.keyHigh, sys.serial) * weight;
        const hit = live.find((e) => (roll -= e.weight) < 0) ?? live[live.length - 1];
        if (!hit) return rejectAction(state, 'system_pool_empty');
        if (hit.type === 'fragment') {
          const key = fragmentKey(hit.system, hit.tier);
          sys.fragments[key] = (sys.fragments[key] ?? 0) + 1;
          results.push({ type: 'fragment', system: hit.system, tier: hit.tier });
        } else if (hit.type === 'exp') {
          sys.exp += hit.amount;
          results.push({ type: 'exp', amount: hit.amount });
        } else {
          sys.items[hit.item] += hit.count;
          results.push({ type: 'item', item: hit.item, count: hit.count });
        }
      }
      sys.daily.draws += command.count;
      sys.lastDraw = { poolId: pool.id, serial: sys.serial, free: plan.free, results };
      return ok(next, 'draw', `${pool.name}${command.count === 10 ? '十连' : '单抽'}完成`, { draw: results });
    }
    case 'recycle': {
      const points = command.points;
      if (!Number.isSafeInteger(points) || points < 1 || points > SYSTEM_CONFIG.recycle.maxPointsPerAction)
        return rejectAction(state, 'invalid_system_action');
      const rate = getSystemRecycleRate(state, command.source);
      if (!rate) return rejectAction(state, 'system_recycle_closed');
      const { next, sys } = prepare(state);
      if (command.source === 'cultivation') {
        if (!next.cultivationV3) return rejectAction(state, 'system_recycle_closed');
        const cost = BigInt(points) * BigInt(rate) * BigInt(CULTIVATION_MICROS_PER_POINT);
        if (parseCultivationAmount(next.realm.cultivationMicro) < cost) return rejectAction(state, 'insufficient_cultivation');
        debitCultivationV3(next, cost);
      } else {
        const cost = unitsToMicros(points * rate);
        if (next.resources.spiritStone < cost) return rejectAction(state, 'insufficient_currency');
        next.resources.spiritStone -= cost;
      }
      sys.points.gold += points;
      sys.daily.recycles++;
      return ok(next, 'recycle', `金色系统点 +${points}`, { amount: points });
    }
    case 'openChest': {
      const item = getSystemItem(command.item);
      if (!item?.picks || !item.amount || !item.picks.includes(command.pick)) return rejectAction(state, 'invalid_system_pick');
      const { next, sys } = prepare(state);
      if (sys.items[command.item as SystemItemId] < 1) return rejectAction(state, 'system_item_missing');
      sys.items[command.item as SystemItemId]--;
      const granted = grantItem(next, command.pick, item.amount);
      if (typeof granted === 'string') return rejectAction(state, granted);
      return ok(granted, 'openChest', `${item.name}已开启`, { amount: item.amount });
    }
    case 'activityChest': {
      const reward = getActivityChestReward(state, command.index);
      if (!reward || !Number.isSafeInteger(command.index)) return rejectAction(state, 'invalid_system_action');
      if (getSystemActivity(state) < reward.threshold) return rejectAction(state, 'system_activity_short');
      const { next, sys } = prepare(state);
      if (sys.daily.chests.includes(command.index)) return rejectAction(state, 'system_chest_claimed');
      sys.daily.chests.push(command.index);
      next.resources.spiritStone += unitsToMicros(reward.spiritStones);
      sys.taskPoints += reward.taskPoints;
      return ok(next, 'activityChest', `灵石 +${reward.spiritStones}，任务点 +${reward.taskPoints}`);
    }
    case 'shop': {
      const goods = SYSTEM_CONFIG.shop.find((g) => g.id === command.item);
      const qty = command.quantity;
      if (!goods || !Number.isSafeInteger(qty) || qty < 1 || qty > 100_000) return rejectAction(state, 'invalid_system_action');
      const { next, sys } = prepare(state);
      const price = goods.price * qty;
      if (sys.taskPoints < price) return rejectAction(state, 'insufficient_task_points');
      sys.taskPoints -= price;
      next.immortalFate += qty;
      return ok(next, 'shop', `仙缘 +${qty}`, { amount: qty });
    }
  }
}
