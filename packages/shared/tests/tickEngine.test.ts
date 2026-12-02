import { legacyCultivationAmount } from '../engine/cultivationMoney';
import { describe, expect, it } from 'vitest';
import { TIME, getRealmConfig } from '../engine/config';
import { createInitialPlayerState } from '../engine/state';
import { getBreakthroughStatus } from '../engine/breakthrough';
import { CULTIVATION_MICROS_PER_POINT, cultivationPoints } from '../engine/precision';
import { applyTimeTick, accumulateWholeSeconds } from '../engine/tickEngine';
import { deepFreeze } from './deepFreeze';
import type { PlayerState } from '../types/player';

/** 修为按新整数面额结算；历史用时回归保持不变。 */
const QI_EXP_MICRO = getRealmConfig('qi').expPerLayer * CULTIVATION_MICROS_PER_POINT;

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
      cultivationMicro: 0,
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
    expect(summary.cultivationGainedMicro).toBe(2880000 * 288);
    expect(nextState.age).toBe(16.5);
    expect(summary.layersAdvanced).toBe(9);
    expect(nextState.realm.layer).toBe(getRealmConfig('mortal').layersPerPeriod);
    expect(nextState.realm.cultivationMicro).toBe(
      10 * getRealmConfig('mortal').expPerLayer * CULTIVATION_MICROS_PER_POINT,
    );
    expect(summary.hitLayerCap).toBe(true);
  });

  it('离线 24 小时 = 12 游戏年，不触发封顶', () => {
    const state = createInitialPlayerState();
    const { nextState, summary } = applyTimeTick(state, 86400);
    expect(summary.appliedSeconds).toBe(86400);
    expect(summary.capped).toBe(false);
    expect(summary.closedYears).toBe(12);
    // 年龄16→28跨过21→24的三年灵气潮汐，额外结算三年修为。
    expect(summary.cultivationGainedMicro).toBe(
      ((86400 + 3 * 7200) / 5) * 20 * CULTIVATION_MICROS_PER_POINT,
    );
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

  it('零与有限负数秒数按零结算：不产生任何变化', () => {
    for (const delta of [0, -1, -3600]) {
      const state = createInitialPlayerState();
      const { nextState, summary } = applyTimeTick(state, delta);
      expect(summary.appliedSeconds).toBe(0);
      expect(summary.closedYears).toBe(0);
      expect(summary.cultivationGainedMicro).toBe(0);
      expect(summary.layersAdvanced).toBe(0);
      expect(nextState.age).toBe(state.age);
      expect(nextState.realm).toEqual(state.realm);
    }
  });

  it('拒绝 NaN / Infinity 入参：抛错且不产生污染状态（审核问题 6）', () => {
    const bad = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const delta of bad) {
      expect(() => applyTimeTick(createInitialPlayerState(), delta)).toThrow(
        /有限实数/,
      );
    }
  });
});

