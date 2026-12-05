import { getCaveV2Upgrade } from './caveV2';
import { getCaveServantTotal } from './qiV2';
import { QI_V2, CAVE_STORAGE, caveV2StaffCap, caveV2Output, caveV2Wage } from './qiV2Config';
import { QI_ECONOMY } from './qiConfig';
import { creditResourceMicro, materialCostPlan } from './qiEconomy';
/**
 * 洞府经营引擎（Ticket 1.2，GDD §4）。
 *
 * - 五大设施：灵田产灵粮（维持其余四设施运转）、林场产灵木、矿场产玄铁、
 *   药园产灵草、灵脉产原石；设施靠灵仆运转，非灵田设施消耗灵粮；
 * - 灵粮净产出为负且存粮耗尽时，除灵田外其余设施停产
 *   （结算按存粮耗尽时刻分段，遵循统一精度契约）；
 * - 原石精炼：基础转化灵石，5%–8% 概率切出极品灵髓折高额灵石（确定性 PRNG）。
 *
 * 红线：数据驱动（cave.json 加载即校验并深冻结）、无副作用、
 * 资源以整数微单位记账（1 单位 = RESOURCE_MICROS_PER_UNIT 微），
 * 每秒产出 = 每年产量 × 8 微，整数秒下精确无舍入。
 */

import caveFile from '../config/cave.json';
import {
  deepFreeze,
  expectArray,
  expectNonNegativeInt,
  expectPositiveInt,
  expectRecord,
  expectString,
  expectUnitInterval,
  makeFail,
  type Fail,
} from './configValidate';
import { isValidRngKeyPart, keyedUniform, RNG_KEY_PART_MAX } from './prng';
import { RESOURCE_MICROS_PER_UNIT, unitsToMicros } from './precision';
import { clonePlayerState } from './state';
import type { CaveFacilityId, PlayerState, ResourceId } from '../types/player';

// ---------------------------------------------------------------------------
// 配置类型与校验
// ---------------------------------------------------------------------------

const FACILITY_IDS: readonly CaveFacilityId[] = ['farm', 'forest', 'mine', 'garden', 'vein'];
const PRESET_IDS: readonly string[] = ['balanced', 'array_focus', 'herb_focus'];

/** 材料型资源（设施升级与聚灵阵消耗） */
export type MaterialResourceId = 'wood' | 'iron' | 'herb';

export interface FacilityUpgradeCostConfig {
  readonly level: number;
  readonly cost: Readonly<Partial<Record<MaterialResourceId, number>>>;
}

export interface CaveFacilityConfig {
  readonly id: CaveFacilityId;
  readonly name: string;
  readonly description: string;
  readonly output: ResourceId;
  /** 每灵仆每年产出（单位资源；×8 转为每秒微收益） */
  readonly perServantPerYear: number;
  /** 每灵仆每年消耗灵粮（单位；灵田恒为 0） */
  readonly foodConsumptionPerServantPerYear: number;
  readonly maxServants: number;
  /** 设施升级材料（保留给洞府升级 Ticket，校验结构） */
  readonly upgradeCosts: readonly FacilityUpgradeCostConfig[];
}

export interface CavePresetConfig {
  readonly id: string;
  readonly name: string;
  readonly servants: Readonly<Record<CaveFacilityId, number>>;
}

export interface RefinementConfig {
  /** 每颗原石精炼的基础灵石产出 */
  readonly rawOreToSpiritStone: number;
  /** 切出极品灵髓概率（GDD：5%–8%） */
  readonly marrowChance: number;
  /** 每颗极品灵髓折算灵石 */
  readonly marrowValue: number;
}

export interface CaveFileShape {
  readonly levelOutputMultipliers: readonly number[];
  readonly servants: { readonly totalMax: number };
  readonly facilities: readonly CaveFacilityConfig[];
  readonly presets: readonly CavePresetConfig[];
  readonly refinement: RefinementConfig;
}

function expectFacilityId(value: unknown, where: string, fail: Fail): CaveFacilityId {
  const str = expectString(value, where, fail);
  if (!FACILITY_IDS.includes(str as CaveFacilityId)) {
    fail(`${where} 必须属于设施集合 ${FACILITY_IDS.join('/')}`);
  }
  return str as CaveFacilityId;
}

