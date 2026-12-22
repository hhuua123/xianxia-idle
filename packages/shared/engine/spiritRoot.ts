import { PROGRESSION } from './progressionSupplies';
import estateArray from '../config/estateArray.json';
import {soulBonus,soulCapacity,soulCapacityNeeded,soulDiscount} from './soulEffects';
import { QI_V2, jointArrayUpgradeCost, jointBalance, qiV2Array, qiV2MinArray } from './qiV2Config';
import { releaseHistoricalQi } from './qiV2';
import { getQiArrayLevel, getQiRealmCaps, minimumQiArrayLevel, QI_ECONOMY } from './qiConfig';
import { inheritedRoot, materialCostPlan } from './qiEconomy';
/**
 * 五行灵根与聚灵法阵引擎（Ticket 1.2）。
 *
 * - 先天亲和：凡人期「测灵根」确定性赋予 1–2 行（keyed PRNG），
 *   仅下品灵根（1–10 阶）享升级灵气消耗 -15% 折扣，跨入中品完全抹平（GDD §3.1）；
 * - 五行共鸣：五项灵根全部达到品阶门槛时激活额外全属性加成（GDD §3.1）；
 * - 聚灵法阵：消耗灵木/玄铁/灵草升级，每级提升每秒灵气产速与灵气池上限，
 *   池容量始终兜住 12–24 小时产出（GDD §3.2，由配置校验强制）。
 *
 * 红线：数据驱动（spiritRoots.json 加载即校验并深冻结）、无副作用、
 * 随机结果由 (keyLow, keyHigh, nonce) 精确复现；校验拒绝时返回入参原引用。
 */

import spiritRootsFile from '../config/spiritRoots.json';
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
import { isValidRngKeyPart, keyedUniform } from './prng';
import { RESOURCE_MICROS_PER_UNIT } from './precision';
import { clonePlayerState } from './state';
import type { ElementId, PlayerState } from '../types/player';

// ---------------------------------------------------------------------------
// 配置类型与常量
// ---------------------------------------------------------------------------

const ELEMENT_IDS: readonly ElementId[] = ['metal', 'wood', 'water', 'fire', 'earth'];
const GRADE_IDS: readonly string[] = ['lower', 'middle'];
const MAX_SPIRIT_ROOT_STAGE = 20;

export interface SpiritElementConfig {
  readonly id: ElementId;
  readonly name: string;
  readonly bonusDesc: string;
}

export interface SpiritGradeConfig {
  readonly id: string;
  readonly name: string;
  readonly stageFrom: number;
  readonly stageTo: number;
}

export interface FateRemarkConfig {
  readonly elements: readonly ElementId[];
  readonly remark: string;
}

export interface ResonanceThresholdConfig {
  readonly id: string;
  readonly name: string;
  readonly minStage: number;
  readonly bonusRate: number;
}

export interface SpiritArrayLevelConfig {
  readonly level: number;
  /** 每秒灵气产速：必须为 4 的倍数（衰朽 0.25 折扣下每秒仍为整数） */
  readonly qiPerSecond: number;
  /** 灵气池上限：兜住 12–24 小时产出（校验强制） */
  readonly poolCapacity: number;
  /** 升级到下一等级的材料消耗；最高等级为 null */
  readonly upgradeCost: Readonly<{ wood: number; iron: number; herb: number; spiritStone?:number }> | null;
}

export interface SpiritRootsFileShape {
  readonly elements: readonly SpiritElementConfig[];
  readonly grades: readonly SpiritGradeConfig[];
  readonly affinity: {
    readonly countMin: number;
    readonly countMax: number;
    readonly discountRate: number;
    readonly gradeId: string;
    readonly fateRemarks: readonly FateRemarkConfig[];
  };
  readonly resonance: { readonly thresholds: readonly ResonanceThresholdConfig[] };
  readonly upgradeQiCostByStage: readonly number[];
  readonly spiritArray: { readonly levels: readonly SpiritArrayLevelConfig[] };
}

// ---------------------------------------------------------------------------
// spiritRoots.json 运行时校验（模块加载即执行，错误配置第一时间抛错）
// ---------------------------------------------------------------------------

/** 生成全部可能的亲和组合键（1..countMax 元素，按 canonical 顺序排序） */
function affinityComboKeys(countMax: number): string[] {
  const keys: string[] = [];
  for (let i = 0; i < ELEMENT_IDS.length; i += 1) {
    keys.push(ELEMENT_IDS[i]);
    if (countMax >= 2) {
      for (let j = i + 1; j < ELEMENT_IDS.length; j += 1) {
        keys.push(`${ELEMENT_IDS[i]}/${ELEMENT_IDS[j]}`);
      }
    }
  }
  return keys;
}

