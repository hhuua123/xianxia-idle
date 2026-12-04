import { normalizePets } from './petState';
import { getTribulationPlan, attemptManualTribulation } from './tribulation';
import { meetsGrowthRealm } from './growthState';
import { CRAFTING_CONFIG } from './craftingConfig';
/**
 * Manual teaching / tribulation entry points.
 * tribulation.version=1 routes all formal layers, periods and realms through
 * the workbook-backed whole-encounter engine. Unversioned snapshots retain the
 * historical rules solely for historical cutover settlement and regression.
 * Inputs are immutable; RNG is explicit and supplied by the server boundary.
 */

import {
  INJURY,
  TRIBULATION,
  getBreakthroughPill,
  getLongevityPill,
  getRealmConfig,
  getLegacyRealmConfig,
} from './config';
import { isValidAuthoritativeRoll } from './prng';
import { expPerLayerMicro, CULTIVATION_MICROS_PER_POINT } from './precision';
import { clonePlayerState } from './state';
import { getCultivationLayer, getCultivationTutorial } from './cultivationCurve';
import { advanceCultivationLayersV3, cultivationCostMicro, debitCultivationV3 } from './cultivationV3';
import { legacyCultivationAmount, parseCultivationAmount } from './cultivationMoney';
import type { PlayerState, RealmId } from '../types/player';

export type BreakthroughKind = 'mid-stage' | 'realm-instant' | 'realm-tribulation';

export type BreakthroughNotReadyReason =
  | 'cultivation_not_full' // 修为未满（未到末层或未积满）
  | 'tribulation_weakness'
  | 'terminal_realm'; // 元婴初期圆满为版本终点，无下一境界

export interface BreakthroughStatus {
  ready: boolean;
  kind: BreakthroughKind | 'none';
  reason?: BreakthroughNotReadyReason;
}

/** 判定当前是否可手动破境及类型（供 UI 点亮破境按钮） */
export function getBreakthroughStatus(state: PlayerState): BreakthroughStatus {
  const plan = getTribulationPlan(state);
  if (plan) {
    if (plan.weaknessRemainingMs > 0) return {ready:false,kind:'realm-tribulation',reason:'tribulation_weakness'};
    return {ready:plan.ready,kind:'realm-tribulation',...(!plan.ready ? {reason:'cultivation_not_full' as const} : {})};
  }
  if (state.numericVersion === 3) {
    const step = getCultivationLayer(state.realm, state.cultivationRulesVersion);
    if (step.nextCostPoints === null) return { ready: false, kind: 'none', reason: 'terminal_realm' };
    if (!step.manual || parseCultivationAmount(state.realm.cultivationMicro) < cultivationCostMicro(step.nextCostPoints))
      return { ready: false, kind: 'none', reason: 'cultivation_not_full' };
    if (step.manual === 'period') return { ready: true, kind: 'mid-stage' };
    return { ready: true, kind: (getCultivationTutorial(state) || getRealmConfig(state.realm.realmId).tribulation === null) ? 'realm-instant' : 'realm-tribulation' };
  }
  const realm = getRealmConfig(state.realm.realmId);
  const atFinalLayer = state.realm.layer === realm.layersPerPeriod;
  const fullCultivation = legacyCultivationAmount(state.realm.cultivationMicro) >= expPerLayerMicro(getLegacyRealmConfig(realm.id));
  if (!atFinalLayer || !fullCultivation) {
    return { ready: false, kind: 'none', reason: 'cultivation_not_full' };
  }
  const atFinalPeriod = state.realm.periodIndex === realm.periodNames.length - 1;
  if (!atFinalPeriod) {
    return { ready: true, kind: 'mid-stage' };
  }
  if (realm.nextRealmId === null) {
    return { ready: false, kind: 'none', reason: 'terminal_realm' };
  }
  return realm.tribulation === null
    ? { ready: true, kind: 'realm-instant' }
    : { ready: true, kind: 'realm-tribulation' };
}

function transitionCultivation(next: PlayerState, destination: Omit<PlayerState['realm'], 'cultivationMicro'>) {
  if (next.numericVersion === 3) {
    const current = getCultivationLayer(next.realm, next.cultivationRulesVersion);
    const cost = cultivationCostMicro(current.nextCostPoints!);
    debitCultivationV3(next, cost);
    next.realm = { ...destination, cultivationMicro: next.realm.cultivationMicro };
    advanceCultivationLayersV3(next);
    return cost.toString();
  }
  const consumed = legacyCultivationAmount(next.realm.cultivationMicro);
  next.cultivationRoundProgressSec = 0;
  next.cultivationRoundWork = 0;
  next.realm = { ...destination, cultivationMicro: 0 };
  return consumed;
}

