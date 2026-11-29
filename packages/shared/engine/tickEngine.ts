/**
 * 确定性时间推演引擎（tickEngine）。
 *
 * 前端基于 lastSyncServerTime 本地调用它做视觉推演，
 * 服务端在 POST /api/sync 时用权威 deltaSec 调用它做最终结算——
 * 两端复用同一纯函数，保证数值零漂移。
 *
 * 红线：无副作用、无 Math.random、无 Date.now、无 DOM/Node 依赖。
 * 时间换算与现实秒数全部来自 realms.json 的 timeConstants。
 */

import {
  DECAY,
  INJURY,
  LAYERS_PER_PERIOD,
  TIME,
  getRealmConfig,
} from './config';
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
  /** 本次结算新增修为（已应用重伤/衰朽折扣） */
  cultivationGained: number;
  /** 自动突破的小层数 */
  layersAdvanced: number;
  /** 结算后是否处于衰朽压制（寿元大限将至） */
  isDecaying: boolean;
  /** 本次结算中重伤是否痊愈 */
  healedInjury: boolean;
  /** 是否停在第十层满修为（等待玩家手动破境/渡劫） */
  hitLayerCap: boolean;
}

export interface TickResult {
  nextState: PlayerState;
  summary: TickSummary;
}

/**
 * 应用一段现实时间，推演修为、年龄、重伤与寿元变化。
 *
 * - deltaSeconds 强制封顶 24 小时（86400 秒 = 12 游戏年），负数按 0 处理；
 * - 修为效率分段结算：重伤痊愈与寿元大限可能发生在闭关中途；
 * - 小层（1–10）满修为自动无损晋升；第十层满后封存，等待手动破境/渡劫；
 * - 寿元耗尽不删档：进入衰朽压制，修为获取效率降至 25%（可随突破/延寿丹解除）。
 */
export function applyTimeTick(state: PlayerState, deltaSeconds: number): TickResult {
  const capped = deltaSeconds > TIME.maxOfflineSeconds;
  const appliedSeconds = Math.max(
    0,
    Math.min(deltaSeconds, TIME.maxOfflineSeconds),
  );
  const closedYears = appliedSeconds / TIME.realSecondsPerGameYear;

  const next = clonePlayerState(state);
  const realmConfig = getRealmConfig(state.realm.realmId);

  const startAge = state.age;
  const endAge = startAge + closedYears;
  const totalLifespanCap = state.lifespan.base + state.lifespan.bonusYears;

  // —— 分段结算修为：边界为「重伤痊愈时刻」与「寿元大限时刻」 ——
  const healBoundary = state.injury.active ? state.injury.healAtAge : Number.POSITIVE_INFINITY;
  const cuts = [startAge, endAge];
  if (healBoundary > startAge && healBoundary < endAge) cuts.push(healBoundary);
  if (totalLifespanCap > startAge && totalLifespanCap < endAge) {
    cuts.push(totalLifespanCap);
  }
  cuts.sort((a, b) => a - b);

  let cultivationGained = 0;
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const from = cuts[i];
    const to = cuts[i + 1];
    if (to <= from) continue;
    const injured = state.injury.active && from < healBoundary;
    const decaying = from >= totalLifespanCap;
    const multiplier =
      (injured ? INJURY.cultivationEfficiencyRate : 1) *
      (decaying ? DECAY.cultivationEfficiencyRate : 1);
    cultivationGained += (to - from) * realmConfig.cultivationPerYear * multiplier;
  }

  // —— 年龄流逝与重伤痊愈 ——
  const healedInjury = state.injury.active && endAge >= state.injury.healAtAge;
  if (healedInjury) {
    next.injury = { active: false, healAtAge: 0 };
  }
  next.age = endAge;
  const isDecaying = endAge >= totalLifespanCap;

  // —— 修为入账与小层自动无损晋升（中阶段/大境界处停步等待手动） ——
  next.realm = { ...next.realm, cultivation: next.realm.cultivation + cultivationGained };
  let layersAdvanced = 0;
  while (
    next.realm.layer < LAYERS_PER_PERIOD &&
    next.realm.cultivation >= realmConfig.expPerLayer
  ) {
    next.realm.cultivation -= realmConfig.expPerLayer;
    next.realm.layer += 1;
    layersAdvanced += 1;
  }
  const hitLayerCap =
    next.realm.layer === LAYERS_PER_PERIOD &&
    next.realm.cultivation >= realmConfig.expPerLayer;
  if (hitLayerCap) {
    // 第十层满修为后溢出部分封存丢弃，等待手动破境/渡劫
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
