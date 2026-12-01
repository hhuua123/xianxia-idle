/**
 * 数据驱动配置的唯一出口：境界经验表、层数结构、寿元、渡劫参数与丹药
 * 配方全部来自 packages/shared/config/*.json，严禁在任何业务代码里写死数值。
 *
 * 审核要求（Ticket 1.1 整改 #4 / #7）：
 * - 每阶段层数等结构参数同样数据驱动（realms.json 的 layersPerPeriod）；
 * - 配置在模块加载时即做运行时校验（字段存在性、数值范围、境界引用、
 *   ID 唯一性、链路完整性），错误配置第一时间抛错，绝不带病进入结算；
 * - 导出值均为深只读类型并经运行时深冻结，任何调用方篡改全局配置
 *   将直接抛错，防止运行期改写结算规则。
 */

import realmsFile from '../config/realms.json';
import legacyRealmsFile from '../config/legacyRealms.json';
import pillsFile from '../config/pills.json';
import type { RealmId } from '../types/player';
import {
  deepFreeze,
  expectArray,
  expectPositiveInt,
  expectPositiveNumber,
  expectRecord,
  expectString,
  expectUnitInterval,
  makeFail,
  type Fail,
} from './configValidate';

export interface TimeConstants {
  readonly realSecondsPerGameYear: number;
  readonly maxOfflineSeconds: number;
  readonly cultivationRoundSeconds: number;
}

export interface RealmTribulationConfig {
  /** 基础渡劫成功率（GDD：50%–60%） */
  readonly baseSuccessRate: number;
  /** 渡劫失败扣除当前修为的比率（GDD：25%–30%） */
  readonly failCultivationLossNumerator: number;
  readonly failCultivationLossDenominator: number;
}

export interface RealmConfig {
  readonly id: RealmId;
  readonly name: string;
  /** 阶段名：锻体/练气/筑基 3 期，金丹/元婴初期 5 期，凡人过渡期 1 期 */
  readonly periodNames: readonly string[];
  /** 每阶段层数（数据驱动结构参数） */
  readonly layersPerPeriod: number;
  /** 每层所需修为 */
  readonly expPerLayer: number;
  /** 修炼效率基准：每游戏年净得修为（无任何折扣时） */
  readonly cultivationPerYear: number;
  readonly cultivationPerRound: number;
  readonly legacyExpPerLayer: number;
  readonly legacyCultivationPerYear: number;
  /** 该境界基础寿元上限 */
  readonly baseLifespan: number;
  /** 下一个大境界 ID；null 表示当前版本终点（元婴初期） */
  readonly nextRealmId: RealmId | null;
  /**
   * 渡劫配置：null 表示无需渡劫仪式。
   * - 凡人 → 锻体：免渡劫直接晋升（拜师引气）；
   * - 元婴初期：版本终点无下一境界。
   */
  readonly tribulation: RealmTribulationConfig | null;
}

export interface RealmsFileShape {
  readonly timeConstants: TimeConstants;
  readonly initial: { readonly startAge: number };
  readonly decay: { readonly cultivationEfficiencyRate: number };
  readonly injury: {
    readonly healYears: number;
    readonly cultivationEfficiencyRate: number;
  };
  readonly tribulation: {
    readonly failBonusPerFail: number;
    readonly maxFailBonusStacks: number;
  };
  readonly realms: readonly RealmConfig[];
}

export interface LongevityPillConfig {
  readonly id: string;
  readonly name: string;
  /** 品阶所属境界：仅可服用与本境界同阶的延寿丹 */
  readonly realmId: RealmId;
  readonly effectYears: number;
  readonly maxPerRealm: number;
}

export interface BreakthroughPillConfig {
  readonly id: string;
  readonly name: string;
  /** 目标境界：渡劫进入该境界时方可服用 */
  readonly targetRealmId: RealmId;
  /** 普通丹加成 */
  readonly bonus: number;
  /** 丹纹极品丹加成（效果更高） */
  readonly patternedBonus: number;
}

