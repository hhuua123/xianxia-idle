import { describe, expect, it } from 'vitest';
import caveJson from '../config/cave.json';
import { keyedUniform, RNG_KEY_PART_MAX } from '../engine/prng';
import { RESOURCE_MICROS_PER_UNIT } from '../engine/precision';
import {
  CAVE_FACILITIES,
  CAVE_PRESETS,
  CAVE_SERVANTS_TOTAL_MAX,
  REFINEMENT_CONFIG,
  applyCavePreset,
  assignServants,
  autoBalanceFood,
  facilityFoodMicroPerSecond,
  facilityOutputMicroPerSecond,
  getFacilityConfig,
  getFoodNetMicroPerSecond,
  refineRawOre,
  settleCaveProduction,
  validateCaveFile,
} from '../engine/cave';
import { createInitialPlayerState } from '../engine/state';
import { applyTimeTick, accumulateWholeSeconds } from '../engine/tickEngine';
import { deepFreeze } from './deepFreeze';
import type { CaveFacilityId, PlayerState } from '../types/player';

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return { ...createInitialPlayerState(), ...partial };
}

function servantsState(servants: Partial<Record<CaveFacilityId, number>>): PlayerState {
  return makeState({
    caveServants: {
      farm: 0,
      forest: 0,
      mine: 0,
      garden: 0,
      vein: 0,
      ...servants,
    },
  });
}

function cloneFixture(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(caveJson)) as unknown as Record<string, unknown>;
}

describe('cave.json 数据驱动配置校验', () => {
  it('当前配置全量通过运行时校验（模块加载即已执行）', () => {
    expect(() => validateCaveFile(caveJson)).not.toThrow();
  });

  it('五大设施：灵田产灵粮且免耗粮，其余四设施各产其资源且必须耗粮', () => {
    expect(CAVE_FACILITIES.map((f) => f.id)).toEqual([
      'farm',
      'forest',
      'mine',
      'garden',
      'vein',
    ]);
    const farm = getFacilityConfig('farm');
    expect(farm.output).toBe('food');
    expect(farm.foodConsumptionPerServantPerYear).toBe(0);
    for (const facility of CAVE_FACILITIES) {
      if (facility.id === 'farm') continue;
      expect(facility.foodConsumptionPerServantPerYear).toBeGreaterThan(0);
      expect(facility.maxServants).toBeLessThanOrEqual(CAVE_SERVANTS_TOTAL_MAX);
    }
  });

  it('三套预设均不超员且灵粮净产出 ≥ 0（GDD §4.1）', () => {
    expect(CAVE_PRESETS.map((p) => p.id)).toEqual(['balanced', 'array_focus', 'herb_focus']);
    for (const preset of CAVE_PRESETS) {
      const state = applyCavePreset(makeState(), preset.id);
      expect(state.ok).toBe(true);
      const total = Object.values(preset.servants).reduce((sum, c) => sum + c, 0);
      expect(total).toBeLessThanOrEqual(CAVE_SERVANTS_TOTAL_MAX);
      expect(getFoodNetMicroPerSecond(state.nextState)).toBeGreaterThanOrEqual(0);
    }
  });

  it('原石保底 1 灵石，含灵髓期望 1.5', () => {
    expect(REFINEMENT_CONFIG.rawOreToSpiritStone).toBeGreaterThan(0);
    expect(REFINEMENT_CONFIG.marrowChance).toBe(0.005);
    expect(REFINEMENT_CONFIG.rawOreToSpiritStone+REFINEMENT_CONFIG.marrowChance*REFINEMENT_CONFIG.marrowValue).toBe(1.5);
    expect(REFINEMENT_CONFIG.marrowValue).toBeGreaterThan(0);
  });

  it('坏配置样本逐个拒绝', () => {
    // 灵田产出不是灵粮
    const badFarmOutput = cloneFixture();
    (badFarmOutput.facilities as Array<Record<string, unknown>>)[0].output = 'wood';
    expect(() => validateCaveFile(badFarmOutput)).toThrow(/产出必须为/);

    // 灵田消耗灵粮
    const badFarmConsume = cloneFixture();
    (badFarmConsume.facilities as Array<Record<string, unknown>>)[0]
      .foodConsumptionPerServantPerYear = 100;
    expect(() => validateCaveFile(badFarmConsume)).toThrow(/不得消耗灵粮/);

    // 预设灵粮净产出为负
    const badPresetFood = cloneFixture();
    (
      (badPresetFood.presets as Array<Record<string, unknown>>)[0] as Record<string, unknown>
    ).servants = { farm: 1, forest: 4, mine: 4, garden: 1, vein: 0 };
    expect(() => validateCaveFile(badPresetFood)).toThrow(/净产出为负/);

    // 预设超过设施上限
    const badPresetCap = cloneFixture();
    (
      (badPresetCap.presets as Array<Record<string, unknown>>)[0] as Record<string, unknown>
    ).servants = { farm: 9, forest: 0, mine: 0, garden: 0, vein: 0 };
    expect(() => validateCaveFile(badPresetCap)).toThrow(/超过设施上限/);

    // 设施升级等级不连续
    const badUpgrade = cloneFixture();
    (
      ((badUpgrade.facilities as Array<Record<string, unknown>>)[0] as Record<string, unknown>)
        .upgradeCosts as Array<Record<string, unknown>>
    )[0].level = 5;
    expect(() => validateCaveFile(badUpgrade)).toThrow(/从 2 级连续/);

    // 精炼概率越界
    const badChance = cloneFixture();
    (badChance.refinement as Record<string, unknown>).marrowChance = 1.5;
    expect(() => validateCaveFile(badChance)).toThrow(/marrowChance/);
  });
});

