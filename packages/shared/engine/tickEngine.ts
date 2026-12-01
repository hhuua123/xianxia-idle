import { migrateNumericState, CULTIVATION_WORK_SCALE } from './numeric';
import { grantCultivation, getCultivationStorageCap } from './cultivation';
import { getWorldCycleStatus, CYCLE_CONFIG, gameAgeSeconds } from './cycleConfig';
/**
 * 确定性时间推演引擎（tickEngine，复审整改 R2-续：整数秒时间契约）。
 *
 * 前端基于 lastSyncServerTime 本地调用它做视觉推演，
 * 服务端在 POST /api/sync 时用权威 deltaSec 调用它做最终结算——
 * 两端复用同一纯函数，保证数值零漂移。
 *
 * 红线：无副作用、无 Math.random、无 Date.now、无 DOM/Node 依赖。
 *
 * ## 时间精度契约（见 engine/precision.ts）
 *
 * - deltaSeconds 只接受**非负整数秒**：小数秒入参一律在入口抛错拒绝，
 *   绝不逐次截断/四舍五入/静默丢弃（否则 60 次 1/60 秒与 1 次 1 秒
 *   会得到不同的破境资格）；
 * - 调用方时间源统一定义为**非负整数毫秒**（Date.now() / 服务端时间戳
 *   的天然单位）：零碎毫秒经 accumulateWholeSeconds 累计，整秒由累计
 *   总毫秒的整数除法一次性派生，全程无浮点重复加法、无累计漂移；
 * - 修为每满 5 秒结算一次整点，未满轮的时间与加权努力独立保留，
 *   每轮向下取整；任何整数分批（288×5 秒 vs 1×1440 秒等）结果一致；
 * - 分段边界以「相对起点的秒偏移」表达，收益不经过绝对年龄相减。
 */

import { getOriginCultivationMultiplier } from './stats';
import { advanceEncounters } from './encounter';
import { DECAY, INJURY, TIME, getRealmConfig } from './config';
import { settleCaveProduction } from './cave';
import { settleSectDutyTick } from './sectDuty';
import { expPerLayerMicro, CULTIVATION_MICROS_PER_POINT } from './precision';
import { getSpiritArrayLevel } from './spiritRoot';
import { clonePlayerState } from './state';
import type { PlayerState, ResourceId } from '../types/player';

/** 供《出关纪要》卡片展示的单次闭关结算摘要 */
export interface TickSummary {
  /** 实际结算的现实秒数（已按 24 小时离线上限封顶） */
  appliedSeconds: number;
  newEncounterCount: number;
  lifespanConsumedYears: number;
  lifespanRemainingYears: number;
  /** 入参秒数是否超出离线上限被截断 */
  capped: boolean;
  /** 本次闭关经过的游戏年数 */
  closedYears: number;
  /** 本次结算新增修为（定点整数，单位：微修为；展示换算用 cultivationPoints） */
  cultivationGainedMicro: number;
  /** 扣除末层封存溢出后的实际入账（出关纪要使用） */
  cultivationAppliedMicro: number;
  /** 自动突破的小层数 */
  layersAdvanced: number;
  /** 结算后是否处于衰朽压制（寿元大限将至） */
  isDecaying: boolean;
  /** 本次结算中重伤是否痊愈 */
  healedInjury: boolean;
  /** 是否停在末层满修为（等待玩家手动破境/渡劫） */
  hitLayerCap: boolean;
  /** 本次结算实际入账的灵气（满池溢出部分不计入） */
  qiGained: number;
  /** 灵气池是否已满（溢出部分封存丢弃） */
  qiCapped: boolean;
  /** 结算后洞府停产状态（持续状态；恢复仅由洞府管理动作触发，复审 B1） */
  caveHalted: boolean;
  /** 洞府各资源增量（定点整数微单位；food 可为负） */
  resourcesGainedMicro: Record<ResourceId, number>;
}

export interface TickResult {
  nextState: PlayerState;
  summary: TickSummary;
}

