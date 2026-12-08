import { describe, expect, it } from 'vitest';
import spiritRootsJson from '../config/spiritRoots.json';
import { keyedUniform } from '../engine/prng';
import {
  AFFINITY_CONFIG,
  FATE_REMARKS,
  RESONANCE_THRESHOLDS,
  SPIRIT_ARRAY_LEVELS,
  SPIRIT_ELEMENTS,
  SPIRIT_GRADES,
  UPGRADE_QI_COST_BY_STAGE,
  getSpiritArrayLevel,
  getSpiritGradeOfStage,
  getSpiritResonance,
  getSpiritRootUpgradePlan,
  testSpiritRoots,
  upgradeSpiritArray,
  upgradeSpiritRoot,
  validateSpiritRootsFile,
} from '../engine/spiritRoot';
import { createInitialPlayerState } from '../engine/state';
import { RESOURCE_MICROS_PER_UNIT } from '../engine/precision';
import { deepFreeze } from './deepFreeze';
import type { ElementId, PlayerState } from '../types/player';

const ELEMENT_IDS: ElementId[] = ['metal', 'wood', 'water', 'fire', 'earth'];

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return { ...createInitialPlayerState(), ...partial };
}

function rootsState(
  stages: Partial<Record<ElementId, number>>,
  affinity: ElementId[] = [],
): PlayerState {
  const state = makeState();
  return {
    ...state,
    spiritQi: 100000,
    spiritRoots: {
      stages: {
        metal: 0,
        wood: 0,
        water: 0,
        fire: 0,
        earth: 0,
        ...stages,
      },
      affinity,
      fateRemark: affinity.length > 0 ? '已测灵根' : '',
    },
  };
}

function cloneFixture(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(spiritRootsJson)) as unknown as Record<string, unknown>;
}