/** 灵田产灵粮且不耗粮；其余四设施各产其资源且必须耗粮（GDD §4.1） */
const EXPECTED_OUTPUT: Readonly<Record<CaveFacilityId, ResourceId>> = {
  farm: 'food',
  forest: 'wood',
  mine: 'iron',
  garden: 'herb',
  vein: 'rawOre',
};

/**
 * 校验 cave.json：设施集合与产出映射、产率正整数、灵田免耗粮、
 * 预设方案不超员且灵粮净产出 ≥ 0、精炼参数合法。非法配置抛错。
 */
export function validateCaveFile(raw: unknown): CaveFileShape {
  const fail = makeFail('cave.json');
  const file = expectRecord(raw, '文件根', fail);

  const levelOutputMultipliers = expectArray(
    file.levelOutputMultipliers,
    'levelOutputMultipliers',
    fail,
  ).map((v) => expectPositiveInt(v, 'levelOutputMultiplier', fail));
  if (levelOutputMultipliers[0] !== 1) fail('初始倍率必须为1');
  // —— 灵仆总量上限 ——
  const servantsRaw = expectRecord(file.servants, 'servants', fail);
  const totalMax = expectPositiveInt(servantsRaw.totalMax, 'servants.totalMax', fail);

  // —— 五大设施 ——
  const rawFacilities = expectArray(file.facilities, 'facilities', fail);
  const facilities: CaveFacilityConfig[] = rawFacilities.map((rawFacility, index) => {
    const f = expectRecord(rawFacility, `facilities[${index}]`, fail);
    const id = expectFacilityId(f.id, `facilities[${index}].id`, fail);
    const name = expectString(f.name, `facilities[${index}].name`, fail);
    const description = expectString(f.description, `facilities[${index}].description`, fail);
    const outputRaw = expectString(f.output, `facilities[${index}].output`, fail);
    if (outputRaw !== EXPECTED_OUTPUT[id]) {
      fail(`facilities[${index}]（${name}）产出必须为 ${EXPECTED_OUTPUT[id]}`);
    }
    const perServantPerYear = expectPositiveInt(
      f.perServantPerYear,
      `facilities[${index}].perServantPerYear`,
      fail,
    );
    const foodConsumption =
      id === 'farm'
        ? expectNonNegativeInt(
            f.foodConsumptionPerServantPerYear,
            `facilities[${index}].foodConsumptionPerServantPerYear`,
            fail,
          )
        : expectPositiveInt(
            f.foodConsumptionPerServantPerYear,
            `facilities[${index}].foodConsumptionPerServantPerYear`,
            fail,
          );
    if (id === 'farm' && foodConsumption !== 0) {
      fail('灵田不得消耗灵粮（其职责为供养其余设施）');
    }
    const maxServants = expectPositiveInt(f.maxServants, `facilities[${index}].maxServants`, fail);
    if (maxServants > totalMax) {
      fail(`facilities[${index}].maxServants 不得超过灵仆总量上限`);
    }

    // 设施升级材料（保留给后续 Ticket，仅校验结构）
    const rawUpgradeCosts = expectArray(
      f.upgradeCosts,
      `facilities[${index}].upgradeCosts`,
      fail,
    );
    const upgradeCosts: FacilityUpgradeCostConfig[] = rawUpgradeCosts.map(
      (rawCost, costIndex) => {
        const c = expectRecord(
          rawCost,
          `facilities[${index}].upgradeCosts[${costIndex}]`,
          fail,
        );
        const level = expectPositiveInt(
          c.level,
          `facilities[${index}].upgradeCosts[${costIndex}].level`,
          fail,
        );
        if (level !== costIndex + 2) {
          fail(
            `facilities[${index}].upgradeCosts[${costIndex}].level 必须为 ${costIndex + 2}（从 2 级连续）`,
          );
        }
        const costRecord = expectRecord(
          c.cost,
          `facilities[${index}].upgradeCosts[${costIndex}].cost`,
          fail,
        );
        const cost: Partial<Record<MaterialResourceId, number>> = {};
        let hasMaterial = false;
        for (const material of ['wood', 'iron', 'herb'] as const) {
          if (costRecord[material] !== undefined) {
            cost[material] = expectPositiveInt(
              costRecord[material],
              `facilities[${index}].upgradeCosts[${costIndex}].cost.${material}`,
              fail,
            );
            hasMaterial = true;
          }
        }
        if (!hasMaterial)
          fail(`facilities[${index}].upgradeCosts[${costIndex}].cost 至少需要一种材料`);
        return { level, cost };
      },
    );

    if (upgradeCosts.length + 1 !== levelOutputMultipliers.length)
      fail('升级成本与等级倍率数量必须一致');
    return {
      id,
      name,
      description,
      output: EXPECTED_OUTPUT[id],
      perServantPerYear,
      foodConsumptionPerServantPerYear: foodConsumption,
      maxServants,
      upgradeCosts,
    };
  });
  if (facilities.map((f) => f.id).join('/') !== FACILITY_IDS.join('/')) {
    fail(`facilities 集合或顺序必须为 ${FACILITY_IDS.join('/')}`);
  }

  // —— 预设方案：不超员、各设施数合法、灵粮净产出 ≥ 0 ——
  const rawPresets = expectArray(file.presets, 'presets', fail);
  const presets: CavePresetConfig[] = rawPresets.map((rawPreset, index) => {
    const p = expectRecord(rawPreset, `presets[${index}]`, fail);
    const id = expectString(p.id, `presets[${index}].id`, fail);
    const name = expectString(p.name, `presets[${index}].name`, fail);
    const servantsRawPreset = expectRecord(p.servants, `presets[${index}].servants`, fail);
    const servants = {} as Record<CaveFacilityId, number>;
    let total = 0;
    let foodNet = 0;
    for (const facility of facilities) {
      const count = expectNonNegativeInt(
        servantsRawPreset[facility.id],
        `presets[${index}].servants.${facility.id}`,
        fail,
      );
      if (count > facility.maxServants) {
        fail(`presets[${index}].servants.${facility.id} 超过设施上限 ${facility.maxServants}`);
      }
      servants[facility.id] = count;
      total += count;
      foodNet +=
        facility.id === 'farm'
          ? count * facility.perServantPerYear
          : -count * facility.foodConsumptionPerServantPerYear;
    }
    if (total > totalMax) {
      fail(`presets[${index}]（${name}）灵仆总数 ${total} 超过上限 ${totalMax}`);
    }
    if (foodNet < 0) {
      fail(`presets[${index}]（${name}）灵粮净产出为负：预设方案必须自动配平灵粮`);
    }
    return { id, name, servants };
  });
  if (presets.map((p) => p.id).join('/') !== PRESET_IDS.join('/')) {
    fail(`presets 集合或顺序必须为 ${PRESET_IDS.join('/')}`);
  }

  // —— 原石精炼 ——
  const refinementRaw = expectRecord(file.refinement, 'refinement', fail);
  const refinement: RefinementConfig = {
    rawOreToSpiritStone: expectPositiveInt(
      refinementRaw.rawOreToSpiritStone,
      'refinement.rawOreToSpiritStone',
      fail,
    ),
    marrowChance: expectUnitInterval(refinementRaw.marrowChance, 'refinement.marrowChance', fail),
    marrowValue: expectPositiveInt(refinementRaw.marrowValue, 'refinement.marrowValue', fail),
  };

  return deepFreeze({
    levelOutputMultipliers,
    servants: { totalMax },
    facilities,
    presets,
    refinement,
  });
}

