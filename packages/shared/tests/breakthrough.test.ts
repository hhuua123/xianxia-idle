import { describe, expect, it } from 'vitest';
import { deterministicUniform } from '../engine/prng';
import { createInitialPlayerState } from '../engine/state';
import {
  attemptMidStageBreakthrough,
  attemptRealmBreakthrough,
  getBreakthroughStatus,
  useLongevityPill,
} from '../engine/breakthrough';
import type { PlayerState } from '../types/player';

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return { ...createInitialPlayerState(), ...partial };
}

/** 练气后期第十层满修为：面临练气 → 筑基大境界渡劫 */
function fullQiFinalState(): PlayerState {
  return makeState({
    realm: { realmId: 'qi', periodIndex: 2, layer: 10, cultivation: 20 },
    age: 16,
  });
}

/** 在确定性 PRNG 流中找一个满足条件的 nonce（保证测试可复现） */
function findNonce(seed: number, predicate: (u: number) => boolean, limit = 10000): number {
  for (let nonce = 0; nonce < limit; nonce += 1) {
    if (predicate(deterministicUniform(seed, nonce))) return nonce;
  }
  throw new Error('测试辅助：在限定范围内找不到满足条件的 nonce');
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
      realm: { realmId: 'qi', periodIndex: 0, layer: 10, cultivation: 19 },
    });
    expect(getBreakthroughStatus(layer10NotFull).ready).toBe(false);
  });

  it('非末阶段第十层满修为 → 中阶段破境（100% 成功）', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 10, cultivation: 20 },
    });
    expect(getBreakthroughStatus(state).kind).toBe('mid-stage');
  });

  it('凡人第十层满修为 → 免渡劫直通锻体', () => {
    const state = makeState({
      realm: { realmId: 'mortal', periodIndex: 0, layer: 10, cultivation: 2 },
    });
    expect(getBreakthroughStatus(state).kind).toBe('realm-instant');
  });

  it('末阶段第十层满修为 → 大境界渡劫', () => {
    expect(getBreakthroughStatus(fullQiFinalState()).kind).toBe('realm-tribulation');
  });

  it('元婴初期圆满为版本终点：满修为也不可继续突破', () => {
    const state = makeState({
      realm: { realmId: 'yuanying', periodIndex: 4, layer: 10, cultivation: 310 },
    });
    const status = getBreakthroughStatus(state);
    expect(status.ready).toBe(false);
    expect(status.reason).toBe('terminal_realm');
  });
});

describe('attemptMidStageBreakthrough：中阶段手动破境', () => {
  it('100% 成功：前期 → 中期，消耗满层修为回到第 1 层', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 10, cultivation: 20 },
      lifespan: { base: 130, bonusYears: 0 },
    });
    const result = attemptMidStageBreakthrough(state);
    expect(result.ok).toBe(true);
    expect(result.nextState.realm).toEqual({
      realmId: 'qi',
      periodIndex: 1,
      layer: 1,
      cultivation: 0,
    });
    expect(result.detail).toMatchObject({
      kind: 'mid-stage',
      fromPeriod: '前期',
      toPeriod: '中期',
      consumedCultivation: 20,
    });
    // 寿元与年龄不受中阶段破境影响
    expect(result.nextState.lifespan.base).toBe(130);
    expect(result.nextState.age).toBe(state.age);
  });

  it('修为未满时拒绝：返回原引用且不修改', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 9, cultivation: 20 },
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
  it('无需 seed 直接晋升：寿元上限提升至锻体基准 100', () => {
    const state = makeState({
      realm: { realmId: 'mortal', periodIndex: 0, layer: 10, cultivation: 2 },
    });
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
      cultivation: 0,
    });
    expect(result.nextState.lifespan.base).toBe(100);
  });
});