export interface PillsFileShape {
  readonly longevityPills: readonly LongevityPillConfig[];
  readonly breakthroughPills: readonly BreakthroughPillConfig[];
}

// ---------------------------------------------------------------------------
// 运行时校验工具（零 any：全部基于 unknown 收窄）
// ---------------------------------------------------------------------------
// 校验工具：与 spiritRoots / cave 配置校验器共用（engine/configValidate.ts）
// ---------------------------------------------------------------------------

const REALM_IDS: readonly RealmId[] = [
  'mortal',
  'body',
  'qi',
  'foundation',
  'jindan',
  'yuanying',
];

/** 各境界阶段数约定（GDD §2.2：凡人过渡期 1 期；锻体/练气/筑基 3 期；金丹/元婴初期 5 期） */
const EXPECTED_PERIOD_COUNTS: Readonly<Record<RealmId, number>> = {
  mortal: 1,
  body: 3,
  qi: 3,
  foundation: 3,
  jindan: 5,
  yuanying: 5,
};

function expectRealmId(value: unknown, where: string, fail: Fail): RealmId {
  const str = expectString(value, where, fail);
  if (!REALM_IDS.includes(str as RealmId)) {
    fail(`${where} 必须属于已知境界集合 ${REALM_IDS.join('/')}`);
  }
  return str as RealmId;
}

// ---------------------------------------------------------------------------
// realms.json 校验
// ---------------------------------------------------------------------------

/**
 * 校验 realms.json 的结构、数值范围与境界链完整性；非法配置抛错。
 * 导出供测试注入坏配置样本，模块加载时对真实配置调用一次。
 */
