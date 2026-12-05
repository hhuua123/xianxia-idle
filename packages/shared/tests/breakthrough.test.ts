import { getRealmConfig } from '../engine/config';
import { describe, expect, it } from 'vitest';
import { createInitialPlayerState } from '../engine/state';
import {
  attemptMidStageBreakthrough,
  attemptRealmBreakthrough,
  getBreakthroughStatus,
  useLongevityPill,
} from '../engine/breakthrough';
import type { RealmBreakthroughDetail, TribulationOptions } from '../engine/breakthrough';
import { CULTIVATION_MICROS_PER_POINT } from '../engine/precision';
import { deepFreeze } from './deepFreeze';
import type { PlayerState } from '../types/player';

/** 练气满层修为：20 点 */
const QI_EXP_MICRO = getRealmConfig('qi').expPerLayer * CULTIVATION_MICROS_PER_POINT;

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return { ...createInitialPlayerState(), ...partial };
}

/** 练气后期第十层满修为：面临练气 → 筑基大境界渡劫（基础成功率 0.55） */
function fullQiFinalState(): PlayerState {
  return makeState({
    realm: { realmId: 'qi', periodIndex: 2, layer: 10, cultivationMicro: QI_EXP_MICRO },
    age: 16,
  });
}

/** 练气 → 筑基的渡劫基础成功率 */
const QI_TRIBULATION_BASE_RATE = 0.55;

/** 凡人第十层满修为：面临免渡劫直通（复审 B2 后须先测灵根） */
function mortalReadyState(options?: { tested?: boolean }): PlayerState {
  const tested = options?.tested ?? true;
  return makeState({
    realm: {
      realmId: 'mortal',
      periodIndex: 0,
      layer: 10,
      cultivationMicro:
        getRealmConfig('mortal').expPerLayer * CULTIVATION_MICROS_PER_POINT,
    },
    spiritRoots: {
      stages: { metal: 0, wood: 0, water: 0, fire: 0, earth: 0 },
      affinity: tested ? ['metal'] : [],
      fateRemark: tested ? '金骨天成，锋芒内敛' : '',
    },
  });
}

/**
 * 无条件收窄 detail 类型：kind 断言失败时直接抛错终止用例，
 * 杜绝「关键断言被 if (detail?.kind === ...) 静默跳过」（审核问题 5）。
 */
function expectTribulationDetail(
  detail: RealmBreakthroughDetail | { kind: 'mid-stage' } | undefined,
): RealmBreakthroughDetail {
  expect(detail?.kind).toBe('realm-tribulation');
  if (!detail || detail.kind !== 'realm-tribulation') {
    throw new Error('前置断言失败：detail.kind 应为 realm-tribulation，用例不得静默通过');
  }
  return detail;
}

describe('getBreakthroughStatus：破境状态判定', () => {
  it('修为未满时不允许破境', () => {
    const fresh = createInitialPlayerState();
    expect(getBreakthroughStatus(fresh)).toEqual({
      ready: false,
      kind: 'none',
      reason: 'cultivation_not_full',
    });
    const layer10NotFull = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 10, cultivationMicro: QI_EXP_MICRO - 1 },
    });
    expect(getBreakthroughStatus(layer10NotFull).ready).toBe(false);
  });

  it('非末阶段第十层满修为 → 中阶段破境（100% 成功）', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 10, cultivationMicro: QI_EXP_MICRO },
    });
    expect(getBreakthroughStatus(state).kind).toBe('mid-stage');
  });

  it('凡人第十层满修为 → 免渡劫直通锻体', () => {
    const state = makeState({
      realm: {
        realmId: 'mortal',
        periodIndex: 0,
        layer: 10,
        cultivationMicro:
          getRealmConfig('mortal').expPerLayer * CULTIVATION_MICROS_PER_POINT,
      },
    });
    expect(getBreakthroughStatus(state).kind).toBe('realm-instant');
  });

  it('末阶段第十层满修为 → 大境界渡劫', () => {
    expect(getBreakthroughStatus(fullQiFinalState()).kind).toBe('realm-tribulation');
  });

  it('元婴初期圆满为版本终点：满修为也不可继续突破', () => {
    const state = makeState({
      realm: {
        realmId: 'yuanying',
        periodIndex: 4,
        layer: 10,
        cultivationMicro:
          getRealmConfig('yuanying').expPerLayer * CULTIVATION_MICROS_PER_POINT,
      },
    });
    const status = getBreakthroughStatus(state);
    expect(status.ready).toBe(false);
    expect(status.reason).toBe('terminal_realm');
  });
});

