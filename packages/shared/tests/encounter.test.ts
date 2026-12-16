import { CULTIVATION_MICROS_PER_POINT } from '../engine/precision';
import { describe, it, expect } from 'vitest';
import {
  applyTimeTick,
  createInitialPlayerState,
  resolveEncounterChoice,
  ENCOUNTERS,
  validateEncounters,
  unitsToMicros,
  getFacilityUpgradePlan,
  upgradeCaveFacility,
  getFoodNetMicroPerSecond,
  autoBalanceFood,
  CAVE_FACILITIES,
  expPerLayerMicro,
  getRealmConfig,
} from '../index';
import { deepFreeze } from './deepFreeze';
import file from '../config/encounters.json';

describe('T1.3 闭关奇遇', () => {
  it('至少8条配置，恰好二选一，配置冻结且拒绝非法配置', () => {
    expect(ENCOUNTERS.entries.length).toBeGreaterThanOrEqual(8);
    expect(ENCOUNTERS.entries.every((e) => e.choices.length === 2)).toBe(true);
    expect(Object.isFrozen(ENCOUNTERS.entries[0].choices[0].reward)).toBe(true);
    for (const patch of [
      { intervalSeconds: 14399 },
      { intervalSeconds: 21601 },
      { maxPending: 4 },
      { entries: [file.entries[0]] },
    ])
      expect(() => validateEncounters({ ...file, ...patch })).toThrow();
    expect(() =>
      validateEncounters({
        ...file,
        entries: file.entries.map((e) => ({ ...e, choices: [e.choices[0]] })),
      }),
    ).toThrow();
  });
  it('6h触发1条，24h保留3条，72h与24h完整状态一致', () => {
    const s = createInitialPlayerState();
    expect(applyTimeTick(s, 21600).summary.newEncounterCount).toBe(1);
    const day = applyTimeTick(s, 86400);
    expect(day.summary.newEncounterCount).toBe(3);
    expect(day.nextState.encounter.pending).toHaveLength(3);
    expect(day.nextState.encounter.triggerCount).toBe(4);
    expect(applyTimeTick(s, 259200).nextState).toEqual(day.nextState);
    expect(applyTimeTick(day.nextState, 21600).summary.newEncounterCount).toBe(0);
  });
  it('触发前后与不同分批一致；满队列错过的事件不补发', () => {
    const s = createInitialPlayerState();
    expect(applyTimeTick(s, 17999).summary.newEncounterCount).toBe(0);
    expect(applyTimeTick(applyTimeTick(s, 17999).nextState, 1).summary.newEncounterCount).toBe(1);
    let split = s;
    for (let i = 0; i < 24; i++) split = applyTimeTick(split, 3600).nextState;
    expect(split.encounter).toEqual(applyTimeTick(s, 86400).nextState.encounter);
    const claimed = resolveEncounterChoice(split, 1, 0, 42).nextState;
    expect(applyTimeTick(claimed, 0).nextState.encounter.pending).toHaveLength(2);
    const next = applyTimeTick(claimed, 3600).nextState;
    expect(next.encounter.pending.map((p) => p.instanceId)).toEqual([2, 3, 5]);
  });
  it('两种选择互斥、防重复、防非法索引/seed且不修改冻结输入', () => {
    const s = applyTimeTick(createInitialPlayerState(), 18000).nextState;
    s.realm.cultivationMicro = 0;
    deepFreeze(s);
    const a = resolveEncounterChoice(s, 1, 0, 42),
      b = resolveEncounterChoice(s, 1, 1, 42);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.detail?.cultivationGainedMicro).toBeGreaterThan(0);
    expect(b.nextState.cultivationBuff).toEqual({
      efficiencyRate: 2,
      remainingSeconds: 1800,
    });
    expect(resolveEncounterChoice(a.nextState, 1, 1, 42).ok).toBe(false);
    for (const [id, choice, seed] of [
      [999, 0, 1],
      [1, -1, 1],
      [1, 2, 1],
      [1, 0, NaN],
      [1, 0, -1],
    ]) {
      const bad = resolveEncounterChoice(s, id, choice, seed);
      expect(bad.ok).toBe(false);
      expect(bad.nextState).toBe(s);
    }
    expect(s.encounter.pending).toHaveLength(1);
    expect(resolveEncounterChoice(s, 1, 0, 42)).toEqual(a);
  });
  it('所有配置的两个选项都能结算，收益安全非负，满修为不越界', () => {
    for (const e of ENCOUNTERS.entries)
      for (const index of [0, 1]) {
        const s = createInitialPlayerState();
        s.encounter.pending = [
          {
            instanceId: 1,
            encounterId: e.id,
            triggeredAtElapsedSeconds: 18000,
          },
        ];
        const result = resolveEncounterChoice(s, 1, index, 42);
        expect(result.ok).toBe(true);
        expect(
          Object.values(result.nextState.resources).every((v) => Number.isSafeInteger(v) && v >= 0),
        ).toBe(true);
      }
    const s = applyTimeTick(createInitialPlayerState(), 18000).nextState;
    const result = resolveEncounterChoice(s, 1, 0, 42);
    expect(result.detail?.cultivationGainedMicro).toBe(0);
    expect(result.nextState.realm.cultivationMicro).toBe(
      10 * expPerLayerMicro(getRealmConfig('mortal')),
    );
  });
  it('Buff整数到期、覆盖刷新、重伤与衰朽相乘，分批逐微一致', () => {
    const s = createInitialPlayerState();
    s.realm.realmId = 'yuanying';
    s.lifespan.base = 700;
    s.cultivationBuff = { efficiencyRate: 2, remainingSeconds: 7 };
    s.injury = { active: true, healAtAge: 702 };
    s.age = 701;
    const whole = applyTimeTick(s, 20).nextState;
    let split = s;
    for (const t of [3, 4, 1, 12]) split = applyTimeTick(split, t).nextState;
    expect(split.realm).toEqual(whole.realm);
    expect(split.cultivationBuff).toBe(null);
    expect(whole.realm.cultivationMicro).toBe(174 * CULTIVATION_MICROS_PER_POINT);
    const pending = applyTimeTick(createInitialPlayerState(), 18000).nextState;
    pending.cultivationBuff = { efficiencyRate: 2, remainingSeconds: 9999 };
    expect(
      resolveEncounterChoice(pending, 1, 1, 42).nextState.cultivationBuff?.remainingSeconds,
    ).toBe(1800);
  });
  it('出关纪要实际入账修为扣除封存溢出，不改旧收益字段契约', () => {
    const result = applyTimeTick(createInitialPlayerState(), 86400);
    expect(result.summary.cultivationAppliedMicro).toBe(
      19 * expPerLayerMicro(getRealmConfig('mortal')),
    );
    expect(result.summary.cultivationGainedMicro).toBe(
      ((86400 + 3 * 7200) / 5) * 20 * CULTIVATION_MICROS_PER_POINT,
    );
    expect(result.summary.lifespanConsumedYears).toBe(12);
    expect(result.summary.lifespanRemainingYears).toBe(52);
  });
});
describe('T1.3 设施升级与经营回归', () => {
  it('升级预览与实际扣费同源，资金不足与满级保持原状态', () => {
    const s = createInitialPlayerState();
    expect(upgradeCaveFacility(s, 'farm').nextState).toBe(s);
    s.resources.wood = unitsToMicros(40);
    s.resources.iron = unitsToMicros(20);
    s.caveServants.farm = 1;
    expect(getFacilityUpgradePlan(s, 'farm').affordable).toBe(true);
    deepFreeze(s);
    const up = upgradeCaveFacility(s, 'farm').nextState;
    expect(up.caveFacilityLevels.farm).toBe(2);
    expect(up.resources.wood).toBe(0);
    expect(up.resources.iron).toBe(0);
    expect(getFoodNetMicroPerSecond(up)).toBe(getFoodNetMicroPerSecond(s) * 2);
    const full = createInitialPlayerState();
    full.caveFacilityLevels.farm = 3;
    expect(upgradeCaveFacility(full, 'farm').nextState).toBe(full);
  });
  it('升级后配平读取灵田等级；所有设施等级组合的缺粮分批严格一致', () => {
    const s = createInitialPlayerState();
    s.caveFacilityLevels.farm = 3;
    s.caveServants = { farm: 0, forest: 4, mine: 4, garden: 0, vein: 0 };
    const balanced = autoBalanceFood(s).nextState;
    expect(balanced.caveServants.farm).toBe(2);
    expect(getFoodNetMicroPerSecond(balanced)).toBeGreaterThanOrEqual(0);
    for (let mask = 0; mask < 243; mask++) {
      const s = createInitialPlayerState();
      let n = mask;
      for (const f of CAVE_FACILITIES) {
        s.caveFacilityLevels[f.id] = (n % 3) + 1;
        n = Math.floor(n / 3);
      }
      s.caveServants = { farm: 1, forest: 3, mine: 3, garden: 1, vein: 1 };
      s.resources.food = 1000001;
      const whole = applyTimeTick(s, 10).nextState;
      let split = s;
      for (const t of [3, 1, 6]) split = applyTimeTick(split, t).nextState;
      expect(split.resources).toEqual(whole.resources);
      expect(split.caveHalted).toBe(whole.caveHalted);
    }
  });
});

it('每枚玉简均有实物路线，按选择发放且不可重复领取', () => {
  for (const entry of ENCOUNTERS.entries) {
    const p = applyTimeTick(createInitialPlayerState(), 18000).nextState;
    p.encounter.pending[0].encounterId = entry.id;
    const index = entry.choices.findIndex(choice => choice.reward.item);
    const item = entry.choices[index].reward.item!;
    const r = resolveEncounterChoice(p,1,index,42);
    expect(r.ok).toBe(true);
    expect(r.nextState.inventory.find(row => row.itemId === item.itemId)?.quantity).toBe(item.quantity);
    expect(resolveEncounterChoice(r.nextState,1,index,42).nextState).toBe(r.nextState);
  }
});