function expectElementId(value: unknown, where: string, fail: Fail): ElementId {
  const str = expectString(value, where, fail);
  if (!ELEMENT_IDS.includes(str as ElementId)) {
    fail(`${where} 必须属于五行 ${ELEMENT_IDS.join('/')}`);
  }
  return str as ElementId;
}

/**
 * 校验 spiritRoots.json：五行集合与顺序、品阶阶梯、亲和规则与命格全覆盖、
 * 共鸣门槛、灵气消耗表、聚灵阵等级表（产速 4 倍数、池容量 12–24 小时）。
 * 非法配置抛错；导出供测试注入坏配置样本。
 */
export function validateSpiritRootsFile(raw: unknown): SpiritRootsFileShape {
  const fail = makeFail('spiritRoots.json');
  const file = expectRecord(raw, '文件根', fail);

  // —— 五行元素（固定五行与顺序） ——
  const rawElements = expectArray(file.elements, 'elements', fail);
  const elements: SpiritElementConfig[] = rawElements.map((rawEl, index) => {
    const el = expectRecord(rawEl, `elements[${index}]`, fail);
    return {
      id: expectElementId(el.id, `elements[${index}].id`, fail),
      name: expectString(el.name, `elements[${index}].name`, fail),
      bonusDesc: expectString(el.bonusDesc, `elements[${index}].bonusDesc`, fail),
    };
  });
  if (elements.map((e) => e.id).join('/') !== ELEMENT_IDS.join('/')) {
    fail(`elements 集合或顺序必须为 ${ELEMENT_IDS.join('/')}`);
  }

  // —— 品阶阶梯：下品 1–10、中品 11–20，首尾相接 ——
  const rawGrades = expectArray(file.grades, 'grades', fail);
  const grades: SpiritGradeConfig[] = rawGrades.map((rawGrade, index) => {
    const g = expectRecord(rawGrade, `grades[${index}]`, fail);
    return {
      id: expectString(g.id, `grades[${index}].id`, fail),
      name: expectString(g.name, `grades[${index}].name`, fail),
      stageFrom: expectPositiveInt(g.stageFrom, `grades[${index}].stageFrom`, fail),
      stageTo: expectPositiveInt(g.stageTo, `grades[${index}].stageTo`, fail),
    };
  });
  if (grades.map((g) => g.id).join('/') !== GRADE_IDS.join('/')) {
    fail(`grades 集合或顺序必须为 ${GRADE_IDS.join('/')}`);
  }
  if (grades[0].stageFrom !== 1) fail('首个品阶必须从第 1 阶开始');
  for (let i = 1; i < grades.length; i += 1) {
    if (grades[i].stageFrom !== grades[i - 1].stageTo + 1) {
      fail(`grades[${i}].stageFrom 必须紧接 grades[${i - 1}].stageTo`);
    }
  }
  if (grades[grades.length - 1].stageTo !== MAX_SPIRIT_ROOT_STAGE) {
    fail(`品阶阶梯必须覆盖到第 ${MAX_SPIRIT_ROOT_STAGE} 阶`);
  }

  // —— 先天亲和规则（仅下品折扣） ——
  const affinityRaw = expectRecord(file.affinity, 'affinity', fail);
  const countMin = expectPositiveInt(affinityRaw.countMin, 'affinity.countMin', fail);
  const countMax = expectPositiveInt(affinityRaw.countMax, 'affinity.countMax', fail);
  if (countMin < 1 || countMin > countMax || countMax > 2) {
    fail('affinity.countMin/countMax 必须满足 1 ≤ countMin ≤ countMax ≤ 2');
  }
  const discountRate = expectUnitInterval(
    affinityRaw.discountRate,
    'affinity.discountRate',
    fail,
  );
  const affinityGradeId = expectString(affinityRaw.gradeId, 'affinity.gradeId', fail);
  if (!GRADE_IDS.includes(affinityGradeId)) {
    fail('affinity.gradeId 必须属于已知品阶');
  }

  // —— 命格评语：必须精确覆盖全部亲和组合，不多不少 ——
  const rawRemarks = expectArray(affinityRaw.fateRemarks, 'affinity.fateRemarks', fail);
  const seenCombos = new Set<string>();
  const fateRemarks: FateRemarkConfig[] = rawRemarks.map((rawRemark, index) => {
    const r = expectRecord(rawRemark, `fateRemarks[${index}]`, fail);
    const rawKeys = expectArray(r.elements, `fateRemarks[${index}].elements`, fail);
    if (rawKeys.length < countMin || rawKeys.length > countMax) {
      fail(`fateRemarks[${index}].elements 数量必须在 [${countMin}, ${countMax}]`);
    }
    const elements = rawKeys.map((k, i) =>
      expectElementId(k, `fateRemarks[${index}].elements[${i}]`, fail),
    );
    if (new Set(elements).size !== elements.length) {
      fail(`fateRemarks[${index}].elements 不得重复`);
    }
    const sorted = [...elements].sort(
      (a, b) => ELEMENT_IDS.indexOf(a) - ELEMENT_IDS.indexOf(b),
    );
    const comboKey = sorted.join('/');
    if (seenCombos.has(comboKey)) fail(`fateRemarks 组合重复：${comboKey}`);
    seenCombos.add(comboKey);
    return {
      elements: sorted,
      remark: expectString(r.remark, `fateRemarks[${index}].remark`, fail),
    };
  });
  const expectedCombos = new Set(affinityComboKeys(countMax));
  if (seenCombos.size !== expectedCombos.size || expectedCombos.size !== fateRemarks.length) {
    fail(`fateRemarks 必须精确覆盖全部 ${expectedCombos.size} 种亲和组合`);
  }
  for (const key of seenCombos) {
    if (!expectedCombos.has(key)) fail(`fateRemarks 包含未知组合：${key}`);
  }

  // —— 五行共鸣门槛：必须落在品阶顶端，按 minStage 升序 ——
  const resonanceRaw = expectRecord(file.resonance, 'resonance', fail);
  const rawThresholds = expectArray(resonanceRaw.thresholds, 'resonance.thresholds', fail);
  const seenThresholdIds = new Set<string>();
  const thresholds: ResonanceThresholdConfig[] = rawThresholds.map((rawT, index) => {
    const t = expectRecord(rawT, `resonance.thresholds[${index}]`, fail);
    const minStage = expectPositiveInt(
      t.minStage,
      `resonance.thresholds[${index}].minStage`,
      fail,
    );
    if (!grades.some((g) => g.stageTo === minStage)) {
      fail(`resonance.thresholds[${index}].minStage=${minStage} 必须等于某品阶顶端`);
    }
    const id = expectString(t.id, `resonance.thresholds[${index}].id`, fail);
    if (seenThresholdIds.has(id)) fail(`resonance.thresholds[${index}].id 重复：${id}`);
    seenThresholdIds.add(id);
    return {
      id,
      name: expectString(t.name, `resonance.thresholds[${index}].name`, fail),
      minStage,
      bonusRate: expectUnitInterval(
        t.bonusRate,
        `resonance.thresholds[${index}].bonusRate`,
        fail,
      ),
    };
  });
  for (let i = 1; i < thresholds.length; i += 1) {
    if (thresholds[i].minStage <= thresholds[i - 1].minStage) {
      fail('resonance.thresholds 必须按 minStage 严格升序');
    }
  }

  // —— 灵气升级消耗表：下标 = 目标阶（0 占位为 0），正整数且非降 ——
  const rawCosts = expectArray(file.upgradeQiCostByStage, 'upgradeQiCostByStage', fail);
  if (rawCosts.length !== MAX_SPIRIT_ROOT_STAGE + 1) {
    fail(`upgradeQiCostByStage 长度必须为 ${MAX_SPIRIT_ROOT_STAGE + 1}（下标 = 目标阶）`);
  }
  const upgradeQiCostByStage: number[] = rawCosts.map((rawCost, index) => {
    if (index === 0) {
      return expectNonNegativeInt(rawCost, 'upgradeQiCostByStage[0]', fail);
    }
    return expectPositiveInt(rawCost, `upgradeQiCostByStage[${index}]`, fail);
  });
  for (let i = 2; i < upgradeQiCostByStage.length; i += 1) {
    if (upgradeQiCostByStage[i] < upgradeQiCostByStage[i - 1]) {
      fail('upgradeQiCostByStage 必须非降');
    }
  }

  // —— 聚灵阵等级表：等级连续、产速为 4 的倍数、池容量兜住 12–24 小时产出 ——
  const arrayRaw = expectRecord(file.spiritArray, 'spiritArray', fail);
  const rawLevels = expectArray(arrayRaw.levels, 'spiritArray.levels', fail);
  const levels: SpiritArrayLevelConfig[] = rawLevels.map((rawLevel, index) => {
    const l = expectRecord(rawLevel, `spiritArray.levels[${index}]`, fail);
    const level = expectPositiveInt(l.level, `spiritArray.levels[${index}].level`, fail);
    if (level !== index + 1) {
      fail(`spiritArray.levels[${index}].level 必须为 ${index + 1}（连续无跳级）`);
    }
    const qiPerSecond = expectPositiveInt(
      l.qiPerSecond,
      `spiritArray.levels[${index}].qiPerSecond`,
      fail,
    );
    if (qiPerSecond % 4 !== 0) {
      fail(
        `spiritArray.levels[${index}].qiPerSecond 必须为 4 的倍数` +
          '（保证衰朽 0.25 折扣下每秒灵气收益仍为整数）',
      );
    }
    const poolCapacity = expectPositiveInt(
      l.poolCapacity,
      `spiritArray.levels[${index}].poolCapacity`,
      fail,
    );
    // GDD §3.2：灵气池容量兜住 12–24 小时产出（43200s/12h，86400s/24h）
    if (poolCapacity < qiPerSecond * 43200 || poolCapacity > qiPerSecond * 86400) {
      fail(
        `spiritArray.levels[${index}].poolCapacity 必须兜住 12–24 小时产出` +
          `（[${qiPerSecond * 43200}, ${qiPerSecond * 86400}]，实际 ${poolCapacity}）`,
      );
    }
    let upgradeCost: { wood: number; iron: number; herb: number } | null = null;
    if (l.upgradeCost === null) {
      if (index !== rawLevels.length - 1) {
        fail(`spiritArray.levels[${index}] 非最高等级，upgradeCost 不得为 null`);
      }
    } else {
      const c = expectRecord(l.upgradeCost, `spiritArray.levels[${index}].upgradeCost`, fail);
      upgradeCost = {
        wood: expectPositiveInt(c.wood, `spiritArray.levels[${index}].upgradeCost.wood`, fail),
        iron: expectPositiveInt(c.iron, `spiritArray.levels[${index}].upgradeCost.iron`, fail),
        herb: expectPositiveInt(c.herb, `spiritArray.levels[${index}].upgradeCost.herb`, fail),
      };
    }
    return { level, qiPerSecond, poolCapacity, upgradeCost };
  });

  return deepFreeze({
    elements,
    grades,
    affinity: { countMin, countMax, discountRate, gradeId: affinityGradeId, fateRemarks },
    resonance: { thresholds },
    upgradeQiCostByStage,
    spiritArray: { levels },
  });
}