describe('assignServants：灵仆分配', () => {
  it('分配到设施并统计总量', () => {
    const state = servantsState({ forest: 1 });
    const result = assignServants(state, 'forest', 3);
    expect(result.ok).toBe(true);
    expect(result.nextState.caveServants.forest).toBe(3);
    expect(result.detail?.totalServants).toBe(3);
  });

  it('超过单设施上限拒绝', () => {
    const state = servantsState({});
    const result = assignServants(state, 'forest', 5); // 林场上限 4
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('facility_overflow');
    expect(result.nextState).toBe(state);
  });

  it('超过灵仆总量上限拒绝', () => {
    // 灵田 6 + 林场 4 = 10（恰满），矿场再要 1 人即超总上限
    let state = servantsState({});
    state = assignServants(state, 'farm', 6).nextState;
    state = assignServants(state, 'forest', 4).nextState;
    const result = assignServants(state, 'mine', 1);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('servants_exhausted');
    expect(result.nextState).toBe(state);
  });

  it('非法目标数量（负数 / 小数）拒绝', () => {
    const state = servantsState({});
    expect(assignServants(state, 'farm', -1).reason).toBe('invalid_count');
    expect(assignServants(state, 'farm', 1.5).reason).toBe('invalid_count');
  });

  it('未知设施拒绝（防御 JS 调用方）', () => {
    const state = servantsState({});
    const result = assignServants(state, 'bogus' as CaveFacilityId, 1);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('unknown_facility');
  });

  it('纯函数红线：分配不修改深冻结输入', () => {
    const frozen = deepFreeze(servantsState({ farm: 2 }));
    const result = assignServants(frozen, 'farm', 3);
    expect(result.ok).toBe(true);
    expect(result.nextState.caveServants).not.toBe(frozen.caveServants);
  });
});

describe('autoBalanceFood：一键配平灵粮', () => {
  it('保留非灵田分配，灵田压到刚好满足净产出 ≥ 0 的最小数', () => {
    // 非灵田 6 人（消耗 6×345600），灵田需 ceil(2073600/691200) = 3 人
    const state = servantsState({ farm: 6, forest: 2, mine: 2, garden: 1, vein: 1 });
    const result = autoBalanceFood(state);
    expect(result.ok).toBe(true);
    expect(result.nextState.caveServants.farm).toBe(3);
    expect(result.nextState.caveServants.forest).toBe(2);
    expect(result.nextState.caveServants.mine).toBe(2);
    expect(result.nextState.caveServants.garden).toBe(1);
    expect(result.nextState.caveServants.vein).toBe(1);
    expect(result.detail?.foodNetMicroPerSecond).toBe(0); // 刚好 ≥ 0
  });

  it('非灵田超员时按「人力最多优先（并列取后者）」确定性削减', () => {
    // 总量 12 超上限 10：逐步削减到 farm 3 + 非灵田 6 = 9
    const state = servantsState({ farm: 2, forest: 3, mine: 3, garden: 2, vein: 2 });
    const result = autoBalanceFood(state);
    expect(result.ok).toBe(true);
    const servants = result.nextState.caveServants;
    const total = Object.values(servants).reduce((sum, c) => sum + c, 0);
    expect(total).toBeLessThanOrEqual(CAVE_SERVANTS_TOTAL_MAX);
    expect(getFoodNetMicroPerSecond(result.nextState)).toBeGreaterThanOrEqual(0);
    // 确定性：同一入参永远同一结果
    const again = autoBalanceFood(state);
    expect(again.nextState.caveServants).toEqual(servants);
  });

  it('无非灵田人力时灵田归零', () => {
    const state = servantsState({ farm: 4 });
    const result = autoBalanceFood(state);
    expect(result.ok).toBe(true);
    expect(result.nextState.caveServants.farm).toBe(0);
    expect(result.detail?.foodNetMicroPerSecond).toBe(0);
  });

  it('纯函数红线：配平不修改深冻结输入', () => {
    const frozen = deepFreeze(servantsState({ farm: 1, forest: 2 }));
    const result = autoBalanceFood(frozen);
    expect(result.ok).toBe(true);
    expect(result.nextState.caveServants).not.toBe(frozen.caveServants);
  });
});