/**
 * 应用一段现实时间，推演修为、年龄、重伤与寿元变化。
 *
 * - deltaSeconds 必须为**非负整数**（时间精度契约）：NaN / ±Infinity /
 *   小数秒一律抛错拒绝；不足一秒的时间由调用方经 accumulateWholeSeconds
 *   累计攒满整秒后传入；
 * - 强制封顶 24 小时（86400 秒 = 12 游戏年），有限负整数按 0 处理；
 * - 修为效率分段结算：重伤痊愈与寿元大限可能发生在闭关中途；
 * - 小层满修为自动无损晋升；末层满后封存，等待手动破境/渡劫；
 * - 寿元耗尽不删档：进入衰朽压制，修为获取效率大幅折扣。
 */
export function applyTimeTick(state: PlayerState, deltaSeconds: number): TickResult {
  if (!Number.isFinite(deltaSeconds)) {
    throw new Error(
      '[tickEngine] deltaSeconds 必须为有限实数，拒绝 NaN / Infinity 入参以免污染存档',
    );
  }
  if (!Number.isInteger(deltaSeconds)) {
    throw new Error(
      '[tickEngine] deltaSeconds 必须为整数秒（时间精度契约）：小数秒会在逐次舍入中' +
        '丢失收益余量并改变晋层/破境资格。调用方应以整数毫秒为时间源，' +
        '经 accumulateWholeSeconds 累计攒满整秒后再传入引擎',
    );
  }
  state = migrateNumericState(state);
  const capped = deltaSeconds > TIME.maxOfflineSeconds;
  const appliedSeconds = Math.max(0, Math.min(deltaSeconds, TIME.maxOfflineSeconds));
  const closedYears = appliedSeconds / TIME.realSecondsPerGameYear;

  let next = clonePlayerState(state);
  const realmConfig = getRealmConfig(state.realm.realmId);

  const startAge = state.age;
  const totalLifespanCap = state.lifespan.base + state.lifespan.bonusYears;

  // —— 分段边界以「相对起点的秒偏移」表达（避免绝对年龄相减放大浮点误差） ——
  const healOffsetSeconds = state.injury.active
    ? gameAgeSeconds(state.injury.healAtAge) - gameAgeSeconds(startAge)
    : Number.POSITIVE_INFINITY;
  const capOffsetSeconds = gameAgeSeconds(totalLifespanCap) - gameAgeSeconds(startAge);

  const cuts = [0, appliedSeconds];
  const cycleStartSeconds = gameAgeSeconds(startAge),
    periodSeconds = CYCLE_CONFIG.periodYears * TIME.realSecondsPerGameYear;
  for (
    let cycle = Math.floor(cycleStartSeconds / periodSeconds);
    cycle * periodSeconds < cycleStartSeconds + appliedSeconds;
    cycle++
  ) {
    for (const boundary of [
      cycle * periodSeconds + CYCLE_CONFIG.calmYears * TIME.realSecondsPerGameYear,
      (cycle + 1) * periodSeconds,
    ]) {
      const offset = boundary - cycleStartSeconds;
      if (offset > 0 && offset < appliedSeconds) cuts.push(offset);
    }
  }
  if (healOffsetSeconds > 0 && healOffsetSeconds < appliedSeconds) {
    cuts.push(healOffsetSeconds);
  }
  if (capOffsetSeconds > 0 && capOffsetSeconds < appliedSeconds) {
    cuts.push(capOffsetSeconds);
  }
  const buffEnd = state.cultivationBuff?.remainingSeconds ?? 0;
  if (buffEnd > 0 && buffEnd < appliedSeconds) cuts.push(buffEnd);
  cuts.sort((a, b) => a - b);

  // —— 同一分段同时结算修为与灵气（重伤只减修为；衰朽同时压制灵气吸收） ——
  const arrayConfig = getSpiritArrayLevel(state.spiritArrayLevel);
  let cultivationGainedMicro = 0;
  let progress = state.cultivationRoundProgressSec,
    work = state.cultivationRoundWork;
  const roundSeconds = TIME.cultivationRoundSeconds;
  let qiGainedRaw = 0;
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const from = cuts[i];
    const to = cuts[i + 1];
    if (to <= from) continue;
    const injured = state.injury.active && from < healOffsetSeconds;
    const decaying = from >= capOffsetSeconds;
    const multiplier =
      (getWorldCycleStatus((cycleStartSeconds + from) / TIME.realSecondsPerGameYear).type ===
      'spirit_tide'
        ? CYCLE_CONFIG.spiritTideMultiplier
        : 1) *
      getOriginCultivationMultiplier(state) *
      (from < buffEnd ? state.cultivationBuff!.efficiencyRate : 1) *
      (injured ? INJURY.cultivationEfficiencyRate : 1) *
      (decaying ? DECAY.cultivationEfficiencyRate : 1);
    const weight = Math.floor(
      realmConfig.cultivationPerRound * Math.round(multiplier * CULTIVATION_WORK_SCALE),
    );
    let seconds = to - from;
    while (seconds > 0) {
      if (progress === 0 && seconds >= roundSeconds) {
        const rounds = Math.floor(seconds / roundSeconds);
        cultivationGainedMicro +=
          rounds *
          Math.floor(weight / CULTIVATION_WORK_SCALE) *
          CULTIVATION_MICROS_PER_POINT;
        seconds -= rounds * roundSeconds;
        continue;
      }
      const room = roundSeconds - progress,
        step = Math.min(room, seconds);
      work += Math.round(weight * step);
      seconds -= step;
      if (step === room) {
        cultivationGainedMicro +=
          Math.floor(work / (roundSeconds * CULTIVATION_WORK_SCALE)) *
          CULTIVATION_MICROS_PER_POINT;
        progress = 0;
        work = 0;
      } else progress += step;
    }
    // 每秒灵气 = 聚灵阵产速 × 衰朽折扣（产速为 4 的倍数，折扣后仍为整数）
    const qiPerSecond =
      arrayConfig.qiPerSecond * (decaying ? DECAY.cultivationEfficiencyRate : 1);
    qiGainedRaw += Math.round(qiPerSecond * (to - from));
  }

  next.cultivationRoundProgressSec = Math.round(progress);
  next.cultivationRoundWork = work;

  // —— 年龄流逝与重伤痊愈 ——
  const healedInjury = state.injury.active && appliedSeconds >= healOffsetSeconds;
  if (healedInjury) {
    next.injury = { active: false, healAtAge: 0 };
  }
  // 按秒轴回写年龄，避免逐秒浮点加法累积到天象边界外。
  next.age = appliedSeconds
    ? (cycleStartSeconds + appliedSeconds) / TIME.realSecondsPerGameYear
    : startAge;
  if (next.cultivationBuff) {
    next.cultivationBuff.remainingSeconds = Math.max(0, buffEnd - appliedSeconds);
    if (next.cultivationBuff.remainingSeconds === 0) next.cultivationBuff = null;
  }
  const isDecaying = appliedSeconds >= capOffsetSeconds;

  // —— 修为入账与小层自动无损晋升（中阶段/大境界处停步等待手动） ——
  const granted = grantCultivation(next, cultivationGainedMicro);
  next = granted.nextState;
  const layersAdvanced = granted.layersAdvanced;
  const cultivationAppliedMicro = granted.cultivationGainedMicro;
  const hitLayerCap =
    next.realm.layer === realmConfig.layersPerPeriod &&
    next.realm.cultivationMicro >= expPerLayerMicro(realmConfig);

  // —— 聚灵阵产灵气：封顶灵气池上限，满池溢出封存（与末层修为同一封存策略） ——
  const qiPoolCapacity = arrayConfig.poolCapacity;
  const qiTotal = state.spiritQi + qiGainedRaw;
  const qiCapped = qiTotal > qiPoolCapacity;
  next.spiritQi = Math.min(qiTotal, qiPoolCapacity);
  const qiGained = next.spiritQi - state.spiritQi;

  // —— 洞府五设施产出（复审 B1：停产为持续状态，恢复仅由管理动作触发） ——
  const caveSettlement = settleCaveProduction(state, appliedSeconds);
  next.resources = caveSettlement.resourcesAfter;
  next.caveHalted = caveSettlement.halted;

  next = settleSectDutyTick(next, appliedSeconds);
  const encounterTick = advanceEncounters(next, appliedSeconds);
  const newEncounterCount = encounterTick.added;
  next.encounter = encounterTick.encounter;
  return {
    nextState: next,
    summary: {
      appliedSeconds,
      newEncounterCount,
      lifespanConsumedYears: closedYears,
      lifespanRemainingYears: Math.max(0, totalLifespanCap - next.age),
      capped,
      closedYears,
      cultivationGainedMicro,
      cultivationAppliedMicro,
      layersAdvanced,
      isDecaying,
      healedInjury,
      hitLayerCap,
      qiGained,
      qiCapped,
      caveHalted: caveSettlement.halted,
      resourcesGainedMicro: caveSettlement.gainedMicro,
    },
  };
}