describe('attemptMidStageBreakthrough：中阶段手动破境', () => {
  it('100% 成功：前期 → 中期，消耗满层修为回到第 1 层', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 10, cultivationMicro: QI_EXP_MICRO },
      lifespan: { base: 130, bonusYears: 0 },
    });
    const result = attemptMidStageBreakthrough(state);
    expect(result.ok).toBe(true);
    expect(result.nextState.realm).toEqual({
      realmId: 'qi',
      periodIndex: 1,
      layer: 1,
      cultivationMicro: 0,
    });
    expect(result.detail).toMatchObject({
      kind: 'mid-stage',
      fromPeriod: '前期',
      toPeriod: '中期',
      consumedCultivationMicro: QI_EXP_MICRO,
    });
    // 寿元与年龄不受中阶段破境影响
    expect(result.nextState.lifespan.base).toBe(130);
    expect(result.nextState.age).toBe(state.age);
  });

  it('修为未满时拒绝：返回原引用且不修改', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 9, cultivationMicro: QI_EXP_MICRO },
    });
    const result = attemptMidStageBreakthrough(state);
    expect(result.ok).toBe(false);
    expect(result.nextState).toBe(state);
  });

  it('末阶段满修为属于渡劫范畴：中阶段破境拒绝受理', () => {
    const result = attemptMidStageBreakthrough(fullQiFinalState());
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('not_ready_for_mid_stage');
  });
});

describe('attemptRealmBreakthrough：凡人 → 锻体免渡劫直通', () => {
  it('无需随机参数直接晋升：寿元上限提升至锻体基准 100', () => {
    const state = mortalReadyState();
    const result = attemptRealmBreakthrough(state);
    expect(result.ok).toBe(true);
    expect(result.detail).toMatchObject({
      kind: 'realm-instant',
      success: true,
      successRate: null,
      roll: null,
      toRealmId: 'body',
    });
    expect(result.nextState.realm).toEqual({
      realmId: 'body',
      periodIndex: 0,
      layer: 1,
      cultivationMicro: 0,
    });
    expect(result.nextState.lifespan.base).toBe(100);
  });
});

describe('attemptRealmBreakthrough：测灵根前置（复审 B2）', () => {
  it('未测灵根的凡人拒绝引气入体：返回原引用，不改任何状态', () => {
    const state = mortalReadyState({ tested: false });
    const result = attemptRealmBreakthrough(state);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('spirit_roots_untested');
    expect(result.nextState).toBe(state);
  });

  it('已测灵根的凡人正常引气入体', () => {
    const result = attemptRealmBreakthrough(mortalReadyState({ tested: true }));
    expect(result.ok).toBe(true);
    expect(result.nextState.realm.realmId).toBe('body');
  });

  it('前置仅拦首次直通：后续境界渡劫不受未测灵根影响', () => {
    // 练气满层未测灵根（异常演示态）：渡劫照常受理，成败由权威随机值决定
    const untestedQi = makeState({
      realm: { realmId: 'qi', periodIndex: 2, layer: 10, cultivationMicro: QI_EXP_MICRO },
      age: 16,
    });
    const result = attemptRealmBreakthrough(untestedQi, { authoritativeRoll: 0.1 });
    expect(result.ok).toBe(true);
    const detail = expectTribulationDetail(result.detail);
    expect(detail.success).toBe(true); // 0.1 < 0.55
  });
});

