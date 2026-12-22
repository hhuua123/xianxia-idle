import {advanceSoul,soulBoundary} from './soul';
import {soulWork} from './soulEffects';
import {gardenWorkshopMs,gardenCultivationBp} from './gardenEffects';
import {advanceGarden,gardenBoundary} from './garden';
import { puppetUnits } from '../types/puppet';
import { advanceArtifactTime } from './artifacts';
import { artifactCultivationBp } from './artifactLife';
import { advanceForgingTime } from './forging';
import { puppetStep,refineOverflow,puppetReport } from './puppet';
import { matureEstate } from './estate';
import { advanceAlchemyTime } from './alchemy';
import { soulFixedMicro, equippedTitlePoints, cultivationVarianceBounds, type CultivationRandomSeed } from './cultivationV3';
import { settleCaveV2 } from './caveV2';
import { migrateQiEconomyV2 } from './qiV2';
import { normalizePets } from './petState';
import { emptyQiIncome, migrateQiEconomyV1, type QiIncome } from './qiEconomy';
import { migrateNumericState, CULTIVATION_WORK_SCALE } from './numeric';
import { grantCultivation, getCultivationStorageCap } from './cultivation';
import { getWorldCycleStatus, CYCLE_CONFIG, gameAgeSeconds } from './cycleConfig';
/**
 * Deterministic cultivation and economy time. Historical saves use the frozen
 * whole-second engine. V3 uses exact milliseconds and a separate resource window.
 */
import { getOriginCultivationMultiplier } from './stats';
import { advanceEncounters } from './encounter';
import { DECAY, INJURY, TIME, getLegacyRealmConfig } from './config';
import { settleCaveProduction } from './cave';
import { settleSectDutyTick, settleSectDutyTime } from './sectDuty';
import { expPerLayerMicro, CULTIVATION_MICROS_PER_POINT } from './precision';
import { getSpiritArrayLevel } from './spiritRoot';
import { clonePlayerState } from './state';
import { legacyCultivationAmount, parseCultivationAmount } from './cultivationMoney';
import { getCultivationLayer } from './cultivationCurve';
import {
  advanceCultivationLayersV3, advanceCultivationV3, cultivationAgeMs, getLegacyCultivationWeight,
  baseCultivationMicro, getV3RateMicro, migrateCultivationV3, migrateCultivationRulesV2,
} from './cultivationV3';
import type { PlayerState, ResourceId } from '../types/player';