export function validateRealmsFile(raw: unknown): RealmsFileShape {
  const fail = makeFail('realms.json');
  const file = expectRecord(raw, '文件根', fail);

  // —— 时间常量（正整数：保证每秒微修为收益恒为整数） ——
  const tc = expectRecord(file.timeConstants, 'timeConstants', fail);
  const realSecondsPerGameYear = expectPositiveInt(
    tc.realSecondsPerGameYear,
    'timeConstants.realSecondsPerGameYear',
    fail,
  );
  const cultivationRoundSeconds = expectPositiveInt(
    tc.cultivationRoundSeconds,
    'timeConstants.cultivationRoundSeconds',
    fail,
  );
  if (cultivationRoundSeconds !== 5) fail('cultivationRoundSeconds 必须为5秒');
  const maxOfflineSeconds = expectPositiveInt(
    tc.maxOfflineSeconds,
    'timeConstants.maxOfflineSeconds',
    fail,
  );
  if (!Number.isInteger(maxOfflineSeconds / realSecondsPerGameYear)) {
    fail('timeConstants.maxOfflineSeconds 必须为 realSecondsPerGameYear 的整数倍（离线封顶对齐整游戏年）');
  }

  // —— 初始参数与压制/保底常量 ——
  const initial = expectRecord(file.initial, 'initial', fail);
  const startAge = expectPositiveInt(initial.startAge, 'initial.startAge', fail);

  const decay = expectRecord(file.decay, 'decay', fail);
  const decayRate = expectUnitInterval(
    decay.cultivationEfficiencyRate,
    'decay.cultivationEfficiencyRate',
    fail,
  );

  const injury = expectRecord(file.injury, 'injury', fail);
  const healYears = expectPositiveNumber(injury.healYears, 'injury.healYears', fail);
  const injuryRate = expectUnitInterval(
    injury.cultivationEfficiencyRate,
    'injury.cultivationEfficiencyRate',
    fail,
  );

  // 定点微修为精度前提（见 engine/precision.ts）：
  // 重伤/衰朽效率必须落在 1/8 网格上，保证「每秒微修为 = 速率 × 效率 × 8」恒为整数
  if (
    !Number.isInteger(8 * injuryRate) ||
    !Number.isInteger(8 * decayRate) ||
    !Number.isInteger(8 * injuryRate * decayRate)
  ) {
    fail(
      'injury/decay 效率必须落在 1/8 网格上（如 0.5、0.25），否则定点微修为结算将不精确',
    );
  }

  const tribulation = expectRecord(file.tribulation, 'tribulation', fail);
  const failBonusPerFail = expectUnitInterval(
    tribulation.failBonusPerFail,
    'tribulation.failBonusPerFail',
    fail,
  );
  const maxFailBonusStacks = expectPositiveInt(
    tribulation.maxFailBonusStacks,
    'tribulation.maxFailBonusStacks',
    fail,
  );

  // —— 境界数组 ——
  const rawRealms = expectArray(file.realms, 'realms', fail);
  const seenIds = new Set<string>();
  const realms: RealmConfig[] = rawRealms.map((rawRealm, index): RealmConfig => {
    const r = expectRecord(rawRealm, `realms[${index}]`, fail);
    const id = expectRealmId(r.id, `realms[${index}].id`, fail);
    if (seenIds.has(id)) fail(`realms[${index}].id 与前面的境界重复：${id}`);
    seenIds.add(id);

    const name = expectString(r.name, `realms[${index}].name`, fail);

    const rawPeriodNames = expectArray(
      r.periodNames,
      `realms[${index}].periodNames`,
      fail,
    );
    const periodNames = rawPeriodNames.map((p, i) =>
      expectString(p, `realms[${index}].periodNames[${i}]`, fail),
    );
    if (periodNames.length !== EXPECTED_PERIOD_COUNTS[id]) {
      fail(`realms[${index}]（${name}）的阶段数必须为 ${EXPECTED_PERIOD_COUNTS[id]}，实际 ${periodNames.length}`);
    }

    const layersPerPeriod = expectPositiveInt(
      r.layersPerPeriod,
      `realms[${index}].layersPerPeriod`,
      fail,
    );
    if (layersPerPeriod > 100) fail(`realms[${index}].layersPerPeriod 上限 100`);

    const expPerLayer = expectPositiveInt(r.expPerLayer, `realms[${index}].expPerLayer`, fail);
    const cultivationPerYear = expectPositiveInt(
      r.cultivationPerYear,
      `realms[${index}].cultivationPerYear`,
      fail,
    );
    const cultivationPerRound = expectPositiveInt(
      r.cultivationPerRound,
      `realms[${index}].cultivationPerRound`,
      fail,
    );
    const legacyExpPerLayer = expectPositiveInt(
      r.legacyExpPerLayer,
      `realms[${index}].legacyExpPerLayer`,
      fail,
    );
    const legacyCultivationPerYear = expectPositiveInt(
      r.legacyCultivationPerYear,
      `realms[${index}].legacyCultivationPerYear`,
      fail,
    );
    if (
      cultivationPerRound * realSecondsPerGameYear !==
      cultivationPerYear * cultivationRoundSeconds
    )
      fail('每轮与每年修为必须同源');
    if (expPerLayer * legacyCultivationPerYear !== legacyExpPerLayer * cultivationPerYear)
      fail('整数化不得改变基础成长时间比例');
    const baseLifespan = expectPositiveInt(
      r.baseLifespan,
      `realms[${index}].baseLifespan`,
      fail,
    );

    // 必需字段缺失与显式 null 严格区分（复审整改 R4）：
    // nextRealmId 与 tribulation 必须显式出现，缺失一律拒绝
    if (!Object.hasOwn(r, 'nextRealmId')) {
      fail(`realms[${index}].nextRealmId 字段缺失（终点境界也必须显式为 null）`);
    }
    if (!Object.hasOwn(r, 'tribulation')) {
      fail(`realms[${index}].tribulation 字段缺失（凡人直通与版本终点也必须显式为 null）`);
    }

    // nextRealmId：null 或已存在的其他境界
    let nextRealmId: RealmId | null = null;
    if (r.nextRealmId !== null && r.nextRealmId !== undefined) {
      nextRealmId = expectRealmId(r.nextRealmId, `realms[${index}].nextRealmId`, fail);
      if (nextRealmId === id) fail(`realms[${index}].nextRealmId 不得自引用`);
    }

    // 扣减率以整数分数配置，结算不经过浮点比例。
    let trib: RealmTribulationConfig | null = null;
    if (r.tribulation !== null && r.tribulation !== undefined) {
      const t = expectRecord(r.tribulation, `realms[${index}].tribulation`, fail);
      const lossNumerator = expectPositiveInt(
        t.failCultivationLossNumerator,
        `realms[${index}].tribulation.failCultivationLossNumerator`,
        fail,
      );
      const lossDenominator = expectPositiveInt(
        t.failCultivationLossDenominator,
        `realms[${index}].tribulation.failCultivationLossDenominator`,
        fail,
      );
      if (
        !Number.isSafeInteger(lossNumerator) ||
        !Number.isSafeInteger(lossDenominator) ||
        lossNumerator >= lossDenominator
      )
        fail('渡劫失败扣减须为安全正整数分数，且分子小于分母');
      trib = {
        baseSuccessRate: expectUnitInterval(
          t.baseSuccessRate,
          `realms[${index}].tribulation.baseSuccessRate`,
          fail,
        ),
        failCultivationLossNumerator: lossNumerator,
        failCultivationLossDenominator: lossDenominator,
      };
    }

    return {
      id,
      name,
      periodNames,
      layersPerPeriod,
      expPerLayer,
      cultivationPerYear,
      cultivationPerRound,
      legacyExpPerLayer,
      legacyCultivationPerYear,
      baseLifespan,
      nextRealmId,
      tribulation: trib,
    };
  });

  // —— 境界集合与顺序固定 ——
  const actualOrder = realms.map((r) => r.id).join('/');
  if (actualOrder !== REALM_IDS.join('/')) {
    fail(`境界 ID 集合或顺序必须为 ${REALM_IDS.join('/')}，实际 ${actualOrder}`);
  }

  // —— 突破模式位置契约（复审整改 R4）：区分缺失字段与显式 null ——
  // 凡人（首位）= 免渡劫直通（拜师引气）；元婴初期（末位）= 版本终点；
  // 中部境界（锻体/练气/筑基/金丹）必须配置合法渡劫，缺失或显式 null 均拒绝。
  for (let i = 0; i < realms.length; i += 1) {
    const realm = realms[i];
    const isTerminal = realm.nextRealmId === null;
    if (i === 0) {
      if (realm.tribulation !== null) {
        fail('凡人→锻体为免渡劫直通：realms[0].tribulation 必须为 null');
      }
      if (isTerminal) {
        fail('凡人必须有下一境界（realms[0].nextRealmId 不得为 null）');
      }
    } else if (isTerminal) {
      if (i !== realms.length - 1) {
        fail(
          `${realm.name} 不是最后一个境界，nextRealmId 不得为 null（仅元婴初期为版本终点）`,
        );
      }
      if (realm.tribulation !== null) {
        fail(`版本终点境界 ${realm.name} 不得配置渡劫`);
      }
    } else if (realm.tribulation === null) {
      fail(
        `${realm.name}（${realm.id}）处于境界链中部，必须配置渡劫：` +
          '字段缺失或显式 null 均拒绝，防止把概率渡劫静默降级为必定成功',
      );
    }
  }

  // —— 境界链完整性（复审整改 R3）：visited 集合防环 + 遍历上限双保险 ——
  const visited = new Set<string>();
  let cursor: RealmConfig | undefined = realms[0];
  const chain: RealmConfig[] = [];
  while (cursor !== undefined) {
    if (visited.has(cursor.id)) {
      fail(`nextRealmId 链在 ${cursor.id} 处成环（每境界只能被访问一次）`);
    }
    visited.add(cursor.id);
    chain.push(cursor);
    if (chain.length > realms.length) {
      fail('nextRealmId 链遍历步数超出境界总数（防御性上限，保证校验必终止）');
    }
    cursor =
      cursor.nextRealmId === null
        ? undefined
        : realms.find((r) => r.id === cursor?.nextRealmId);
  }
  if (chain.length !== realms.length || chain[chain.length - 1].nextRealmId !== null) {
    fail('nextRealmId 链必须从凡人无环贯通至元婴初期，且元婴初期 nextRealmId 为 null');
  }

  // —— 寿元沿境界链严格递增（GDD：突破大境界直接提升基础寿元上限） ——
  for (let i = 1; i < chain.length; i += 1) {
    if (chain[i].baseLifespan <= chain[i - 1].baseLifespan) {
      fail(`${chain[i].id} 的基础寿元必须高于 ${chain[i - 1].id}`);
    }
  }

  return deepFreeze({
    timeConstants: {
      realSecondsPerGameYear,
      maxOfflineSeconds,
      cultivationRoundSeconds,
    },
    initial: { startAge },
    decay: { cultivationEfficiencyRate: decayRate },
    injury: { healYears, cultivationEfficiencyRate: injuryRate },
    tribulation: { failBonusPerFail, maxFailBonusStacks },
    realms,
  });
}

