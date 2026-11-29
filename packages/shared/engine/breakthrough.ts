/**
 * 破境引擎（breakthrough）：分层突破三类规则（GDD §2.3）。
 *
 * 1. 小层（1–10 层）：由 tickEngine 自动无损晋升，不在本文件；
 * 2. 中阶段（前→中→后→巅峰→圆满）：手动破境，100% 成功；
 * 3. 大境界（锻体→练气→筑基→金丹→元婴）：高仪式渡劫，
 *    基础成功率 + 破境丹加成 + 历劫悟道保底（每次失败永久 +10%，上限 3 次）；
 *    失败扣除 25%–30% 当前修为并进入重伤状态（修炼效率减半）。
 *
 * 另含延寿丹服用校验：仅可服用同境界品阶，每个大境界限服 3 次。
 *
 * 红线：
 * - 无副作用、无 Math.random——渡劫结果由确定性 PRNG 复现；
 * - 渡劫路径必须显式携带合法随机参数（seed/nonce ∈ [0, 2^32-1] 整数），
 *   缺失或非法一律拒绝受理，严禁静默回退零值导致必定成功（凡人免渡劫直通除外）；
 * - 修为数值一律经 quantizeCultivation 规整（全引擎唯一精度规则）；
 * - 校验不通过时原样返回入参引用（nextState === state）且不消耗随机数。
 */

import {
  INJURY,
  TRIBULATION,
  getBreakthroughPill,
  getLongevityPill,
  getRealmConfig,
} from './config';
import { isValidRngParam, deterministicUniform } from './prng';
import { quantizeCultivation } from './precision';
import { clonePlayerState } from './state';
import type { PlayerState, RealmId } from '../types/player';

export type BreakthroughKind = 'mid-stage' | 'realm-instant' | 'realm-tribulation';

export type BreakthroughNotReadyReason =
  | 'cultivation_not_full' // 修为未满（未到末层或未积满）
  | 'terminal_realm'; // 元婴初期圆满为版本终点，无下一境界

export interface BreakthroughStatus {
  ready: boolean;
  kind: BreakthroughKind | 'none';
  reason?: BreakthroughNotReadyReason;
}

/** 判定当前是否可手动破境及类型（供 UI 点亮破境按钮） */
export function getBreakthroughStatus(state: PlayerState): BreakthroughStatus {
  const realm = getRealmConfig(state.realm.realmId);
  const atFinalLayer = state.realm.layer === realm.layersPerPeriod;
  const fullCultivation = state.realm.cultivation >= realm.expPerLayer;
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
    | 'missing_rng_params' // 渡劫缺失随机参数（seed / nonce）
    | 'invalid_rng_params' // 随机参数非法（非 [0, 2^32-1] 整数）
    | 'invalid_pill_for_realm'
    | 'config_error_missing_tribulation';
  detail?: MidStageDetail | RealmBreakthroughDetail;
}

export interface MidStageDetail {
  kind: 'mid-stage';
  realmId: RealmId;
  fromPeriod: string;
  toPeriod: string;
  consumedCultivation: number;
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
  next.realm = {
    realmId: state.realm.realmId,
    periodIndex: state.realm.periodIndex + 1,
    layer: 1,
    cultivation: 0,
  };
  return {
    ok: true,
    nextState: next,
    detail: {
      kind: 'mid-stage',
      realmId: realm.id,
      fromPeriod: realm.periodNames[state.realm.periodIndex],
      toPeriod: realm.periodNames[state.realm.periodIndex + 1],
      consumedCultivation: state.realm.cultivation,
    },
  };
}

/** 丹药品质：patterned = 丹纹极品丹（效果更高） */
export type PillQuality = 'normal' | 'patterned';

export interface TribulationOptions {
  /**
   * 服务端私有随机种子：必须为 [0, 2^32-1] 内的整数（uint32）。
   * 渡劫路径必填；缺失或非法将整笔拒绝受理。
   */
  seed: number;
  /**
   * 操作序号（确定性 PRNG nonce）：必须为 [0, 2^32-1] 内的整数（uint32），
   * 由同步服务按操作流水严格递增分配。渡劫路径必填。
   */
  nonce: number;
  /** 破境丹 ID（可选）：必须与本渡劫目标境界匹配 */
  pillId?: string;
  /** 丹药品质：normal | patterned（丹纹极品，加成更高） */
  pillQuality?: PillQuality;
}

export interface RealmBreakthroughDetail {
  kind: 'realm-instant' | 'realm-tribulation';
  success: boolean;
  /** 渡劫总成功率；realm-instant 为 null（必定成功） */
  successRate: number | null;
  /** PRNG 输出值 [0, 1)；realm-instant 为 null */
  roll: number | null;
  /** 历劫悟道保底已叠加的成功率 */
  failBonusApplied: number;
  /** 破境丹提供的成功率加成 */
  pillBonusApplied: number;
  fromRealmId: RealmId;
  toRealmId: RealmId | null;
  /** 成功时消耗的满层修为；失败时为 0 */
  consumedCultivation: number;
  /** 结算后的渡劫失败计数（成功恒为 0） */
  failCountAfter: number;
  pillUsedId?: string;
}