const VALIDATED: SpiritRootsFileShape = validateSpiritRootsFile(spiritRootsFile);

/** 五行元素配置（canonical 顺序） */
export const SPIRIT_ELEMENTS: readonly SpiritElementConfig[] = VALIDATED.elements;

export function orderedPuppetRoots(state: PlayerState, element: ElementId | 'all'): ElementId[] {
  return element === 'all'
    ? SPIRIT_ELEMENTS.map(e => e.id).sort((a,b) => state.spiritRoots.stages[a] - state.spiritRoots.stages[b])
    : [element];
}
/** 品阶阶梯（下品 / 中品） */
export const SPIRIT_GRADES: readonly SpiritGradeConfig[] = VALIDATED.grades;
/** 先天亲和规则（仅下品 -15%，GDD §3.1） */
export const AFFINITY_CONFIG = VALIDATED.affinity;
/** 命格评语表（全覆盖 15 种组合） */
export const FATE_REMARKS: readonly FateRemarkConfig[] = VALIDATED.affinity.fateRemarks;
/** 五行共鸣门槛（升序） */
export const RESONANCE_THRESHOLDS: readonly ResonanceThresholdConfig[] =
  VALIDATED.resonance.thresholds;
/** 灵气升级消耗表（下标 = 目标阶） */
export const UPGRADE_QI_COST_BY_STAGE: readonly number[] = VALIDATED.upgradeQiCostByStage;
/** 聚灵阵等级表 */
export const SPIRIT_ARRAY_LEVELS: readonly SpiritArrayLevelConfig[] =
  VALIDATED.spiritArray.levels;