const VALIDATED: CaveFileShape = validateCaveFile(caveFile);

/** 洞府设施配置（灵田/林场/矿场/药园/灵脉，canonical 顺序） */
export const CAVE_FACILITIES: readonly CaveFacilityConfig[] = VALIDATED.facilities;
/** 灵仆总量上限 */
export const CAVE_SERVANTS_TOTAL_MAX: number = VALIDATED.servants.totalMax;
/** 3 套经营预设（均衡发展/猛冲聚灵/全速采药，均已校验灵粮非负） */
export const CAVE_PRESETS: readonly CavePresetConfig[] = VALIDATED.presets;
/** 原石精炼参数 */
export const REFINEMENT_CONFIG: RefinementConfig = VALIDATED.refinement;

export function getFacilityConfig(id: CaveFacilityId): CaveFacilityConfig {
  const facility = CAVE_FACILITIES.find((f) => f.id === id);
  if (!facility) {
    throw new Error(`[shared/cave] 未知的洞府设施：${id}`);
  }
  return facility;
}

export function getCavePreset(id: string): CavePresetConfig | undefined {
  return CAVE_PRESETS.find((p) => p.id === id);
}

/** 某设施每灵仆每秒产出的微资源数（每年产量 × 8 微/秒网格） */
export function facilityMaxLevel(facility: CaveFacilityConfig, rules?: PlayerState['qiEconomyRulesVersion']) {
  if (rules === 2) return CAVE_STORAGE.maxLevel;
  return rules && isMaterialFacility(facility.id) ? QI_ECONOMY.facilities.levels.length : facility.upgradeCosts.length + 1;
}
function isMaterialFacility(id: CaveFacilityId) {
  return id === 'forest' || id === 'mine' || id === 'garden';
}
export function facilityOutputMicroPerSecond(facility: CaveFacilityConfig, level = 1, rules?: PlayerState['qiEconomyRulesVersion']): number {
  if (rules === 2) return unitsToMicros(QI_V2.cave.output) / 10;
  if (rules && isMaterialFacility(facility.id))
    return unitsToMicros(QI_ECONOMY.facilities.levels[level - 1].outputPerWorkerPerHour) / 3600;
  const multiplier = VALIDATED.levelOutputMultipliers[level - 1];
  if (multiplier === undefined) throw new Error('非法设施等级');
  return facility.perServantPerYear * 8 * multiplier;
}