describe('applyCavePreset：经营预设', () => {
  it('均衡发展：五设施齐备且灵粮净产出 ≥ 0', () => {
    const result = applyCavePreset(makeState(), 'balanced');
    expect(result.ok).toBe(true);
    expect(result.nextState.caveServants).toEqual({
      farm: 4,
      forest: 2,
      mine: 2,
      garden: 1,
      vein: 1,
    });
    expect(getFoodNetMicroPerSecond(result.nextState)).toBeGreaterThan(0);
  });

  it('猛冲聚灵 / 全速采药：分别聚焦林场矿场 / 药园', () => {
    const arrayFocus = applyCavePreset(makeState(), 'array_focus');
    expect(arrayFocus.ok).toBe(true);
    expect(arrayFocus.nextState.caveServants.forest).toBe(3);
    expect(arrayFocus.nextState.caveServants.mine).toBe(3);
    const herbFocus = applyCavePreset(makeState(), 'herb_focus');
    expect(herbFocus.ok).toBe(true);
    expect(herbFocus.nextState.caveServants.garden).toBe(4);
  });

  it('未知预设拒绝', () => {
    const state = makeState();
    const result = applyCavePreset(state, 'nonsense');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('unknown_preset');
    expect(result.nextState).toBe(state);
  });
});

describe('refineRawOre：批量精炼与确定性切灵髓', () => {
  function oreState(units: number): PlayerState {
    return makeState({
      resources: {
        ...makeState().resources,
        rawOre: units * RESOURCE_MICROS_PER_UNIT,
      },
    });
  }

  it('同一 (key, startNonce) 永远切出相同灵髓数，可服务端重放', () => {
    const state = oreState(10);
    const a = refineRawOre(state, 10, 11, 22, 100);
    const b = refineRawOre(state, 10, 11, 22, 100);
    expect(a.ok).toBe(true);
    expect(a.detail).toEqual(b.detail);
    expect(a.nextState).toEqual(b.nextState);
  });

  it('灵髓数与灵石总量按 (key, nonce) 契约精确计算', () => {
    const keyLow = 11;
    const keyHigh = 22;
    const startNonce = 100;
    const amount = 10;
    let expectedMarrow = 0;
    for (let i = 0; i < amount; i += 1) {
      if (keyedUniform(keyLow, keyHigh, startNonce + i) < REFINEMENT_CONFIG.marrowChance) {
        expectedMarrow += 1;
      }
    }
    const result = refineRawOre(oreState(amount), amount, keyLow, keyHigh, startNonce);
    expect(result.ok).toBe(true);
    const detail = result.detail;
    if (!detail) throw new Error('精炼应返回 detail');
    expect(detail.rawOreConsumed).toBe(amount);
    expect(detail.marrowCount).toBe(expectedMarrow);
    expect(detail.marrowCount).toBeLessThanOrEqual(amount);
    expect(detail.spiritStonesFromOre).toBe(amount * REFINEMENT_CONFIG.rawOreToSpiritStone);
    expect(detail.spiritStonesFromMarrow).toBe(expectedMarrow * REFINEMENT_CONFIG.marrowValue);
    expect(detail.spiritStonesGained).toBe(
      detail.spiritStonesFromOre + detail.spiritStonesFromMarrow,
    );
    // 原石清零、灵石入账
    expect(result.nextState.resources.rawOre).toBe(0);
    expect(result.nextState.resources.spiritStone).toBe(
      detail.spiritStonesGained * RESOURCE_MICROS_PER_UNIT,
    );
  });

  it('原石不足拒绝受理', () => {
    const state = oreState(3);
    const result = refineRawOre(state, 10, 11, 22, 0);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('insufficient_raw_ore');
    expect(result.nextState).toBe(state);
  });

  it('nonce 区间越界拒绝（防止重放序列溢出）', () => {
    const state = oreState(10);
    const result = refineRawOre(state, 2, 11, 22, RNG_KEY_PART_MAX);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('nonce_range_overflow');
    expect(result.nextState).toBe(state);
  });

  it('非法随机参数拒绝受理', () => {
    const state = oreState(10);
    expect(refineRawOre(state, 1, -1, 22, 0).reason).toBe('invalid_rng_params');
    expect(refineRawOre(state, 1, 11, Number.NaN, 0).reason).toBe('invalid_rng_params');
    expect(refineRawOre(state, 1, 11, 22, -1).reason).toBe('invalid_rng_params');
  });

  it('纯函数红线：精炼不修改深冻结输入', () => {
    const frozen = deepFreeze(oreState(5));
    const result = refineRawOre(frozen, 5, 11, 22, 0);
    expect(result.ok).toBe(true);
    expect(result.nextState.resources).not.toBe(frozen.resources);
  });
});