/** accumulateWholeSeconds 的返回：可入账整秒与继续持有的整数毫秒余量 */
export interface WholeSecondsSplit {
  /** 本次攒满、可传入 applyTimeTick 的整秒数（由累计总毫秒整除派生，无浮点漂移） */
  wholeSeconds: number;
  /** 继续由调用方持有的整数毫秒余量（0–999） */
  pendingMilliseconds: number;
}

/**
 * 调用方时间累计器（整数毫秒契约，复审 R2-累计器 重写）：
 *
 * 引擎只接受整秒；调用方时间源统一定义为**非负整数毫秒**
 * （Date.now() 与服务端时间戳的天然单位）。整秒由
 * 「累计总毫秒 ÷ 1000」的整数除法一次性派生，全程没有
 * 浮点重复加法——十进制分批（10×100ms、100+200+700ms）
 * 与一次性 1000ms 得到完全相同的整秒入账。
 *
 * 用法：
 * ```ts
 * const { wholeSeconds, pendingMilliseconds } =
 *   accumulateWholeSeconds(pendingMs, deltaMs);
 * pendingMs = pendingMilliseconds;
 * if (wholeSeconds >= 1) {
 *   ({ nextState: state } = applyTimeTick(state, wholeSeconds));
 * }
 * ```
 *
 * 纯函数：同一 (pending, delta) 永远得到同一结果。
 * - 入参必须为非负整数毫秒，小数毫秒一律拒绝
 *   （调用方若持有亚毫秒精度，须自行决定取整边界并承担该精度）；
 * - 累计值不得超过安全整数范围，超界抛错；
 * - 真实不足一秒的时间绝不提前入账，余量也不截断丢弃。
 */