describe('attemptRealmBreakthrough：权威随机值契约（复审 R1）', () => {
  it('渡劫缺失权威随机值：拒绝受理，不产生任何状态变化', () => {
    const state = fullQiFinalState();
    // 完全省略 options
    const noOptions = attemptRealmBreakthrough(state);
    expect(noOptions.ok).toBe(false);
    expect(noOptions.reason).toBe('missing_rng_params');
    expect(noOptions.nextState).toBe(state);
    // 故意构造缺字段的非法入参（运行时契约必须拒绝）
    const emptyOptions = attemptRealmBreakthrough(state, {} as unknown as TribulationOptions);
    expect(emptyOptions.ok).toBe(false);
    expect(emptyOptions.reason).toBe('missing_rng_params');
    expect(emptyOptions.nextState).toBe(state);
    // 只带丹药不带随机值同样拒绝
    const pillOnly = attemptRealmBreakthrough(state, {
      pillId: 'pill_zhuji',
    } as unknown as TribulationOptions);
    expect(pillOnly.ok).toBe(false);
    expect(pillOnly.reason).toBe('missing_rng_params');
    expect(pillOnly.nextState).toBe(state);
  });

  it('非法权威随机值（负数 / ≥1 / NaN / Infinity）：拒绝受理', () => {
    const state = fullQiFinalState();
    const badRolls: number[] = [
      -0.5,
      1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const authoritativeRoll of badRolls) {
      const result = attemptRealmBreakthrough(state, { authoritativeRoll });
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('invalid_rng_params');
      expect(result.nextState).toBe(state);
    }
  });

  it('roll = 0 与 roll → 1⁻ 是合法值：受理且不默认成功', () => {
    const state = fullQiFinalState();
    const zeroRoll = attemptRealmBreakthrough(state, { authoritativeRoll: 0 });
    expect(zeroRoll.ok).toBe(true);
    const zeroDetail = expectTribulationDetail(zeroRoll.detail);
    expect(zeroDetail.success).toBe(true); // 0 < 0.55 必定渡劫成功
    const nearOne = attemptRealmBreakthrough(state, { authoritativeRoll: 0.999999999 });
    expect(nearOne.ok).toBe(true);
    expect(expectTribulationDetail(nearOne.detail).success).toBe(false);
  });
});