describe('settleCaveProduction / applyTimeTick：洞府时间结算', () => {
  const FARM_MICRO_PER_SERVANT = facilityOutputMicroPerSecond(getFacilityConfig('farm'));
  const FOOD_MICRO_PER_SERVANT = facilityFoodMicroPerSecond(getFacilityConfig('forest'));
  const FOREST_MICRO_PER_SERVANT = facilityOutputMicroPerSecond(getFacilityConfig('forest'));
  const VEIN_MICRO_PER_SERVANT = facilityOutputMicroPerSecond(getFacilityConfig('vein'));

  it('均衡预设运转：整数秒产出精确无舍入', () => {
    const state = applyCavePreset(makeState(), 'balanced').nextState;
    const { summary, nextState } = applyTimeTick(state, 3600);
    // 灵粮净产 4×691200 − 6×345600 = 691,200 微/秒
    expect(summary.resourcesGainedMicro.food).toBe(
      (4 * FARM_MICRO_PER_SERVANT - 6 * FOOD_MICRO_PER_SERVANT) * 3600,
    );
    expect(summary.resourcesGainedMicro.wood).toBe(2 * FOREST_MICRO_PER_SERVANT * 3600);
    expect(summary.resourcesGainedMicro.rawOre).toBe(1 * VEIN_MICRO_PER_SERVANT * 3600);
    expect(summary.caveHalted).toBe(false);
    expect(nextState.resources.food).toBe(summary.resourcesGainedMicro.food);
    // 灵气同步入账：一级聚灵阵 4/秒
    expect(summary.qiGained).toBe(4 * 3600);
    expect(nextState.spiritQi).toBe(4 * 3600);
  });

  it('聚灵阵灵气封顶：满池后溢出封存，状态跨分批一致', () => {
    // 一级池容量 200000：预置 199999，3600 秒产 14400 → 截断至满池
    const state = makeState({ spiritQi: 199999 });
    const { nextState, summary } = applyTimeTick(state, 3600);
    expect(summary.qiCapped).toBe(true);
    expect(summary.qiGained).toBe(1);
    expect(nextState.spiritQi).toBe(200000);

    // 分批 1800+1800 与整批 3600 结束状态一致
    const batchedFirst = applyTimeTick(makeState({ spiritQi: 199999 }), 1800);
    const batchedSecond = applyTimeTick(batchedFirst.nextState, 1800);
    expect(batchedSecond.nextState.spiritQi).toBe(200000);
    expect(batchedSecond.nextState.spiritQi).toBe(nextState.spiritQi);
  });

  it('衰朽压制下灵气吸收同步降至 25%（GDD §2.4）', () => {
    const state = makeState({ age: 90 }); // 已过寿元上限 80
    const { summary, nextState } = applyTimeTick(state, 3600);
    expect(summary.isDecaying).toBe(true);
    expect(summary.qiGained).toBe(1 * 3600); // 4 × 0.25 = 1/秒
    expect(nextState.spiritQi).toBe(3600);
  });

  it('灵粮净产出为负：存粮耗尽后非灵田停产，灵田独走', () => {
    // 灵田 0 人、林场 1 人：净消耗 345600 微/秒；存粮恰好 3600 秒
    const servants = servantsState({ forest: 1 });
    const state = {
      ...servants,
      resources: {
        ...servants.resources,
        food: FOOD_MICRO_PER_SERVANT * 3600,
      },
    };
    // 整批 7200 秒：前 3600 秒全速（产出木 6,912,000 微），后 3600 秒停产
    const { nextState, summary } = applyTimeTick(state, 7200);
    expect(summary.caveHalted).toBe(true);
    expect(summary.resourcesGainedMicro.wood).toBe(FOREST_MICRO_PER_SERVANT * 3600);
    expect(nextState.resources.wood).toBe(FOREST_MICRO_PER_SERVANT * 3600);
    expect(nextState.resources.food).toBe(0); // 存粮耗尽，灵田无人补粮

    // 分批 3600+3600 与整批 7200 的最终资源状态严格一致
    const first = applyTimeTick(state, 3600);
    const second = applyTimeTick(first.nextState, 3600);
    expect(second.nextState.resources).toEqual(nextState.resources);
  });

  it('存粮为零且净产出为负：立即停产（农场独走语义）', () => {
    const state = servantsState({ forest: 2 }); // 无灵田、无存粮
    const { summary, nextState } = applyTimeTick(state, 3600);
    expect(summary.caveHalted).toBe(true);
    expect(summary.resourcesGainedMicro.wood).toBe(0);
    expect(nextState.resources.wood).toBe(0);
    expect(summary.resourcesGainedMicro.food).toBe(0);
  });

  it('无灵仆：无任何产出，灵气照常入账', () => {
    const state = makeState();
    const { summary, nextState } = applyTimeTick(state, 60);
    expect(summary.resourcesGainedMicro.food).toBe(0);
    expect(summary.resourcesGainedMicro.wood).toBe(0);
    expect(summary.caveHalted).toBe(false);
    expect(summary.qiGained).toBe(4 * 60);
    expect(nextState.resources).toEqual(state.resources);
  });

  it('settleCaveProduction 为纯函数：不修改入参', () => {
    const state = deepFreeze(
      applyCavePreset(makeState(), 'balanced').nextState,
    );
    const settlement = settleCaveProduction(state, 3600);
    expect(settlement.resourcesAfter.food).toBeGreaterThan(0);
    expect(settlement.halted).toBe(false);
  });
});

