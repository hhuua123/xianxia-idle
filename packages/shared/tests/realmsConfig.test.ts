import { describe, expect, it } from 'vitest';
import realmsJson from '../config/realms.json';
import pillsJson from '../config/pills.json';
import {
  POJING,
  getPojingPillForRealm,
  DECAY,
  INJURY,
  LONGEVITY_PILLS,
  REALMS,
  TIME,
  TRIBULATION,
  getRealmConfig,
  validatePillsFile,
  validateRealmsFile,
} from '../engine/config';
import type { RealmId } from '../types/player';

const REALM_ORDER: RealmId[] = [
  'mortal',
  'body',
  'qi',
  'foundation',
  'jindan',
  'yuanying',
];

/** 深拷贝原始 JSON 用于构造坏配置样本（不触碰已冻结的全局配置） */
function realmsFixture(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(realmsJson)) as unknown as Record<string, unknown>;
}

function pillsFixture(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(pillsJson)) as unknown as Record<string, unknown>;
}

function realmAt(fixture: Record<string, unknown>, index: number): Record<string, unknown> {
  const realms = fixture.realms as Array<Record<string, unknown>>;
  return realms[index];
}

describe('realms.json 数据驱动配置校验', () => {
  it('时间换算常量严格按 GDD：现实 2 小时 = 游戏 1 年，离线结算上限 24 小时', () => {
    expect(TIME.realSecondsPerGameYear).toBe(7200);
    expect(TIME.maxOfflineSeconds).toBe(86400);
  });

  it('包含川国六大境界，顺序与 ID 唯一性正确', () => {
    expect(REALMS.map((r) => r.id)).toEqual(REALM_ORDER);
    expect(new Set(REALMS.map((r) => r.id)).size).toBe(REALMS.length);
    expect(() => getRealmConfig('yuanying')).not.toThrow();
  });

  it('阶段划分符合 GDD：凡人过渡期 1 期；锻体/练气/筑基 3 期；金丹/元婴初期 5 期', () => {
    expect(REALMS[0].periodNames).toEqual(['凡人']);
    for (const id of ['body', 'qi', 'foundation'] as RealmId[]) {
      expect(getRealmConfig(id).periodNames).toEqual(['前期', '中期', '后期']);
    }
    for (const id of ['jindan', 'yuanying'] as RealmId[]) {
      expect(getRealmConfig(id).periodNames).toEqual([
        '前期',
        '中期',
        '后期',
        '巅峰',
        '圆满',
      ]);
    }
  });

  it('每阶段层数由 realms.json 的 layersPerPeriod 驱动（审核问题 4）', () => {
    for (const realm of REALMS) {
      expect(realm.layersPerPeriod).toBe(10);
    }
    // 凡人 1×10；锻体/练气/筑基 3×10 = 30 层；金丹/元婴初期 5×10 = 50 层
    expect(getRealmConfig('mortal').layersPerPeriod * 1).toBe(10);
    for (const id of ['body', 'qi', 'foundation'] as RealmId[]) {
      const realm = getRealmConfig(id);
      expect(realm.layersPerPeriod * realm.periodNames.length).toBe(30);
    }
    for (const id of ['jindan', 'yuanying'] as RealmId[]) {
      const realm = getRealmConfig(id);
      expect(realm.layersPerPeriod * realm.periodNames.length).toBe(50);
    }
  });

  it('基础寿元上限严格等于 GDD 数值：80 / 150 / 260 / 600 / 1500 / 3500', () => {
    expect(REALMS.map((r) => r.baseLifespan)).toEqual([80, 150, 260, 600, 1500, 3500]);
  });

  it('nextRealmId 链路正确：凡人免渡劫直通锻体，元婴初期为版本终点', () => {
    const mortal = getRealmConfig('mortal');
    expect(mortal.nextRealmId).toBe('body');
    expect(mortal.tribulation).toBeNull();
    for (const id of ['body', 'qi', 'foundation', 'jindan'] as RealmId[]) {
      const realm = getRealmConfig(id);
      const next = realm.nextRealmId;
      expect(next).not.toBeNull();
      const trib = realm.tribulation;
      expect(trib).not.toBeNull();
      if (trib && next) {
        expect(trib.baseSuccessRate).toBeGreaterThanOrEqual(0.5);
        expect(trib.baseSuccessRate).toBeLessThanOrEqual(0.6);
      }
    }
    expect(getRealmConfig('yuanying').nextRealmId).toBeNull();
    expect(getRealmConfig('yuanying').tribulation).toBeNull();
  });

  it('修炼节奏基准符合 GDD 停留目标（零散游玩累计消耗游戏年）', () => {
    // GDD §2.2：锻体约 6 年、练气约 12 年、筑基 24–36 年、金丹 72–96 年、元婴初期 180–204 年
    const expectedCumulativeYears: Record<RealmId, [number, number]> = {
      mortal: [0, 1],
      body: [5, 7],
      qi: [10, 14],
      foundation: [24, 36],
      jindan: [72, 96],
      yuanying: [180, 204],
    };
    let cumulative = 0;
    for (const realm of REALMS) {
      cumulative +=
        (realm.expPerLayer * realm.layersPerPeriod * realm.periodNames.length) /
        realm.cultivationPerYear;
      const [lo, hi] = expectedCumulativeYears[realm.id];
      expect(cumulative).toBeGreaterThanOrEqual(lo);
      expect(cumulative).toBeLessThanOrEqual(hi);
    }
  });

  it('渡劫失败扣修为比率在 GDD 区间 25%–30%：低境界 25%、高境界 30%', () => {
    for (const id of ['body', 'qi'] as RealmId[]) {
      expect(getRealmConfig(id).tribulation).toMatchObject({ failCultivationLossNumerator: 1, failCultivationLossDenominator: 4 });
    }
    for (const id of ['foundation', 'jindan'] as RealmId[]) {
      expect(getRealmConfig(id).tribulation).toMatchObject({ failCultivationLossNumerator: 3, failCultivationLossDenominator: 10 });
    }
  });

  it('压制与保底常量符合 GDD：衰朽 25%、重伤减半且静养 0.5 年、保底 +5%×20', () => {
    expect(DECAY.cultivationEfficiencyRate).toBe(0.25);
    expect(INJURY.cultivationEfficiencyRate).toBe(0.5);
    expect(INJURY.healYears).toBe(0.5);
    expect(TRIBULATION.failBonusPerFail).toBe(0.05);
    expect(TRIBULATION.maxFailBonusStacks).toBe(20);
  });

  it('延寿丹：每境界一款同阶丹、每大境界限服 3 次、效果为正', () => {
    expect(LONGEVITY_PILLS).toHaveLength(6);
    expect(LONGEVITY_PILLS.map((p) => p.realmId)).toEqual(REALM_ORDER);
    for (const pill of LONGEVITY_PILLS) {
      expect(pill.effectYears).toBeGreaterThan(0);
      expect(pill.maxPerRealm).toBe(3);
    }
  });

  it('破境丹：一至四品对应练气/筑基/金丹/元婴，每颗 +10%，小关 6 颗、大境界 10 颗封顶', () => {
    expect(POJING.pills.map((p) => p.id)).toEqual(['pojing_pill_1', 'pojing_pill_2', 'pojing_pill_3', 'pojing_pill_4']);
    expect(POJING.pills.map((p) => p.realmId)).toEqual(['qi', 'foundation', 'jindan', 'yuanying'] as RealmId[]);
    expect(POJING.bonusPerPill).toBe(0.1);
    expect(POJING.maxPerMinorGate).toBe(6);
    expect(POJING.maxPerRealmGate).toBe(10);
    expect(getPojingPillForRealm('body')).toBeUndefined();
    expect(getPojingPillForRealm('jindan')?.id).toBe('pojing_pill_3');
  });
});

