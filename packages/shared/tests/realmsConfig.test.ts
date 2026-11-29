import { describe, expect, it } from 'vitest';
import {
  BREAKTHROUGH_PILLS,
  DECAY,
  INJURY,
  LONGEVITY_PILLS,
  REALMS,
  TIME,
  TRIBULATION,
  getRealmConfig,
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

  it('基础寿元上限严格等于 GDD 数值：80 / 100 / 130 / 220 / 420 / 700', () => {
    expect(REALMS.map((r) => r.baseLifespan)).toEqual([80, 100, 130, 220, 420, 700]);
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
        (realm.expPerLayer * 10 * realm.periodNames.length) / realm.cultivationPerYear;
      const [lo, hi] = expectedCumulativeYears[realm.id];
      expect(cumulative).toBeGreaterThanOrEqual(lo);
      expect(cumulative).toBeLessThanOrEqual(hi);
    }
  });

  it('渡劫失败扣修为比率在 GDD 区间 25%–30%：低境界 25%、高境界 30%', () => {
    for (const id of ['body', 'qi'] as RealmId[]) {
      expect(getRealmConfig(id).tribulation?.failCultivationLossRate).toBe(0.25);
    }
    for (const id of ['foundation', 'jindan'] as RealmId[]) {
      expect(getRealmConfig(id).tribulation?.failCultivationLossRate).toBe(0.3);
    }
  });

  it('压制与保底常量符合 GDD：衰朽 25%、重伤减半且静养 0.5 年、保底 +10%×3', () => {
    expect(DECAY.cultivationEfficiencyRate).toBe(0.25);
    expect(INJURY.cultivationEfficiencyRate).toBe(0.5);
    expect(INJURY.healYears).toBe(0.5);
    expect(TRIBULATION.failBonusPerFail).toBe(0.1);
    expect(TRIBULATION.maxFailBonusStacks).toBe(3);
  });

  it('延寿丹：每境界一款同阶丹、每大境界限服 3 次、效果为正', () => {
    expect(LONGEVITY_PILLS).toHaveLength(6);
    expect(LONGEVITY_PILLS.map((p) => p.realmId)).toEqual(REALM_ORDER);
    for (const pill of LONGEVITY_PILLS) {
      expect(pill.effectYears).toBeGreaterThan(0);
      expect(pill.maxPerRealm).toBe(3);
    }
  });

  it('破境丹：筑基丹/结金丹/凝婴丹分别对应筑基/金丹/元婴渡劫，丹纹极品加成更高', () => {
    expect(BREAKTHROUGH_PILLS.map((p) => p.id)).toEqual([
      'pill_zhuji',
      'pill_jiejin',
      'pill_ningying',
    ]);
    expect(BREAKTHROUGH_PILLS.map((p) => p.targetRealmId)).toEqual([
      'foundation',
      'jindan',
      'yuanying',
    ] as RealmId[]);
    for (const pill of BREAKTHROUGH_PILLS) {
      expect(pill.patternedBonus).toBeGreaterThan(pill.bonus);
    }
  });
});