describe('洞府停产/恢复语义（复审 B1：结果不依赖 tick 划分）', () => {
  const FARM_MICRO = facilityOutputMicroPerSecond(getFacilityConfig('farm'));
  const FOOD_MICRO = facilityFoodMicroPerSecond(getFacilityConfig('forest'));
  const FOREST_MICRO = facilityOutputMicroPerSecond(getFacilityConfig('forest'));

  /** 复审反例初态：灵田 1 人、林场 3 人、存粮 0（净亏 345,600 微/秒） */
  function reviewReproState(): PlayerState {
    return servantsState({ farm: 1, forest: 3 });
  }

  it('复审 B1 反例：一次 10 秒 === 十次 1 秒（含停产标志，逐资源严格相等）', () => {
    const whole = applyTimeTick(reviewReproState(), 10);
    let state = reviewReproState();
    let summaryFood = 0;
    for (let i = 0; i < 10; i += 1) {
      const tick = applyTimeTick(state, 1);
      summaryFood += tick.summary.resourcesGainedMicro.food;
      state = tick.nextState;
    }
    // 单批：耗尽事件在 t=0，整段灵田独走；分批：首个 1 秒触发事件后持续停产
    expect(whole.summary.resourcesGainedMicro.food).toBe(FARM_MICRO * 10);
    expect(whole.nextState.resources.food).toBe(FARM_MICRO * 10);
    expect(state.resources).toEqual(whole.nextState.resources);
    expect(summaryFood).toBe(whole.summary.resourcesGainedMicro.food);
    expect(state.caveHalted).toBe(true);
    expect(whole.nextState.caveHalted).toBe(true);
    expect(whole.summary.caveHalted).toBe(true);
    // 林场全程停产
    expect(whole.nextState.resources.wood).toBe(0);
    expect(state.resources.wood).toBe(0);
  });

  it('停产为持续状态：调整人力前灵田独走、林场零产出', () => {
    const halted = { ...reviewReproState(), caveHalted: true };
    const { nextState, summary } = applyTimeTick(halted, 3600);
    expect(summary.resourcesGainedMicro.food).toBe(FARM_MICRO * 3600);
    expect(summary.resourcesGainedMicro.wood).toBe(0);
    expect(nextState.caveHalted).toBe(true);
    expect(nextState.resources.wood).toBe(0);
  });

  it('一键配平 / 预设解除停产，下一 tick 恢复全速', () => {
    const halted = { ...reviewReproState(), caveHalted: true };
    const balanced = applyCavePreset(halted, 'balanced');
    expect(balanced.nextState.caveHalted).toBe(false);
    const resumed = applyTimeTick(balanced.nextState, 3600);
    expect(resumed.summary.caveHalted).toBe(false);
    expect(resumed.summary.resourcesGainedMicro.wood).toBeGreaterThan(0);

    const viaAuto = autoBalanceFood(halted);
    expect(viaAuto.nextState.caveHalted).toBe(false);
    expect(getFoodNetMicroPerSecond(viaAuto.nextState)).toBeGreaterThanOrEqual(0);
  });

  it('手动分配的恢复语义：净产出 ≥ 0 解除停产，仍为负则保持停产', () => {
    const halted = { ...reviewReproState(), caveHalted: true };
    // 削减林场至 1 人：净产出 691200 − 345600 ≥ 0 → 恢复
    const fixed = assignServants(halted, 'forest', 1);
    expect(fixed.ok).toBe(true);
    expect(fixed.nextState.caveHalted).toBe(false);
    // 反向增加林场至 4 人：仍为负 → 保持停产
    const worse = assignServants(halted, 'forest', 4);
    expect(worse.ok).toBe(true);
    expect(worse.nextState.caveHalted).toBe(true);
  });

  it('存粮恰好耗尽（事件落在整 tick 边界）：分批与整批最终状态一致', () => {
    // 灵田 0 人、林场 1 人：存粮恰好 3600 秒耗尽
    const base = servantsState({ forest: 1 });
    const state = { ...base, resources: { ...base.resources, food: FOOD_MICRO * 3600 } };
    const whole = applyTimeTick(state, 7200);
    const splits: number[][] = [[3600, 3600], [1800, 1800, 3600]];
    for (const split of splits) {
      let current = state;
      for (const seconds of split) {
        current = applyTimeTick(current, seconds).nextState;
      }
      expect(current.resources).toEqual(whole.nextState.resources);
      expect(current.caveHalted).toBe(whole.nextState.caveHalted);
    }
    expect(whole.nextState.caveHalted).toBe(true);
    expect(whole.nextState.resources.wood).toBe(FOREST_MICRO * 3600);
    expect(whole.nextState.resources.food).toBe(0);
  });

  it('净产出恰好为零：永不停产，分批与整批一致', () => {
    // 灵田 1 人（+691,200）对冲林场 2 人（−2×345,600）：净产出恰为 0
    const state = servantsState({ farm: 1, forest: 2 });
    const whole = applyTimeTick(state, 7200);
    expect(whole.summary.caveHalted).toBe(false);
    expect(whole.nextState.caveHalted).toBe(false);
    expect(whole.summary.resourcesGainedMicro.food).toBe(0);
    let current = state;
    for (const seconds of [1800, 5400]) {
      current = applyTimeTick(current, seconds).nextState;
    }
    expect(current.resources).toEqual(whole.nextState.resources);
    expect(current.caveHalted).toBe(false);
  });

  it('无灵田且存粮为 0：立即停产且存粮保持归零，分批与整批一致', () => {
    const state = servantsState({ forest: 2 });
    const whole = applyTimeTick(state, 7200);
    expect(whole.summary.caveHalted).toBe(true);
    expect(whole.nextState.resources.food).toBe(0);
    expect(whole.nextState.resources.wood).toBe(0);
    let current = state;
    for (let i = 0; i < 12; i += 1) {
      current = applyTimeTick(current, 600).nextState;
    }
    expect(current.resources).toEqual(whole.nextState.resources);
    expect(current.caveHalted).toBe(true);
  });
});