// ---------------------------------------------------------------------------
// pills.json 校验
// ---------------------------------------------------------------------------

/**
 * 校验 pills.json：字段范围、ID 唯一、境界引用合法、延寿丹全境界覆盖、
 * 破境丹目标必须存在「带渡劫的前驱境界」。非法配置抛错。
 */
export function validatePillsFile(raw: unknown, realms: RealmsFileShape): PillsFileShape {
  const fail = makeFail('pills.json');
  const file = expectRecord(raw, '文件根', fail);

  // —— 延寿丹 ——
  const rawLongevityPills = expectArray(file.longevityPills, 'longevityPills', fail);
  const seenLongevityIds = new Set<string>();
  const longevityRealmSeen = new Set<string>();
  const longevityPills: LongevityPillConfig[] = rawLongevityPills.map(
    (rawPill, index): LongevityPillConfig => {
      const p = expectRecord(rawPill, `longevityPills[${index}]`, fail);
      const id = expectString(p.id, `longevityPills[${index}].id`, fail);
      if (seenLongevityIds.has(id)) fail(`longevityPills[${index}].id 重复：${id}`);
      seenLongevityIds.add(id);
      const name = expectString(p.name, `longevityPills[${index}].name`, fail);
      const realmId = expectRealmId(p.realmId, `longevityPills[${index}].realmId`, fail);
      if (longevityRealmSeen.has(realmId)) {
        fail(`longevityPills[${index}].realmId 与前面丹药同属 ${realmId}（每境界一款）`);
      }
      longevityRealmSeen.add(realmId);
      const effectYears = expectPositiveInt(
        p.effectYears,
        `longevityPills[${index}].effectYears`,
        fail,
      );
      const maxPerRealm = expectPositiveInt(
        p.maxPerRealm,
        `longevityPills[${index}].maxPerRealm`,
        fail,
      );
      return { id, name, realmId, effectYears, maxPerRealm };
    },
  );
  const missingLongevity = realms.realms
    .map((r) => r.id)
    .filter((id) => !longevityRealmSeen.has(id));
  if (missingLongevity.length > 0) {
    fail(`以下境界缺少对应品阶的延寿丹：${missingLongevity.join('/')}`);
  }

  // —— 破境丹 ——
  const rawBreakthroughPills = expectArray(file.breakthroughPills, 'breakthroughPills', fail);
  const seenBreakthroughIds = new Set<string>();
  const breakthroughPills: BreakthroughPillConfig[] = rawBreakthroughPills.map(
    (rawPill, index): BreakthroughPillConfig => {
      const p = expectRecord(rawPill, `breakthroughPills[${index}]`, fail);
      const id = expectString(p.id, `breakthroughPills[${index}].id`, fail);
      if (seenBreakthroughIds.has(id)) fail(`breakthroughPills[${index}].id 重复：${id}`);
      seenBreakthroughIds.add(id);
      const name = expectString(p.name, `breakthroughPills[${index}].name`, fail);
      const targetRealmId = expectRealmId(
        p.targetRealmId,
        `breakthroughPills[${index}].targetRealmId`,
        fail,
      );
      // 目标境界必须有「带渡劫配置的前驱境界」可服用
      const predecessor = realms.realms.find(
        (r) => r.nextRealmId === targetRealmId && r.tribulation !== null,
      );
      if (!predecessor) {
        fail(`breakthroughPills[${index}].targetRealmId=${targetRealmId} 不存在带渡劫的前驱境界`);
      }
      const bonus = expectUnitInterval(p.bonus, `breakthroughPills[${index}].bonus`, fail);
      const patternedBonus = expectUnitInterval(
        p.patternedBonus,
        `breakthroughPills[${index}].patternedBonus`,
        fail,
      );
      if (patternedBonus <= bonus) {
        fail(`breakthroughPills[${index}] 丹纹极品加成必须高于普通加成`);
      }
      return { id, name, targetRealmId, bonus, patternedBonus };
    },
  );

  return deepFreeze({ longevityPills, breakthroughPills });
}