describe('applyTimeTick：整数秒时间契约（复审 R2-续）', () => {
  it('小数秒入参在入口明确拒绝：绝不逐次截断或静默舍入', () => {
    const bad = [0.5, 1 / 60, 1.5, 2.5, 0.9999999999, 1440.25];
    for (const delta of bad) {
      expect(() => applyTimeTick(createInitialPlayerState(), delta)).toThrow(
        /整数秒/,
      );
    }
  });

  it('复审 R2-续复现（整数化）：差 1 秒满层时，一次 1 秒精确达到可破境状态', () => {
    // 已累计4秒，距满层差一整轮40点；再1秒结算。
    const initial = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - 40 * CULTIVATION_MICROS_PER_POINT,
    });
    initial.cultivationRoundProgressSec = 4;
    initial.cultivationRoundWork = 40 * 4 * 1_000_000;
    const { nextState, summary } = applyTimeTick(initial, 1);
    expect(summary.cultivationGainedMicro).toBe(40 * CULTIVATION_MICROS_PER_POINT);
    expect(nextState.realm.cultivationMicro).toBe(QI_EXP_MICRO);
    expect(getBreakthroughStatus(nextState)).toEqual({ ready: true, kind: 'mid-stage' });
  });

  it('复审 R2-续复现：60 次 1/60 秒路径在入口即被拒绝，不可达逐次舍入', () => {
    const state = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - 40 * CULTIVATION_MICROS_PER_POINT,
    });
    state.cultivationRoundProgressSec = 4;
    state.cultivationRoundWork = 40 * 4 * 1_000_000;
    // 旧实现该路径累计只得 780 微、破境资格丢失；新契约下第一次调用即抛错
    expect(() => applyTimeTick(state, 1 / 60)).toThrow(/整数秒/);
  });

  it('调用方经整数毫秒累计器攒满整秒后，与一次 1 秒严格一致（复审 R2-累计器复现）', () => {
    const state = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - 40 * CULTIVATION_MICROS_PER_POINT,
    });
    state.cultivationRoundProgressSec = 4;
    state.cultivationRoundWork = 40 * 4 * 1_000_000;
    let pendingMs = 0;
    let accounted = 0;
    let current = state;
    // 旧浮点实现 10 次 0.1 秒只得 0.9999999999999999，floor 为 0；
    // 整数毫秒契约下累计总毫秒整除派生，第 10 次恰好入账 1 整秒
    for (let i = 0; i < 10; i += 1) {
      const split = accumulateWholeSeconds(pendingMs, 100);
      pendingMs = split.pendingMilliseconds;
      accounted += split.wholeSeconds;
      if (split.wholeSeconds >= 1) {
        current = applyTimeTick(current, split.wholeSeconds).nextState;
      }
    }
    expect(accounted).toBe(1);
    expect(pendingMs).toBe(0);
    const direct = applyTimeTick(state, 1).nextState;
    expect(current.realm).toEqual(direct.realm);
    expect(current.realm.cultivationMicro).toBe(QI_EXP_MICRO);
    expect(getBreakthroughStatus(current)).toEqual(getBreakthroughStatus(direct));
    expect(getBreakthroughStatus(current)).toEqual({ ready: true, kind: 'mid-stage' });
  });

  it('不等长十进制分批与整批严格一致：100+200+700 毫秒 = 1000 毫秒', () => {
    const state = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - 40 * CULTIVATION_MICROS_PER_POINT,
    });
    state.cultivationRoundProgressSec = 4;
    state.cultivationRoundWork = 40 * 4 * 1_000_000;
    let pendingMs = 0;
    let current = state;
    for (const deltaMs of [100, 200, 700]) {
      const split = accumulateWholeSeconds(pendingMs, deltaMs);
      pendingMs = split.pendingMilliseconds;
      if (split.wholeSeconds >= 1) {
        current = applyTimeTick(current, split.wholeSeconds).nextState;
      }
    }
    expect(pendingMs).toBe(0);
    const direct = applyTimeTick(state, 1).nextState;
    expect(current.realm).toEqual(direct.realm);
    expect(getBreakthroughStatus(current)).toEqual(getBreakthroughStatus(direct));
  });

  it('手动破境边界不等长整数分批严格一致（合法非负初态，差 1000 秒，400+600）', () => {
    // 差200轮修为，1000秒后正好满层。
    const initial = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - 800 * 1000 * 576,
    });
    expect(initial.realm.cultivationMicro).toBeGreaterThanOrEqual(0);
    const whole = applyTimeTick(initial, 1000);
    const first = applyTimeTick(initial, 400);
    const second = applyTimeTick(first.nextState, 600);
    expect(second.nextState.realm).toEqual(whole.nextState.realm);
    expect(second.nextState.realm.cultivationMicro).toBe(QI_EXP_MICRO);
    expect(getBreakthroughStatus(second.nextState)).toEqual(
      getBreakthroughStatus(whole.nextState),
    );
    expect(getBreakthroughStatus(whole.nextState)).toEqual({
      ready: true,
      kind: 'mid-stage',
    });
  });
});