describe('spiritRoots.json 数据驱动配置校验', () => {
  it('当前配置全量通过运行时校验（模块加载即已执行）', () => {
    expect(() => validateSpiritRootsFile(spiritRootsJson)).not.toThrow();
  });

  it('五行按 canonical 顺序；命格评语精确覆盖 15 种组合', () => {
    expect(SPIRIT_ELEMENTS.map((e) => e.id)).toEqual(ELEMENT_IDS);
    expect(FATE_REMARKS).toHaveLength(15);
  });

  it('先天亲和规则：永久享 -12% 折扣（GDD §3.1）', () => {
    expect(AFFINITY_CONFIG.discountRate).toBe(0.12);
    expect(AFFINITY_CONFIG.gradeId).toBe('lower');
    expect(1).toBeLessThanOrEqual(AFFINITY_CONFIG.countMin);
    expect(AFFINITY_CONFIG.countMin).toBeLessThanOrEqual(AFFINITY_CONFIG.countMax);
    expect(AFFINITY_CONFIG.countMax).toBeLessThanOrEqual(2);
  });

  it('五行共鸣门槛落在品阶顶端且升序', () => {
    expect(RESONANCE_THRESHOLDS.map((t) => t.minStage)).toEqual([10, 20]);
    for (const threshold of RESONANCE_THRESHOLDS) {
      expect(SPIRIT_GRADES.some((g) => g.stageTo === threshold.minStage)).toBe(true);
    }
  });

  it('灵气消耗表覆盖 1–20 阶且非降', () => {
    expect(UPGRADE_QI_COST_BY_STAGE).toHaveLength(21);
    expect(UPGRADE_QI_COST_BY_STAGE[0]).toBe(0);
    for (let stage = 2; stage <= 20; stage += 1) {
      expect(UPGRADE_QI_COST_BY_STAGE[stage]).toBeGreaterThanOrEqual(
        UPGRADE_QI_COST_BY_STAGE[stage - 1],
      );
    }
  });

  it('聚灵阵：产速为 4 的倍数，池容量兜住 12–24 小时产出（GDD §3.2）', () => {
    for (const level of SPIRIT_ARRAY_LEVELS) {
      expect(level.qiPerSecond % 4).toBe(0);
      expect(level.poolCapacity).toBeGreaterThanOrEqual(level.qiPerSecond * 43200);
      expect(level.poolCapacity).toBeLessThanOrEqual(level.qiPerSecond * 86400);
    }
    // 最高等级无下一级消耗，其余必须有
    expect(SPIRIT_ARRAY_LEVELS[SPIRIT_ARRAY_LEVELS.length - 1].upgradeCost).toBeNull();
    for (const level of SPIRIT_ARRAY_LEVELS.slice(0, -1)) {
      expect(level.upgradeCost).not.toBeNull();
    }
  });

  it('坏配置样本逐个拒绝（配置错误处理尽早报错）', () => {
    // 五行顺序错误
    const badOrder = cloneFixture();
    (badOrder.elements as Array<Record<string, unknown>>).reverse();
    expect(() => validateSpiritRootsFile(badOrder)).toThrow(/顺序/);

    // 品阶阶梯断裂
    const badGrades = cloneFixture();
    ((badGrades.grades as Array<Record<string, unknown>>)[1] as Record<string, unknown>).stageFrom =
      12;
    expect(() => validateSpiritRootsFile(badGrades)).toThrow(/紧接/);

    // 命格评语缺一种组合
    const missingRemark = cloneFixture();
    (
      (missingRemark.affinity as Record<string, unknown>).fateRemarks as unknown[]
    ).splice(0, 1);
    expect(() => validateSpiritRootsFile(missingRemark)).toThrow(/覆盖/);

    // 命格评语组合重复
    const dupRemark = cloneFixture();
    const remarks = (
      (dupRemark.affinity as Record<string, unknown>).fateRemarks as Array<Record<string, unknown>>
    );
    remarks[1].elements = ['metal'];
    expect(() => validateSpiritRootsFile(dupRemark)).toThrow(/重复/);

    // 共鸣门槛不在品阶顶端
    const badThreshold = cloneFixture();
    (
      (badThreshold.resonance as Record<string, unknown>).thresholds as Array<
        Record<string, unknown>
      >
    )[0].minStage = 5;
    expect(() => validateSpiritRootsFile(badThreshold)).toThrow(/品阶顶端/);

    // 消耗表长度错误
    const badCosts = cloneFixture();
    (badCosts.upgradeQiCostByStage as number[]).pop();
    expect(() => validateSpiritRootsFile(badCosts)).toThrow(/长度/);

    // 聚灵阵产速不是 4 的倍数
    const badRate = cloneFixture();
    const levels = (
      (badRate.spiritArray as Record<string, unknown>).levels as Array<Record<string, unknown>>
    );
    levels[0].qiPerSecond = 5;
    expect(() => validateSpiritRootsFile(badRate)).toThrow(/4 的倍数/);

    // 池容量低于 12 小时产出
    const badCap = cloneFixture();
    ((badCap.spiritArray as Record<string, unknown>).levels as Array<Record<string, unknown>>)[0]
      .poolCapacity = 100000;
    expect(() => validateSpiritRootsFile(badCap)).toThrow(/12–24 小时/);

    // 非最高等级 upgradeCost 为 null
    const badNullCost = cloneFixture();
    ((badNullCost.spiritArray as Record<string, unknown>).levels as Array<Record<string, unknown>>)[0]
      .upgradeCost = null;
    expect(() => validateSpiritRootsFile(badNullCost)).toThrow(/不得为 null/);
  });
});