export function cultivationFailureLoss(balance: bigint, cost: bigint, numerator: bigint, denominator: bigint): bigint {
  const loss = cost * numerator / denominator;
  return loss > balance ? balance : loss;
}

export interface BreakthroughActionResult {
  /** true 表示动作被受理并完成结算（渡劫成败看 detail.success）；false 表示前置校验拒绝 */
  ok: boolean;
  /** 校验拒绝时为入参原引用（未修改、未克隆） */
  nextState: PlayerState;
  reason?:
    | BreakthroughNotReadyReason
    | 'not_ready_for_mid_stage'
    | 'not_ready_for_realm_breakthrough'
    | 'terminal_realm'
    | 'spirit_roots_untested' // 凡人引气入体前置：必须先完成测灵根（复审 B2）
    | 'missing_rng_params' // 渡劫缺失权威随机值（authoritativeRoll）
    | 'invalid_rng_params' // 权威随机值非法（非有限实数或不在 [0, 1)）
    | 'invalid_pill_for_realm'
    | 'config_error_missing_tribulation';
  detail?: MidStageDetail | RealmBreakthroughDetail;
}

export interface MidStageDetail {
  kind: 'mid-stage';
  realmId: RealmId;
  fromPeriod: string;
  toPeriod: string;
  /** 破境消耗的满层修为（微修为） */
  consumedCultivationMicro: number | string;
}

/** 中阶段手动破境（前→中→后→巅峰→圆满）：100% 成功，消耗满层修为 */
export function attemptMidStageBreakthrough(state: PlayerState): BreakthroughActionResult {
  const status = getBreakthroughStatus(state);
  if (!status.ready || status.kind !== 'mid-stage') {
    return {
      ok: false,
      nextState: state,
      reason: status.reason ?? 'not_ready_for_mid_stage',
    };
  }
  const realm = getRealmConfig(state.realm.realmId);
  const next = clonePlayerState(state);
  const consumedCultivationMicro = transitionCultivation(next, { realmId: state.realm.realmId,
    periodIndex: state.realm.periodIndex + 1, layer: 1 });
  return {
    ok: true,
    nextState: normalizePets(next, false),
    detail: {
      kind: 'mid-stage',
      realmId: realm.id,
      fromPeriod: realm.periodNames[state.realm.periodIndex],
      toPeriod: realm.periodNames[state.realm.periodIndex + 1],
      consumedCultivationMicro,
    },
  };
}

/** 丹药品质：patterned = 丹纹极品丹（效果更高） */
export type PillQuality = 'normal' | 'patterned';

export interface TribulationOptions {
  /**
   * 服务端权威随机值，必须为有限实数且落在 [0, 1)。
   * 由同步服务在服务端边界生成并持久化于 action_logs 供重放校验
   * （CSPRNG 生成，或私有 (key, nonce) 经 keyedUniform 派生后落盘）；
   * 严禁采信客户端 payload 携带的任何随机值。
   * 渡劫路径必填；缺失或非法将整笔拒绝受理。凡人直通路径无需此值。
   */
  authoritativeRoll: number;
  /** 破境丹 ID（可选）：必须与本渡劫目标境界匹配 */
  pillId?: string;
  /** 丹药品质：normal | patterned（丹纹极品，加成更高） */
  pillQuality?: PillQuality;
}

export interface RealmBreakthroughDetail {
  kind: 'realm-instant' | 'realm-tribulation';
  gate?: 'layer' | 'period' | 'realm';
  thunderCount?: number;
  success: boolean;
  /** 渡劫总成功率；realm-instant 为 null（必定成功） */
  successRate: number | null;
  /** 服务端权威随机值（重放时按 action_logs 存储值核对）；realm-instant 为 null */
  roll: number | null;
  /** 历劫悟道保底已叠加的成功率 */
  failBonusApplied: number;
  /** 破境丹提供的成功率加成 */
  pillBonusApplied: number;
  fromRealmId: RealmId;
  toRealmId: RealmId | null;
  /** 成功时消耗的满层修为（微修为）；失败时为 0 */
  consumedCultivationMicro: number | string;
  /** 结算后的渡劫失败计数（成功恒为 0） */
  failCountAfter: number;
  pillUsedId?: string;
}

/**
 * 大境界突破（凡人→锻体免渡劫直通；锻体→练气及以上走渡劫仪式）。
 * 渡劫成败由 authoritativeRoll < successRate 决定，服务端可凭持久化值精确重放。
 */