export function accumulateWholeSeconds(
  pendingMilliseconds: number,
  deltaMilliseconds: number,
): WholeSecondsSplit {
  if (
    !Number.isInteger(pendingMilliseconds) ||
    !Number.isInteger(deltaMilliseconds) ||
    pendingMilliseconds < 0 ||
    deltaMilliseconds < 0
  ) {
    throw new Error(
      '[tickEngine] accumulateWholeSeconds 只接受非负整数毫秒（调用方时间单位契约）：' +
        '小数毫秒会在浮点重复加法中重新制造累计漂移，请先明确自身时间源的取整边界',
    );
  }
  const totalMilliseconds = pendingMilliseconds + deltaMilliseconds;
  if (totalMilliseconds > Number.MAX_SAFE_INTEGER) {
    throw new Error('[tickEngine] 累计毫秒数超出安全整数范围，拒绝继续累计');
  }
  const wholeSeconds = Math.floor(totalMilliseconds / 1000);
  return {
    wholeSeconds,
    pendingMilliseconds: totalMilliseconds - wholeSeconds * 1000,
  };
}

/** Integer steady-state award for one round, using the same efficiency factors as settlement. */
export function getCultivationPerRound(state: PlayerState): number {
  if (
    state.realm.layer === getRealmConfig(state.realm.realmId).layersPerPeriod &&
    state.realm.cultivationMicro >= getCultivationStorageCap(state)
  )
    return 0;
  const multiplier =
    getOriginCultivationMultiplier(state) *
    (state.cultivationBuff?.efficiencyRate ?? 1) *
    (state.injury.active && state.age < state.injury.healAtAge
      ? INJURY.cultivationEfficiencyRate
      : 1) *
    (state.age >= state.lifespan.base + state.lifespan.bonusYears
      ? DECAY.cultivationEfficiencyRate
      : 1) *
    (getWorldCycleStatus(state.age).type === 'spirit_tide'
      ? CYCLE_CONFIG.spiritTideMultiplier
      : 1);
  return Math.floor(
    (getRealmConfig(state.realm.realmId).cultivationPerRound *
      Math.round(multiplier * CULTIVATION_WORK_SCALE)) /
      CULTIVATION_WORK_SCALE,
  );
}
