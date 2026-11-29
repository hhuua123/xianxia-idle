import { describe, expect, it } from 'vitest';
import { TIME, getRealmConfig } from '../engine/config';
import { createInitialPlayerState } from '../engine/state';
import { getBreakthroughStatus } from '../engine/breakthrough';
import { CULTIVATION_MICROS_PER_POINT, cultivationPoints } from '../engine/precision';
import { applyTimeTick, accumulateWholeSeconds } from '../engine/tickEngine';
import { deepFreeze } from './deepFreeze';
import type { PlayerState } from '../types/player';

/** 练气效率基准：100 修为/年 → 每秒 800 微修为；每层 20 点 = 1,152,000 微 */
const QI_EXP_MICRO = 20 * CULTIVATION_MICROS_PER_POINT;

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
    // 0.5 年 × 100 修为/年 × 57600 微/点 = 2,880,000 微（整数精确）
    expect(summary.cultivationGainedMicro).toBe(2880000);
    expect(nextState.age).toBe(16.5);
    // 凡人每层 2 点 = 115,200 微：自动连破 1→10 层，余量封存等待手动破境
    expect(summary.layersAdvanced).toBe(9);
    expect(nextState.realm.layer).toBe(getRealmConfig('mortal').layersPerPeriod);
    expect(nextState.realm.cultivationMicro).toBe(
      getRealmConfig('mortal').expPerLayer * CULTIVATION_MICROS_PER_POINT,
    );
    expect(summary.hitLayerCap).toBe(true);
  });

  it('离线 24 小时 = 12 游戏年，不触发封顶', () => {
    const state = createInitialPlayerState();
    const { nextState, summary } = applyTimeTick(state, 86400);
    expect(summary.appliedSeconds).toBe(86400);
    expect(summary.capped).toBe(false);
    expect(summary.closedYears).toBe(12);
    expect(summary.cultivationGainedMicro).toBe(86400 * 800);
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
    // 练气前期第十层，差 800 微（= 1 秒收益）满层
    const initial = qiState({ layer: 10, cultivationMicro: QI_EXP_MICRO - 800 });
    const { nextState, summary } = applyTimeTick(initial, 1);
    expect(summary.cultivationGainedMicro).toBe(800);
    expect(nextState.realm.cultivationMicro).toBe(QI_EXP_MICRO);
    expect(getBreakthroughStatus(nextState)).toEqual({ ready: true, kind: 'mid-stage' });
  });

  it('复审 R2-续复现：60 次 1/60 秒路径在入口即被拒绝，不可达逐次舍入', () => {
    const state = qiState({ layer: 10, cultivationMicro: QI_EXP_MICRO - 800 });
    // 旧实现该路径累计只得 780 微、破境资格丢失；新契约下第一次调用即抛错
    expect(() => applyTimeTick(state, 1 / 60)).toThrow(/整数秒/);
  });

  it('调用方经累计器攒满整秒后，结果与一次 1 秒严格一致', () => {
    const state = qiState({ layer: 10, cultivationMicro: QI_EXP_MICRO - 800 });
    let pending = 0;
    let current = state;
    // 1/64 为二进制精确小数：64 次累计恰好凑满 1 整秒，无浮点尘埃
    for (let i = 0; i < 64; i += 1) {
      const split = accumulateWholeSeconds(pending, 1 / 64);
      pending = split.pendingSeconds;
      if (split.wholeSeconds >= 1) {
        current = applyTimeTick(current, split.wholeSeconds).nextState;
      }
    }
    expect(pending).toBe(0);
    const direct = applyTimeTick(state, 1).nextState;
    expect(current.realm).toEqual(direct.realm);
    expect(getBreakthroughStatus(current)).toEqual(getBreakthroughStatus(direct));
    expect(getBreakthroughStatus(current)).toEqual({ ready: true, kind: 'mid-stage' });
  });

  it('不等长整数分批在手动破境边界严格一致：差 3600 秒满层，3600 vs 1800+1800', () => {
    const initial = qiState({
      layer: 10,
      cultivationMicro: QI_EXP_MICRO - 800 * 3600,
    });
    const whole = applyTimeTick(initial, 3600);
    const first = applyTimeTick(initial, 1800);
    const second = applyTimeTick(first.nextState, 1800);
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

describe('accumulateWholeSeconds：调用方时间累计器', () => {
  it('二进制精确零头：0.5 + 0.5 凑满 1 整秒，余量归零', () => {
    const first = accumulateWholeSeconds(0, 0.5);
    expect(first).toEqual({ wholeSeconds: 0, pendingSeconds: 0.5 });
    const second = accumulateWholeSeconds(first.pendingSeconds, 0.5);
    expect(second).toEqual({ wholeSeconds: 1, pendingSeconds: 0 });
  });

  it('连续四次 0.25 秒：第 4 次恰好凑满 1 整秒', () => {
    let pending = 0;
    let whole = 0;
    for (let i = 0; i < 4; i += 1) {
      const split = accumulateWholeSeconds(pending, 0.25);
      pending = split.pendingSeconds;
      whole += split.wholeSeconds;
    }
    expect(whole).toBe(1);
    expect(pending).toBe(0);
  });

  it('60 次 1/60 秒：时间守恒（凑整出账 + 余量 = 1 秒），无任何丢失', () => {
    let pending = 0;
    let whole = 0;
    for (let i = 0; i < 60; i += 1) {
      const split = accumulateWholeSeconds(pending, 1 / 60);
      pending = split.pendingSeconds;
      whole += split.wholeSeconds;
    }
    expect(whole + pending).toBeCloseTo(1, 10);
    // 余量继续累计，下一次增量即可凑满
    const next = accumulateWholeSeconds(pending, 1 / 60);
    expect(whole + next.wholeSeconds + next.pendingSeconds).toBeCloseTo(1 + 1 / 60, 10);
  });

  it('同一 (pending, delta) 结果确定，调用顺序无关', () => {
    expect(accumulateWholeSeconds(0.25, 0.25)).toEqual(accumulateWholeSeconds(0.25, 0.25));
  });

  it('负数与 NaN / Infinity 入参抛错拒绝', () => {
    expect(() => accumulateWholeSeconds(-0.1, 1)).toThrow(/不得为负/);
    expect(() => accumulateWholeSeconds(0, -1)).toThrow(/不得为负/);
    expect(() => accumulateWholeSeconds(Number.NaN, 1)).toThrow(/有限实数/);
    expect(() => accumulateWholeSeconds(0, Number.POSITIVE_INFINITY)).toThrow(/有限实数/);
  });
});

describe('applyTimeTick：满层精确判定与分批一致性（复审 R2）', () => {
  it('单次 1440 秒恰好满层：精确晋层、余量为零（复审复现用例）', () => {
    const state = qiState({ layer: 1, cultivationMicro: 0 });
    const { nextState, summary } = applyTimeTick(state, 1440); // 0.2 年 = 20 点 = 1,152,000 微
    expect(summary.cultivationGainedMicro).toBe(1152000);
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
        gained += tick.summary.cultivationGainedMicro;
        state = tick.nextState;
      }
      return { state, gained };
    };
    const batched = runBatched();
    const whole = applyTimeTick(qiState({ layer: 1, cultivationMicro: 0 }), 1440);

    // 累计收益逐微相等（每 tick 5×800 = 4000 微，无任何余量丢失）
    expect(batched.gained).toBe(1152000);
    expect(whole.summary.cultivationGainedMicro).toBe(1152000);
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
    expect(summary.cultivationGainedMicro).toBe(1151200);
    expect(summary.layersAdvanced).toBe(0);
    expect(nextState.realm.layer).toBe(1);
    expect(nextState.realm.cultivationMicro).toBe(1151200);
    expect(cultivationPoints(1151200)).toBeCloseTo(19.98611111111111, 9);
  });

  it('修为跨越多层时自动连破（练气 0.5 年 = 50 点 = 2 层 + 余 10 点）', () => {
    const state = qiState({ layer: 3 });
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.cultivationGainedMicro).toBe(2880000);
    expect(summary.layersAdvanced).toBe(2);
    expect(nextState.realm.layer).toBe(5);
    expect(nextState.realm.cultivationMicro).toBe(576000); // 10 点
  });

  it('小层修为不足时原地积累，不晋升且无余量丢失', () => {
    const state = qiState({ layer: 3 });
    const { nextState, summary } = applyTimeTick(state, 720); // 0.1 年 = 10 点
    expect(summary.cultivationGainedMicro).toBe(576000);
    expect(summary.layersAdvanced).toBe(0);
    expect(nextState.realm.layer).toBe(3);
    expect(nextState.realm.cultivationMicro).toBe(576000);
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

  it('恰好跨阶段满修为：末层停步等待手动破境，溢出封存丢弃', () => {
    // 练气前期第十层差 6000 微（0.104 点）：10 秒后恰好越过满层
    const state = qiState({ layer: 10, cultivationMicro: QI_EXP_MICRO - 6000 });
    const { nextState, summary } = applyTimeTick(state, 10); // +8,000 微
    expect(summary.cultivationGainedMicro).toBe(8000);
    expect(summary.layersAdvanced).toBe(0); // 中阶段边界不自动晋升
    expect(summary.hitLayerCap).toBe(true);
    expect(nextState.realm.layer).toBe(10);
    expect(nextState.realm.cultivationMicro).toBe(QI_EXP_MICRO); // 封存于满层
    expect(getBreakthroughStatus(nextState)).toEqual({ ready: true, kind: 'mid-stage' });
  });

  it('第十层满修为后停步：溢出修为封存丢弃', () => {
    const state = qiState({ layer: 10, cultivationMicro: QI_EXP_MICRO });
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年 = 100 点全部溢出
    expect(summary.layersAdvanced).toBe(0);
    expect(summary.hitLayerCap).toBe(true);
    expect(nextState.realm.layer).toBe(10);
    expect(nextState.realm.cultivationMicro).toBe(QI_EXP_MICRO); // 不再增长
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
    // 重伤段 400 微/秒 × 3600 + 痊愈段 800 微/秒 × 3600 = 4,320,000 微（= 75 点）
    expect(first.summary.cultivationGainedMicro).toBe(1440000);
    expect(second.summary.cultivationGainedMicro).toBe(2880000);
    expect(first.summary.cultivationGainedMicro + second.summary.cultivationGainedMicro).toBe(
      whole.summary.cultivationGainedMicro,
    );
    expect(whole.summary.cultivationGainedMicro).toBe(4320000);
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

    expect(first.summary.cultivationGainedMicro).toBe(2880000); // 大限前全额 800 微/秒
    expect(second.summary.cultivationGainedMicro).toBe(720000); // 大限后衰朽 200 微/秒
    expect(first.summary.cultivationGainedMicro + second.summary.cultivationGainedMicro).toBe(
      whole.summary.cultivationGainedMicro, // 3,600,000 微 = 62.5 点
    );
    expect(whole.summary.cultivationGainedMicro).toBe(3600000);
    expect(cultivationPoints(3600000)).toBe(62.5);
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
    expect(summary.cultivationGainedMicro).toBe(4320000); // 25 + 50 点
    expect(summary.healedInjury).toBe(true);
    expect(nextState.injury.active).toBe(false);
    expect(nextState.age).toBe(17);
  });

  it('重伤全程未愈时保持减半效率', () => {
    const state = qiState({ layer: 1 });
    state.injury = { active: true, healAtAge: 17.5 };
    const { nextState, summary } = applyTimeTick(state, 3600); // 痊愈时刻未到
    expect(summary.cultivationGainedMicro).toBe(1440000); // 25 点
    expect(summary.healedInjury).toBe(false);
    expect(nextState.injury.active).toBe(true);
  });

  it('寿元达到上限进入衰朽压制：效率降至 25%，不删档', () => {
    const state = makeState({ age: 79.5 }); // 凡人寿元上限 80
    const { nextState, summary } = applyTimeTick(state, 7200); // 1 年
    expect(summary.cultivationGainedMicro).toBe(3600000); // 50 + 12.5 点
    expect(summary.isDecaying).toBe(true);
    expect(nextState.age).toBe(80.5); // 角色仍在，未删档
  });

  it('已处于衰朽状态时整个 tick 按 25% 效率结算', () => {
    const state = makeState({ age: 90 });
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.cultivationGainedMicro).toBe(720000); // 0.5 年 × 100 × 0.25
    expect(summary.isDecaying).toBe(true);
    expect(nextState.age).toBe(90.5);
  });

  it('重伤与衰朽在同一 tick 内交叉叠加：分段精确结算', () => {
    const state = makeState({ age: 79.5 });
    state.injury = { active: true, healAtAge: 80.25 };
    const { summary } = applyTimeTick(state, 7200);
    // [0, 3600s) 重伤 400 微/秒 = 1,440,000
    // [3600s, 5400s) 重伤+衰朽 100 微/秒 = 180,000
    // [5400s, 7200s) 衰朽 200 微/秒 = 360,000
    expect(summary.cultivationGainedMicro).toBe(1980000); // 34.375 点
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
    expect(summary.cultivationGainedMicro).toBe(2880000);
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
