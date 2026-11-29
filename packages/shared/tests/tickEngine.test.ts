import { describe, expect, it } from 'vitest';
import { LAYERS_PER_PERIOD, TIME, getRealmConfig } from '../engine/config';
import { createInitialPlayerState } from '../engine/state';
import { applyTimeTick } from '../engine/tickEngine';
import type { PlayerState } from '../types/player';

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return { ...createInitialPlayerState(), ...partial };
}

/** 练气期造档助手：默认练气前期第 3 层 */
function qiState(realmOverrides: Partial<PlayerState['realm']> = {}): PlayerState {
  return makeState({
    realm: {
      realmId: 'qi',
      periodIndex: 0,
      layer: 3,
      cultivation: 0,
      ...realmOverrides,
    },
  });
}

describe('applyTimeTick：时间换算与离线封顶', () => {
  it('离线 1 小时 = 0.5 游戏年，修为按凡人效率基准入账', () => {
    const state = createInitialPlayerState();
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.appliedSeconds).toBe(3600);
    expect(summary.capped).toBe(false);
    expect(summary.closedYears).toBe(0.5);
    expect(summary.cultivationGained).toBe(50); // 0.5 年 × 100 修为/年
    expect(nextState.age).toBeCloseTo(16.5);
    // 凡人每层 2 修为：50 修为自动连破 1→10 层，余量封存等待手动破境
    expect(summary.layersAdvanced).toBe(9);
    expect(nextState.realm.layer).toBe(LAYERS_PER_PERIOD);
    expect(nextState.realm.cultivation).toBe(getRealmConfig('mortal').expPerLayer);
    expect(summary.hitLayerCap).toBe(true);
  });

  it('离线 24 小时 = 12 游戏年，不触发封顶', () => {
    const state = createInitialPlayerState();
    const { nextState, summary } = applyTimeTick(state, 86400);
    expect(summary.appliedSeconds).toBe(86400);
    expect(summary.capped).toBe(false);
    expect(summary.closedYears).toBe(12);
    expect(nextState.age).toBe(28);
  });

  it('离线 72 小时被准确封顶为 24 小时 / 12 游戏年（防离线老死）', () => {
    const state = createInitialPlayerState();
    const { nextState, summary } = applyTimeTick(state, 259200);
    expect(summary.capped).toBe(true);
    expect(summary.appliedSeconds).toBe(TIME.maxOfflineSeconds);
    expect(summary.closedYears).toBe(12);
    expect(nextState.age).toBe(28); // 16 + 12，而非 16 + 36
  });

  it('零与负数秒数安全结算：不产生任何变化', () => {
    for (const delta of [0, -1, -3600]) {
      const state = createInitialPlayerState();
      const { nextState, summary } = applyTimeTick(state, delta);
      expect(summary.appliedSeconds).toBe(0);
      expect(summary.closedYears).toBe(0);
      expect(summary.cultivationGained).toBe(0);
      expect(summary.layersAdvanced).toBe(0);
      expect(nextState.age).toBe(state.age);
      expect(nextState.realm).toEqual(state.realm);
    }
  });
});

describe('applyTimeTick：小层自动连破与中阶段停步', () => {
  it('修为跨越多层时自动连破（练气 0.5 年 = 50 修为 = 2 层 + 余 10）', () => {
    const state = qiState({ layer: 3 });
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.cultivationGained).toBe(50);
    expect(summary.layersAdvanced).toBe(2);
    expect(nextState.realm.layer).toBe(5);
    expect(nextState.realm.cultivation).toBe(10);
  });

  it('小层修为不足时原地积累，不晋升', () => {
    const state = qiState({ layer: 3 });
    const { nextState, summary } = applyTimeTick(state, 720); // 0.1 年 = 10 修为 < 每层 20
    expect(summary.layersAdvanced).toBe(0);
    expect(nextState.realm.layer).toBe(3);
    expect(nextState.realm.cultivation).toBeCloseTo(10);
  });

  it('第十层满修为后停步等待手动破境：溢出修为封存丢弃', () => {
    const state = qiState({ layer: 10, cultivation: 20 });
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年 = 100 修为全部溢出
    expect(summary.layersAdvanced).toBe(0);
    expect(summary.hitLayerCap).toBe(true);
    expect(nextState.realm.layer).toBe(10);
    expect(nextState.realm.cultivation).toBe(20); // 封存于满层，不再增长
  });

  it('多次小 tick 与单次大 tick 结算结果一致（确定性推演）', () => {
    const state = qiState({ layer: 3 });
    let current = state;
    for (let i = 0; i < 12; i += 1) {
      current = applyTimeTick(current, 30).nextState;
    }
    const batch = applyTimeTick(qiState({ layer: 3 }), 360);
    expect(current.realm.cultivation).toBeCloseTo(batch.nextState.realm.cultivation, 8);
    expect(current.realm.layer).toBe(batch.nextState.realm.layer);
    expect(current.age).toBeCloseTo(batch.nextState.age, 8);
  });
});