describe('testSpiritRoots：凡人期确定性测灵根', () => {
  it('同一随机参数永远复现同一亲和与命格评语', () => {
    const state = makeState();
    const a = testSpiritRoots(state, 11, 22);
    const b = testSpiritRoots(state, 11, 22);
    expect(a.ok).toBe(true);
    expect(a.detail).toEqual(b.detail);
    expect(a.nextState).toEqual(b.nextState);
  });

  it('亲和数量与选取由 (keyLow, keyHigh, nonce) 契约决定，评语精确匹配组合', () => {
    const state = makeState();
    const keyLow = 11;
    const keyHigh = 22;
    const result = testSpiritRoots(state, keyLow, keyHigh);
    expect(result.ok).toBe(true);
    const detail = result.detail;
    if (!detail) throw new Error('测灵根应返回 detail');

    const expectedCount =
      keyedUniform(keyLow, keyHigh, 0) < 0.5
        ? AFFINITY_CONFIG.countMin
        : AFFINITY_CONFIG.countMax;
    expect(detail.affinity).toHaveLength(expectedCount);
    expect(new Set(detail.affinity).size).toBe(detail.affinity.length);

    const comboKey = [...detail.affinity]
      .sort((a, b) => ELEMENT_IDS.indexOf(a) - ELEMENT_IDS.indexOf(b))
      .join('/');
    const remarkConfig = FATE_REMARKS.find((r) => r.elements.join('/') === comboKey);
    expect(remarkConfig).toBeDefined();
    expect(detail.fateRemark).toBe(remarkConfig?.remark);
    // 测灵根不改变灵根阶与灵气
    expect(Object.values(result.nextState.spiritRoots.stages).every((s) => s === 0)).toBe(true);
    expect(result.nextState.spiritQi).toBe(state.spiritQi);
  });

  it('非凡人期拒绝测灵根', () => {
    const qiState = makeState({
      realm: { realmId: 'qi', periodIndex: 0, layer: 1, cultivationMicro: 0 },
    });
    const result = testSpiritRoots(qiState, 11, 22);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('not_mortal');
    expect(result.nextState).toBe(qiState);
  });

  it('已测灵根拒绝重复测灵根', () => {
    const tested = testSpiritRoots(makeState(), 11, 22).nextState;
    const again = testSpiritRoots(tested, 11, 22);
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('already_tested');
    expect(again.nextState).toBe(tested);
  });

  it('非法随机参数拒绝受理', () => {
    const state = makeState();
    expect(testSpiritRoots(state, -1, 22).reason).toBe('invalid_rng_params');
    expect(testSpiritRoots(state, 11, Number.NaN).reason).toBe('invalid_rng_params');
    expect(testSpiritRoots(state, 4294967296, 22).reason).toBe('invalid_rng_params');
  });

  it('纯函数红线：成功与拒绝路径均不修改深冻结输入', () => {
    const frozen = deepFreeze(makeState());
    const ok = testSpiritRoots(frozen, 11, 22);
    expect(ok.ok).toBe(true);
    const tested = ok.nextState;
    const frozenTested = deepFreeze(tested);
    const rejected = testSpiritRoots(frozenTested, 33, 44);
    expect(rejected.ok).toBe(false);
    expect(rejected.nextState).toBe(frozenTested);
  });
});

describe('upgradeSpiritRoot：升级与先天亲和折扣', () => {
  it('非亲和行按基础灵气消耗升级', () => {
    const state = rootsState({}, []); // 未选亲和 → 无折扣
    const result = upgradeSpiritRoot(state, 'wood');
    expect(result.ok).toBe(true);
    expect(result.detail?.stageAfter).toBe(1);
    expect(result.detail?.qiCost).toBe(UPGRADE_QI_COST_BY_STAGE[1]); // 30
    expect(result.detail?.discountApplied).toBe(false);
    expect(result.nextState.spiritQi).toBe(state.spiritQi - 30);
    expect(result.nextState.spiritRoots.stages.wood).toBe(1);
  });

  it('先天亲和行永久享 -12% 折扣（四舍五入到整数灵气）', () => {
    const state = rootsState({}, ['metal']);
    const result = upgradeSpiritRoot(state, 'metal');
    expect(result.ok).toBe(true);
    expect(result.detail?.discountApplied).toBe(true);
    expect(result.detail?.qiCost).toBe(Math.round(30 * (1 - AFFINITY_CONFIG.discountRate))); // 26
    expect(result.nextState.spiritQi).toBe(state.spiritQi - 26);
  });

  it('亲和折扣跨入中品仍永久生效', () => {
    // 亲和行升到下品第 10 阶：仍享折扣
    const lowerState = rootsState({ metal: 9 }, ['metal']);
    const lowerResult = upgradeSpiritRoot(lowerState, 'metal');
    expect(lowerResult.ok).toBe(true);
    expect(lowerResult.detail?.discountApplied).toBe(true);
    expect(lowerResult.detail?.qiCost).toBe(Math.round(300 * 0.88)); // 255
    expect(lowerResult.detail?.stageAfter).toBe(10);
    expect(getSpiritGradeOfStage(10)?.id).toBe('lower');

    // 跨入中品第 11 阶：折扣抹平
    const middleState = rootsState({ metal: 10 }, ['metal']);
    const middleResult = upgradeSpiritRoot(middleState, 'metal');
    expect(middleResult.ok).toBe(true);
    expect(middleResult.detail?.discountApplied).toBe(true);
    expect(middleResult.detail?.qiCost).toBe(Math.round(UPGRADE_QI_COST_BY_STAGE[11]*.88)); // 660
    expect(getSpiritGradeOfStage(11)?.id).toBe('middle');
  });

  it('灵气不足拒绝受理并返回原引用', () => {
    const state = makeState(); // 灵气 0
    const result = upgradeSpiritRoot(state, 'wood');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('insufficient_qi');
    expect(result.nextState).toBe(state);
  });

  it('中品第 20 阶为当前版本上限：拒绝继续升级', () => {
    const state = rootsState({ wood: 20 }, []);
    const result = upgradeSpiritRoot(state, 'wood');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('max_stage');
    expect(result.nextState).toBe(state);
  });

  it('纯函数红线：升级不修改深冻结输入', () => {
    const frozen = deepFreeze(rootsState({ fire: 3 }, ['fire']));
    const result = upgradeSpiritRoot(frozen, 'fire');
    expect(result.ok).toBe(true);
    expect(result.nextState.spiritRoots.stages).not.toBe(frozen.spiritRoots.stages);
  });
});