export function getSpiritArrayLevel(level: number, rules?: PlayerState['qiEconomyRulesVersion']): SpiritArrayLevelConfig {
  if (rules === 2) {
    const row = qiV2Array(level);
    return {level, qiPerSecond: row.perRound / 5, poolCapacity: row.capacity, upgradeCost: row.upgradeCost};
  }
  if (rules === 1) {
    const row = getQiArrayLevel(level);
    return { level, qiPerSecond: row.qiCentiPer5s / 500, poolCapacity: row.baseCapacity,
      upgradeCost: QI_ECONOMY.arrayLevels[level]?.costToEnterProvisional ?? null };
  }
  const config = SPIRIT_ARRAY_LEVELS.find((l) => l.level === level);
  if (!config) {
    throw new Error(`[shared/spiritRoot] 未知的聚灵阵等级：${level}`);
  }
  return config;
}

/** 某阶所属品阶；0 阶（未觉醒）返回 null */
export function getSpiritGradeOfStage(
  stage: number, rules?: PlayerState['qiEconomyRulesVersion'],
): SpiritGradeConfig | null {
  if (rules) {
    const row = QI_ECONOMY.rootStages[stage];
    if (!row || stage === 0) return null;
    return { id: String(Math.ceil(stage / 10)), name: row.grade, stageFrom: stage - row.step + 1, stageTo: stage - row.step + 10 };
  }
  return SPIRIT_GRADES.find((g) => stage >= g.stageFrom && stage <= g.stageTo) ?? null;
}