/** 某设施每灵仆每秒消耗的微灵粮数 */
export function facilityFoodMicroPerSecond(facility: CaveFacilityConfig): number {
  return facility.foodConsumptionPerServantPerYear * 8;
}

// ---------------------------------------------------------------------------
// 引擎函数
// ---------------------------------------------------------------------------

export type CaveActionReason =
  | 'unknown_facility'
  | 'invalid_count' // 非法目标数量
  | 'facility_overflow' // 超过单设施灵仆上限
  | 'servants_exhausted' // 超过灵仆总量上限
  | 'unknown_preset' // 未知预设方案
  | 'insufficient_raw_ore' // 原石不足
  | 'invalid_rng_params' // 随机参数非法
  | 'nonce_range_overflow'; // nonce 区间越界

export interface AssignServantsResult {
  ok: boolean;
  /** 校验拒绝时为入参原引用（未修改、未克隆） */
  nextState: PlayerState;
  reason?: CaveActionReason;
  detail?: {
    facility: CaveFacilityId;
    servantsBefore: number;
    servantsAfter: number;
    totalServants: number;
  };
}

/**
 * 分配灵仆到指定设施（count 为该设施的**目标总数**）：
 * 校验单设施上限与灵仆总量上限；灵粮是否配平不做强制
 * （玩家自由调配，autoBalanceFood 提供一键保底方案）。
 */
/** 单设施驻守上限：灵气经济 V2 按设施等级扩容，旧规则沿用固定上限。 */
export function facilityStaffCap(state: PlayerState, facility: CaveFacilityId): number {
  return state.qiV2 ? caveV2StaffCap(state, facility) : getFacilityConfig(facility).maxServants;
}

export function assignServants(
  state: PlayerState,
  facility: CaveFacilityId,
  count: number,
): AssignServantsResult {
  if (!FACILITY_IDS.includes(facility)) {
    return { ok: false, nextState: state, reason: 'unknown_facility' };
  }
  if (!Number.isInteger(count) || count < 0) {
    return { ok: false, nextState: state, reason: 'invalid_count' };
  }
  if (count > facilityStaffCap(state, facility)) {
    return { ok: false, nextState: state, reason: 'facility_overflow' };
  }
  const otherTotal = FACILITY_IDS.filter((id) => id !== facility).reduce(
    (sum, id) => sum + state.caveServants[id],
    0,
  );
  if (otherTotal + count > getCaveServantTotal(state)) {
    return { ok: false, nextState: state, reason: 'servants_exhausted' };
  }

  const servantsBefore = state.caveServants[facility];
  const next = clonePlayerState(state);
  next.caveServants = { ...next.caveServants, [facility]: count };
  // 复审 B1 恢复规则：调整人力使灵粮净产出 ≥ 0 时解除停产（GDD §4.1）
  if (!next.qiV2 && getFoodNetMicroPerSecond(next) >= 0) {
    next.caveHalted = false;
  }
  return {
    ok: true,
    nextState: next,
    detail: {
      facility,
      servantsBefore,
      servantsAfter: count,
      totalServants: otherTotal + count,
    },
  };
}

