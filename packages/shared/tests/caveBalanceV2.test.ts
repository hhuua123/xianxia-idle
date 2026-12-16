import { describe, it, expect } from 'vitest';
import * as g from '../index';

// 洞府数值 V2（灵粮约束版）：参考点由用户给出，此处逐条写死，不从运行时配置反推。
const now = 1800000000000;
const micro = g.unitsToMicros;
const create = () => g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now), now, true);
const row = (level: number) => g.CAVE_BALANCE_V2_LEVELS[level - 1];
const cost = (id: g.CaveFacilityId, level: number) => row(level)[id].upgrade;
const sum = (id: g.CaveFacilityId, from: number, to: number) => {
  let total = 0;
  for (let level = from; level < to; level++) total += cost(id, level);
  return total;
};

describe('洞府数值 V2：升级灵木与仓容量曲线', () => {
  it('升级灵木逐条吻合用户参考点（矿场 61→71 累计给定 307269，公式 307260，差 9 视为笔误）', () => {
    expect([cost('farm', 1), sum('farm', 1, 11), cost('farm', 55), sum('farm', 55, 65)]).toEqual([144, 9864, 28944, 420120]);
    expect([cost('forest', 1), sum('forest', 1, 11), cost('forest', 56), sum('forest', 56, 66)]).toEqual([120, 8220, 24300, 377100]);
    for (const id of ['garden', 'mine'] as const) expect([cost(id, 1), sum(id, 1, 11)]).toEqual([72, 4932]);
    expect([cost('garden', 69), sum('garden', 69, 79)]).toEqual([31104, 315900]);
    expect(cost('mine', 61)).toBe(30240);
    expect(sum('mine', 61, 71)).toBe(307260);
  });

  it('仓容量吻合参考点（灵脉 62 级 404640 ≈ 40.46 万）', () => {
    expect(g.CAVE_V2_IDS.map(id => row(1)[id].capacity)).toEqual([480, 240, 120, 120, 960]);
    expect(row(55).farm.capacity).toBe(96480);
    expect(row(56).forest.capacity).toBe(48600);
    expect(row(69).garden.capacity).toBe(51840);
    expect(row(61).mine.capacity).toBe(50400);
    expect(row(62).vein.capacity).toBe(404640);
  });

  it('20 级一阶：阶内每级 +1.5 倍基数，21/41/…/181 级为上一级加一步后翻倍', () => {
    expect(g.CAVE_BALANCE_V2_LEVELS).toHaveLength(200);
    const m = g.CAVE_BALANCE_V2_MULTIPLIERS.map(BigInt); // 以 1/2 为单位
    expect(m[0]).toBe(2n);
    for (let level = 2; level <= 200; level++) {
      const expected = (level - 1) % 20 === 0 ? (m[level - 2] + 3n) * 2n : m[level - 2] + 3n;
      if (level > 2) expect(m[level - 1]).toBe(expected);
      for (const id of g.CAVE_V2_IDS) {
        expect(row(level)[id].capacity).toBeGreaterThan(row(level - 1)[id].capacity);
        expect(Number.isSafeInteger(micro(row(level)[id].capacity))).toBe(true);
      }
    }
    expect([21, 41, 61, 81, 101, 121, 141, 161, 181].map(level => row(level).forest.capacity / row(level - 1).forest.capacity >= 2)).toEqual(Array(9).fill(true));
  });

  it('21 级林场即可存够灵田 40→41 的灵木；20 级不够；同级林场永远能承担任一设施的升级', () => {
    expect(cost('farm', 40)).toBe(12744);
    expect(row(21).forest.capacity).toBe(14400);
    expect(row(20).forest.capacity).toBeLessThan(cost('farm', 40));
    for (let level = 1; level < 200; level++)
      for (const id of g.CAVE_V2_IDS) expect(cost(id, level)).toBeLessThanOrEqual(row(level).forest.capacity);
  });

  it('引擎报价与扣费按 V2 曲线执行，且不改变输入状态', () => {
    const p = create();
    expect(p.qiV2?.balanceVersion).toBe(2);
    p.caveFacilityLevels.forest = 21; p.caveFacilityLevels.farm = 40;
    p.resources.wood = micro(12744);
    const plan = g.getCaveV2Upgrade(p, 'farm');
    expect(plan).toMatchObject({ affordable: true, capacityBlocked: false, upgrade: { level: 41, cost: { wood: 12744 } } });
    const before = JSON.stringify(p), result = g.upgradeCaveFacility(p, 'farm');
    expect(result.ok).toBe(true);
    expect(result.nextState.resources.wood).toBe(0);
    expect(result.nextState.caveFacilityLevels.farm).toBe(41);
    expect(g.validPlayerSaveState(result.nextState)).toBe(true);
    expect(JSON.stringify(p)).toBe(before);
    const blocked = { ...p, caveFacilityLevels: { ...p.caveFacilityLevels, forest: 20 } };
    expect(g.getCaveV2Upgrade(blocked, 'farm')).toMatchObject({ capacityBlocked: true, affordable: false });
  });
});