describe('getSpiritResonance：五行共鸣', () => {
  it('全部达到下品十阶 → 激活下品共鸣', () => {
    const state = rootsState(
      { metal: 10, wood: 10, water: 10, fire: 10, earth: 10 },
      [],
    );
    const resonance = getSpiritResonance(state);
    expect(resonance?.thresholdId).toBe('lower_full');
    expect(resonance?.bonusRate).toBe(0.05);
  });

  it('任一未达门槛 → 未激活', () => {
    const state = rootsState(
      { metal: 9, wood: 10, water: 10, fire: 10, earth: 10 },
      [],
    );
    expect(getSpiritResonance(state)).toBeNull();
  });

  it('全部达到中品二十阶 → 取最高门槛中品共鸣', () => {
    const state = rootsState(
      { metal: 20, wood: 20, water: 20, fire: 20, earth: 20 },
      [],
    );
    const resonance = getSpiritResonance(state);
    expect(resonance?.thresholdId).toBe('middle_full');
    expect(resonance?.bonusRate).toBe(0.08);
  });

  it('升级到恰好全员达门槛时，detail.resonanceAfter 同步激活', () => {
    const state = rootsState(
      { metal: 9, wood: 10, water: 10, fire: 10, earth: 10 },
      ['metal'],
    );
    const result = upgradeSpiritRoot(state, 'metal');
    expect(result.ok).toBe(true);
    expect(result.detail?.stageAfter).toBe(10);
    expect(result.detail?.resonanceAfter?.thresholdId).toBe('lower_full');
  });
});

describe('getSpiritRootUpgradePlan：UI 预览与实际升级共用计算（复审 B3）', () => {
  it('预览字段全部由配置派生：品阶格数、折扣品阶名、折扣率', () => {
    const state = rootsState({ metal: 3 }, ['metal']);
    const plan = getSpiritRootUpgradePlan(state, 'metal');
    expect(plan.gradePips).toBe(10); // stageTo − stageFrom + 1
    expect(plan.displayGradeName).toBe('下品');
    expect(plan.discountGradeName).toBe('下品');
    expect(plan.discountRate).toBe(AFFINITY_CONFIG.discountRate);
    expect(plan.maxStage).toBe(20);
  });

  it('品阶切换边界 9→10：预览折扣生效且与实际扣费一致', () => {
    const state = rootsState({ metal: 9 }, ['metal']);
    const plan = getSpiritRootUpgradePlan(state, 'metal');
    expect(plan.nextStage).toBe(10);
    expect(plan.nextGradeId).toBe('lower');
    expect(plan.discountApplied).toBe(true);
    expect(plan.qiCost).toBe(Math.round(300 * 0.88)); // 255
    expect(plan.upgradeable).toBe(true);
    const result = upgradeSpiritRoot(state, 'metal');
    expect(result.ok).toBe(true);
    expect(result.detail?.qiCost).toBe(plan.qiCost);
    expect(result.nextState.spiritQi).toBe(state.spiritQi - plan.qiCost);
  });

  it('品阶切换边界 10→11：永久亲和折扣延续且与实际扣费一致', () => {
    const state = rootsState({ metal: 10 }, ['metal']);
    const plan = getSpiritRootUpgradePlan(state, 'metal');
    expect(plan.nextStage).toBe(11);
    expect(plan.nextGradeId).toBe('middle');
    expect(plan.discountApplied).toBe(true);
    expect(plan.qiCost).toBe(Math.round(UPGRADE_QI_COST_BY_STAGE[11]*.88)); // 660
    const result = upgradeSpiritRoot(state, 'metal');
    expect(result.ok).toBe(true);
    expect(result.detail?.qiCost).toBe(plan.qiCost);
  });

  it('灵气恰好足够：预览可升级，升级后灵气归零', () => {
    const plan = getSpiritRootUpgradePlan(rootsState({ wood: 0 }, []), 'wood');
    const exact = { ...rootsState({ wood: 0 }, []), spiritQi: plan.qiCost };
    const exactPlan = getSpiritRootUpgradePlan(exact, 'wood');
    expect(exactPlan.upgradeable).toBe(true);
    expect(exactPlan.insufficientReason).toBeNull();
    const result = upgradeSpiritRoot(exact, 'wood');
    expect(result.ok).toBe(true);
    expect(result.nextState.spiritQi).toBe(0);
  });

  it('灵气不足：预览与实际升级拒绝一致', () => {
    const state = rootsState({ wood: 0 }, []);
    const plan = getSpiritRootUpgradePlan(state, 'wood');
    const broke = { ...state, spiritQi: plan.qiCost - 1 };
    const brokePlan = getSpiritRootUpgradePlan(broke, 'wood');
    expect(brokePlan.upgradeable).toBe(false);
    expect(brokePlan.insufficientReason).toBe('insufficient_qi');
    const result = upgradeSpiritRoot(broke, 'wood');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('insufficient_qi');
    expect(result.nextState).toBe(broke);
  });

  it('满阶：预览 atMaxStage 且不可升级，实际拒绝一致', () => {
    const state = rootsState({ water: 20 }, []);
    const plan = getSpiritRootUpgradePlan(state, 'water');
    expect(plan.atMaxStage).toBe(true);
    expect(plan.nextStage).toBeNull();
    expect(plan.upgradeable).toBe(false);
    expect(plan.insufficientReason).toBe('max_stage');
    const result = upgradeSpiritRoot(state, 'water');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('max_stage');
    expect(result.nextState).toBe(state);
  });
});