// ---------------------------------------------------------------------------
// 校验后的全局配置单例（模块加载即校验，错误配置第一时间抛错）
// ---------------------------------------------------------------------------

const VALIDATED_REALMS: RealmsFileShape = validateRealmsFile(realmsFile);
const FROZEN_LEGACY_REALMS = validateRealmsFile(legacyRealmsFile).realms;
export function getLegacyRealmConfig(id: RealmId): RealmConfig {
  const realm = FROZEN_LEGACY_REALMS.find((entry) => entry.id === id);
  if (!realm) throw new Error('Invalid legacy realm');
  return realm;
}
const VALIDATED_PILLS: PillsFileShape = validatePillsFile(pillsFile, VALIDATED_REALMS);

/** 时间换算常量（前端首页与服务端 /health 均引用此权威值） */
export const TIME: TimeConstants = VALIDATED_REALMS.timeConstants;
/** 初始存档参数 */
export const INITIAL = VALIDATED_REALMS.initial;
/** 衰朽压制：寿元大限后修为获取效率折扣（GDD：降至 20%–30%） */
export const DECAY = VALIDATED_REALMS.decay;
/** 重伤：修炼效率减半，静养 healYears 游戏年后自愈 */
export const INJURY = VALIDATED_REALMS.injury;
/** 历劫悟道保底：每次渡劫失败 +10% 基础成功率，最多叠加 3 次 */
export const TRIBULATION = VALIDATED_REALMS.tribulation;
/** 川国六大境界配置（有序：凡人 → 元婴初期；深冻结只读） */
export const REALMS: readonly RealmConfig[] = VALIDATED_REALMS.realms;
/** 延寿丹配置（每境界一款同阶丹；深冻结只读） */
export const LONGEVITY_PILLS: readonly LongevityPillConfig[] = VALIDATED_PILLS.longevityPills;
/** 破境丹配置（筑基丹 / 结金丹 / 凝婴丹；深冻结只读） */
export const BREAKTHROUGH_PILLS: readonly BreakthroughPillConfig[] =
  VALIDATED_PILLS.breakthroughPills;

export function getRealmConfig(id: RealmId): RealmConfig {
  const realm = REALMS.find((r) => r.id === id);
  if (!realm) {
    throw new Error(`[shared/config] 未知的境界 ID：${id}（realms.json 缺失该境界配置）`);
  }
  return realm;
}

export function getLongevityPill(id: string): LongevityPillConfig | undefined {
  return LONGEVITY_PILLS.find((p) => p.id === id);
}

export function getBreakthroughPill(id: string): BreakthroughPillConfig | undefined {
  return BREAKTHROUGH_PILLS.find((p) => p.id === id);
}