describe('配置运行时校验：错误配置尽早报错（审核问题 7）', () => {
  it('当前 realms.json / pills.json 全量通过运行时校验（模块加载即已执行）', () => {
    expect(() => validateRealmsFile(realmsJson)).not.toThrow();
    const validated = validateRealmsFile(realmsJson);
    expect(() => validatePillsFile(pillsJson, validated)).not.toThrow();
  });

  it('境界 ID 重复 → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 1).id = 'mortal';
    expect(() => validateRealmsFile(fixture)).toThrow(/重复/);
  });

  it('nextRealmId 引用未知境界 → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 0).nextRealmId = 'nonexistent';
    expect(() => validateRealmsFile(fixture)).toThrow(/已知境界/);
  });

  it('nextRealmId 自引用 → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 1).nextRealmId = 'body';
    expect(() => validateRealmsFile(fixture)).toThrow(/自引用/);
  });

  it('渡劫基础成功率越界（> 1）→ 报错', () => {
    const fixture = realmsFixture();
    (realmAt(fixture, 1).tribulation as Record<string, unknown>).baseSuccessRate = 1.5;
    expect(() => validateRealmsFile(fixture)).toThrow(/baseSuccessRate/);
  });

  it('layersPerPeriod 非法（0 / 非整数）→ 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 0).layersPerPeriod = 0;
    expect(() => validateRealmsFile(fixture)).toThrow(/layersPerPeriod/);
    const fixture2 = realmsFixture();
    realmAt(fixture2, 0).layersPerPeriod = 1.5;
    expect(() => validateRealmsFile(fixture2)).toThrow(/layersPerPeriod/);
  });

  it('阶段数不符合结构约定 → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 1).periodNames = ['前期', '中期'];
    expect(() => validateRealmsFile(fixture)).toThrow(/阶段数/);
  });

  it('基础寿元未沿境界链递增 → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 2).baseLifespan = 80;
    expect(() => validateRealmsFile(fixture)).toThrow(/寿元/);
  });

  it('必要字段缺失 → 报错', () => {
    const fixture = realmsFixture();
    delete realmAt(fixture, 0).expPerLayer;
    expect(() => validateRealmsFile(fixture)).toThrow(/expPerLayer/);
  });

  it('终点境界配置渡劫 → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 5).tribulation = {
      baseSuccessRate: 0.5,
      failCultivationLossNumerator: 3, failCultivationLossDenominator: 10,
    };
    expect(() => validateRealmsFile(fixture)).toThrow(/终点境界/);
  });

  it('离线上限未对齐整游戏年 → 报错', () => {
    const fixture = realmsFixture();
    (fixture.timeConstants as Record<string, unknown>).maxOfflineSeconds = 9000;
    expect(() => validateRealmsFile(fixture)).toThrow(/整数倍/);
  });

  it('延寿丹品阶引用未知境界 → 报错', () => {
    const validated = validateRealmsFile(realmsJson);
    const fixture = pillsFixture();
    (fixture.longevityPills as Array<Record<string, unknown>>)[0].realmId = 'nonexistent';
    expect(() => validatePillsFile(fixture, validated)).toThrow(/已知境界/);
  });

  it('延寿丹境界覆盖不全（缺少一款）→ 报错', () => {
    const validated = validateRealmsFile(realmsJson);
    const fixture = pillsFixture();
    (fixture.longevityPills as Array<Record<string, unknown>>).splice(1, 1);
    expect(() => validatePillsFile(fixture, validated)).toThrow(/缺少/);
  });

  it('破境丹同境界重复 → 报错', () => {
    const validated = validateRealmsFile(realmsJson);
    const fixture = pillsFixture();
    const pojing = fixture.pojingPills as { pills: Array<Record<string, unknown>> };
    pojing.pills[1].realmId = 'qi';
    expect(() => validatePillsFile(fixture, validated)).toThrow(/境界重复/);
  });

  it('破境丹大境界上限小于小关上限 → 报错', () => {
    const validated = validateRealmsFile(realmsJson);
    const fixture = pillsFixture();
    (fixture.pojingPills as Record<string, unknown>).maxPerRealmGate = 3;
    expect(() => validatePillsFile(fixture, validated)).toThrow(/单次上限/);
  });
});