describe('中途耗尽的精确有理数结算（复审 R1：半微舍入不随分批漂移）', () => {
  /** 复审反例配置：灵田 1 + 林场 3 + 矿场 3（亏速 1,382,400 微/秒） */
  function reproState(foodMicro: number): PlayerState {
    const state = servantsState({ farm: 1, forest: 3, mine: 3 });
    return { ...state, resources: { ...state.resources, food: foodMicro } };
  }

  const SPLITS: Array<number[]> = [[10], [3, 7], Array<number>(10).fill(1)];

  function runSplit(initial: PlayerState, seconds: number[]): PlayerState {
    let current = initial;
    for (const t of seconds) {
      current = applyTimeTick(current, t).nextState;
    }
    return current;
  }

  it('复审反例一（存粮 1,000,001 微）：10s、[3,7]、10×1s 逐微严格相等', () => {
    const whole = runSplit(reproState(1_000_001), [10]);
    // 精确期望：wood/iron = round(5,760 × 1,000,001 / 1,382,400) = 4,167
    // food = round(691,200 × (13,824,000 − 1,000,001) / 1,382,400) = round(6,411,999.5) → 半值向上 6,412,000
    expect(whole.resources.wood).toBe(4167);
    expect(whole.resources.iron).toBe(4167);
    expect(whole.resources.food).toBe(6_412_000);
    expect(whole.caveHalted).toBe(true);
    for (const split of SPLITS) {
      const result = runSplit(reproState(1_000_001), split);
      expect(result.resources).toEqual(whole.resources);
      expect(result.caveHalted).toBe(whole.caveHalted);
    }
  });

  it('复审反例二（存粮 1,234,567 微）：10s 与 [3,7] 结果一致（半值向上）', () => {
    const whole = runSplit(reproState(1_234_567), [10]);
    // food = round((13,824,000 − 1,234,567) / 2) = round(6,294,716.5) → 6,294,717
    // wood/iron = round(1,234,567 / 240) = 5,144
    expect(whole.resources.food).toBe(6_294_717);
    expect(whole.resources.wood).toBe(5144);
    expect(whole.resources.iron).toBe(5144);
    for (const split of SPLITS) {
      const result = runSplit(reproState(1_234_567), split);
      expect(result.resources).toEqual(whole.resources);
      expect(result.caveHalted).toBe(whole.caveHalted);
    }
  });

  it('合法组合抽样矩阵：设施 × 存粮 × 分批全等（含事件内/边界/恰好耗尽）', () => {
    const stocks = [
      0,
      1,
      2,
      554_399,
      1_000_001,
      1_234_567,
      1_382_400, // 恰好 1 秒耗尽
      4_147_200, // 恰好 3 秒耗尽
      13_824_000, // 恰好覆盖整批（不触发停产）
    ];
    let compared = 0;
    for (let farm = 0; farm <= 3; farm += 1) {
      for (let forest = 0; forest <= 4; forest += 1) {
        for (let mine = 0; mine <= 3; mine += 1) {
          if (farm + forest + mine > 10) continue;
          for (const stock of stocks) {
            const initial = reproServants(farm, forest, mine, stock);
            const whole = runSplit(initial, [10]);
            for (const split of SPLITS) {
              const result = runSplit(reproServants(farm, forest, mine, stock), split);
              expect(result.resources).toEqual(whole.resources);
              expect(result.caveHalted).toBe(whole.caveHalted);
              compared += 1;
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(700); // 矩阵确实覆盖了组合空间
  });

  it('毫秒小数秒按契约先经累计器：100×100ms 与一次 1s 的完整状态相等', () => {
    const initial = applyCavePreset(servantsState({}), 'balanced').nextState;
    // 100 次 100ms → 累计器攒满 10 秒 → 引擎一次入账
    let pendingMs = 0;
    let accumulated = 0;
    for (let i = 0; i < 100; i += 1) {
      const split = accumulateWholeSeconds(pendingMs, 100);
      pendingMs = split.pendingMilliseconds;
      accumulated += split.wholeSeconds;
    }
    expect(accumulated).toBe(10);
    expect(pendingMs).toBe(0);
    const viaAccumulator = applyTimeTick(initial, accumulated).nextState;
    const direct = applyTimeTick(initial, 10).nextState;
    expect(viaAccumulator).toEqual(direct);
  });
});

/** 矩阵测试用：直接构造灵仆与存粮（避免复用反例函数名造成歧义） */
function reproServants(farm: number, forest: number, mine: number, foodMicro: number): PlayerState {
  const state = servantsState({ farm, forest, mine });
  return { ...state, resources: { ...state.resources, food: foodMicro } };
}