describe('accumulateWholeSeconds：整数毫秒累计器（复审 R2-累计器）', () => {
  it('十进制分批精确入账：10×100ms → 第 10 次整除出账 1 秒，余量归零', () => {
    let pendingMs = 0;
    let whole = 0;
    for (let i = 0; i < 10; i += 1) {
      const split = accumulateWholeSeconds(pendingMs, 100);
      pendingMs = split.pendingMilliseconds;
      whole += split.wholeSeconds;
    }
    expect(whole).toBe(1);
    expect(pendingMs).toBe(0);
  });

  it('细粒度十进制同样精确：100×10ms → 1 整秒', () => {
    let pendingMs = 0;
    let whole = 0;
    for (let i = 0; i < 100; i += 1) {
      const split = accumulateWholeSeconds(pendingMs, 10);
      pendingMs = split.pendingMilliseconds;
      whole += split.wholeSeconds;
    }
    expect(whole).toBe(1);
    expect(pendingMs).toBe(0);
  });

  it('真实不足一秒绝不提前入账：999ms 全部保留在余量中', () => {
    const before = accumulateWholeSeconds(0, 999);
    expect(before).toEqual({ wholeSeconds: 0, pendingMilliseconds: 999 });
    // 补足最后一毫秒才出账
    const after = accumulateWholeSeconds(before.pendingMilliseconds, 1);
    expect(after).toEqual({ wholeSeconds: 1, pendingMilliseconds: 0 });
  });

  it('超过 1 秒的合法入参正确派生且余量保留：1500ms → 1 秒 + 500ms', () => {
    const split = accumulateWholeSeconds(0, 1500);
    expect(split).toEqual({ wholeSeconds: 1, pendingMilliseconds: 500 });
    // 余量继续累计：500 + 500 → 再入账 1 秒
    const next = accumulateWholeSeconds(split.pendingMilliseconds, 500);
    expect(next).toEqual({ wholeSeconds: 1, pendingMilliseconds: 0 });
  });

  it('连续多个整秒边界保持一致：2500ms → 2 秒 + 500ms；再 60000ms → 60 秒 + 500ms', () => {
    const first = accumulateWholeSeconds(0, 2500);
    expect(first).toEqual({ wholeSeconds: 2, pendingMilliseconds: 500 });
    const second = accumulateWholeSeconds(first.pendingMilliseconds, 60000);
    expect(second).toEqual({ wholeSeconds: 60, pendingMilliseconds: 500 });
    // 累计入账总数与时间总量守恒
    expect(first.wholeSeconds + second.wholeSeconds).toBe(62);
    expect(second.pendingMilliseconds).toBe(500);
  });

  it('调用方误传 >999 的 pending 也正确派生，不丢余量', () => {
    const split = accumulateWholeSeconds(1500, 0);
    expect(split).toEqual({ wholeSeconds: 1, pendingMilliseconds: 500 });
  });

  it('同一 (pending, delta) 结果确定，调用顺序无关', () => {
    expect(accumulateWholeSeconds(250, 250)).toEqual(accumulateWholeSeconds(250, 250));
  });

  it('拒绝负数、小数毫秒、NaN / Infinity 与安全整数越界', () => {
    expect(() => accumulateWholeSeconds(-1, 100)).toThrow(/整数毫秒/);
    expect(() => accumulateWholeSeconds(0, -100)).toThrow(/整数毫秒/);
    expect(() => accumulateWholeSeconds(0.5, 100)).toThrow(/整数毫秒/);
    expect(() => accumulateWholeSeconds(0, 16.666)).toThrow(/整数毫秒/);
    expect(() => accumulateWholeSeconds(Number.NaN, 100)).toThrow(/整数毫秒/);
    expect(() => accumulateWholeSeconds(0, Number.POSITIVE_INFINITY)).toThrow(
      /整数毫秒/,
    );
    expect(() =>
      accumulateWholeSeconds(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    ).toThrow(/安全整数/);
  });
});

describe('累计器 → 引擎完整调用路径回归（复审 R2-累计器要求的业务边界）', () => {
  /** 按官方示例模式驱动累计器与引擎 */
  function runViaAccumulator(
    initial: PlayerState,
    deltaMilliseconds: readonly number[],
  ): { state: PlayerState; wholeSeconds: number; pendingMilliseconds: number } {
    let state = initial;
    let pendingMs = 0;
    let wholeSeconds = 0;
    for (const deltaMs of deltaMilliseconds) {
      const split = accumulateWholeSeconds(pendingMs, deltaMs);
      pendingMs = split.pendingMilliseconds;
      wholeSeconds += split.wholeSeconds;
      if (split.wholeSeconds >= 1) {
        state = applyTimeTick(state, split.wholeSeconds).nextState;
      }
    }
    return { state, wholeSeconds, pendingMilliseconds: pendingMs };
  }

  it('自动晋层边界：1440 秒经 288×5000ms 与整批严格一致', () => {
    const initial = qiState({ layer: 1, cultivationMicro: 0 });
    const batched = runViaAccumulator(initial, Array<number>(288).fill(5000));
    expect(batched.wholeSeconds).toBe(1440);
    expect(batched.pendingMilliseconds).toBe(0);
    const direct = applyTimeTick(initial, 1440).nextState;
    expect(batched.state.realm).toEqual(direct.realm);
    expect(getBreakthroughStatus(batched.state)).toEqual(getBreakthroughStatus(direct));
  });

  it('手动破境边界：1000 毫秒分批 100×10ms 与整批严格一致', () => {
    const initial = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - 40 * CULTIVATION_MICROS_PER_POINT,
    });
    initial.cultivationRoundProgressSec = 4;
    initial.cultivationRoundWork = 40 * 4 * 1_000_000;
    const batched = runViaAccumulator(initial, Array<number>(100).fill(10));
    expect(batched.wholeSeconds).toBe(1);
    expect(batched.pendingMilliseconds).toBe(0);
    const direct = applyTimeTick(initial, 1).nextState;
    expect(batched.state.realm).toEqual(direct.realm);
    expect(getBreakthroughStatus(batched.state)).toEqual({
      ready: true,
      kind: 'mid-stage',
    });
  });

  it('重伤痊愈边界：7200 秒经 2×3600000ms 与整批严格一致', () => {
    const makeInjured = (): PlayerState => {
      const state = qiState({ layer: 1, cultivationMicro: 0 });
      state.injury = { active: true, healAtAge: 16.5 };
      return state;
    };
    const batched = runViaAccumulator(makeInjured(), [3600000, 3600000]);
    const whole = applyTimeTick(makeInjured(), 7200);
    expect(batched.state.realm).toEqual(whole.nextState.realm);
    expect(batched.state.age).toBe(whole.nextState.age);
    expect(batched.state.injury.active).toBe(false);
    expect(getBreakthroughStatus(batched.state)).toEqual(
      getBreakthroughStatus(whole.nextState),
    );
  });

  it('衰朽边界：7200 秒经 2×3600000ms 与整批严格一致', () => {
    const makeAging = (): PlayerState => makeState({ age: 79.5 });
    const batched = runViaAccumulator(makeAging(), [3600000, 3600000]);
    const whole = applyTimeTick(makeAging(), 7200);
    expect(batched.state.age).toBe(whole.nextState.age);
    expect(batched.state.realm.cultivationMicro).toBe(
      whole.nextState.realm.cultivationMicro,
    );
    expect(batched.state.realm.layer).toBe(whole.nextState.realm.layer);
  });
});