// ---------------------------------------------------------------------------
// 引擎函数
// ---------------------------------------------------------------------------

export interface SpiritResonanceInfo {
  thresholdId: string;
  name: string;
  minStage: number;
  bonusRate: number;
}

/** 判定当前激活的五行共鸣（取满足条件的最高门槛；未激活返回 null） */
export function spiritResonanceTiers(state: PlayerState): readonly ResonanceThresholdConfig[] {
  if (!state.qiEconomyRulesVersion) return RESONANCE_THRESHOLDS;
  return QI_ECONOMY.resonance.discountTiers
    .filter(row => row.allFiveAtLeast <= (state.qiV2 && state.worldLayer !== 'chuanguo' ? 70 : QI_ECONOMY.scope.rootMaxChuanguo))
    .map(row => ({ id: String(row.allFiveAtLeast), name: QI_ECONOMY.rootStages[row.allFiveAtLeast].grade + '共鸣',
      minStage: row.allFiveAtLeast, bonusRate: row.discountBp / 10_000 }));
}

export function getSpiritResonance(state: PlayerState): SpiritResonanceInfo | null {
  const stages = state.spiritRoots.stages;
  const tiers = spiritResonanceTiers(state);
  for (let i = tiers.length - 1; i >= 0; i -= 1) {
    const threshold = tiers[i];
    const allReached = SPIRIT_ELEMENTS.every((el) => stages[el.id] >= threshold.minStage);
    if (allReached) {
      return {
        thresholdId: threshold.id,
        name: threshold.name,
        minStage: threshold.minStage,
        bonusRate: threshold.bonusRate,
      };
    }
  }
  return null;
}

export type TestSpiritRootsReason =
  | 'not_mortal' // 仅凡人期可测灵根
  | 'already_tested' // 已测过灵根
  | 'invalid_rng_params'; // 随机参数非法

export interface TestSpiritRootsResult {
  ok: boolean;
  /** 校验拒绝时为入参原引用（未修改、未克隆） */
  nextState: PlayerState;
  reason?: TestSpiritRootsReason;
  detail?: {
    affinity: ElementId[];
    fateRemark: string;
  };
}

/** 序章引导和实际测灵使用同一条件，兼容尚无 rootTested 标记的存档。 */
export function spiritRootTestBlocker(state: PlayerState): 'not_mortal' | 'already_tested' | null {
  if (!state.qiV2 && state.realm.realmId !== 'mortal') {
    return 'not_mortal';
  }
  const alreadyTested = state.qiV2?.rootTested ?? (
    state.spiritRoots.fateRemark !== '' ||
    (!!state.qiEconomyRulesVersion && state.spiritRoots.affinity.length > 0) ||
    ELEMENT_IDS.some((el) => state.spiritRoots.stages[el] > 0));
  return alreadyTested ? 'already_tested' : null;
}

/**
 * 凡人期测灵根（GDD §3.1）：由 (keyLow, keyHigh) 确定性赋予 1–2 个先天亲和
 * 并生成对应命格评语。同一随机参数永远复现同一结果，供服务端重放校验。
 */
export function testSpiritRoots(
  state: PlayerState,
  keyLow: number,
  keyHigh: number,
): TestSpiritRootsResult {
  const reason = spiritRootTestBlocker(state);
  if (reason) return { ok: false, nextState: state, reason };
  if (!isValidRngKeyPart(keyLow) || !isValidRngKeyPart(keyHigh)) {
    return { ok: false, nextState: state, reason: 'invalid_rng_params' };
  }

  // 首个 roll 决定亲和数量；随后 roll 依次选取五行
  const count =
    keyedUniform(keyLow, keyHigh, 0) < 0.5
      ? AFFINITY_CONFIG.countMin
      : AFFINITY_CONFIG.countMax;
  const firstIndex = Math.floor(keyedUniform(keyLow, keyHigh, 1) * ELEMENT_IDS.length) %
    ELEMENT_IDS.length;
  let affinity: ElementId[];
  if (count === 1) {
    affinity = [ELEMENT_IDS[firstIndex]];
  } else {
    let secondIndex =
      Math.floor(keyedUniform(keyLow, keyHigh, 2) * ELEMENT_IDS.length) % ELEMENT_IDS.length;
    if (secondIndex === firstIndex) {
      secondIndex = (secondIndex + 1) % ELEMENT_IDS.length;
    }
    affinity = [ELEMENT_IDS[firstIndex], ELEMENT_IDS[secondIndex]];
  }

  // 命格评语按 canonical 排序组合查找（校验保证全覆盖）
  const comboKey = [...affinity]
    .sort((a, b) => ELEMENT_IDS.indexOf(a) - ELEMENT_IDS.indexOf(b))
    .join('/');
  const remark = FATE_REMARKS.find((r) => r.elements.join('/') === comboKey);
  if (!remark) {
    // 配置校验保证不可达；防御性兜底
    throw new Error(`[shared/spiritRoot] 命格评语缺失组合：${comboKey}`);
  }

  const next = clonePlayerState(state);
  next.spiritRoots = {
    stages: { ...next.spiritRoots.stages },
    affinity: [...affinity],
    fateRemark: remark.remark,
  };
  if (next.qiV2) next.qiV2.rootTested = true;
  return {
    ok: true,
    nextState: next,
    detail: { affinity: [...affinity], fateRemark: remark.remark },
  };
}