/**
 * 大境界突破（凡人→锻体免渡劫直通；锻体→练气及以上走渡劫仪式）。
 * 渡劫成败由 deterministicUniform(seed, nonce) 完全决定，可服务端复现。
 */
export function attemptRealmBreakthrough(
  state: PlayerState,
  options?: TribulationOptions,
): BreakthroughActionResult {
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

  // —— 2. 随机参数校验：仅渡劫路径必须显式携带合法参数（凡人直通免随机） ——
  let roll: number | null = null;
  if (status.kind === 'realm-tribulation') {
    const seed = options?.seed;
    const nonce = options?.nonce;
    if (seed === undefined || nonce === undefined) {
      return { ok: false, nextState: state, reason: 'missing_rng_params' };
    }
    if (!isValidRngParam(seed) || !isValidRngParam(nonce)) {
      return { ok: false, nextState: state, reason: 'invalid_rng_params' };
    }
    roll = deterministicUniform(seed, nonce);
  }

  // —— 3. 破境丹校验：品阶不符直接拒绝，且不消耗随机数 ——
  let pillBonusApplied = 0;
  let pillUsedId: string | undefined;
  if (options?.pillId !== undefined) {
    const pill = getBreakthroughPill(options.pillId);
    if (!pill || pill.targetRealmId !== toRealmId) {
      return { ok: false, nextState: state, reason: 'invalid_pill_for_realm' };
    }
    pillBonusApplied =
      options.pillQuality === 'patterned' ? pill.patternedBonus : pill.bonus;
    pillUsedId = pill.id;
  }

  const next = clonePlayerState(state);

  // —— 4. 凡人 → 锻体：拜师引气，无渡劫仪式，必定成功 ——
  if (status.kind === 'realm-instant') {
    const toRealm = getRealmConfig(toRealmId);
    next.realm = { realmId: toRealmId, periodIndex: 0, layer: 1, cultivation: 0 };
    next.lifespan = { ...next.lifespan, base: toRealm.baseLifespan };
    next.breakthroughFailCount = 0;
    next.injury = { active: false, healAtAge: 0 };
    return {
      ok: true,
      nextState: next,
      detail: {
        kind: 'realm-instant',
        success: true,
        successRate: null,
        roll: null,
        failBonusApplied: 0,
        pillBonusApplied,
        fromRealmId: realm.id,
        toRealmId,
        consumedCultivation: state.realm.cultivation,
        failCountAfter: 0,
        ...(pillUsedId !== undefined ? { pillUsedId } : {}),
      },
    };
  }

  // —— 5. 大境界渡劫：基础成功率 + 历劫悟道保底 + 破境丹加成 ——
  const tribulation = realm.tribulation;
  if (!tribulation || roll === null) {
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
  const success = roll < successRate;

  if (success) {
    const toRealm = getRealmConfig(toRealmId);
    next.realm = { realmId: toRealmId, periodIndex: 0, layer: 1, cultivation: 0 };
    next.lifespan = { ...next.lifespan, base: toRealm.baseLifespan };
    next.breakthroughFailCount = 0;
    next.injury = { active: false, healAtAge: 0 };
    return {
      ok: true,
      nextState: next,
      detail: {
        kind: 'realm-tribulation',
        success: true,
        successRate,
        roll,
        failBonusApplied,
        pillBonusApplied,
        fromRealmId: realm.id,
        toRealmId,
        consumedCultivation: state.realm.cultivation,
        failCountAfter: 0,
        ...(pillUsedId !== undefined ? { pillUsedId } : {}),
      },
    };
  }

  // —— 6. 渡劫失败：扣修为 + 重伤 + 叠加历劫悟道保底 ——
  next.realm = {
    ...next.realm,
    cultivation: quantizeCultivation(
      state.realm.cultivation * (1 - tribulation.failCultivationLossRate),
    ),
  };
  next.injury = { active: true, healAtAge: state.age + INJURY.healYears };
  next.breakthroughFailCount = state.breakthroughFailCount + 1;
  return {
    ok: true,
    nextState: next,
    detail: {
      kind: 'realm-tribulation',
      success: false,
      successRate,
      roll,
      failBonusApplied,
      pillBonusApplied,
      fromRealmId: realm.id,
      toRealmId,
      consumedCultivation: 0,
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
export function useLongevityPill(state: PlayerState, pillId: string): LongevityPillResult {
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
  const next = clonePlayerState(state);
  next.lifespan = {
    ...next.lifespan,
    bonusYears: next.lifespan.bonusYears + pill.effectYears,
  };
  next.pillsUsedByRealm = {
    ...next.pillsUsedByRealm,
    [pill.realmId]: used + 1,
  };
  return {
    ok: true,
    nextState: next,
    detail: {
      pillId: pill.id,
      effectYears: pill.effectYears,
      usedInRealm: used + 1,
      lifespanCapAfter: next.lifespan.base + next.lifespan.bonusYears,
    },
  };
}