/** 供《出关纪要》卡片展示的单次闭关结算摘要 */
export interface TickSummary {
  /** 已结算现实秒数。仅旧规则前缀受 24 小时封顶。 */
  appliedSeconds: number;
  newEncounterCount: number;
  lifespanConsumedYears: number;
  lifespanRemainingYears: number;
  /** 非修为渠道的单次外部结算窗口是否有截断。 */
  capped: boolean;
  /** 本次闭关经过的游戏年数 */
  closedYears: number;
  /** V3 实际自然入账为精确微单位字符串；旧规则保留整数。 */
  cultivationGainedMicro: number | string;
  /** 扣除末层封存溢出后的实际入账（出关纪要使用） */
  cultivationAppliedMicro: number | string;
  cultivationSpentMicro?: string;
  cultivationBalanceMicro?: string;
  cultivationElapsedMs?: number;
  legacyCultivationElapsedMs?: number;
  nonCultivationElapsedMs?: number;
  /** Full elapsed time under the new five-second Qi rules. */
  qiV1ElapsedMs?: number;
  /** Eligible whole seconds settled by the old Qi rules before migration. */
  legacyQiElapsedMs?: number;
  qiCutover?: true;
  caveRounds?: number;
  cavePaidRounds?: number;
  puppetGains?: {name:string;gain:number}[];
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
  qiIncome?: QiIncome;
  qiRoundWork?: number;
  qiCarry?: number;
  materialsLostMicro?: Partial<Record<ResourceId, number>>;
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

/** Integer-second compatibility entry. V3 callers with exact clocks use applyCultivationTime. */
export function applyTimeTick(state: PlayerState, deltaSeconds: number): TickResult {
  if (state.numericVersion === 3) {
    if (!Number.isSafeInteger(deltaSeconds)) throw new Error('Tick duration must be integer seconds');
    return applyCultivationTime(state, Math.max(0, deltaSeconds) * 1000);
  }
  return applyLegacyTimeTick(state, deltaSeconds, true);
}

function applyLegacyTimeTick(state: PlayerState, deltaSeconds: number, settleDuty: boolean): TickResult {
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
  if (next.spiritEyes?.remainingMs) next.spiritEyes.remainingMs = Math.max(0, next.spiritEyes.remainingMs - appliedSeconds * 1000);
  const realmConfig = getLegacyRealmConfig(state.realm.realmId);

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
    const weight = getLegacyCultivationWeight(
      state, injured, decaying, (cycleStartSeconds + from) / TIME.realSecondsPerGameYear, from < buffEnd,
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
    legacyCultivationAmount(next.realm.cultivationMicro) >= expPerLayerMicro(realmConfig);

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

  if (settleDuty) next = settleSectDutyTick(next, appliedSeconds);
  const encounterTick = advanceEncounters(next, appliedSeconds);
  const newEncounterCount = encounterTick.added;
  next.encounter = encounterTick.encounter;
  return {
    nextState: normalizePets(advanceArtifactTime(advanceForgingTime(advanceAlchemyTime(next, appliedSeconds * 1000), appliedSeconds * 1000), appliedSeconds * 1000), false),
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
      legacyQiElapsedMs: appliedSeconds * 1000,
      qiIncome: { base: qiGained, reserve: 0, lost: qiGainedRaw - qiGained, produced: qiGainedRaw },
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
  if (state.numericVersion === 3) return Number(getV3RateMicro(state, getCultivationLayer(state.realm, state.cultivationRulesVersion).basePerRoundPoints)) /
    CULTIVATION_MICROS_PER_POINT;
  if (
    state.realm.layer === getLegacyRealmConfig(state.realm.realmId).layersPerPeriod &&
    legacyCultivationAmount(state.realm.cultivationMicro) >= getCultivationStorageCap(state)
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
  return equippedTitlePoints(state) + Math.floor(
    (getLegacyRealmConfig(state.realm.realmId).cultivationPerRound *
      Math.round(multiplier * CULTIVATION_WORK_SCALE)) /
      CULTIVATION_WORK_SCALE,
  );
}

const ECONOMY_WINDOW_MS = TIME.maxOfflineSeconds * 1000;

/** V3 time is complete; only the first external window earns non-cultivation resources. */
export function applyCultivationTime(state: PlayerState, elapsedMs: number, eligibleMs?: number, seed?: CultivationRandomSeed, previousPaceMs = 0): TickResult {
  const result=settlePuppetTime(state,elapsedMs,eligibleMs,seed,previousPaceMs);
  const gains=puppetReport(state,result.nextState).filter(r=>r.gain>0);
  if(gains.length)result.summary.puppetGains=gains;
  return result;
}
function settlePuppetTime(state:PlayerState,elapsedMs:number,eligibleMs:number|undefined,seed:CultivationRandomSeed|undefined,previousPaceMs:number):TickResult {
  const working=puppetUnits(state.estate?.puppet).some(({duty})=>['build','root','array'].includes(duty.kind));
  if ((!working && !state.estate?.garden && !state.estate?.soul?.trip) || elapsedMs===0)
    return applyV3Time(state, elapsedMs, eligibleMs, true, seed, previousPaceMs);
  const raw=eligibleMs??elapsedMs;
  if(!Number.isSafeInteger(raw)||raw<0||raw>elapsedMs||!Number.isSafeInteger(elapsedMs)||
    !Number.isSafeInteger(previousPaceMs)||previousPaceMs<0||previousPaceMs>elapsedMs)
    throw new Error('Invalid estate interval');
  const budget=Math.min(raw,ECONOMY_WINDOW_MS-(state.cultivationV3?.nonCultivationPendingMs??0));
  let elapsed=0,result:TickResult|undefined;
  while(elapsed<elapsedMs){
    const available=Math.max(0,budget-elapsed);
    const step=working&&state.qiV2&&available>0?puppetStep(state,available):{p:state,ms:Infinity};
    const dt=Math.min(step.ms,soulBoundary(state),available>0?gardenBoundary(state):Infinity,available||elapsedMs-elapsed);
    const part=applyV3Time(step.p,dt,Math.min(dt,available),true,seed,Math.min(dt,Math.max(0,previousPaceMs-elapsed)));
    elapsed+=dt;
    state=working&&state.qiV2&&available>0&&dt>=available?puppetStep(part.nextState,0).p:part.nextState;
    result=result?combineV3Time(result,part,elapsed):part;
  }
  return {...result!,nextState:state};
}

function applyV3Time(state: PlayerState, elapsedMs: number, eligibleMs: number | undefined, settleDuty: boolean, seed?: CultivationRandomSeed, previousPaceMs = 0): TickResult {
  const rawWindow = eligibleMs ?? elapsedMs;
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0 ||
      !Number.isSafeInteger(rawWindow) || rawWindow < 0 || rawWindow > elapsedMs)
    throw new Error('Invalid cultivation settlement interval');
  const pending = state.cultivationV3?.nonCultivationPendingMs ?? 0;
  const windowMs = Math.min(rawWindow, ECONOMY_WINDOW_MS - pending);
  const economySeconds = Math.floor((windowMs + pending) / 1000);
  const { next, layersAdvanced, healedInjury, isDecaying, gained, spent, qiIncome } = advanceCultivationV3(state, elapsedMs, seed, previousPaceMs, Math.min(rawWindow, ECONOMY_WINDOW_MS));

  // During the eligible interval the age axis is still the interval's start, not the long-offline endpoint.
  const economyStart = cultivationAgeMs(state.age) - pending;
  const capAge = state.lifespan.base + state.lifespan.bonusYears;
  const economyMs = economySeconds * 1000;
  const healthyMs = Math.min(economyMs, Math.max(0, cultivationAgeMs(capAge) - economyStart));
  if (!state.qiEconomyRulesVersion) {
    const array = getSpiritArrayLevel(state.spiritArrayLevel);
    const produced = Math.round(healthyMs * array.qiPerSecond / 1000) +
      Math.round((economyMs - healthyMs) * array.qiPerSecond * DECAY.cultivationEfficiencyRate / 1000);
    next.spiritQi = Math.min(state.spiritQi + produced, array.poolCapacity);
    qiIncome.produced = produced;
    qiIncome.base = next.spiritQi - state.spiritQi;
    qiIncome.lost = produced - qiIncome.base;
  }
  matureEstate(next,windowMs);
  const payroll = state.qiV2 ? settleCaveV2(state,next,elapsedMs,windowMs) : null;
  if(payroll)refineOverflow(next,payroll.lostMicro);
  const cave = payroll ?? settleCaveProduction(state, economySeconds);
  next.resources = cave.resourcesAfter;
  next.caveHalted = cave.halted;
  const encounters = advanceEncounters(next, economySeconds);
  next.encounter = encounters.encounter;
  next.cultivationV3!.nonCultivationPendingMs = windowMs === elapsedMs
    ? (windowMs + pending) % 1000 : 0;
  const progress = getCultivationProgress(next);
  const closedYears = elapsedMs / (1000 * TIME.realSecondsPerGameYear);
  const extra=gardenWorkshopMs(next,windowMs)-windowMs;
  const dan=soulWork(next,windowMs,"dan")+extra,forge=soulWork(next,windowMs,"forge")+extra;
  const workshops=advanceForgingTime(advanceAlchemyTime(settleDuty ? settleSectDutyTime(next, elapsedMs) : next, dan), forge);
  const settled=normalizePets(advanceArtifactTime(workshops,windowMs),false);
  advanceGarden(settled,windowMs,elapsedMs);
  advanceSoul(settled,elapsedMs,seed);
  return {
    nextState:settled,
    summary: {
      appliedSeconds: elapsedMs / 1000, newEncounterCount: encounters.added,
      lifespanConsumedYears: closedYears, lifespanRemainingYears: Math.max(0, capAge - next.age),
      capped: windowMs < elapsedMs, closedYears, cultivationGainedMicro: gained,
      cultivationAppliedMicro: gained, cultivationSpentMicro: spent,
      cultivationBalanceMicro: progress.balanceMicro, cultivationElapsedMs: elapsedMs,
      nonCultivationElapsedMs: economySeconds * 1000, layersAdvanced,
      isDecaying, healedInjury, hitLayerCap: progress.manual !== null && progress.ready,
      qiGained: qiIncome.base + qiIncome.reserve, qiCapped: qiIncome.lost > 0,
      ...(state.qiEconomyRulesVersion ? {qiV1ElapsedMs:elapsedMs} : {legacyQiElapsedMs:economyMs}),
      qiIncome, qiRoundWork: next.qiEconomy?.roundWork, qiCarry: next.qiEconomy?.carry,
      materialsLostMicro: cave.lostMicro,
      ...(payroll && {caveRounds: payroll.rounds, cavePaidRounds: payroll.paidRounds}),
      caveHalted: cave.halted, resourcesGainedMicro: cave.gainedMicro,
    },
  };
}

interface RulesCutover {
  prefixMs: number;
  effectiveAt: number;
}

function settleV3RulesWindow(
  state: PlayerState, elapsedMs: number, eligibleMs: number, cutover?: RulesCutover,
): TickResult {
  if (!cutover || state.cultivationRulesVersion === 2)
    return applyV3Time(state, elapsedMs, eligibleMs, false);
  eligibleMs = Math.min(eligibleMs, ECONOMY_WINDOW_MS - (state.cultivationV3?.nonCultivationPendingMs ?? 0));
  const prefix = cutover.prefixMs;
  if (!Number.isSafeInteger(prefix) || prefix < 0 || prefix > elapsedMs)
    throw new Error('Invalid cultivation rules interval');
  const first = applyV3Time(state, prefix, Math.min(prefix, eligibleMs), false);
  const migrated = migrateCultivationRulesV2(first.nextState, cutover.effectiveAt);
  const second = applyV3Time(migrated, elapsedMs - prefix, Math.max(0, eligibleMs - prefix), false);
  return combineV3Time(first, second, elapsedMs);
}

function combineV3Time(first: TickResult, second: TickResult, elapsedMs: number): TickResult {
  const a = first.summary;
  const b = second.summary;
  const left = a.qiIncome ?? emptyQiIncome();
  const right = b.qiIncome ?? emptyQiIncome();
  const sumAmount = (left: string | number, right: string | number) => (BigInt(left) + BigInt(right)).toString();
  return {
    nextState: second.nextState,
    summary: {
      ...b,
      appliedSeconds: elapsedMs / 1000,
      closedYears: elapsedMs / (TIME.realSecondsPerGameYear * 1000),
      lifespanConsumedYears: elapsedMs / (TIME.realSecondsPerGameYear * 1000),
      cultivationElapsedMs: elapsedMs,
      cultivationGainedMicro: sumAmount(a.cultivationGainedMicro, b.cultivationGainedMicro),
      cultivationAppliedMicro: sumAmount(a.cultivationAppliedMicro, b.cultivationAppliedMicro),
      cultivationSpentMicro: sumAmount(a.cultivationSpentMicro!, b.cultivationSpentMicro!),
      nonCultivationElapsedMs: a.nonCultivationElapsedMs! + b.nonCultivationElapsedMs!,
      capped: a.capped || b.capped,
      newEncounterCount: a.newEncounterCount + b.newEncounterCount,
      layersAdvanced: a.layersAdvanced + b.layersAdvanced,
      healedInjury: a.healedInjury || b.healedInjury,
      qiGained: a.qiGained + b.qiGained,
      ...(b.caveRounds!==undefined && {
        caveRounds:(a.caveRounds??0)+b.caveRounds,
        cavePaidRounds:(a.cavePaidRounds??0)+(b.cavePaidRounds??0),
        materialsLostMicro:Object.fromEntries([...new Set([...Object.keys(a.materialsLostMicro??{}),...Object.keys(b.materialsLostMicro??{})])]
          .map(k=>[k,(a.materialsLostMicro?.[k as ResourceId]??0)+(b.materialsLostMicro?.[k as ResourceId]??0)])),
      }),
      ...(b.qiV1ElapsedMs!==undefined && {qiV1ElapsedMs:(a.qiV1ElapsedMs??0)+b.qiV1ElapsedMs}),
      legacyQiElapsedMs: (a.legacyQiElapsedMs ?? 0) + (b.legacyQiElapsedMs ?? 0),
      qiCapped: a.qiCapped || b.qiCapped,
      qiIncome: { base: left.base + right.base, reserve: left.reserve + right.reserve,
        lost: left.lost + right.lost, produced: left.produced + right.produced },
      resourcesGainedMicro: Object.fromEntries(
        Object.entries(b.resourcesGainedMicro).map(([id, gain]) =>
          [id, gain + a.resourcesGainedMicro[id as ResourceId]]),
      ) as Record<ResourceId, number>,
    },
  };
}

/** One external economy budget across the historical cultivation and Qi cutovers. */
export function settleQiEconomyCutover(
  state: PlayerState, elapsedMs: number, cutover: RulesCutover,
  historical?: { numeric?: RulesCutover; rules?: RulesCutover; pendingMs: number },
): TickResult {
  const { prefixMs, effectiveAt } = cutover;
  if (!Number.isSafeInteger(prefixMs) || prefixMs < 0 || prefixMs > elapsedMs)
    throw new Error('Invalid Qi economy interval');
  if (state.qiEconomyRulesVersion) return applyCultivationTime(state, elapsedMs);
  const numeric = historical?.numeric;
  const budget = ECONOMY_WINDOW_MS - (state.cultivationV3?.nonCultivationPendingMs ?? historical?.pendingMs ?? 0);
  const first = numeric
    ? settleCultivationCutover(state, prefixMs, Math.min(prefixMs, numeric.prefixMs),
        historical?.pendingMs ?? 0, numeric.effectiveAt, historical?.rules, false)
    : settleV3RulesWindow(state, prefixMs, Math.min(prefixMs, budget), historical?.rules);
  const migrated = migrateQiEconomyV1(first.nextState, effectiveAt);
  const remainingBudget = Math.max(0, budget - prefixMs);
  const second = applyV3Time(migrated, elapsedMs - prefixMs, Math.min(elapsedMs - prefixMs, remainingBudget), false);
  const result = combineV3Time(first, second, Math.round(first.summary.appliedSeconds * 1000) + elapsedMs - prefixMs);
  result.summary.legacyCultivationElapsedMs = first.summary.legacyCultivationElapsedMs;
  result.summary.cultivationElapsedMs = (first.summary.cultivationElapsedMs ?? 0) + (second.summary.cultivationElapsedMs ?? 0);
  result.summary.qiCutover = true;
  result.nextState = settleSectDutyTime(result.nextState, Math.round(result.summary.appliedSeconds * 1000));
  return result;
}

export function settleCultivationRulesCutover(
  state: PlayerState, elapsedMs: number, prefixMs: number, effectiveAt: number,
): TickResult {
  const result = settleV3RulesWindow(state, elapsedMs, elapsedMs, { prefixMs, effectiveAt });
  result.nextState = settleSectDutyTime(result.nextState, Math.round(result.summary.appliedSeconds * 1000));
  return result;
}

export function settleCultivationCutover(
  state: PlayerState, elapsedMs: number, legacyPrefixMs: number, pendingMs: number, effectiveAt: number, rulesCutover?: RulesCutover, settleDuty = true,
): TickResult {
  if (state.numericVersion === 3) return rulesCutover
    ? settleCultivationRulesCutover(state, elapsedMs, rulesCutover.prefixMs, rulesCutover.effectiveAt)
    : applyCultivationTime(state, elapsedMs);
  if (!Number.isSafeInteger(elapsedMs) || !Number.isSafeInteger(legacyPrefixMs) ||
      legacyPrefixMs < 0 || legacyPrefixMs > elapsedMs)
    throw new Error('Invalid cutover interval');
  const split = accumulateWholeSeconds(pendingMs, legacyPrefixMs);
  if (pendingMs >= 1000) throw new Error('Invalid legacy time remainder');
  const oldSeconds = Math.min(split.wholeSeconds, TIME.maxOfflineSeconds);
  const oldTailMs = oldSeconds < TIME.maxOfflineSeconds ? split.pendingMilliseconds : 0;
  const legacy = oldSeconds ? applyLegacyTimeTick(state, oldSeconds, false) : null;
  const migrated = migrateCultivationV3(legacy?.nextState ?? state, effectiveAt, oldTailMs);
  if (legacy && state.numericVersion !== 2) {
    migrated.cultivationV3!.migration.fromVersion = 1;
    migrated.cultivationV3!.migration.sourceV1BalanceMicro = String(legacyCultivationAmount(state.realm.cultivationMicro));
  }
  const openingLayers = advanceCultivationLayersV3(migrated);
  const openingSpend = BigInt(migrated.cultivationV3!.ledger.spentMicro);
  const suffix = elapsedMs - legacyPrefixMs;
  const newEligibleMs = Math.min(suffix, ECONOMY_WINDOW_MS - oldSeconds * 1000 - oldTailMs);
  const current = settleV3RulesWindow(migrated, suffix, newEligibleMs, rulesCutover && {
    ...rulesCutover, prefixMs: Math.max(0, rulesCutover.prefixMs - legacyPrefixMs),
  });
  if (settleDuty) current.nextState = settleSectDutyTime(current.nextState,
    oldSeconds * 1000 + suffix);
  current.summary.layersAdvanced += openingLayers;
  current.summary.cultivationSpentMicro = (BigInt(current.summary.cultivationSpentMicro!) + openingSpend).toString();
  const legacyAppliedMs = oldSeconds * 1000 + oldTailMs;
  current.summary.legacyCultivationElapsedMs = legacyAppliedMs;
  const closedYears = current.summary.closedYears + legacyAppliedMs / (1000 * TIME.realSecondsPerGameYear);
  current.summary.appliedSeconds += legacyAppliedMs / 1000;
  current.summary.lifespanConsumedYears = closedYears;
  current.summary.closedYears = closedYears;
  current.summary.capped = elapsedMs > ECONOMY_WINDOW_MS - pendingMs;
  if (!legacy) return current;
  const oldSummary = legacy.summary;
  const summary = current.summary;
  return {
    nextState: current.nextState,
    summary: {
      ...summary,
      newEncounterCount: oldSummary.newEncounterCount + summary.newEncounterCount,
      layersAdvanced: oldSummary.layersAdvanced + summary.layersAdvanced,
      healedInjury: oldSummary.healedInjury || summary.healedInjury,
      qiGained: oldSummary.qiGained + summary.qiGained,
      legacyQiElapsedMs: (oldSummary.legacyQiElapsedMs ?? 0) + (summary.legacyQiElapsedMs ?? 0),
      qiCapped: oldSummary.qiCapped || summary.qiCapped,
      qiIncome: {
        base: oldSummary.qiGained + (summary.qiIncome?.base ?? 0),
        reserve: summary.qiIncome?.reserve ?? 0,
        lost: (oldSummary.qiIncome?.lost ?? 0) + (summary.qiIncome?.lost ?? 0),
        produced: (oldSummary.qiIncome?.produced ?? 0) + (summary.qiIncome?.produced ?? 0),
      },
      nonCultivationElapsedMs: oldSeconds * 1000 + summary.nonCultivationElapsedMs!,
      resourcesGainedMicro: Object.fromEntries(
        Object.entries(summary.resourcesGainedMicro).map(([id, gain]) =>
          [id, gain + oldSummary.resourcesGainedMicro[id as ResourceId]]),
      ) as Record<ResourceId, number>,
    },
  };
}

/** UI-facing amount, current rate and next-step semantics, without converting a balance to Number. */
export function getCultivationProgress(state: PlayerState) {
  const layer = getCultivationLayer(state.realm, state.cultivationRulesVersion);
  const cfg = getLegacyRealmConfig(state.realm.realmId);
  const v3 = state.numericVersion === 3;
  const nextCostPoints = v3 ? layer.nextCostPoints : String(cfg.expPerLayer);
  const balance = v3 ? parseCultivationAmount(state.realm.cultivationMicro)
    : BigInt(legacyCultivationAmount(state.realm.cultivationMicro));
  return {
    ...layer,
    nextCostPoints,
    manual: v3 ? layer.manual : state.realm.layer === cfg.layersPerPeriod
      ? state.realm.periodIndex < cfg.periodNames.length - 1 ? 'period' as const
        : cfg.nextRealmId ? 'realm' as const : null
      : null,
    perRoundRange: cultivationVarianceBounds((v3 ? getV3RateMicro(state, layer.basePerRoundPoints)
      : BigInt(getCultivationPerRound(state)) * BigInt(CULTIVATION_MICROS_PER_POINT)).toString(), !!state.qiV2, (v3?soulFixedMicro(state):0n)+BigInt(equippedTitlePoints(state)) * BigInt(CULTIVATION_MICROS_PER_POINT) * BigInt(10000 + artifactCultivationBp(state) + gardenCultivationBp(state)) / 10000n),
    basePerRoundPoints: v3 ? String(Number(baseCultivationMicro(state, layer.basePerRoundPoints)) / CULTIVATION_MICROS_PER_POINT) : String(cfg.cultivationPerRound),
    effectivePerRoundMicro: (v3 ? getV3RateMicro(state, layer.basePerRoundPoints)
      : BigInt(getCultivationPerRound(state)) * BigInt(CULTIVATION_MICROS_PER_POINT)).toString(),
    nextCostMicro: nextCostPoints === null ? null : (BigInt(nextCostPoints) * BigInt(CULTIVATION_MICROS_PER_POINT)).toString(),
    balanceMicro: balance.toString(),
    phaseMs: v3 ? state.cultivationV3!.phaseMs : state.cultivationRoundProgressSec * 1000,
    ready: nextCostPoints !== null && balance >= BigInt(nextCostPoints) * BigInt(CULTIVATION_MICROS_PER_POINT),
  };
}

/** V1 and V2 share the original non-cultivation budget across the transition. */
export function settleQiV2Cutover(
  state: PlayerState, elapsedMs: number, cutover: RulesCutover,
  historical?: { numeric?: RulesCutover; rules?: RulesCutover; qi?: RulesCutover; pendingMs: number },
  seed?: CultivationRandomSeed,
): TickResult {
  const {prefixMs,effectiveAt}=cutover;
  if (!Number.isSafeInteger(prefixMs) || prefixMs < 0 || prefixMs > elapsedMs)
    throw new Error('Invalid Qi V2 interval');
  if (state.qiV2) return applyCultivationTime(state,elapsedMs,undefined,seed);
  const budget = ECONOMY_WINDOW_MS - (state.cultivationV3?.nonCultivationPendingMs ?? historical?.pendingMs ?? 0);
  const covered = Math.min(budget,prefixMs);
  const first = historical?.qi && !state.qiEconomyRulesVersion
    ? settleQiEconomyCutover(state,prefixMs,historical.qi,historical)
    : historical?.numeric
      ? settleCultivationCutover(state,prefixMs,historical.numeric.prefixMs,historical.pendingMs,
          historical.numeric.effectiveAt,historical.rules,false)
      : settleV3RulesWindow(state,prefixMs,covered,historical?.rules);
  const migrated = migrateQiEconomyV2(first.nextState,effectiveAt);
  const second = applyV3Time(migrated,elapsedMs-prefixMs,Math.min(elapsedMs-prefixMs,budget-covered),false,seed);
  const result = combineV3Time(first,second,elapsedMs);
  const dutyTime = historical?.qi && !state.qiEconomyRulesVersion
    ? Math.round(second.summary.appliedSeconds * 1000) : Math.round(result.summary.appliedSeconds * 1000);
  result.nextState = settleSectDutyTime(result.nextState,dutyTime);
  return result;
}