describe('applyTimeTick：重伤与寿元衰朽', () => {
  it('重伤修炼效率减半，静养 0.5 游戏年后中途痊愈', () => {
    const state = qiState({ layer: 1 });
    state.injury = { active: true, healAtAge: 16.5 };
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年
    // 前 0.5 年重伤（×0.5）+ 后 0.5 年痊愈（×1）= 25 + 50 = 75
    expect(summary.cultivationGained).toBe(75);
    expect(summary.healedInjury).toBe(true);
    expect(nextState.injury.active).toBe(false);
    expect(nextState.age).toBeCloseTo(17);
  });

  it('重伤未到痊愈时刻时保持减半效率', () => {
    const state = qiState({ layer: 1 });
    state.injury = { active: true, healAtAge: 16.5 };
    const { nextState, summary } = applyTimeTick(state, 3600); // 0.5 年
    expect(summary.cultivationGained).toBe(25); // 全程重伤 ×0.5
    expect(summary.healedInjury).toBe(true); // 16 + 0.5 = 16.5，恰于 tick 末痊愈
    expect(nextState.injury.active).toBe(false);
  });

  it('寿元达到上限进入衰朽压制：效率降至 25%，不删档', () => {
    const state = makeState({ age: 79.5 }); // 凡人寿元上限 80
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年
    // 前 0.5 年正常（50）+ 后 0.5 年衰朽（12.5）= 62.5
    expect(summary.cultivationGained).toBe(62.5);
    expect(summary.isDecaying).toBe(true);
    expect(nextState.age).toBe(80.5); // 角色仍在，未删档
  });

  it('已处于衰朽状态时整个 tick 按 25% 效率结算', () => {
    const state = makeState({ age: 90 });
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.cultivationGained).toBe(12.5); // 0.5 年 × 100 × 0.25
    expect(summary.isDecaying).toBe(true);
    expect(nextState.age).toBe(90.5);
  });

  it('重伤与衰朽在同一 tick 内交叉叠加：分段精确结算', () => {
    const state = makeState({ age: 79.5 });
    state.injury = { active: true, healAtAge: 80.25 };
    const { summary } = applyTimeTick(state, 7200);
    // [79.5, 80) 重伤 ×0.5 = 25
    // [80, 80.25) 重伤+衰朽 ×0.125 = 3.125
    // [80.25, 80.5) 衰朽 ×0.25 = 6.25
    expect(summary.cultivationGained).toBe(34.375);
    expect(summary.healedInjury).toBe(true);
    expect(summary.isDecaying).toBe(true);
  });
});

describe('applyTimeTick：纯函数红线', () => {
  it('输入存档绝不被原地修改（无副作用）', () => {
    const state = qiState({ layer: 5, cultivation: 7 });
    state.injury = { active: true, healAtAge: 16.5 };
    const snapshot: PlayerState = JSON.parse(JSON.stringify(state));
    applyTimeTick(state, 100000);
    expect(state).toEqual(snapshot);
  });

  it('返回的 nextState 是全新对象，与入参不共享引用', () => {
    const state = createInitialPlayerState();
    const { nextState } = applyTimeTick(state, 3600);
    expect(nextState).not.toBe(state);
    expect(nextState.realm).not.toBe(state.realm);
    expect(nextState.lifespan).not.toBe(state.lifespan);
    expect(nextState.injury).not.toBe(state.injury);
    expect(nextState.pillsUsedByRealm).not.toBe(state.pillsUsedByRealm);
  });
});
