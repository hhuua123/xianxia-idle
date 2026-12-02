import { expect, it } from 'vitest';
import { COMBAT_STAT_IDS, getRealmBaseAttributes, validateRealmAttributesFile, getEquipmentStatContribution, getGearConfig,
  createInitialPlayerState, addItem, equipGear, computeCombatStats, computeCombatStatsWithBreakdown, type RealmId } from '../index';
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
      expect(Math.abs(5 * hp - 9 * oldHp)).toBeLessThanOrEqual(7);
      lastIncrease = 0;
    } else if (row.periodIndex !== previous.periodIndex) {
      counts.period++;
      expect(Math.abs(20 * hp - 23 * oldHp)).toBeLessThanOrEqual(22);
    } else {
      counts.ordinary++;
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

it('39个发布装备的+0、+5、+10均为线性静态属性；装备本体与强化在来源中各计一次', () => {
  expect(equipment.rows).toHaveLength(39);
  for (const row of equipment.rows) {
    const expected = row.full10Stats;
    expect(getGearConfig(row.itemId)?.slot).toBe(row.slot);
    expect(getEquipmentStatContribution(row.itemId, 0).base).toEqual(row.newBaseStats);
    for (const h of [0, 5, 10]) {
      const {base, enhancement, total} = getEquipmentStatContribution(row.itemId, h);
      for (const id of COMBAT_STAT_IDS) {
        close(total[id] ?? 0, h === 10 ? expected[id] ?? 0 : (base[id] ?? 0) * (1 + 0.1 * h));
        close(enhancement[id] ?? 0, (base[id] ?? 0) * h / 10);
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
  close(gear[1].raw, 2.30978);
  close(stats.attack, computeCombatStats(prev.nextState).attack + 6.92934);

});

it('逐项比对独立黄金节点和指定两来源夹具，不给真实玩家强制配比', () => {
  const select = (key: string) => {
    const [realmId, period, layer] = key.split(':');
    return getRealmBaseAttributes({realmId: realmId as RealmId, periodIndex: Number(period), layer: Number(layer)});
  };
  for (const {key, expectedStatsMicros} of golden.goldenSnapshots) {
    const stats = select(key);
    for (const id of COMBAT_STAT_IDS)
      expect(Math.round(stats[id] * 1e6)).toBe(expectedStatsMicros[id]);
  }
  for (const fixture of golden.sameOldGearBoundaryFixtures) {
    const before = select(fixture.from);
    const after = select(fixture.to);
    for (const id of ['health','attack'] as const) {
      const gear = fixture.sameGear[id];
      expect(gear / (before[id] + gear)).toBeCloseTo(0.375, 6);
      expect((after[id] + gear) / (before[id] + gear) - 1).toBeCloseTo(fixture.event === 'period' ? 0.09375 : 0.5, 6);
    }
  }
});