export type UpgradeSpiritRootReason =
  | 'unknown_element'
  | 'max_stage'
  | 'realm_cap'
  | 'untested'
  | 'root_allowance'
  | 'insufficient_capacity'
  | 'insufficient_qi';

/**
 * 灵根升级计划（只读预览，复审 B3）：
 * UI 展示费用/品阶/折扣/可升级性与实际升级共用同一份计算，
 * 消除前端硬编码业务边界；全部字段由配置派生。
 */
export interface SpiritRootUpgradePlan {
  readonly element: ElementId;
  /** 当前沿 */
  readonly stage: number;
  readonly maxStage: number;
  /** 已满阶 */
  readonly atMaxStage: boolean;
  /** 目标阶（满阶为 null） */
  readonly nextStage: number | null;
  /** 目标阶所属品阶 ID / 名称（满阶为 null） */
  readonly nextGradeId: string | null;
  readonly nextGradeName: string | null;
  /** 基础灵气消耗（未折扣） */
  readonly baseCost: number;
  /** 实际报价是否享受折扣 */
  readonly discountApplied: boolean;
  readonly relicDiscount?: number;
  /** 折扣率（文案用，由配置派生） */
  readonly discountRate: number;
  /** 折扣生效的品阶名称（文案用，如「下品」） */
  readonly discountGradeName: string;
  /** 实际灵气消耗（折扣后） */
  readonly qiCost: number;
  /** 当前灵气是否足够 */
  readonly upgradeable: boolean;
  /** 不可升级原因（null = 可升级或已满阶） */
  readonly insufficientReason: UpgradeSpiritRootReason | null;
  /** 展示用品阶名称（未觉醒显示下品） */
  readonly displayGradeName: string;
  /** 当前锋内进度格数（stageTo − stageFrom + 1，配置派生） */
  readonly gradePips: number;
  /** 当前锋内已点亮的格数 */
  readonly gradePipsFilled: number;
  readonly bonusBp?: number;
  readonly nextBonusBp?: number;
  readonly inherited?: boolean;
  readonly requiredArrayLevel?: number | null;
  readonly discountSource?: 'affinity' | 'resonance' | null;
}

/** 旧存档的培养额度统计，不参与计价和升级资格判断。 */
export function getRootAllowance(state: PlayerState) {
  const row = qiV2Array(state.spiritArrayLevel);
  const used = Object.values(state.spiritRoots.stages).reduce((count,stage)=>count+Math.max(0,stage-1),0);
  const grandfathered = state.qiV2?.rootAllowance ?? 0;
  const available = (uses:number) => Math.max(0,Math.min(QI_V2.array.maxRootUses,uses+grandfathered)-used);
  const nextRow = row.upgradeCost ? qiV2Array(row.level+1) : row;
  return {used,total:row.rootUses,available:available(row.rootUses),nextIncrease:available(nextRow.rootUses)-available(row.rootUses),
    nextUse:Math.max(1,used+1-grandfathered)};
}