describe('境界链防环与贯通（复审 R3：环必须在校验器内主动拒绝，而非死循环）', () => {
  it('双节点环：qi → body → qi → … 立即报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 2).nextRealmId = 'body'; // body → qi → body
    expect(() => validateRealmsFile(fixture)).toThrow(/成环/);
  });

  it('回到起点：body → mortal → body → … 立即报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 1).nextRealmId = 'mortal';
    expect(() => validateRealmsFile(fixture)).toThrow(/成环/);
  });

  it('长环：jindan → body 形成四节点环，立即报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 4).nextRealmId = 'body'; // body→qi→foundation→jindan→body
    expect(() => validateRealmsFile(fixture)).toThrow(/成环/);
  });

  it('跳过锻体：链无法贯通全部境界 → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 0).nextRealmId = 'qi'; // body 不可达
    expect(() => validateRealmsFile(fixture)).toThrow(/贯通/);
  });

  it('中部境界提前终止：body.nextRealmId = null → 按位置契约报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 1).nextRealmId = null;
    expect(() => validateRealmsFile(fixture)).toThrow(/不得为 null/);
  });
});

describe('突破模式位置契约（复审 R4：区分必需字段缺失与显式 null）', () => {
  it('复审复现：删除锻体 tribulation 字段 → 报错（不再静默当作免渡劫）', () => {
    const fixture = realmsFixture();
    delete realmAt(fixture, 1).tribulation;
    expect(() => validateRealmsFile(fixture)).toThrow(/字段缺失/);
  });

  it('中部境界 tribulation 显式为 null → 报错', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 1).tribulation = null;
    expect(() => validateRealmsFile(fixture)).toThrow(/中部/);
  });

  it('删除凡人 tribulation 字段 → 报错（直通也必须显式 null）', () => {
    const fixture = realmsFixture();
    delete realmAt(fixture, 0).tribulation;
    expect(() => validateRealmsFile(fixture)).toThrow(/字段缺失/);
  });

  it('凡人配置渡劫对象 → 报错（凡人契约为免渡劫直通）', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 0).tribulation = {
      baseSuccessRate: 0.6,
      failCultivationLossNumerator: 1, failCultivationLossDenominator: 4,
    };
    expect(() => validateRealmsFile(fixture)).toThrow(/直通/);
  });

  it('删除元婴初期 nextRealmId 字段 → 报错（终点也必须显式 null）', () => {
    const fixture = realmsFixture();
    delete realmAt(fixture, 5).nextRealmId;
    expect(() => validateRealmsFile(fixture)).toThrow(/字段缺失/);
  });

  it('删除元婴初期 tribulation 字段 → 报错', () => {
    const fixture = realmsFixture();
    delete realmAt(fixture, 5).tribulation;
    expect(() => validateRealmsFile(fixture)).toThrow(/字段缺失/);
  });

  it('合法直通与合法终点：当前配置中凡人与元婴初期显式 null 通过校验', () => {
    const validated = validateRealmsFile(realmsJson);
    expect(validated.realms[0].tribulation).toBeNull();
    expect(validated.realms[5].tribulation).toBeNull();
    expect(validated.realms[5].nextRealmId).toBeNull();
  });
});