export function attemptRealmBreakthrough(
  state: PlayerState,
  options?: TribulationOptions,
): BreakthroughActionResult {
  if (getTribulationPlan(state)) return attemptManualTribulation(state, options);
  // —— 1. 状态判定 ——
  const status = getBreakthroughStatus(state);
  if (
    !status.ready ||
    (status.kind !== 'realm-instant' && status.kind !== 'realm-tribulation')
  ) {
    return {
      ok: false,
      nextState: state,
      reason: status.reason ?? 'not_ready_for_realm_breakthrough',
    };
  }
  const realm = getRealmConfig(state.realm.realmId);
  const toRealmId = realm.nextRealmId;
  if (!toRealmId) {
    return { ok: false, nextState: state, reason: 'terminal_realm' };
  }

  // —— 凡人 → 锻体前置：必须先测灵根（GDD 凡人期测灵根，复审 B2） ——
  // 仅作用于首次大境界直通；后续境界的渡劫不受此前置拦截。
  const tutorial = getCultivationTutorial(state);
  if (tutorial && (options?.pillId !== undefined || options?.pillQuality !== undefined))
    return { ok: false, nextState: state, reason: 'invalid_pill_for_realm' };
  if ((tutorial?.requiresSpiritRootsTest ?? realm.id === 'mortal') && !(state.qiV2?.rootTested ?? (state.spiritRoots.fateRemark !== ''))) {
    return { ok: false, nextState: state, reason: 'spirit_roots_untested' };
  }

  // —— 2. 权威随机值校验：仅渡劫路径必须显式携带（凡人直通免随机） ——
  let authoritativeRoll: number | null = null;
  if (status.kind === 'realm-tribulation') {
    const roll = options?.authoritativeRoll;
    if (roll === undefined) {
      return { ok: false, nextState: state, reason: 'missing_rng_params' };
    }
    if (!isValidAuthoritativeRoll(roll)) {
      return { ok: false, nextState: state, reason: 'invalid_rng_params' };
    }
    authoritativeRoll = roll;
  }

  // —— 3. 破境丹校验：品阶不符直接拒绝 ——
  let pillBonusApplied = 0;
  let pillUsedId: string | undefined;
  if (options?.pillId !== undefined) {
    const pill = getBreakthroughPill(options.pillId);
    if (!pill || pill.targetRealmId !== toRealmId) {
      return { ok: false, nextState: state, reason: 'invalid_pill_for_realm' };
    }
    pillBonusApplied = options.pillQuality === 'patterned' ? pill.patternedBonus : pill.bonus;
    pillUsedId = pill.id;
  }

  const next = clonePlayerState(state);

  // —— 4. 凡人 → 锻体：拜师引气，无渡劫仪式，必定成功 ——
  if (status.kind === 'realm-instant') {
    const toRealm = getRealmConfig(toRealmId);
    const consumedCultivationMicro = transitionCultivation(next, {
      realmId: toRealmId, periodIndex: 0, layer: 1,
    });
    next.lifespan = { ...next.lifespan, base: toRealm.baseLifespan };
    if (meetsGrowthRealm(next, CRAFTING_CONFIG.artifact.unlockRealm))
      next.natalArtifact.unlocked = true;
    if (!tutorial) {
      next.breakthroughFailCount = 0;
      next.injury = { active: false, healAtAge: 0 };
    }
    return {
      ok: true,
      nextState: normalizePets(next, false),
      detail: {
        kind: 'realm-instant',
        success: true,
        successRate: null,
        roll: null,
        failBonusApplied: 0,
        pillBonusApplied,
        fromRealmId: realm.id,
        toRealmId,
        consumedCultivationMicro,
        failCountAfter: next.breakthroughFailCount,
        ...(pillUsedId !== undefined ? { pillUsedId } : {}),
      },
    };
  }

  // —— 5. 大境界渡劫：基础成功率 + 历劫悟道保底 + 破境丹加成 ——
  const tribulation = realm.tribulation;
  if (!tribulation || authoritativeRoll === null) {
    // 防御兜底：realm-tribulation 状态下配置缺失属于配置错误
    return { ok: false, nextState: state, reason: 'config_error_missing_tribulation' };
  }
  const failBonusApplied =
    Math.min(state.breakthroughFailCount, TRIBULATION.maxFailBonusStacks) *
    TRIBULATION.failBonusPerFail;
  const successRate = Math.min(
    1,
    tribulation.baseSuccessRate + failBonusApplied + pillBonusApplied,
  );
  const success = authoritativeRoll < successRate;

  if (success) {
    const toRealm = getRealmConfig(toRealmId);
    const consumedCultivationMicro = transitionCultivation(next, {
      realmId: toRealmId, periodIndex: 0, layer: 1,
    });
    next.lifespan = { ...next.lifespan, base: toRealm.baseLifespan };
    if (meetsGrowthRealm(next, CRAFTING_CONFIG.artifact.unlockRealm))
      next.natalArtifact.unlocked = true;
    next.breakthroughFailCount = 0;
    next.injury = { active: false, healAtAge: 0 };
    return {
      ok: true,
      nextState: normalizePets(next, false),
      detail: {
        kind: 'realm-tribulation',
        success: true,
        successRate,
        roll: authoritativeRoll,
        failBonusApplied,
        pillBonusApplied,
        fromRealmId: realm.id,
        toRealmId,
        consumedCultivationMicro,
        failCountAfter: next.breakthroughFailCount,
        ...(pillUsedId !== undefined ? { pillUsedId } : {}),
      },
    };
  }

  // —— 6. 渡劫失败：扣修为 + 重伤 + 叠加历劫悟道保底 ——
  // 配置整数分数 × 微单位余额，BigInt 一次除法向下取整到完整点，避免 0.7 浮点误差。
  const denominator = BigInt(tribulation.failCultivationLossDenominator);
  const numerator = BigInt(tribulation.failCultivationLossNumerator);
  let consumedCultivationMicro: string | number;
  if (next.numericVersion === 3) {
    const step = getCultivationLayer(next.realm, next.cultivationRulesVersion);
    const balance = parseCultivationAmount(next.realm.cultivationMicro);
    const loss = cultivationFailureLoss(balance, cultivationCostMicro(step.nextCostPoints!), numerator, denominator);
    debitCultivationV3(next, loss, true);
    consumedCultivationMicro = loss.toString();
  } else {
    const balance = legacyCultivationAmount(next.realm.cultivationMicro);
    const remainingPoints = (BigInt(balance) * (denominator - numerator)) /
      (denominator * BigInt(CULTIVATION_MICROS_PER_POINT));
    const remaining = Number(remainingPoints) * CULTIVATION_MICROS_PER_POINT;
    next.realm.cultivationMicro = remaining;
    consumedCultivationMicro = balance - remaining;
  }
  next.injury = { active: true, healAtAge: state.age + INJURY.healYears };
  next.breakthroughFailCount = state.breakthroughFailCount + 1;
  return {
    ok: true,
    nextState: normalizePets(next, false),
    detail: {
      kind: 'realm-tribulation',
      success: false,
      successRate,
      roll: authoritativeRoll,
      failBonusApplied,
      pillBonusApplied,
      fromRealmId: realm.id,
      toRealmId,
      consumedCultivationMicro,
      failCountAfter: next.breakthroughFailCount,
      ...(pillUsedId !== undefined ? { pillUsedId } : {}),
    },
  };
}