describe('attemptRealmBreakthrough：大境界渡劫（权威随机值驱动）', () => {
  it('roll < 成功率 → 渡劫成功：清修为、晋境界、提寿元、清失败计数与重伤', () => {
    const state = fullQiFinalState();
    state.breakthroughFailCount = 2;
    state.injury = { active: true, healAtAge: 16.5 };
    // 0.64 高于基础成功率 0.55，仅靠 2 次失败保底（0.55 + 0.10 = 0.65）才能命中
    const result = attemptRealmBreakthrough(state, { authoritativeRoll: 0.64 });

    expect(result.ok).toBe(true);
    const detail = expectTribulationDetail(result.detail);
    expect(detail.success).toBe(true);
    expect(detail.successRate).toBeCloseTo(0.65);
    expect(detail.failBonusApplied).toBeCloseTo(0.1);
    expect(detail.roll).toBe(0.64);
    expect(detail.consumedCultivationMicro).toBe(QI_EXP_MICRO);
    expect(detail.failCountAfter).toBe(0);
    expect(result.nextState.realm.realmId).toBe('foundation');
    expect(result.nextState.realm).toEqual({
      realmId: 'foundation',
      periodIndex: 0,
      layer: 1,
      cultivationMicro: 0,
    });
    expect(result.nextState.lifespan.base).toBe(220);
    expect(result.nextState.breakthroughFailCount).toBe(0);
    expect(result.nextState.injury.active).toBe(false);
  });

  it('roll >= 成功率 → 渡劫失败：扣 25% 修为、进重伤、叠 +5% 保底', () => {
    const state = fullQiFinalState();
    const result = attemptRealmBreakthrough(state, { authoritativeRoll: 0.6 });

    expect(result.ok).toBe(true); // 动作已受理，成败看 detail.success
    const detail = expectTribulationDetail(result.detail);
    expect(detail.success).toBe(false);
    expect(detail.successRate).toBeCloseTo(QI_TRIBULATION_BASE_RATE);
    expect(detail.roll).toBe(0.6);
    expect(detail.failCountAfter).toBe(1);
    expect(result.nextState.realm.realmId).toBe('qi'); // 境界不变
    expect(result.nextState.realm.layer).toBe(10);
    expect(result.nextState.realm.cultivationMicro).toBe(QI_EXP_MICRO * 0.75); // 20 点 × 0.75 = 15 点
    expect(result.nextState.injury.active).toBe(true);
    expect(result.nextState.injury.healAtAge).toBe(16.5); // 16 + 0.5 静养
    expect(result.nextState.breakthroughFailCount).toBe(1);
  });

  it('roll 恰等于成功率 → 失败（半开区间 [0, 成功率) 判定）', () => {
    const result = attemptRealmBreakthrough(fullQiFinalState(), {
      authoritativeRoll: QI_TRIBULATION_BASE_RATE,
    });
    expect(expectTribulationDetail(result.detail).success).toBe(false);
  });

  it('确定性重放：同一存档与同一权威随机值永远得到同一结果', () => {
    const a = attemptRealmBreakthrough(fullQiFinalState(), { authoritativeRoll: 0.6 });
    const b = attemptRealmBreakthrough(fullQiFinalState(), { authoritativeRoll: 0.6 });
    expect(a.detail).toEqual(b.detail);
    expect(a.nextState).toEqual(b.nextState);
  });

  it('连续失败保底叠加：失败扣修为后需重新修满，第 2 次成功率 0.60', () => {
    const first = attemptRealmBreakthrough(fullQiFinalState(), { authoritativeRoll: 0.6 });
    expect(first.ok).toBe(true);
    let state = first.nextState;
    expect(state.breakthroughFailCount).toBe(1);
    expect(state.realm.cultivationMicro).toBe(QI_EXP_MICRO * 0.75); // 扣 25% 后未满层

    // 修为未满时不可再次渡劫
    const tooEarly = attemptRealmBreakthrough(state, { authoritativeRoll: 0.1 });
    expect(tooEarly.ok).toBe(false);
    expect(tooEarly.reason).toBe('cultivation_not_full');

    // 重新修满后再次渡劫：保底生效（0.60），roll 0.59 命中
    state = { ...state, realm: { ...state.realm, cultivationMicro: QI_EXP_MICRO } };
    const second = attemptRealmBreakthrough(state, { authoritativeRoll: 0.59 });
    const detail = expectTribulationDetail(second.detail);
    expect(detail.successRate).toBeCloseTo(0.60); // 0.55 + 0.05
    expect(detail.success).toBe(true);
    expect(second.nextState.realm.realmId).toBe('foundation');
  });

  it('历劫悟道保底逐次累计：失败 5 次后成功率仍为 0.55 + 0.25', () => {
    const state = fullQiFinalState();
    state.breakthroughFailCount = 5;
    const result = attemptRealmBreakthrough(state, { authoritativeRoll: 0.79 });
    const detail = expectTribulationDetail(result.detail);
    expect(detail.successRate).toBeCloseTo(0.80);
    expect(detail.failBonusApplied).toBeCloseTo(0.25);
    expect(detail.success).toBe(true); // 0.79 < 0.80
    // 计数不清零（未成功），但下次失败也只累加计数
    const failed = attemptRealmBreakthrough(
      { ...state, breakthroughFailCount: 5 },
      { authoritativeRoll: 0.99 },
    );
    const failedDetail = expectTribulationDetail(failed.detail);
    expect(failedDetail.successRate).toBeCloseTo(0.80); // 五次失败累计 0.25
    expect(failed.nextState.breakthroughFailCount).toBe(6);
  });

  it('修为未满时拒绝渡劫：返回原引用', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 2, layer: 9, cultivationMicro: QI_EXP_MICRO },
    });
    const result = attemptRealmBreakthrough(state, { authoritativeRoll: 0.1 });
    expect(result.ok).toBe(false);
    expect(result.nextState).toBe(state);
  });

  it('元婴初期圆满拒绝渡劫：版本终点', () => {
    const state = makeState({
      realm: {
        realmId: 'yuanying',
        periodIndex: 4,
        layer: 10,
        cultivationMicro:
          getRealmConfig('yuanying').expPerLayer * CULTIVATION_MICROS_PER_POINT,
      },
    });
    const result = attemptRealmBreakthrough(state, { authoritativeRoll: 0.1 });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('terminal_realm');
  });
});