describe('upgradeSpiritArray：聚灵阵升级', () => {
  function arrayState(resources: { wood?: number; iron?: number; herb?: number }): PlayerState {
    const state = makeState();
    return {
      ...state,
      resources: {
        ...state.resources,
        wood: (resources.wood ?? 0) * RESOURCE_MICROS_PER_UNIT,
        iron: (resources.iron ?? 0) * RESOURCE_MICROS_PER_UNIT,
        herb: (resources.herb ?? 0) * RESOURCE_MICROS_PER_UNIT,
      },
    };
  }

  it('消耗灵木/玄铁/灵草升级，产速与池上限同步提升', () => {
    const level1 = getSpiritArrayLevel(1);
    const cost = level1.upgradeCost;
    if (!cost) throw new Error('一级聚灵阵必须有升级消耗');
    const state = arrayState({ wood: cost.wood, iron: cost.iron, herb: cost.herb });
    const result = upgradeSpiritArray(state);
    expect(result.ok).toBe(true);
    expect(result.detail?.fromLevel).toBe(1);
    expect(result.detail?.toLevel).toBe(2);
    expect(result.nextState.spiritArrayLevel).toBe(2);
    // 材料恰好清零
    expect(result.nextState.resources.wood).toBe(0);
    expect(result.nextState.resources.iron).toBe(0);
    expect(result.nextState.resources.herb).toBe(0);
    // 产速与容量提升且仍兜住 12–24 小时
    const level2 = getSpiritArrayLevel(2);
    expect(result.detail?.qiPerSecondAfter).toBe(level2.qiPerSecond);
    expect(result.detail?.poolCapacityAfter).toBe(level2.poolCapacity);
    expect(level2.qiPerSecond).toBeGreaterThan(level1.qiPerSecond);
  });

  it('材料不足拒绝受理并返回原引用', () => {
    const state = arrayState({ wood: 1 }); // 缺铁缺草
    const result = upgradeSpiritArray(state);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('insufficient_materials');
    expect(result.nextState).toBe(state);
  });

  it('最高等级拒绝继续升级', () => {
    const state = { ...makeState(), spiritArrayLevel: SPIRIT_ARRAY_LEVELS.length };
    const result = upgradeSpiritArray(state);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('max_level');
    expect(result.nextState).toBe(state);
  });

  it('纯函数红线：升级不修改深冻结输入', () => {
    const cost = getSpiritArrayLevel(1).upgradeCost;
    if (!cost) throw new Error('一级必须有消耗');
    const frozen = deepFreeze(
      arrayState({ wood: cost.wood, iron: cost.iron, herb: cost.herb }),
    );
    const result = upgradeSpiritArray(frozen);
    expect(result.ok).toBe(true);
    expect(result.nextState.resources).not.toBe(frozen.resources);
  });
});
