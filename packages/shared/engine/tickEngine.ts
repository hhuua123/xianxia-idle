/**
 * 确定性时间推演引擎（tickEngine）。
 *
 * 前端基于 lastSyncServerTime 本地调用它做视觉推演，
 * 服务端在 POST /api/sync 时用权威 deltaSec 调用它做最终结算——
 * 两端复用同一纯函数，保证数值零漂移。
 *
 * 红线：无副作用、无 Math.random、无 Date.now、无 DOM/Node 依赖。
 * 时间换算与现实秒数全部来自 realms.json 的 timeConstants。
 *
 * 精度规则（审核整改 #3 / #6）：
 * - NaN / Infinity 一律拒绝结算（抛错），不允许产生污染状态；
 * - 修为收益一律经 quantizeCultivation 规整（全引擎唯一精度规则），
 *   不允许任何位置另行添加 epsilon；
 * - 分段边界用「相对起点的时间偏移」表达，收益不经过绝对年龄相减，
 *   消除 16.2 - 16 这类大数相减放大的浮点截断。
 */

import { DECAY, INJURY, TIME, getRealmConfig } from './config';
import { quantizeCultivation } from './precision';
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
  /** 本次结算新增修为（已应用重伤/衰朽折扣并按统一精度规整） */
  cultivationGained: number;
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
 * - deltaSeconds 必须为有限实数：NaN / ±Infinity 直接抛错拒绝结算；
 * - 强制封顶 24 小时（86400 秒 = 12 游戏年），有限负数按 0 处理；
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
  const capped = deltaSeconds > TIME.maxOfflineSeconds;
  const appliedSeconds = Math.max(0, Math.min(deltaSeconds, TIME.maxOfflineSeconds));
  const closedYears = appliedSeconds / TIME.realSecondsPerGameYear;

  const next = clonePlayerState(state);
  const realmConfig = getRealmConfig(state.realm.realmId);

  const startAge = state.age;
  const totalLifespanCap = state.lifespan.base + state.lifespan.bonusYears;

  // —— 分段边界以「相对起点的时间偏移」表达（避免绝对年龄相减放大浮点误差） ——
  const healOffsetYears = state.injury.active
    ? state.injury.healAtAge - startAge
    : Number.POSITIVE_INFINITY;
  const capOffsetYears = totalLifespanCap - startAge;

  const cuts = [0, closedYears];
  if (healOffsetYears > 0 && healOffsetYears < closedYears) cuts.push(healOffsetYears);
  if (capOffsetYears > 0 && capOffsetYears < closedYears) cuts.push(capOffsetYears);
  cuts.sort((a, b) => a - b);

  let rawGain = 0;
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const from = cuts[i];
    const to = cuts[i + 1];
    if (to <= from) continue;
    const injured = state.injury.active && from < healOffsetYears;
    const decaying = from >= capOffsetYears;
    const multiplier =
      (injured ? INJURY.cultivationEfficiencyRate : 1) *
      (decaying ? DECAY.cultivationEfficiencyRate : 1);
    rawGain += (to - from) * realmConfig.cultivationPerYear * multiplier;
  }
  // 统一精度规则：全引擎唯一浮点尘埃处理点
  const cultivationGained = quantizeCultivation(rawGain);

  // —— 年龄流逝与重伤痊愈 ——
  const healedInjury = state.injury.active && closedYears >= healOffsetYears;
  if (healedInjury) {
    next.injury = { active: false, healAtAge: 0 };
  }
  next.age = startAge + closedYears;
  const isDecaying = closedYears >= capOffsetYears;

  // —— 修为入账与小层自动无损晋升（中阶段/大境界处停步等待手动） ——
  next.realm = {
    ...next.realm,
    cultivation: quantizeCultivation(next.realm.cultivation + cultivationGained),
  };
  let layersAdvanced = 0;
  while (
    next.realm.layer < realmConfig.layersPerPeriod &&
    next.realm.cultivation >= realmConfig.expPerLayer
  ) {
    next.realm.cultivation -= realmConfig.expPerLayer;
    next.realm.layer += 1;
    layersAdvanced += 1;
  }
  const hitLayerCap =
    next.realm.layer === realmConfig.layersPerPeriod &&
    next.realm.cultivation >= realmConfig.expPerLayer;
  if (hitLayerCap) {
    // 末层满修为后溢出部分封存丢弃，等待手动破境/渡劫
    next.realm.cultivation = realmConfig.expPerLayer;
  }

  return {
    nextState: next,
    summary: {
      appliedSeconds,
      capped,
      closedYears,
      cultivationGained,
      layersAdvanced,
      isDecaying,
      healedInjury,
      hitLayerCap,
    },
  };
}