/** 灵粮净产速（微/秒）：灵田产出减去非灵田设施消耗 */
export function getFoodNetMicroPerSecond(state: PlayerState): number {
  if (state.qiV2) return unitsToMicros(Object.keys(QI_V2.cave.facilities).reduce((sum,id) =>
    sum + state.caveServants[id as CaveFacilityId] * (id === 'farm' ? caveV2Output(state,'farm') : -caveV2Wage(state,id as CaveFacilityId)),0))/10;
  let net = 0;
  for (const facility of CAVE_FACILITIES) {
    const servants = state.caveServants[facility.id];
    net +=
      facility.id === 'farm'
        ? servants * facilityOutputMicroPerSecond(facility, state.caveFacilityLevels[facility.id], state.qiEconomyRulesVersion)
        : -servants * facilityFoodMicroPerSecond(facility);
  }
  return net;
}

export interface AutoBalanceFoodResult {
  ok: boolean;
  nextState: PlayerState;
  detail?: {
    servantsBefore: Readonly<Record<CaveFacilityId, number>>;
    servantsAfter: Readonly<Record<CaveFacilityId, number>>;
    foodNetMicroPerSecond: number;
  };
}

/**
 * 一键配平灵粮（GDD §4.1）：保留当前非灵田设施的人力分配，
 * 把灵田灵仆压到「刚好满足灵粮净产出 ≥ 0」的最小数；
 * 若总人数超限，从人力最多的非灵田设施逐个削减（同数取后者，确定性），
 * 直到可配平为止。全程整数运算，无舍入。
 */
export function autoBalanceFood(state: PlayerState): AutoBalanceFoodResult {
  const farm = getFacilityConfig('farm');
  const nonFarmIds = FACILITY_IDS.filter((id) => id !== 'farm');
  const servants = { ...state.caveServants };

  const farmMicro = state.qiV2 ? caveV2Output(state,'farm') : facilityOutputMicroPerSecond(farm, state.caveFacilityLevels.farm);
  const wage = (id: CaveFacilityId) => state.qiV2 ? caveV2Wage(state,id) : facilityFoodMicroPerSecond(getFacilityConfig(id));
  const total = getCaveServantTotal(state);
  const farmLimit = facilityStaffCap(state, 'farm');
  const trimNonFarm = (): void => {
    // 削减人力最多的非灵田设施；并列时取 canonical 顺序靠后者（确定性）
    let target = nonFarmIds[0];
    for (const id of nonFarmIds) {
      if (servants[id] >= servants[target]) target = id;
    }
    servants[target] -= 1;
  };

  let nonFarmTotal = nonFarmIds.reduce((sum, id) => sum + servants[id], 0);
  let farmNeeded = 0;
  if (farmMicro > 0) {
    for (;;) {
      let consumeMicro = 0;
      for (const id of nonFarmIds) {
        consumeMicro += servants[id] * wage(id);
      }
      farmNeeded = Math.ceil(consumeMicro / farmMicro);
      const overTotal = farmNeeded + nonFarmTotal > total;
      const overFacility = farmNeeded > farmLimit;
      if (!overTotal && !overFacility) break;
      if (nonFarmTotal === 0) break; // 已无可削减，farmNeeded 必为 0
      trimNonFarm();
      nonFarmTotal -= 1;
    }
  }
  servants.farm = farmNeeded;

  const next = clonePlayerState(state);
  next.caveServants = servants;
  // 配平结果保证净产出 ≥ 0：解除停产（复审 B1 恢复规则）
  if (!next.qiV2) next.caveHalted = false;
  return {
    ok: true,
    nextState: next,
    detail: {
      servantsBefore: { ...state.caveServants },
      servantsAfter: { ...servants },
      foodNetMicroPerSecond: getFoodNetMicroPerSecond(next),
    },
  };
}

export type CavePresetId = 'balanced' | 'array_focus' | 'herb_focus';

export interface ApplyCavePresetResult {
  ok: boolean;
  nextState: PlayerState;
  reason?: CaveActionReason;
  detail?: {
    presetId: string;
    presetName: string;
    servants: Readonly<Record<CaveFacilityId, number>>;
    foodNetMicroPerSecond: number;
  };
}

/**
 * 应用经营预设（GDD §4.1）：均衡发展 / 猛冲聚灵 / 全速采药。
 * 预设已在配置校验中强制「不超员 + 灵粮净产出 ≥ 0」。
 */
