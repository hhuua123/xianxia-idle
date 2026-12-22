import { expect, it } from 'vitest';
import { COMBAT_STAT_IDS, getRealmBaseAttributes, validateRealmAttributesFile, getEquipmentStatContribution, getGearConfig,
  createInitialPlayerState, createPlayerCombatUnit, runBattle, addItem, equipGear, computeCombatStats, computeCombatStatsWithBreakdown, type RealmId } from '../index';
import table from '../config/realm_attributes_v1.json';
import equipment from '../../../scripts/attribute-v1/equipment_overrides_v1.json';
import golden from '../../../scripts/attribute-v1/attribute_golden_cases_v1.json';

const close = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9 + 1e-12 * Math.max(1, Math.abs(expected)));

it('164只读节点，11字段，144普通层、12期和3次大境界边界按六位精度验证', () => {
  expect(Object.keys(validateRealmAttributesFile(table))).toHaveLength(164);
  const counts = { ordinary: 0, period: 0, major: 0 };
  const micro = (value: number) => Math.round(value * 1e6);
  let lastIncrease = 0;
  for (const [i, row] of table.rows.entries()) {
    const stats = getRealmBaseAttributes({ ...row, realmId: row.realmId as RealmId });
    expect(Object.isFrozen(stats)).toBe(true);
    expect(Object.keys(stats)).toEqual([...COMBAT_STAT_IDS]);
    if (i < 4) continue;
    expect(Math.abs(25 * micro(stats.attack) - 3 * micro(stats.health))).toBeLessThanOrEqual(14);
    if (i === 4) continue;
    const previous = table.rows[i - 1];
    const hp = micro(stats.health);
    const oldHp = micro(previous.stats.health);
    if (row.realmId !== previous.realmId) {
      counts.major++;
      expect(Math.abs(50 * hp - 141 * oldHp)).toBeLessThanOrEqual(96);
      lastIncrease = 0;
    } else if (row.periodIndex !== previous.periodIndex) {
      counts.period++;
      expect(Math.abs(20 * hp - 27 * oldHp)).toBeLessThanOrEqual(24);
    } else {
      counts.ordinary++;
      expect(hp / oldHp).toBeCloseTo(1.005, 7);
      expect(hp - oldHp).toBeGreaterThan(lastIncrease);
      lastIncrease = hp - oldHp;
    }
  }
  expect(counts).toEqual({ordinary:144,period:12,major:3});
});

it('缺行、重行、错误字段、裸值超精度和非法节点均明确拒绝', () => {
  expect(() => validateRealmAttributesFile({...table, rows: table.rows.slice(1)})).toThrow(/missing/);
  expect(() => validateRealmAttributesFile({...table, rows: [...table.rows, table.rows[0]]})).toThrow(/duplicate/);
  for (const stats of [
    {...table.rows[0].stats, qiRecovery: undefined, spiritRecovery: 5},
    {...table.rows[0].stats, qiRecovery: 0.1234567},
    {...table.rows[0].stats, health: Infinity},
  ]) {
    const rows = [{...table.rows[0], stats}, ...table.rows.slice(1)];
    expect(() => validateRealmAttributesFile({...table, rows})).toThrow(/invalid/);
  }
  for (const realmId of ['mortal', 'body', 'huashen']) {
    expect(() => getRealmBaseAttributes({realmId:realmId as RealmId,periodIndex:0,layer:2})).toThrow(RangeError);
  }
});