describe('attemptRealmBreakthrough：大境界渡劫（确定性 PRNG）', () => {
  const SEED = 42;

  it('roll < 成功率 → 渡劫成功：清修为、晋境界、提寿元、清失败计数与重伤', () => {
    const state = fullQiFinalState();
    state.breakthroughFailCount = 2;
    state.injury = { active: true, healAtAge: 16.5 };
    // 选取仅靠 2 次失败保底（0.55 + 0.20 = 0.75）才能命中的 roll 区间
    const passNonce = findNonce(SEED, (u) => u >= 0.55 && u < 0.75);
    const result = attemptRealmBreakthrough(state, { seed: SEED, nonce: passNonce });

    expect(result.ok).toBe(true);
    const detail = result.detail;
    expect(detail?.kind).toBe('realm-tribulation');
    if (detail?.kind === 'realm-tribulation') {
      expect(detail.success).toBe(true);
      expect(detail.successRate).toBe(0.75); // 0.55 + 2 次 × 0.10 保底
      expect(detail.failBonusApplied).toBe(0.2);
      expect(detail.roll).toBe(deterministicUniform(SEED, passNonce));
      expect(detail.consumedCultivation).toBe(20);
      expect(detail.failCountAfter).toBe(0);
    }
    expect(result.nextState.realm.realmId).toBe('foundation');
    expect(result.nextState.realm).toEqual({
      realmId: 'foundation',
      periodIndex: 0,
      layer: 1,
      cultivation: 0,
    });
    expect(result.nextState.lifespan.base).toBe(220);
    expect(result.nextState.breakthroughFailCount).toBe(0);
    expect(result.nextState.injury.active).toBe(false);
  });

  it('roll >= 成功率 → 渡劫失败：扣 25% 修为、进重伤、叠 +10% 保底', () => {
    const state = fullQiFinalState();
    const failNonce = findNonce(SEED, (u) => u >= 0.55);
    const result = attemptRealmBreakthrough(state, { seed: SEED, nonce: failNonce });

    expect(result.ok).toBe(true); // 动作已受理，成败看 detail
    const detail = result.detail;
    if (detail?.kind === 'realm-tribulation') {
      expect(detail.success).toBe(false);
      expect(detail.successRate).toBe(0.55);
      expect(detail.roll).toBe(deterministicUniform(SEED, failNonce));
      expect(detail.failCountAfter).toBe(1);
    }
    expect(result.nextState.realm.realmId).toBe('qi'); // 境界不变
    expect(result.nextState.realm.layer).toBe(10);
    expect(result.nextState.realm.cultivation).toBe(15); // 20 × (1 - 0.25)
    expect(result.nextState.injury.active).toBe(true);
    expect(result.nextState.injury.healAtAge).toBe(16.5); // 16 + 0.5 静养
    expect(result.nextState.breakthroughFailCount).toBe(1);
  });

  it('连续失败保底叠加：失败扣修为后需重新修满，第 2 次成功率 0.65', () => {
    const failNonce1 = findNonce(SEED, (u) => u >= 0.55);
    const first = attemptRealmBreakthrough(fullQiFinalState(), {
      seed: SEED,
      nonce: failNonce1,
    });
    expect(first.ok).toBe(true);
    let state = first.nextState;
    expect(state.breakthroughFailCount).toBe(1);
    expect(state.realm.cultivation).toBe(15); // 扣 25% 后未满层

    // 修为未满时不可再次渡劫
    const tooEarly = attemptRealmBreakthrough(state, { seed: SEED + 1, nonce: 0 });
    expect(tooEarly.ok).toBe(false);
    expect(tooEarly.reason).toBe('cultivation_not_full');

    // 重新修满后再次渡劫：保底生效
    state = { ...state, realm: { ...state.realm, cultivation: 20 } };
    const failNonce2 = findNonce(SEED + 1, (u) => u >= 0.65);
    const second = attemptRealmBreakthrough(state, {
      seed: SEED + 1,
      nonce: failNonce2,
    });
    const detail = second.detail;
    if (detail?.kind === 'realm-tribulation') {
      expect(detail.successRate).toBe(0.65); // 0.55 + 0.10
      expect(second.nextState.breakthroughFailCount).toBe(2);
    }
  });

  it('历劫悟道保底上限 3 次：失败 5 次后成功率仍为 0.55 + 0.30', () => {
    const state = fullQiFinalState();
    state.breakthroughFailCount = 5;
    const failNonce = findNonce(SEED, (u) => u >= 0.85);
    const result = attemptRealmBreakthrough(state, { seed: SEED, nonce: failNonce });
    const detail = result.detail;
    if (detail?.kind === 'realm-tribulation') {
      expect(detail.successRate).toBeCloseTo(0.85);
      expect(detail.failBonusApplied).toBeCloseTo(0.3);
      expect(detail.success).toBe(false);
    }
    expect(result.nextState.breakthroughFailCount).toBe(6); // 计数继续，加成封顶
  });

  it('确定性复现：同一 (seed, nonce) 的渡劫结果永远一致', () => {
    const failNonce = findNonce(SEED, (u) => u >= 0.55);
    const a = attemptRealmBreakthrough(fullQiFinalState(), { seed: SEED, nonce: failNonce });
    const b = attemptRealmBreakthrough(fullQiFinalState(), { seed: SEED, nonce: failNonce });
    expect(a.detail).toEqual(b.detail);
    expect(a.nextState).toEqual(b.nextState);
  });

  it('修为未满时拒绝渡劫：返回原引用', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 2, layer: 9, cultivation: 20 },
    });
    const result = attemptRealmBreakthrough(state, { seed: SEED, nonce: 0 });
    expect(result.ok).toBe(false);
    expect(result.nextState).toBe(state);
  });

  it('元婴初期圆满拒绝渡劫：版本终点', () => {
    const state = makeState({
      realm: { realmId: 'yuanying', periodIndex: 4, layer: 10, cultivation: 310 },
    });
    const result = attemptRealmBreakthrough(state, { seed: SEED, nonce: 0 });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('terminal_realm');
  });
});