export type LongevityPillRejectionReason =
  | 'pill_not_found'
  | 'grade_mismatch' // 低阶无效，高阶不可越级服用
  | 'limit_reached'; // 本境界已服满上限次数

export interface LongevityPillResult {
  ok: boolean;
  nextState: PlayerState;
  reason?: LongevityPillRejectionReason;
  detail?: {
    pillId: string;
    effectYears: number;
    usedInRealm: number;
    lifespanCapAfter: number;
  };
}

/**
 * 服用延寿丹（GDD §2.4 硬性规则）：
 * - 仅可服用与本境界同品阶的延寿丹（低阶无效，高阶不可越级）；
 * - 每个大境界最多服用 maxPerRealm 次，突破后进入新境界重新计数；
 * - 生效后寿元上限提升，衰朽压制随之解除。
 */
export function useLongevityPill(
  state: PlayerState,
  pillId: string,
  quality: PillQuality = 'normal',
): LongevityPillResult {
  if (!['normal', 'patterned'].includes(quality))
    return { ok: false, nextState: state, reason: 'pill_not_found' };
  const pill = getLongevityPill(pillId);
  if (!pill) {
    return { ok: false, nextState: state, reason: 'pill_not_found' };
  }
  if (pill.realmId !== state.realm.realmId) {
    return { ok: false, nextState: state, reason: 'grade_mismatch' };
  }
  const used = state.pillsUsedByRealm[pill.realmId] ?? 0;
  if (used >= pill.maxPerRealm) {
    return { ok: false, nextState: state, reason: 'limit_reached' };
  }
  const effectYears =
    pill.effectYears *
    (quality === 'patterned'
      ? CRAFTING_CONFIG.patternedNumerator / CRAFTING_CONFIG.patternedDenominator
      : 1);
  const next = clonePlayerState(state);
  next.lifespan = {
    ...next.lifespan,
    bonusYears: next.lifespan.bonusYears + effectYears,
  };
  next.pillsUsedByRealm = {
    ...next.pillsUsedByRealm,
    [pill.realmId]: used + 1,
  };
  return {
    ok: true,
    nextState: normalizePets(next, false),
    detail: {
      pillId: pill.id,
      effectYears,
      usedInRealm: used + 1,
      lifespanCapAfter: next.lifespan.base + next.lifespan.bonusYears,
    },
  };
}