/** 客户端预览、服务端扣款和傀儡代修共用同一份报价。 */
export function getSpiritRootUpgradePlan(
  state: PlayerState,
  element: ElementId,
): SpiritRootUpgradePlan {
  if (state.qiEconomyRulesVersion) {
    const v2 = state.qiV2;
    const stage = state.spiritRoots.stages[element];
    const current = QI_ECONOMY.rootStages[stage];
    const atMaxStage = stage >= (v2 && state.worldLayer !== 'chuanguo' ? 70 : QI_ECONOMY.scope.rootMaxChuanguo);
    const target = atMaxStage ? null : QI_ECONOMY.rootStages[stage + 1];
    const maxStage = getQiRealmCaps(state).root;
    // V2 每系独立按当前阶查灵气表，其他系仅可能影响五行共鸣折扣。
    const baseCost = target && v2 ? qiV2Array(stage).capacity : target?.costToEnter ?? 0;
    const affinity = target && state.spiritRoots.affinity.includes(element) ? PROGRESSION.affinityDiscountBp : 0;
    const minimumStage = Math.min(...Object.values(state.spiritRoots.stages));
    const resonance = QI_ECONOMY.resonance.discountTiers.filter(row => row.allFiveAtLeast <= minimumStage).at(-1)?.discountBp ?? 0;
    const discountBp = Math.max(affinity, resonance);
    const relicDiscount=soulBonus(state,element)+soulBonus(state,'roots');
    const qiCost = !target ? 0 : v2 ? soulDiscount(Math.ceil(baseCost * (10_000-discountBp)/10_000),relicDiscount)
      : Math.max(1,Math.floor((baseCost*(10_000-discountBp)+5_000)/10_000));
    const tested = v2?.rootTested ?? (state.spiritRoots.fateRemark !== '' || state.spiritRoots.affinity.length > 0 ||
      Object.values(state.spiritRoots.stages).some(value => value > 0));
    const insufficientReason = !target ? 'max_stage' : !tested ? 'untested' :
      target.stage > maxStage ? 'realm_cap' :
      qiCost > soulCapacity(state,getSpiritArrayLevel(state.spiritArrayLevel,state.qiEconomyRulesVersion).poolCapacity) ? 'insufficient_capacity' :
      state.spiritQi < qiCost ? 'insufficient_qi' : null;
    return {
      element, stage, maxStage, atMaxStage, nextStage: target?.stage ?? null,
      nextGradeId: target && String(Math.ceil(target.stage / 10)), nextGradeName: target?.grade ?? null,
      baseCost, qiCost, relicDiscount, discountApplied: discountBp > 0, discountRate: discountBp / 10_000, discountGradeName: '废品',
      discountSource: discountBp === 0 ? null : affinity >= resonance ? 'affinity' : 'resonance',
      upgradeable: insufficientReason === null, insufficientReason, displayGradeName: current.grade,
      gradePips: 10, gradePipsFilled: current.step, bonusBp: current.bonusBp, nextBonusBp: target?.bonusBp,
      inherited: inheritedRoot(state, element), requiredArrayLevel: v2 ? qiV2MinArray(soulCapacityNeeded(state,qiCost)) : minimumQiArrayLevel(qiCost),
    };
  }
  const stage = state.spiritRoots.stages[element] ?? 0;
  const atMaxStage = stage >= MAX_SPIRIT_ROOT_STAGE;
  const nextStage = atMaxStage ? null : stage + 1;
  const baseCost = atMaxStage ? 0 : UPGRADE_QI_COST_BY_STAGE[nextStage ?? 0];
  const nextGrade = nextStage === null ? null : getSpiritGradeOfStage(nextStage);
  const hasAffinity = state.spiritRoots.affinity.includes(element);
  const discountApplied =
    !atMaxStage && hasAffinity && nextGrade !== null;
  const qiCost = discountApplied
    ? Math.round(baseCost * (1 - PROGRESSION.affinityDiscountBp / 10000))
    : baseCost;
  const insufficientReason: UpgradeSpiritRootReason | null = atMaxStage
    ? 'max_stage'
    : state.spiritQi < qiCost
      ? 'insufficient_qi'
      : null;
  const discountGradeName =
    SPIRIT_GRADES.find((g) => g.id === AFFINITY_CONFIG.gradeId)?.name ?? '';
  // 展示品阶：未觉醒（0 阶）以下品第 0 格呈现
  const displayGrade = getSpiritGradeOfStage(Math.max(stage, 1));
  const gradePips = displayGrade ? displayGrade.stageTo - displayGrade.stageFrom + 1 : 0;
  const gradePipsFilled =
    displayGrade && stage >= displayGrade.stageFrom
      ? stage - displayGrade.stageFrom + 1
      : 0;

  return {
    element,
    stage,
    maxStage: MAX_SPIRIT_ROOT_STAGE,
    atMaxStage,
    nextStage,
    nextGradeId: nextGrade?.id ?? null,
    nextGradeName: nextGrade?.name ?? null,
    baseCost,
    discountApplied,
    discountRate: PROGRESSION.affinityDiscountBp / 10000,
    discountGradeName,
    qiCost,
    upgradeable: !atMaxStage && state.spiritQi >= qiCost,
    insufficientReason,
    displayGradeName: displayGrade?.name ?? '',
    gradePips,
    gradePipsFilled,
  };
}

export interface UpgradeSpiritRootResult {
  ok: boolean;
  nextState: PlayerState;
  reason?: UpgradeSpiritRootReason;
  detail?: {
    element: ElementId;
    stageBefore: number;
    stageAfter: number;
    qiCost: number;
    /** 先天亲和折扣是否生效（仅下品） */
    discountApplied: boolean;
    /** 升级后的五行共鸣状态 */
    resonanceAfter: SpiritResonanceInfo | null;
  };
}

/**
 * 消耗灵气升级一行灵根（GDD §3.1）：
 * - 费用/折扣/品阶判定与 getSpiritRootUpgradePlan 共用同一计算（复审 B3）；
 * - V2 亲和、共鸣取较高折扣，扣款向上取整。
 * - 灵气不足时拒绝受理。
 */
