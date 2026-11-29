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
 * - 不足一秒的零碎时间由调用方累计，攒满整秒再传入引擎：
 *   使用配套纯函数 accumulateWholeSeconds 维护 pending 余量；
 * - 修为以整数「微修为」记账：整数秒下每秒收益恒为整数，
 *   任何整数分批（288×5 秒 vs 1×1440 秒等）逐微严格一致；
 * - 分段边界以「相对起点的秒偏移」表达，收益不经过绝对年龄相减。
 */

import { DECAY, INJURY, TIME, getRealmConfig } from './config';
import { expPerLayerMicro } from './precision';
import { clonePlayerState } from './state';
import type { PlayerState } from '../types/player';

/** 供《出关纪要》卡片展示的单次闭关结算摘要 */
export interface TickSummary {
  /** 实际结算的现实秒数（已按 24 小时离线上限封顶） */
  appliedSeconds: number;
  /** 入参秒数是否超出离线上限被截断 */
  capped: boolean;
  /** 本次闭关经过的游戏年数 */
  closedYears: number;
  /** 本次结算新增修为（定点整数，单位：微修为；展示换算用 cultivationPoints） */
  cultivationGainedMicro: number;
  /** 自动突破的小层数 */
  layersAdvanced: number;
  /** 结算后是否处于衰朽压制（寿元大限将至） */
  isDecaying: boolean;
  /** 本次结算中重伤是否痊愈 */
  healedInjury: boolean;
  /** 是否停在末层满修为（等待玩家手动破境/渡劫） */
  hitLayerCap: boolean;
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
        '丢失收益余量并改变晋层/破境资格。调用方应使用 accumulateWholeSeconds ' +
        '累计不足一秒的零碎时间，攒满整秒后再传入引擎',
    );
  }
  const capped = deltaSeconds > TIME.maxOfflineSeconds;
  const appliedSeconds = Math.max(0, Math.min(deltaSeconds, TIME.maxOfflineSeconds));
  const closedYears = appliedSeconds / TIME.realSecondsPerGameYear;

  const next = clonePlayerState(state);
  const realmConfig = getRealmConfig(state.realm.realmId);

  const startAge = state.age;
  const totalLifespanCap = state.lifespan.base + state.lifespan.bonusYears;

  // —— 分段边界以「相对起点的秒偏移」表达（避免绝对年龄相减放大浮点误差） ——
  const healOffsetSeconds = state.injury.active
    ? (state.injury.healAtAge - startAge) * TIME.realSecondsPerGameYear
    : Number.POSITIVE_INFINITY;
  const capOffsetSeconds = (totalLifespanCap - startAge) * TIME.realSecondsPerGameYear;

  const cuts = [0, appliedSeconds];
  if (healOffsetSeconds > 0 && healOffsetSeconds < appliedSeconds) {
    cuts.push(healOffsetSeconds);
  }
  if (capOffsetSeconds > 0 && capOffsetSeconds < appliedSeconds) {
    cuts.push(capOffsetSeconds);
  }
  cuts.sort((a, b) => a - b);

  let cultivationGainedMicro = 0;
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const from = cuts[i];
    const to = cuts[i + 1];
    if (to <= from) continue;
    const injured = state.injury.active && from < healOffsetSeconds;
    const decaying = from >= capOffsetSeconds;
    const multiplier =
      (injured ? INJURY.cultivationEfficiencyRate : 1) *
      (decaying ? DECAY.cultivationEfficiencyRate : 1);
    // 每秒微修为 = cultivationPerYear × 效率 × 8：效率网格保证恒为整数
    const gainPerSecondMicro = Math.round(realmConfig.cultivationPerYear * multiplier * 8);
    // 无边界分段时 (to - from) 为整数秒，乘积精确；边界尘埃经 round 规整
    cultivationGainedMicro += Math.round(gainPerSecondMicro * (to - from));
  }

  // —— 年龄流逝与重伤痊愈 ——
  const healedInjury = state.injury.active && appliedSeconds >= healOffsetSeconds;
  if (healedInjury) {
    next.injury = { active: false, healAtAge: 0 };
  }
  next.age = startAge + closedYears;
  const isDecaying = appliedSeconds >= capOffsetSeconds;

  // —— 修为入账与小层自动无损晋升（中阶段/大境界处停步等待手动） ——
  next.realm = {
    ...next.realm,
    cultivationMicro: next.realm.cultivationMicro + cultivationGainedMicro,
  };
  let layersAdvanced = 0;
  const layerCapMicro = expPerLayerMicro(realmConfig);
  while (
    next.realm.layer < realmConfig.layersPerPeriod &&
    next.realm.cultivationMicro >= layerCapMicro
  ) {
    next.realm.cultivationMicro -= layerCapMicro;
    next.realm.layer += 1;
    layersAdvanced += 1;
  }
  const hitLayerCap =
    next.realm.layer === realmConfig.layersPerPeriod &&
    next.realm.cultivationMicro >= layerCapMicro;
  if (hitLayerCap) {
    // 末层满修为后溢出部分封存丢弃，等待手动破境/渡劫
    next.realm.cultivationMicro = layerCapMicro;
  }

  return {
    nextState: next,
    summary: {
      appliedSeconds,
      capped,
      closedYears,
      cultivationGainedMicro,
      layersAdvanced,
      isDecaying,
      healedInjury,
      hitLayerCap,
    },
  };
}

/** accumulateWholeSeconds 的返回：可入账整秒与继续持有的零头 */
export interface WholeSecondsSplit {
  /** 本次攒满、可传入 applyTimeTick 的整秒数 */
  wholeSeconds: number;
  /** 不足一秒、需由调用方继续持有的时间余量 */
  pendingSeconds: number;
}

/**
 * 调用方时间累计器（整数秒时间契约的配套工具）：
 *
 * 引擎只接受整秒；前端每帧/服务端每次心跳产生的零碎秒数（如 1/60 秒）
 * 由调用方累计到 pendingSeconds，攒满整秒才入账——任何余量都不截断、
 * 不四舍五入、不静默丢弃。
 *
 * 用法：
 * ```ts
 * const { wholeSeconds, pendingSeconds } = accumulateWholeSeconds(pending, delta);
 * pending = pendingSeconds;
 * if (wholeSeconds >= 1) {
 *   ({ nextState: state } = applyTimeTick(state, wholeSeconds));
 * }
 * ```
 *
 * 纯函数：同一 (pending, delta) 永远得到同一结果；
 * 入参必须为非负有限实数，负数或 NaN / Infinity 抛错拒绝。
 */
export function accumulateWholeSeconds(
  pendingSeconds: number,
  deltaSeconds: number,
): WholeSecondsSplit {
  if (!Number.isFinite(pendingSeconds) || !Number.isFinite(deltaSeconds)) {
    throw new Error('[tickEngine] accumulateWholeSeconds 入参必须为有限实数');
  }
  if (pendingSeconds < 0 || deltaSeconds < 0) {
    throw new Error('[tickEngine] accumulateWholeSeconds 入参不得为负');
  }
  const sum = pendingSeconds + deltaSeconds;
  const wholeSeconds = Math.floor(sum);
  return { wholeSeconds, pendingSeconds: sum - wholeSeconds };
}