export function applyCavePreset(state: PlayerState, presetType: string): ApplyCavePresetResult {
  const preset = getCavePreset(presetType);
  if (!preset) {
    return { ok: false, nextState: state, reason: 'unknown_preset' };
  }
  const next = clonePlayerState(state);
  const v2Presets = {
    balanced: QI_V2.cave.initialAssignments,
    array_focus: { farm:8,forest:0,mine:1,garden:1,vein:0 },
    herb_focus: { farm:8,forest:0,mine:0,garden:2,vein:0 },
  };
  next.caveServants = { ...(state.qiV2 ? v2Presets[preset.id as CavePresetId] : preset.servants) };
  // 预设已校验灵粮净产出 ≥ 0：应用即解除停产（复审 B1 恢复规则）
  if (!next.qiV2) next.caveHalted = false;
  return {
    ok: true,
    nextState: next,
    detail: {
      presetId: preset.id,
      presetName: preset.name,
      servants: { ...preset.servants },
      foodNetMicroPerSecond: getFoodNetMicroPerSecond(next),
    },
  };
}

export interface RefineRawOreResult {
  ok: boolean;
  nextState: PlayerState;
  reason?: CaveActionReason;
  detail?: {
    rawOreConsumed: number;
    marrowCount: number;
    spiritStonesFromOre: number;
    spiritStonesFromMarrow: number;
    spiritStonesGained: number;
  };
}

/**
 * 一键批量精炼原石（GDD §4.2）：每颗原石稳定转化为基础灵石，
 * 并以 marrowChance 概率切出极品灵髓折高额灵石。
 * 灵髓判定由 (keyLow, keyHigh, startNonce + i) 确定性派生，服务端可精确重放。
 */
export function refineRawOre(
  state: PlayerState,
  amount: number,
  keyLow: number,
  keyHigh: number,
  startNonce: number,
): RefineRawOreResult {
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, nextState: state, reason: 'insufficient_raw_ore' };
  }
  if (!isValidRngKeyPart(keyLow) || !isValidRngKeyPart(keyHigh) || !isValidRngKeyPart(startNonce)) {
    return { ok: false, nextState: state, reason: 'invalid_rng_params' };
  }
  if (startNonce + amount - 1 > RNG_KEY_PART_MAX) {
    return { ok: false, nextState: state, reason: 'nonce_range_overflow' };
  }
  const requiredMicro = unitsToMicros(amount);
  if (state.resources.rawOre < requiredMicro) {
    return { ok: false, nextState: state, reason: 'insufficient_raw_ore' };
  }

  let marrowCount = 0;
  for (let i = 0; i < amount; i += 1) {
    if (keyedUniform(keyLow, keyHigh, startNonce + i) < REFINEMENT_CONFIG.marrowChance) {
      marrowCount += 1;
    }
  }
  const stonesFromOre = Math.floor(amount * REFINEMENT_CONFIG.rawOreToSpiritStone);
  const stonesFromMarrow = Math.floor(marrowCount * REFINEMENT_CONFIG.marrowValue);

  const next = clonePlayerState(state);
  next.resources = { ...next.resources };
  next.resources.rawOre -= requiredMicro;
  next.resources.spiritStone += unitsToMicros(stonesFromOre + stonesFromMarrow);
  return {
    ok: true,
    nextState: next,
    detail: {
      rawOreConsumed: amount,
      marrowCount,
      spiritStonesFromOre: stonesFromOre,
      spiritStonesFromMarrow: stonesFromMarrow,
      spiritStonesGained: stonesFromOre + stonesFromMarrow,
    },
  };
}

// ---------------------------------------------------------------------------
// 时间结算（由 tickEngine 调用，纯函数）
// ---------------------------------------------------------------------------

export interface CaveSettlement {
  /** 结算后的资源存量（微单位，全新对象） */
  resourcesAfter: Record<ResourceId, number>;
  /** 本次结算各资源增量（微单位；food 可为负） */
  gainedMicro: Record<ResourceId, number>;
  lostMicro?: Partial<Record<ResourceId, number>>;
  /** 结算后的停产状态（停产为持续状态，恢复仅由洞府管理动作触发） */
  halted: boolean;
}