describe('定点精度前置校验（复审 R2：整数与效率网格约束）', () => {
  it('expPerLayer 非整数 → 报错（微修为阈值必须为整数）', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 0).expPerLayer = 2.5;
    expect(() => validateRealmsFile(fixture)).toThrow(/expPerLayer/);
  });

  it('cultivationPerYear 非整数 → 报错（每秒微修为收益必须为整数）', () => {
    const fixture = realmsFixture();
    realmAt(fixture, 0).cultivationPerYear = 100.5;
    expect(() => validateRealmsFile(fixture)).toThrow(/cultivationPerYear/);
  });

  it('衰朽效率脱离 1/8 网格（0.3）→ 报错', () => {
    const fixture = realmsFixture();
    (fixture.decay as Record<string, unknown>).cultivationEfficiencyRate = 0.3;
    expect(() => validateRealmsFile(fixture)).toThrow(/1\/8 网格/);
  });

  it('重伤效率脱离 1/8 网格（0.3）→ 报错', () => {
    const fixture = realmsFixture();
    (fixture.injury as Record<string, unknown>).cultivationEfficiencyRate = 0.3;
    expect(() => validateRealmsFile(fixture)).toThrow(/1\/8 网格/);
  });

  it('时间常量非整数 → 报错', () => {
    const fixture = realmsFixture();
    (fixture.timeConstants as Record<string, unknown>).realSecondsPerGameYear = 7200.5;
    expect(() => validateRealmsFile(fixture)).toThrow(/realSecondsPerGameYear/);
  });
});

describe('配置不可变性：深冻结防篡改（审核问题 7）', () => {
  it('全局配置对象与嵌套结构均已 Object.freeze', () => {
    expect(Object.isFrozen(TIME)).toBe(true);
    expect(Object.isFrozen(REALMS)).toBe(true);
    expect(Object.isFrozen(REALMS[0])).toBe(true);
    expect(Object.isFrozen(REALMS[0].periodNames)).toBe(true);
    expect(Object.isFrozen(LONGEVITY_PILLS[0])).toBe(true);
    expect(Object.isFrozen(POJING.pills[0])).toBe(true);
  });

  it('运行时篡改全局结算规则直接抛 TypeError', () => {
    expect(() => {
      (REALMS[0] as unknown as Record<string, unknown>).name = '篡改';
    }).toThrow(TypeError);
    expect(() => {
      (TIME as unknown as Record<string, unknown>).realSecondsPerGameYear = 1;
    }).toThrow(TypeError);
    expect(() => {
      (REALMS as unknown as unknown[]).push({});
    }).toThrow(TypeError);
    expect(() => {
      (LONGEVITY_PILLS[0] as unknown as Record<string, unknown>).effectYears = 999;
    }).toThrow(TypeError);
    // 篡改未生效
    expect(TIME.realSecondsPerGameYear).toBe(7200);
    expect(REALMS[0].name).toBe('凡人');
  });
});

it.each([
  [0, 10],
  [-1, 10],
  [3, 0],
  [3, 3],
  [4, 3],
  [1.5, 4],
  [1, Number.MAX_SAFE_INTEGER + 1],
  [NaN, 10],
])('失败扣减分数拒绝非法配置 %s/%s', (numerator, denominator) => {
  const fixture = realmsFixture();
  realmAt(fixture, 3).tribulation = {
    baseSuccessRate: 0.5,
    failCultivationLossNumerator: numerator,
    failCultivationLossDenominator: denominator,
  };
  expect(() => validateRealmsFile(fixture)).toThrow();
});
it('失败扣减整数分数必须显式配置，旧小数配置不能静默回退', () => {
  const fixture = realmsFixture();
  realmAt(fixture, 3).tribulation = {
    baseSuccessRate: 0.5,
    failCultivationLossRate: 0.3,
  };
  expect(() => validateRealmsFile(fixture)).toThrow(/failCultivationLossNumerator/);
});