describe('洞府数值 V2：每轮产出与灵粮消耗', () => {
  it('灵脉每灵仆 0.1，灵田 3，其余每灵仆 2；灵粮消耗 灵脉 3、林场 2、药园/矿场 4、灵田 0', () => {
    const p = create();
    expect(g.CAVE_V2_IDS.map(id => g.caveV2Output(p, id))).toEqual([3, 2, 2, 2, 0.1]);
    expect(Object.fromEntries(g.CAVE_V2_IDS.map(id => [id, g.caveV2Wage(p, id)])))
      .toEqual({ farm: 0, forest: 2, mine: 4, garden: 4, vein: 3 });
  });

  it('一轮结算：先发灵粮，发得起才产出', () => {
    const p = create();
    p.caveServants = { farm: 4, forest: 1, mine: 1, garden: 1, vein: 1 };
    expect(g.getCavePayroll(p)).toMatchObject({ gross: 12, wages: 13, canPay: false });
    expect(g.applyCultivationTime(p, 10000).nextState.resources).toMatchObject({ food: micro(12), wood: 0, iron: 0, herb: 0, rawOre: 0 });
    p.resources.food = micro(100);
    const paid = g.applyCultivationTime(p, 10000);
    expect(paid.summary.cavePaidRounds).toBe(1);
    expect(paid.nextState.resources).toMatchObject({ food: micro(99), wood: micro(2), iron: micro(2), herb: micro(2), rawOre: micro(0.1) });
  });

  it('初始 7 灵田 + 林场/药园/矿场各 1：每轮净增 11 灵粮', () => {
    const p = create();
    expect(p.caveServants).toEqual({ farm: 7, forest: 1, garden: 1, mine: 1, vein: 0 });
    expect(g.getCavePayroll(p)).toMatchObject({ gross: 21, wages: 10, canPay: true });
    expect(g.applyCultivationTime(p, 10000).nextState.resources).toMatchObject({ food: micro(11), wood: micro(2), iron: micro(2), herb: micro(2) });
  });
});

describe('洞府数值 V2：存档迁移', () => {
  const v1 = () => { const p = create(); p.qiV2!.balanceVersion = 1; return p; };

  it('V1 档等级、灵仆不变；超出新容量的灵粮整笔转暂存；幂等且可经 JSON 重载', () => {
    const p = v1();
    for (const id of g.CAVE_V2_IDS) p.caveFacilityLevels[id] = 20;
    p.qiV2!.recruited = 50;
    p.caveServants = { farm: 30, forest: 10, mine: 5, garden: 5, vein: 5 };
    for (const key of g.CAVE_WAREHOUSES) p.resources[key] = g.caveV2Capacity(p, key);
    expect(p.resources.food).toBe(micro(15750));
    expect(g.validPlayerSaveState(p)).toBe(true);
    const before = JSON.stringify(p);
    const next = g.prepareCloudPlayerSave(p).state;
    expect(JSON.stringify(p)).toBe(before);
    expect(next.qiV2?.balanceVersion).toBe(2);
    expect(next.caveFacilityLevels).toEqual(p.caveFacilityLevels);
    expect(next.caveServants).toEqual(p.caveServants);
    expect(g.getCaveServantTotal(next)).toBe(60);
    expect(next.resources.food).toBe(micro(13680));
    expect(next.qiV2?.warehouseEscrow.food).toBe(p.qiV2!.warehouseEscrow.food + micro(15750 - 13680));
    expect(next.qiV2?.balanceV2Migration?.transferred).toEqual({ food: micro(2070), wood: 0, herb: 0, iron: 0, rawOre: 0 });
    for (const key of ['wood', 'iron', 'herb', 'rawOre'] as const) expect(next.resources[key]).toBe(p.resources[key]);
    expect(g.validPlayerSaveState(next)).toBe(true);
    expect(g.migrateCaveArrayBalance(next)).toBe(next);
    expect(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(next))).state).toEqual(next);
  });

  it('容量不缩水的普通档不留迁移回执；版本与回执不一致的档被拒绝', () => {
    const next = g.migrateCaveArrayBalance(v1());
    expect(next.qiV2?.balanceVersion).toBe(2);
    expect(next.qiV2?.balanceV2Migration).toBeUndefined();
    const bad = JSON.parse(JSON.stringify(v1()));
    bad.qiV2.balanceV2Migration = { sourceBalances: { food: 0, wood: 0, herb: 0, iron: 0, rawOre: 0 }, transferred: { food: 0, wood: 0, herb: 0, iron: 0, rawOre: 0 } };
    expect(g.validPlayerSaveState(bad)).toBe(false);
  });
});