export function upgradeSpiritRoot(
  state: PlayerState,
  element: ElementId,
): UpgradeSpiritRootResult {
  if (state.spiritRoots.stages[element] === undefined) {
    return { ok: false, nextState: state, reason: 'unknown_element' };
  }
  // 与 UI 预览共用同一份计划计算
  const plan = getSpiritRootUpgradePlan(state, element);
  if (plan.atMaxStage) {
    return { ok: false, nextState: state, reason: 'max_stage' };
  }
  if (!plan.upgradeable || plan.nextStage === null) {
    return { ok: false, nextState: state, reason: plan.insufficientReason ?? 'insufficient_qi' };
  }

  const next = clonePlayerState(state);
  next.spiritQi -= plan.qiCost;
  next.spiritRoots = {
    ...next.spiritRoots,
    stages: { ...next.spiritRoots.stages, [element]: plan.nextStage },
  };
  return {
    ok: true,
    nextState: next,
    detail: {
      element,
      stageBefore: plan.stage,
      stageAfter: plan.nextStage,
      qiCost: plan.qiCost,
      discountApplied: plan.discountApplied,
      resonanceAfter: getSpiritResonance(next),
    },
  };
}

export type UpgradeSpiritArrayReason = 'max_level' | 'realm_cap' | 'world_cap' | 'insufficient_materials' | 'insufficient_capacity';

export function getSpiritArrayUpgradePlan(state: PlayerState) {
  const level = state.spiritArrayLevel;
  const rules = state.qiEconomyRulesVersion;
  const withCapacity=(n:number)=>{const row=getSpiritArrayLevel(n,rules);return {...row,poolCapacity:soulCapacity(state,row.poolCapacity)}};
  const current = withCapacity(level);
  const cost = state.qiV2?.balanceVersion === 2 ? estateArray[level-1] ?? null : jointBalance(state) ? jointArrayUpgradeCost(level) : current.upgradeCost;
  const next = cost ? withCapacity(level + 1) : null;
  const materials = cost ? materialCostPlan(state, cost) : [];
  const spiritStoneCost=cost?.spiritStone ?? 0;
  const spiritStoneShortage=Math.max(0,spiritStoneCost*RESOURCE_MICROS_PER_UNIT-state.resources.spiritStone);
  const realmCap = rules ? getQiRealmCaps(state).array : SPIRIT_ARRAY_LEVELS.length;
  const reason: UpgradeSpiritArrayReason | null = !cost ? rules ? 'world_cap' : 'max_level'
    : level >= realmCap ? 'realm_cap'
    : materials.some(item => item.capacityShortage > 0) ? 'insufficient_capacity'
    : materials.some(item => item.shortage > 0) || spiritStoneShortage>0 ? 'insufficient_materials' : null;
  return { level, current:{...current,upgradeCost:cost}, next, cost, realmCap, materials, spiritStoneCost, spiritStoneShortage, reason, affordable: reason === null };
}

export interface UpgradeSpiritArrayResult {
  ok: boolean;
  nextState: PlayerState;
  reason?: UpgradeSpiritArrayReason;
  detail?: {
    fromLevel: number;
    toLevel: number;
    cost: { wood: number; iron: number; herb: number; spiritStone?:number };
    /** 升级后的产速与池上限 */
    qiPerSecondAfter: number;
    poolCapacityAfter: number;
  };
}

/**
 * 使用当前规则报价原子扣费；联合方案同时收取固定灵石布阵费。
 * 保留主阵产率/容量曲线，20级开放的独立灵池储存八小时产量。
 */
export function upgradeSpiritArray(state: PlayerState): UpgradeSpiritArrayResult {
  const { level: currentLevel, cost, reason } = getSpiritArrayUpgradePlan(state);
  if (!cost || reason) return { ok: false, nextState: state, reason: reason ?? 'max_level' };
  const materialIds = ['wood', 'iron', 'herb'] as const;

  const next = clonePlayerState(state);
  next.resources = { ...next.resources };
  for (const material of materialIds) {
    next.resources[material] -= cost[material] * RESOURCE_MICROS_PER_UNIT;
  }
  next.resources.spiritStone-=(cost.spiritStone ?? 0)*RESOURCE_MICROS_PER_UNIT;
  next.spiritArrayLevel = currentLevel + 1;
  releaseHistoricalQi(next);
  const nextConfig = getSpiritArrayLevel(next.spiritArrayLevel, next.qiEconomyRulesVersion);
  return {
    ok: true,
    nextState: next,
    detail: {
      fromLevel: currentLevel,
      toLevel: next.spiritArrayLevel,
      cost: { ...cost },
      qiPerSecondAfter: nextConfig.qiPerSecond,
      poolCapacityAfter: soulCapacity(next,nextConfig.poolCapacity),
    },
  };
}