const ZERO_GAIN: Record<ResourceId, number> = {
  spiritStone: 0,
  food: 0,
  wood: 0,
  iron: 0,
  herb: 0,
  rawOre: 0,
};

/**
 * 精确有理数收益（复审 R1）：multiplier × numerator / denominator 的
 * 半值向上取整——BigInt 整数商余，零浮点运算。
 * 当存粮/亏速/时长均为整数时，事件收益是严格有理数；
 * 任何先除成浮点秒再运算的实现都会在半微边界随分批翻转舍入方向。
 * 入参均为非负安全整数；返回值 ≤ multiplier×numerator/denominator，
 * 转回 Number 前已确认处于安全整数范围。
 */
function exactRationalGain(numerator: number, multiplier: number, denominator: number): number {
  const num = BigInt(numerator) * BigInt(multiplier);
  const den = BigInt(denominator);
  // 半值向上：(2n + d) / (2d) 向下取整
  const rounded = (2n * num + den) / (2n * den);
  return Number(rounded);
}

/**
 * 结算 appliedSeconds（整数秒）内的洞府产出（复审 B1 + R1：全程精确整数/有理数）。
 *
 * - 净产出 ≥ 0：全设施运转，收益为精确整数乘法，无任何舍入；
 * - 净产出 < 0：「存粮触零」为确定性停产事件，事件时刻 = 存粮/亏速（有理数秒）。
 *   判断「存粮是否覆盖整批」用整数比较（存粮 ≥ 亏速×时长），杜绝浮点边界；
 *   事件落在批内时：
 *   · 非灵田事件收益 = rate × 存粮 / 亏速（精确有理数，半值向上取整）；
 *   · 事件后存粮 = 产速 × (亏速×时长 − 存粮) / 亏速（同上）。
 *   全程仅在事件 tick 内做一次确定性舍入，且
 *   round(X/D) + 整数 === round(X/D + 整数)，故任意合法分批（含 [3,7]、
 *   十个 [1]）与整批的最终资源与停产状态逐微恒等；
 * - 停产为持续状态：恢复仅由玩家洞府管理动作（分配/一键配平/预设）
 *   使净产出 ≥ 0 触发——GDD §4.1 规定「缺粮停产」与「一键配平」，
 *   本实现将「管理动作即使净产出非负即复产」定为实现约定（GDD 未逐字
 *   规定恢复时机），与配平闭环一致。
 */
export function settleCaveProduction(state: PlayerState, appliedSeconds: number): CaveSettlement {
  const gained: Record<ResourceId, number> = { ...ZERO_GAIN };
  const servants = state.caveServants;
  let halted = state.caveHalted;

  const farm = getFacilityConfig('farm');
  const farmRateMicro =
    servants.farm * facilityOutputMicroPerSecond(farm, state.caveFacilityLevels.farm);
  let consumeMicro = 0;
  for (const facility of CAVE_FACILITIES) {
    if (facility.id === 'farm') continue;
    consumeMicro += servants[facility.id] * facilityFoodMicroPerSecond(facility);
  }

  /** 全速段：各非灵田设施按秒精确产出（整数 × 整数秒，零舍入） */
  const collectNonFarm = (seconds: number): void => {
    for (const facility of CAVE_FACILITIES) {
      if (facility.id === 'farm') continue;
      const rateMicro =
        servants[facility.id] *
        facilityOutputMicroPerSecond(facility, state.caveFacilityLevels[facility.id], state.qiEconomyRulesVersion);
      if (rateMicro > 0) {
        gained[facility.output] += rateMicro * seconds;
      }
    }
  };

  if (state.qiEconomyRulesVersion && appliedSeconds === 0)
    return { resourcesAfter: { ...state.resources }, gainedMicro: gained, halted, lostMicro: {} };
  if (state.qiEconomyRulesVersion && !halted && state.resources.food < 0 && farmRateMicro < consumeMicro) {
    // Existing debt persists. With insufficient net supply, non-farm production pauses immediately.
    halted = true;
  }
  if (halted) {
    // 停产持续：仅灵田运转，灵粮只增不减，等待玩家调整人力
    gained.food = farmRateMicro * appliedSeconds;
  } else if (farmRateMicro >= consumeMicro) {
    // 净产出 ≥ 0：全速运转，精确无舍入
    gained.food = (farmRateMicro - consumeMicro) * appliedSeconds;
    collectNonFarm(appliedSeconds);
  } else {
    const deficitMicro = consumeMicro - farmRateMicro;
    // 整数比较：存粮是否覆盖整批（杜绝浮点边界判定）
    if (state.resources.food >= deficitMicro * appliedSeconds) {
      // 存粮足以覆盖整个 tick：全速运转，不触发停产
      gained.food = -(deficitMicro * appliedSeconds);
      collectNonFarm(appliedSeconds);
    } else {
      // 确定性停产事件落在批内：事件前窗口 = 存粮/亏速（有理数秒）
      for (const facility of CAVE_FACILITIES) {
        if (facility.id === 'farm') continue;
        const rateMicro =
          servants[facility.id] *
          facilityOutputMicroPerSecond(facility, state.caveFacilityLevels[facility.id], state.qiEconomyRulesVersion);
        if (rateMicro > 0) {
          gained[facility.output] = exactRationalGain(
            state.resources.food,
            rateMicro,
            deficitMicro,
          );
        }
      }
      // 事件后仅灵田运转：最终存粮 = 产速 × (亏速×时长 − 存粮) / 亏速
      const finalFood = exactRationalGain(
        deficitMicro * appliedSeconds - state.resources.food,
        farmRateMicro,
        deficitMicro,
      );
      gained.food = finalFood - state.resources.food;
      halted = true;
    }
  }

  const resourcesAfter: Record<ResourceId, number> = { ...state.resources };
  const lostMicro: Partial<Record<ResourceId, number>> = {};
  for (const key of Object.keys(gained) as ResourceId[]) {
    if (gained[key] <= 0) resourcesAfter[key] += gained[key];
    else {
      const { credited, lost } = creditResourceMicro(state, resourcesAfter, key, gained[key]);
      gained[key] = credited;
      if (lost > 0) lostMicro[key] = lost;
    }
  }
  return { resourcesAfter, gainedMicro: gained, halted, ...(state.qiEconomyRulesVersion && { lostMicro }) };
}