describe('attemptRealmBreakthrough：破境丹加成', () => {
  it('筑基丹（普通）提升练气 → 筑基渡劫成功率至 0.75', () => {
    const state = fullQiFinalState();
    // roll 0.70：无丹（成功率 0.55）失败，服丹（0.75）成功
    const without = attemptRealmBreakthrough(state, { authoritativeRoll: 0.7 });
    expectTribulationDetail(without.detail);
    expect(without.detail?.kind === 'realm-tribulation' && without.detail.success).toBe(false);

    const withPill = attemptRealmBreakthrough(state, {
      authoritativeRoll: 0.7,
      pillId: 'pill_zhuji',
    });
    const detail = expectTribulationDetail(withPill.detail);
    expect(detail.successRate).toBeCloseTo(0.75);
    expect(detail.pillBonusApplied).toBe(0.2);
    expect(detail.pillUsedId).toBe('pill_zhuji');
    expect(detail.success).toBe(true);
  });

  it('丹纹极品筑基丹效果+30%：成功率 0.81', () => {
    const state = fullQiFinalState();
    // roll 0.80：普通丹（0.75）失败，丹纹极品（0.81）成功
    const normal = attemptRealmBreakthrough(state, {
      authoritativeRoll: 0.8,
      pillId: 'pill_zhuji',
      pillQuality: 'normal',
    });
    expect(expectTribulationDetail(normal.detail).success).toBe(false);

    const patterned = attemptRealmBreakthrough(state, {
      authoritativeRoll: 0.8,
      pillId: 'pill_zhuji',
      pillQuality: 'patterned',
    });
    const detail = expectTribulationDetail(patterned.detail);
    expect(detail.successRate).toBeCloseTo(0.81);
    expect(detail.pillBonusApplied).toBe(0.26);
    expect(detail.success).toBe(true);
  });

  it('品阶不符的破境丹直接拒绝：返回原引用', () => {
    const state = fullQiFinalState();
    const result = attemptRealmBreakthrough(state, {
      authoritativeRoll: 0.1,
      pillId: 'pill_jiejin', // 结金丹用于筑基→金丹，不可在练气→筑基服用
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid_pill_for_realm');
    expect(result.nextState).toBe(state);
  });

  it('不存在的丹药 ID 拒绝受理', () => {
    const result = attemptRealmBreakthrough(fullQiFinalState(), {
      authoritativeRoll: 0.1,
      pillId: 'pill_nonsense',
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid_pill_for_realm');
  });
});

describe('useLongevityPill：延寿丹服用校验', () => {
  it('同境界品阶生效：寿元上限提升并记录服用次数', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivationMicro: 0 },
      lifespan: { base: 130, bonusYears: 0 },
    });
    const result = useLongevityPill(state, 'longevity_qi');
    expect(result.ok).toBe(true);
    expect(result.nextState.lifespan.bonusYears).toBe(12);
    expect(result.nextState.pillsUsedByRealm.qi).toBe(1);
    expect(result.detail?.lifespanCapAfter).toBe(142); // 130 + 12
  });

  it('每个大境界限服 3 次：第 4 次拒绝', () => {
    let state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivationMicro: 0 },
      lifespan: { base: 130, bonusYears: 0 },
    });
    for (let i = 1; i <= 3; i += 1) {
      const result = useLongevityPill(state, 'longevity_qi');
      expect(result.ok).toBe(true);
      expect(result.nextState.pillsUsedByRealm.qi).toBe(i);
      state = result.nextState;
    }
    const fourth = useLongevityPill(state, 'longevity_qi');
    expect(fourth.ok).toBe(false);
    expect(fourth.reason).toBe('limit_reached');
    expect(fourth.nextState).toBe(state);
  });

  it('低阶延寿丹无效：练气修士不可服用凡阶丹', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivationMicro: 0 },
    });
    const result = useLongevityPill(state, 'longevity_mortal');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('grade_mismatch');
  });

  it('高阶延寿丹不可越级服用：凡人不可服用练气阶丹', () => {
    const state = createInitialPlayerState();
    const result = useLongevityPill(state, 'longevity_qi');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('grade_mismatch');
  });

  it('未知丹药 ID 拒绝受理', () => {
    const result = useLongevityPill(createInitialPlayerState(), 'longevity_nonsense');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('pill_not_found');
  });

  it('突破大境界后限服次数独立重新计数', () => {
    // 练气期已服 3 次练气阶延寿丹
    const qiStateDone = makeState({
      realm: { realmId: 'qi', periodIndex: 2, layer: 1, cultivationMicro: 0 },
      pillsUsedByRealm: { qi: 3 },
    });
    // 突破至筑基后：筑基阶丹从 0 次重新计数
    const foundationState = makeState({
      realm: { realmId: 'foundation', periodIndex: 0, layer: 1, cultivationMicro: 0 },
      pillsUsedByRealm: { qi: 3 },
    });
    expect(useLongevityPill(qiStateDone, 'longevity_qi').reason).toBe('limit_reached');
    const result = useLongevityPill(foundationState, 'longevity_foundation');
    expect(result.ok).toBe(true);
    expect(result.nextState.pillsUsedByRealm.foundation).toBe(1);
    expect(result.nextState.pillsUsedByRealm.qi).toBe(3); // 历史记录保留
  });
});