describe('applyTimeTick：满层精确判定与分批一致性（复审 R2）', () => {
  it('单次 1440 秒恰好满层：精确晋层、余量为零（复审复现用例）', () => {
    const state = qiState({ layer: 1, cultivationMicro: 0 });
    const { nextState, summary } = applyTimeTick(state, 1440); // 288轮正好一层
    expect(summary.cultivationGainedMicro).toBe(1152000 * 576);
    expect(summary.layersAdvanced).toBe(1);
    expect(nextState.realm.layer).toBe(2);
    expect(nextState.realm.cultivationMicro).toBe(0);
  });

  it('同一初态 288 次 5 秒分批 === 一次 1440 秒整批（逐微一致，修复每 tick 舍入丢余量）', () => {
    const runBatched = (): { state: PlayerState; gained: number } => {
      let state = qiState({ layer: 1, cultivationMicro: 0 });
      let gained = 0;
      for (let i = 0; i < 288; i += 1) {
        const tick = applyTimeTick(state, 5);
        gained += legacyCultivationAmount(tick.summary.cultivationGainedMicro);
        state = tick.nextState;
      }
      return { state, gained };
    };
    const batched = runBatched();
    const whole = applyTimeTick(qiState({ layer: 1, cultivationMicro: 0 }), 1440);

    expect(batched.gained).toBe(1152000 * 576);
    expect(whole.summary.cultivationGainedMicro).toBe(1152000 * 576);
    // 晋层结果与破境可用状态严格一致
    expect(batched.state.realm).toEqual(whole.nextState.realm);
    expect(batched.state.realm.layer).toBe(2);
    expect(batched.state.realm.cultivationMicro).toBe(0);
    expect(getBreakthroughStatus(batched.state)).toEqual(
      getBreakthroughStatus(whole.nextState),
    );
    expect(batched.state.age).toBeCloseTo(whole.nextState.age, 8);
  });

  it('其他不等长分批同样一致：719+721、1000+440、1440 次 1 秒', () => {
    const splits: number[][] = [
      [719, 721],
      [1000, 440],
      Array<number>(1440).fill(1),
    ];
    const expected = applyTimeTick(qiState({ layer: 1, cultivationMicro: 0 }), 1440);
    for (const split of splits) {
      let state = qiState({ layer: 1, cultivationMicro: 0 });
      for (const seconds of split) {
        state = applyTimeTick(state, seconds).nextState;
      }
      expect(state.realm).toEqual(expected.nextState.realm);
    }
  });

  it('略低于满层（1439 秒）不晋升，微修为精确入账', () => {
    const state = qiState({ layer: 1, cultivationMicro: 0 });
    const { nextState, summary } = applyTimeTick(state, 1439);
    expect(summary.cultivationGainedMicro).toBe(287 * 40 * CULTIVATION_MICROS_PER_POINT);
    expect(summary.layersAdvanced).toBe(0);
    expect(nextState.realm.layer).toBe(1);
    expect(nextState.realm.cultivationMicro).toBe(
      287 * 40 * CULTIVATION_MICROS_PER_POINT,
    );
    expect(nextState.cultivationRoundProgressSec).toBe(4);
  });

  it('修为跨越多层时自动连破（练气 0.5 年 = 50 点 = 2 层 + 余 10 点）', () => {
    const state = qiState({ layer: 3 });
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.cultivationGainedMicro).toBe(2880000 * 576);
    expect(summary.layersAdvanced).toBe(2);
    expect(nextState.realm.layer).toBe(5);
    expect(nextState.realm.cultivationMicro).toBe(576000 * 576); // 半层余量
  });

  it('小层修为不足时原地积累，不晋升且无余量丢失', () => {
    const state = qiState({ layer: 3 });
    const { nextState, summary } = applyTimeTick(state, 720); // 0.1 年 = 10 点
    expect(summary.cultivationGainedMicro).toBe(576000 * 576);
    expect(summary.layersAdvanced).toBe(0);
    expect(nextState.realm.layer).toBe(3);
    expect(nextState.realm.cultivationMicro).toBe(576000 * 576);
  });

  it('多次小 tick 与单次大 tick 逐微一致（不再依赖近似断言）', () => {
    let state = qiState({ layer: 3 });
    for (let i = 0; i < 12; i += 1) {
      state = applyTimeTick(state, 30).nextState;
    }
    const batch = applyTimeTick(qiState({ layer: 3 }), 360);
    expect(state.realm.cultivationMicro).toBe(batch.nextState.realm.cultivationMicro); // 288,000
    expect(state.realm.layer).toBe(batch.nextState.realm.layer);
  });

  it('恰好跨阶段满修为：末层停步等待手动破境，10倍内的余量保留', () => {
    // 练气前期第十层差 6000 微（0.104 点）：10 秒后恰好越过满层
    const state = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - CULTIVATION_MICROS_PER_POINT,
    });
    const { nextState, summary } = applyTimeTick(state, 10); // +8,000 微
    expect(summary.cultivationGainedMicro).toBe(80 * CULTIVATION_MICROS_PER_POINT);
    expect(summary.layersAdvanced).toBe(0); // 中阶段边界不自动晋升
    expect(summary.hitLayerCap).toBe(true);
    expect(nextState.realm.layer).toBe(10);
    expect(nextState.realm.cultivationMicro).toBe(
      QI_EXP_MICRO + 79 * CULTIVATION_MICROS_PER_POINT,
    ); // 末层保留蓄积余量
    expect(getBreakthroughStatus(nextState)).toEqual({
      ready: true,
      kind: 'mid-stage',
    });
  });

  it('第十层满修为后仍可继续蓄积至10倍', () => {
    const state = qiState({ layer: 10, cultivationMicro: QI_EXP_MICRO });
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年 = 100 点全部溢出
    expect(summary.layersAdvanced).toBe(0);
    expect(summary.hitLayerCap).toBe(true);
    expect(nextState.realm.layer).toBe(10);
    expect(nextState.realm.cultivationMicro).toBe(QI_EXP_MICRO * 6); // 保留一年的新增修为，未达10倍上限
  });
});