it('39个发布装备的五档倍率与强化曲线一致；装备本体与强化在来源中各计一次', () => {
  expect(equipment.rows).toHaveLength(39);
  for (const row of equipment.rows) {
    // V1 装备独立快照，攻血沿用境界节点预算，商盟其余属性从练气标准套独立验算。
    const ratio = row.itemId === 'baiyushan_blade' ? 564.791713 / 491.897554 :
      row.itemId === 'jieyuan_blade' ? 228952.77011 / 22226.904425 :
      /_foundation_|^zixiaodi_blade/.test(row.itemId) ? 2352.124492 / 1200 :
      /_jindan_|^moyingu_blade/.test(row.itemId) ? 13831.224061 / 3600 :
      row.itemId.includes('_yuanying_') ? 162150.233402 / 18000 : 1;
    const expected = {...row.newBaseStats};
    for (const id of ['attack','health'] as const) {
      const value = expected[id];
      if (value) expected[id] = Math.round(value * ratio * 1e6) / 1e6;
    }
    const tier = ['foundation', 'jindan', 'yuanying'].findIndex(r => row.itemId.startsWith('commerce_' + r + '_'));
    if (tier >= 0) {
      const qi = equipment.rows.find(g => g.itemId === 'commerce_qi_' + row.slot)!.newBaseStats;
      for (const id of COMBAT_STAT_IDS) {
        if (id === 'health' || id === 'attack' || qi[id] === undefined) continue;
        expected[id] = Math.round(qi[id] * (1.42 * 1.7 ** tier) * 1e6) / 1e6;
      }
    }
    expect(getGearConfig(row.itemId)?.slot).toBe(row.slot);
    expect(getEquipmentStatContribution(row.itemId, 0).base).toEqual(expected);
    for (const [h,bonus] of [[0,0],[5,.4],[10,1],[15,1.9],[20,3.1]]) {
      const {base, enhancement, total} = getEquipmentStatContribution(row.itemId, h);
      for (const id of COMBAT_STAT_IDS) {
        close(total[id] ?? 0, (expected[id] ?? 0) * (1 + bonus));
        close(enhancement[id] ?? 0, (base[id] ?? 0) * bonus);
      }
    }
  }
  const prev = addItem(createInitialPlayerState(), 'gift_sword');
  const equip = equipGear(prev.nextState, prev.detail!.instanceIds[0]);
  equip.nextState.equipmentSlots.weapon!.enhanceLevel = 5;
  const {stats, steps} = computeCombatStatsWithBreakdown(equip.nextState, 'attack');
  const gear = steps.filter((step) => step.kind === 'gear');
  expect(gear.map((step) => step.gear?.component)).toEqual(['base', 'enhancement']);
  close(gear[0].raw, 4.61956);
  close(gear[1].raw, 1.847824);
  close(stats.attack, computeCombatStats(prev.nextState).attack + 6.467384);

});

it('逐项比对独立黄金节点和指定两来源夹具，不给真实玩家强制配比', () => {
  const select = (key: string) => {
    const [realmId, period, layer] = key.split(':');
    return getRealmBaseAttributes({realmId: realmId as RealmId, periodIndex: Number(period), layer: Number(layer)});
  };
  // 用闭式解交叉核对逐层数值表。保留凡人、锻体及命中等固定属性的原始快照。
  for (const {key, expectedStatsMicros: prior} of golden.goldenSnapshots) {
    const [realm,s,l] = key.split(':');
    const i = ['qi','foundation','jindan','yuanying'].indexOf(realm);
    const expectedStatsMicros = {...prior};
    if (i >= 0) {
      const health = 400 * 2.82 ** i * 1.35 ** ([0,2,4,8][i] + Number(s)) *
        1.005 ** (9 * ([0,3,6,11][i] + Number(s)) + Number(l) - 1);
      const z = Math.log(health / 400) / Math.log(3);
      const reduction = .15 + .17 * z / (z + 2);
      const resist = 100 * reduction / (1 - reduction);
      const scaled = {health, attack: health * .12, spirit: 120 + 40*z, qiRecovery: 12 + z,
        speed: 40 + 8*z, physicalResist: resist, magicResist: resist};
      for (const id of Object.keys(scaled) as (keyof typeof scaled)[])
        expectedStatsMicros[id] = Math.round(scaled[id] * 1e6);
    }
    const stats = select(key);
    for (const id of COMBAT_STAT_IDS)
      expect(Math.round(stats[id] * 1e6)).toBe(expectedStatsMicros[id]);
  }
  for (const fixture of golden.sameOldGearBoundaryFixtures) {
    const before = select(fixture.from);
    const after = select(fixture.to);
    for (const id of ['health','attack'] as const) {
      const gear = before[id] * 0.6;
      expect(gear / (before[id] + gear)).toBeCloseTo(0.375, 6);
      expect((after[id] + gear) / (before[id] + gear) - 1).toBeCloseTo(fixture.event === 'period' ? 0.21875 : 1.1375, 6);
    }
  }
});

it('跨大境界只在修士之间折算一次，双方换位同样生效，不改变存档面板', () => {
  const p = createInitialPlayerState();
  const unit = createPlayerCombatUnit(p);
  const a = {...unit, id:'high', cultivatorRealm:'foundation' as const};
  const b = {...unit, id:'low', cultivatorRealm:'qi' as const};
  const original = structuredClone([a,b]);
  const seed = {keyLow:91, keyHigh:73};
  const high = {...a, cultivatorRealm:undefined, stats:{...a.stats, attack:a.stats.attack*2}};
  const low = {...b, cultivatorRealm:undefined, stats:{...b.stats, attack:b.stats.attack*0.25}};
  expect(runBattle(a,b,seed)).toEqual(runBattle(high,low,seed));
  expect(runBattle(b,a,seed)).toEqual(runBattle(low,high,seed));
  const monster = {...b, cultivatorRealm:undefined};
  expect(runBattle(a,monster,seed)).toEqual(runBattle(a,{...b,cultivatorRealm:a.cultivatorRealm},seed));
  expect([a,b]).toEqual(original);
});