describe('attemptRealmBreakthrough：破境丹加成', () => {
  it('筑基丹（普通）提升练气 → 筑基渡劫成功率至 0.75', () => {
    const state = fullQiFinalState();
    const passNonce = findNonce(100, (u) => 0.55 <= u && u < 0.75); // 必须依赖丹药才能成功
    const without = attemptRealmBreakthrough(state, { seed: 100, nonce: passNonce });
    expect(without.detail?.kind === 'realm-tribulation' && without.detail.success).toBe(false);
    const withPill = attemptRealmBreakthrough(state, {
      seed: 100,
      nonce: passNonce,
      pillId: 'pill_zhuji',
    });
    const detail = withPill.detail;
    if (detail?.kind === 'realm-tribulation') {
      expect(detail.successRate).toBe(0.75);
      expect(detail.pillBonusApplied).toBe(0.2);
      expect(detail.pillUsedId).toBe('pill_zhuji');
      expect(detail.success).toBe(true);
    }
  });

  it('丹纹极品筑基丹加成更高：成功率 0.85', () => {
    const state = fullQiFinalState();
    const result = attemptRealmBreakthrough(state, {
      seed: 7,
      nonce: 0,
      pillId: 'pill_zhuji',
      pillQuality: 'patterned',
    });
    const detail = result.detail;
    if (detail?.kind === 'realm-tribulation') {
      expect(detail.successRate).toBeCloseTo(0.85);
      expect(detail.pillBonusApplied).toBe(0.3);
    }
  });

  it('品阶不符的破境丹直接拒绝：不消耗随机数、返回原引用', () => {
    const state = fullQiFinalState();
    const result = attemptRealmBreakthrough(state, {
      seed: 1,
      nonce: 0,
      pillId: 'pill_jiejin', // 结金丹用于筑基→金丹，不可在练气→筑基服用
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid_pill_for_realm');
    expect(result.nextState).toBe(state);
  });

  it('不存在的丹药 ID 拒绝受理', () => {
    const result = attemptRealmBreakthrough(fullQiFinalState(), {
      seed: 1,
      nonce: 0,
      pillId: 'pill_nonsense',
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid_pill_for_realm');
  });
});

describe('useLongevityPill：延寿丹服用校验', () => {
  it('同境界品阶生效：寿元上限提升并记录服用次数', () => {
    const state = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivation: 0 },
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
      realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivation: 0 },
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
      realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivation: 0 },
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
      realm: { realmId: 'qi', periodIndex: 2, layer: 1, cultivation: 0 },
      pillsUsedByRealm: { qi: 3 },
    });
    // 突破至筑基后：筑基阶丹从 0 次重新计数
    const foundationState = makeState({
      realm: { realmId: 'foundation', periodIndex: 0, layer: 1, cultivation: 0 },
      pillsUsedByRealm: { qi: 3 },
    });
    expect(useLongevityPill(qiStateDone, 'longevity_qi').reason).toBe('limit_reached');
    const result = useLongevityPill(foundationState, 'longevity_foundation');
    expect(result.ok).toBe(true);
    expect(result.nextState.pillsUsedByRealm.foundation).toBe(1);
    expect(result.nextState.pillsUsedByRealm.qi).toBe(3); // 历史记录保留
  });
});

describe('breakthrough 纯函数红线', () => {
  it('所有成功路径均不修改入参存档', () => {
    const state = fullQiFinalState();
    const snapshot: PlayerState = JSON.parse(JSON.stringify(state));
    const passNonce = findNonce(42, (u) => u < 0.55);
    attemptRealmBreakthrough(state, { seed: 42, nonce: passNonce });
    attemptMidStageBreakthrough(state);
    useLongevityPill(state, 'longevity_qi');
    expect(state).toEqual(snapshot);
  });
});