describe('applyTimeTick：跨阈值的分批与整批结算一致性（复审 R2）', () => {
  it('跨重伤痊愈阈值：两个半小时分批 = 一个小时整批', () => {
    const makeInjured = (): PlayerState => {
      const state = qiState({ layer: 1, cultivationMicro: 0 });
      state.injury = { active: true, healAtAge: 16.5 };
      return state;
    };
    const whole = applyTimeTick(makeInjured(), 7200);
    const first = applyTimeTick(makeInjured(), 3600);
    const second = applyTimeTick(first.nextState, 3600);

    expect(first.summary.healedInjury).toBe(true); // 第一批末恰好痊愈
    expect(second.summary.healedInjury).toBe(false);
    expect(first.summary.cultivationGainedMicro).toBe(1440000 * 576);
    expect(second.summary.cultivationGainedMicro).toBe(2880000 * 576);
    expect(
      legacyCultivationAmount(first.summary.cultivationGainedMicro) + legacyCultivationAmount(second.summary.cultivationGainedMicro),
    ).toBe(whole.summary.cultivationGainedMicro);
    expect(whole.summary.cultivationGainedMicro).toBe(4320000 * 576);
    expect(second.nextState.realm.layer).toBe(whole.nextState.realm.layer); // 4
    expect(second.nextState.realm.cultivationMicro).toBe(
      whole.nextState.realm.cultivationMicro, // 864,000 微 = 15 点
    );
    expect(second.nextState.age).toBe(whole.nextState.age); // 17
    expect(second.summary.isDecaying).toBe(whole.summary.isDecaying);
  });

  it('跨寿元大限阈值：两个半小时分批 = 一个小时整批', () => {
    const makeAging = (): PlayerState => makeState({ age: 79.5 }); // 凡人寿元上限 80
    const whole = applyTimeTick(makeAging(), 7200);
    const first = applyTimeTick(makeAging(), 3600);
    const second = applyTimeTick(first.nextState, 3600);

    expect(first.summary.cultivationGainedMicro).toBe(2880000 * 288); // 大限前全额 800 微/秒
    expect(second.summary.cultivationGainedMicro).toBe(720000 * 288); // 大限后衰朽 200 微/秒
    expect(
      legacyCultivationAmount(first.summary.cultivationGainedMicro) + legacyCultivationAmount(second.summary.cultivationGainedMicro),
    ).toBe(
      whole.summary.cultivationGainedMicro, // 3,600,000 微 = 62.5 点
    );
    expect(whole.summary.cultivationGainedMicro).toBe(3600000 * 288);
    expect(cultivationPoints(legacyCultivationAmount(whole.summary.cultivationGainedMicro))).toBe(18000);
    expect(second.summary.isDecaying).toBe(true);
    expect(whole.summary.isDecaying).toBe(true);
    expect(second.nextState.age).toBe(whole.nextState.age); // 80.5
  });
});