describe('纯函数红线：深冻结输入逐路径验证不变性（审核问题 5）', () => {
  it('中阶段破境成功路径不修改输入', () => {
    const state = deepFreeze(
      makeState({
        realm: { realmId: 'qi', periodIndex: 0, layer: 10, cultivationMicro: QI_EXP_MICRO },
        lifespan: { base: 130, bonusYears: 0 },
      }),
    );
    const result = attemptMidStageBreakthrough(state);
    expect(result.ok).toBe(true);
    expect(result.nextState.realm.periodIndex).toBe(1);
    expect(result.nextState.realm).not.toBe(state.realm);
  });

  it('凡人直通成功路径不修改输入', () => {
    const state = deepFreeze(mortalReadyState());
    const result = attemptRealmBreakthrough(state);
    expect(result.ok).toBe(true);
    expect(result.nextState.realm.realmId).toBe('body');
    expect(result.nextState.lifespan).not.toBe(state.lifespan);
  });

  it('渡劫成功路径不修改输入', () => {
    const state = deepFreeze(fullQiFinalState());
    const result = attemptRealmBreakthrough(state, { authoritativeRoll: 0.5 });
    expect(result.ok).toBe(true);
    expect(result.detail).toMatchObject({ kind: 'realm-tribulation', success: true });
    expect(result.nextState.realm.realmId).toBe('foundation');
  });

  it('渡劫失败路径不修改输入', () => {
    const state = deepFreeze(fullQiFinalState());
    const result = attemptRealmBreakthrough(state, { authoritativeRoll: 0.99 });
    expect(result.ok).toBe(true);
    expect(result.detail).toMatchObject({ kind: 'realm-tribulation', success: false });
    expect(result.nextState.injury.active).toBe(true);
  });

  it('延寿丹成功路径不修改输入', () => {
    const state = deepFreeze(
      makeState({
        realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivationMicro: 0 },
        lifespan: { base: 130, bonusYears: 0 },
      }),
    );
    const result = useLongevityPill(state, 'longevity_qi');
    expect(result.ok).toBe(true);
    expect(result.nextState.lifespan.bonusYears).toBe(12);
    expect(result.nextState.pillsUsedByRealm).not.toBe(state.pillsUsedByRealm);
  });

  it('各拒绝路径返回入参原引用且不修改输入', () => {
    const notFull = deepFreeze(
      makeState({
        realm: { realmId: 'qi', periodIndex: 2, layer: 9, cultivationMicro: QI_EXP_MICRO },
      }),
    );
    const rejected1 = attemptRealmBreakthrough(notFull, { authoritativeRoll: 0.1 });
    expect(rejected1.ok).toBe(false);
    expect(rejected1.nextState).toBe(notFull);

    const terminal = deepFreeze(
      makeState({
        realm: {
          realmId: 'yuanying',
          periodIndex: 4,
          layer: 10,
          cultivationMicro:
            getRealmConfig('yuanying').expPerLayer * CULTIVATION_MICROS_PER_POINT,
        },
      }),
    );
    const rejected2 = attemptRealmBreakthrough(terminal, { authoritativeRoll: 0.1 });
    expect(rejected2.ok).toBe(false);
    expect(rejected2.reason).toBe('terminal_realm');
    expect(rejected2.nextState).toBe(terminal);

    const full = deepFreeze(fullQiFinalState());
    const missingRoll = attemptRealmBreakthrough(full);
    expect(missingRoll.ok).toBe(false);
    expect(missingRoll.nextState).toBe(full);

    const invalidRoll = attemptRealmBreakthrough(full, { authoritativeRoll: Number.NaN });
    expect(invalidRoll.ok).toBe(false);
    expect(invalidRoll.nextState).toBe(full);

    const badPill = attemptRealmBreakthrough(full, {
      authoritativeRoll: 0.1,
      pillId: 'pill_jiejin',
    });
    expect(badPill.ok).toBe(false);
    expect(badPill.nextState).toBe(full);

    const crossGrade = useLongevityPill(full, 'longevity_mortal');
    expect(crossGrade.ok).toBe(false);
    expect(crossGrade.nextState).toBe(full);
  });
});