/** UI与实际扣费共享同一升级预览；升级不自动解除既有停产。 */
export function getFacilityUpgradePlan(state: PlayerState, id: CaveFacilityId) {
  if (state.qiV2) return getCaveV2Upgrade(state,id);
  const facility = getFacilityConfig(id),
    level = state.caveFacilityLevels[id];
  const newMaterialFacility = state.qiEconomyRulesVersion && isMaterialFacility(id);
  const newCost = newMaterialFacility ? QI_ECONOMY.facilities.levels[level - 1].nextUpgradeCostProvisional : null;
  const upgrade = newMaterialFacility
    ? newCost ? { level: level + 1, cost: newCost } : undefined
    : facility.upgradeCosts.find((c) => c.level === level + 1);
  const materials = newCost ? materialCostPlan(state, newCost) : [];
  const capacityBlocked = materials.some(item => item.capacityShortage > 0);
  const affordable = !capacityBlocked && !!upgrade && Object.entries(upgrade.cost).every(
    ([key, units]) => state.resources[key as ResourceId] >= unitsToMicros(units),
  );
  return {
    level, upgrade, affordable, materials, capacityBlocked,
    outputMicroPerSecond: facilityOutputMicroPerSecond(facility, level, state.qiEconomyRulesVersion) *
      state.caveServants[id] * (state.qiEconomyRulesVersion && state.caveHalted && id !== 'farm' ? 0 : 1),
  };
}
export function upgradeCaveFacility(state: PlayerState, id: CaveFacilityId) {
  if (!CAVE_FACILITIES.some((f) => f.id === id))
    return { ok: false, nextState: state, reason: 'unknown_facility' };
  const plan = getFacilityUpgradePlan(state, id);
  if (!plan.upgrade || !plan.affordable)
    return {
      ok: false,
      nextState: state,
      reason: plan.upgrade ? plan.capacityBlocked ? 'insufficient_capacity' : 'insufficient_materials' : 'max_level',
    };
  const next = clonePlayerState(state);
  for (const [key, units] of Object.entries(plan.upgrade.cost))
    next.resources[key as ResourceId] -= unitsToMicros(units);
  next.caveFacilityLevels[id] += 1;
  return { ok: true, nextState: next, reason: undefined, detail: { id, fromLevel: plan.level, toLevel: plan.upgrade.level, cost: plan.upgrade.cost } };
}