describe('applyTimeTick：重伤与寿元衰朽', () => {
  it('重伤修炼效率减半，静养 0.5 游戏年后中途痊愈', () => {
    const state = qiState({ layer: 1 });
    state.injury = { active: true, healAtAge: 16.5 };
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年
    expect(summary.cultivationGainedMicro).toBe(4320000 * 576);
    expect(summary.healedInjury).toBe(true);
    expect(nextState.injury.active).toBe(false);
    expect(nextState.age).toBe(17);
  });

  it('重伤全程未愈时保持减半效率', () => {
    const state = qiState({ layer: 1 });
    state.injury = { active: true, healAtAge: 17.5 };
    const { nextState, summary } = applyTimeTick(state, 3600); // 痊愈时刻未到
    expect(summary.cultivationGainedMicro).toBe(1440000 * 576);
    expect(summary.healedInjury).toBe(false);
    expect(nextState.injury.active).toBe(true);
  });

  it('寿元达到上限进入衰朽压制：效率降至 25%，不删档', () => {
    const state = makeState({ age: 79.5 }); // 凡人寿元上限 80
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年
    expect(summary.cultivationGainedMicro).toBe(3600000 * 288);
    expect(summary.isDecaying).toBe(true);
    expect(nextState.age).toBe(80.5); // 角色仍在，未删档
  });

  it('已处于衰朽状态时整个 tick 按 25% 效率结算', () => {
    const state = makeState({ age: 90 });
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.cultivationGainedMicro).toBe(720000 * 288); // 0.5 年 × 100 × 0.25
    expect(summary.isDecaying).toBe(true);
    expect(nextState.age).toBe(90.5);
  });

  it('重伤与衰朽在同一 tick 内交叉叠加：分段精确结算', () => {
    const state = makeState({ age: 79.5 });
    state.injury = { active: true, healAtAge: 80.25 };
    const { summary } = applyTimeTick(state, 7200);
    expect(summary.cultivationGainedMicro).toBe(
      (720 * 10 + 360 * 2 + 360 * 5) * CULTIVATION_MICROS_PER_POINT,
    ); // 34.375 点
    expect(summary.healedInjury).toBe(true);
    expect(summary.isDecaying).toBe(true);
  });
});

describe('applyTimeTick：纯函数红线', () => {
  it('输入存档绝不被原地修改（无副作用）', () => {
    const state = qiState({ layer: 5, cultivationMicro: 7 });
    state.injury = { active: true, healAtAge: 16.5 };
    const snapshot: PlayerState = JSON.parse(JSON.stringify(state));
    applyTimeTick(state, 100000);
    expect(state).toEqual(snapshot);
  });

  it('深冻结输入下正常结算：任何原地修改都会立即抛错（审核问题 5）', () => {
    const state = deepFreeze(qiState({ layer: 3, cultivationMicro: 0 }));
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.cultivationGainedMicro).toBe(2880000 * 576);
    expect(nextState.realm).not.toBe(state.realm);
    expect(nextState.injury).not.toBe(state.injury);
    expect(nextState.pillsUsedByRealm).not.toBe(state.pillsUsedByRealm);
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
