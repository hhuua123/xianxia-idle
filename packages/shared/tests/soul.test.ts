import { getV3RateMicro } from '../engine/cultivationV3';
import { describe, it, expect } from 'vitest';
import * as g from '../index';
const seed = { keyLow: 4, keyHigh: 9 },
  hour = 3600000;
function player() {
  const now = 1800000000000;
  const p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.spiritArrayLevel = 50;
  return p;
}
function attempt(p: g.PlayerState, action: g.SoulAction, revision = g.getEstate(p).revision) {
  return g.replayAction(
    p,
    { kind: 'growth', command: { type: 'estate', intent: { type: 'soul', action }, revision } },
    seed,
  );
}
function act(p: g.PlayerState, a: g.SoulAction) {
  const r = attempt(p, a);
  expect(r.ok, r.reason).toBe(true);
  return r.nextState;
}
const tick = (p: g.PlayerState, ms: number) => g.applyCultivationTime(p, ms, undefined, seed).nextState;
const book = (p: g.PlayerState) => p.estate!.soul!;
const first = () => tick(act(player(), { op: 'intro' }), 600000);
const journey = { op: 'start', steps: 6, wish: 0, petId: null, food: false } as const;
function full() {
  const p = first(),
    s = book(p);
  for (const v of s.archives) {
    v.dates.fill(p.age);
    v.visits = 5;
    v.choice = 0;
  }
  s.visits = 60;
  return p;
}
function ready(p: g.PlayerState) {
  const cost = g.getTribulationPlan(p)!.costMicro;
  p.realm.cultivationMicro = cost;
  p.cultivationV3!.ledger.openingMicro = cost;
  return p;
}
describe('元婴分念与归档', () => {
  it('元婴内视可直接分念，旧境不能伪造仙鉴或越级开启后四路', () => {
    const p = player();
    p.mapProgress.lessons = [];
    const a = act(p, { op: 'intro' });
    expect(g.soulUnlocked(a)).toBe(true);
    a.realm.realmId = 'jindan';
    expect(g.validPlayerSaveState(a)).toBe(false);
    const b = first();
    book(b).archives[11].visits = 1;
    book(b).visits = 1;
    expect(g.validPlayerSaveState(b)).toBe(false);
    const malformed = g.freshSoul();
    malformed.archives = [];
    malformed.slots[0] = { volume: 7, lock: 10 };
    expect(g.soulSchema.safeParse(malformed).success).toBe(false);
  });
  it('灵根与建筑使用实际折后报价，仙田和原石产出保持原值', () => {
    const q = player();
    const p = full();
    p.spiritQi = 2500;
    for (const element of ['metal', 'wood', 'water', 'fire', 'earth'] as const) {
      p.spiritRoots.stages[element] = q.spiritRoots.stages[element] = 9;
      const cost = g.getSpiritRootUpgradePlan(q, element).qiCost;
      const plan = g.getSpiritRootUpgradePlan(p, element);
      expect(plan.qiCost).toBe(Math.ceil(cost * 0.98));
      const result = g.upgradeSpiritRoot(p, element);
      expect(result.ok).toBe(true);
      expect(p.spiritQi - result.nextState.spiritQi).toBe(plan.qiCost);
    }
    p.caveFacilityLevels.forest = q.caveFacilityLevels.forest = 20;
    p.caveFacilityLevels.mine = q.caveFacilityLevels.mine = 9;
    const original = g.getCaveV2Upgrade(q, 'mine').upgrade!.cost.wood;
    const wood = Math.ceil(original * 0.97);
    p.resources.wood = g.unitsToMicros(wood);
    expect(g.getCaveV2Upgrade(p, 'mine').upgrade?.cost.wood).toBe(wood);
    const result = g.upgradeCaveFacility(p, 'mine');
    expect(result.ok).toBe(true);
    expect(result.nextState.resources.wood).toBe(0);
    expect(g.getCaveV2Forecast(p, 'vein').output).toBe(g.getCaveV2Forecast(q, 'vein').output);
    expect(g.getCaveV2Forecast(p, 'forest').collectionPct).toBe(2);
    expect(
      g.getCaveV2Forecast(act(p, { op: 'place', volume: 4, slot: 0 }), 'forest').collectionPct,
    ).toBe(7);
    const garden = (p.estate!.garden = g.getGarden(p));
    const plot = { elapsed: 0, fed: false, repeat: false, fertilize: false };
    garden.plots[0] = { ...plot, crop: 'lingzhi' };
    garden.plots[12] = { ...plot, crop: 'lotus' };
    const split = structuredClone(p);
    g.advanceGarden(p, 1000, 1000);
    for (const n of [31, 250, 719]) g.advanceGarden(split, n, n);
    expect(garden.plots[0]?.elapsed).toBe(1100);
    expect(garden.plots[12]?.elapsed).toBe(1000);
    expect(split.estate!.garden!.plots).toEqual(garden.plots);
    expect(g.gardenMifaRate(p)).toBe(105);
    expect(g.gardenMifaRate(act(p, { op: 'place', volume: 10, slot: 0 }))).toBe(115);
  });
  it('满藏最后一程自动补留影，未用的口粮归还，不再重复发放旧物', () => {
    const p = full();
    const s = book(p);
    s.archives[0].dates[4] = null;
    p.estate!.puppet = g.getPuppet(p);
    p.estate!.puppet.stock[0][0] = 6;
    const trip = act(p, { ...journey, food: true });
    for (let i = 0; i < 6; i++) {
      g.advanceSoul(trip, 4 * hour, seed);
      expect(g.validEstate(trip.estate)).toBe(true);
    }
    expect(g.soulCount(book(trip))).toBe(60);
    expect(book(trip).archives.filter((a) => a.alternate)).toHaveLength(5);
    expect(trip.estate!.puppet!.stock[0][0]).toBe(5);
    expect(book(trip).visits).toBe(61);
  });
  it('门槛、序章、重放与权威报价', () => {
    const p = player();
    p.realm.realmId = 'jindan';
    expect(attempt(p, { op: 'intro' }).ok).toBe(false);
    expect(g.estateIntent.safeParse({ type: 'soul', action: { ...journey, seed: 0 } }).success).toBe(
      false,
    );
    const q = act(player(), { op: 'intro' });
    expect(attempt(q, { op: 'intro' }, 0).ok).toBe(false);
    const a = tick(q, 599999);
    expect(g.soulCount(book(a))).toBe(0);
    const b = tick(a, 1);
    expect(g.soulCount(book(b))).toBe(1);
    expect(g.validPlayerSaveState(b)).toBe(true);
    expect(attempt(b, { op: 'intro' }).ok).toBe(false);
    expect(attempt(b, { ...journey, wish: 6 }).ok).toBe(false);
    expect(attempt(b, { ...journey, petId: 9 }).ok).toBe(false);
    expect(attempt(b, { ...journey, food: true }).ok).toBe(false);
    expect(attempt(b, { op: 'place', slot: 0, volume: 0 }).ok).toBe(false);
    expect(attempt(b, { op: 'reply', volume: 0, choice: 1 }).ok).toBe(false);
  });
  it('定时分账、24 小时上限与短行一致，途中读信不会提前入藏', () => {
    const p = first(),
      a = act(p, journey);
    const t = tick(a, 4 * hour);
    expect(book(t).visits).toBe(1);
    expect(g.soulCount(book(t))).toBe(1);
    const long = tick(a, 24 * hour);
    expect(book(long).trip).toBeNull();
    expect(book(long).visits).toBe(6);
    expect(g.soulOpen(book(long), 4)).toBe(true);
    expect(g.validPlayerSaveState(long)).toBe(true);
    const split = tick(tick(a, 4 * hour + 123), 20 * hour - 123);
    expect(book(split)).toEqual(book(long));
    expect(split.realm.cultivationMicro).toEqual(long.realm.cultivationMicro);
    const overnight = tick(a, 25 * hour);
    expect(book(overnight)).toEqual(book(long));
    expect(overnight.realm.cultivationMicro).toBe(tick(long, hour).realm.cultivationMicro);
  });
  it('召回只扣已经动用的粮，不能用取消重掷', () => {
    const p = first();
    p.estate!.puppet = g.getPuppet(p);
    g.getPuppet(p).stock[0][0] = 24;
    const q = act(p, { ...journey, food: true });
    expect(g.getPuppet(q).stock[0][0]).toBe(18);
    const r = act(tick(q, hour), { op: 'recall' });
    expect(g.getPuppet(r).stock[0][0]).toBe(23);
    const t = tick(act(r, { ...journey, food: true }), 4 * hour);
    expect(book(t).trip!.log).toEqual(book(tick(q, 4 * hour)).trip!.log);
    const b = act(t, { op: 'recall' });
    expect(g.getPuppet(b).stock[0][0]).toBe(22);
    expect(attempt(b, { op: 'recall' }).ok).toBe(false);
  });
  it('全程入藏、保底、回信、重游、陈列与声望只结算一次', () => {
    for (let key = 0; key < 60; key++) {
      let p = first();
      for (let n = 0; n < 28 && g.soulCount(book(p)) < 60; n++) {
        const wish = key % 2 ? null : book(p).archives.findIndex((v) => v.dates[4] === null);
        p = act(p, { ...journey, wish });
        for (let k = 0; k < 6; k++) g.advanceSoul(p, 4 * hour, { ...seed, keyLow: key });
        if (!g.validEstate(p.estate)) throw Error(JSON.stringify(book(p)));
      }
      const s = book(p);
      expect(g.soulCount(s)).toBe(60);
      expect(s.visits).toBeLessThanOrEqual(167);
      expect(p.reputation).toBe(120);
      expect(attempt(p, journey).ok).toBe(false);
      p = act(p, { op: 'reply', volume: 0, choice: 1 });
      expect(attempt(p, { op: 'reply', volume: 0, choice: 0 }).ok).toBe(false);
      p = act(p, { op: 'revisit', volume: 0 });
      g.advanceSoul(p, 4 * hour, seed);
      expect(book(p).archives[0]).toMatchObject({ choice: 1, alternate: true });
      expect(p.reputation).toBe(120);
      expect(attempt(p, { op: 'revisit', volume: 0 }).ok).toBe(false);
      p = act(p, { op: 'place', slot: 0, volume: 0 });
      expect(attempt(p, { op: 'place', slot: 0, volume: 1 }).ok).toBe(false);
      g.advanceSoul(p, 24 * hour, seed);
      expect(attempt(p, { op: 'place', slot: 1, volume: 0 }).ok).toBe(false);
      p = act(p, { op: 'place', slot: 0, volume: 1 });
      expect(g.validPlayerSaveState(p)).toBe(true);
    }
  });
  it('全藏常驻与陈列，独立于闭关倍率和其他来源', () => {
    let p = full();
    p.realm.periodIndex = 1;
    expect(g.soulBuffs(book(p))).toMatchObject({
      xp: 150,
      base: 1,
      health: 6000,
      attack: 1000,
      crit: 1,
      spirit: 20,
      qiRecovery: 1,
      physicalResist: 1,
      magicResist: 1,
      beastAtk: 5,
      beastHP: 5,
      dan: 5,
      forge: 5,
      capacity: 4,
      array: 6,
      qi: 4,
      renown: 120,
      mifa: 5,
      plot: 10,
      building: 3,
    });
    const base = player();
    base.realm.periodIndex = 1;
    const rate = (p: g.PlayerState) => Number(getV3RateMicro(p, '15000')) / 57600;
    expect(rate(base)).toBe(9375);
    expect(rate(p)).toBe(9600);
    expect(g.getNaturalQiPerRound(p)).toBeCloseTo(61.24);
    expect(g.getSpiritArrayUpgradePlan(p).current.poolCapacity).toBe(2711);
    expect(g.computeCombatStats(p).attack - g.computeCombatStats(base).attack).toBeCloseTo(1000);
    expect(g.gardenWorkshopRemaining(p, 900000)).toBe(857143);
    p = act(p, { op: 'place', slot: 0, volume: 0 });
    p = act(p, { op: 'place', slot: 1, volume: 8 });
    expect(rate(p)).toBe(9720);
    expect(g.getNaturalQiPerRound(p)).toBeCloseTo(64.48);
    expect(g.getNaturalQiPerRound(tick(p, 5000))).toBeCloseTo(64.48);
    expect(g.validPlayerSaveState(tick(p, 3019))).toBe(true);
    expect(tick(tick(p, 2222), 2778).realm.cultivationMicro).toBe(tick(p, 5000).realm.cultivationMicro);
  });
  it('元婴遁仍判失败，只免一次，跨期补满，关闭和仅跨期有效', () => {
    const p = ready(player());
    const fail = (x: g.PlayerState) => g.attemptManualTribulation(x, { authoritativeRoll: 0.9999 });
    const first = fail(p);
    expect(first.ok).toBe(true);
    expect(first.detail).toMatchObject({
      success: false,
      escaped: true,
      consumedCultivationMicro: '0',
    });
    expect(first.nextState.breakthroughFailCount).toBe(1);
    expect(first.nextState.tribulation?.weaknessRemainingMs).toBe(0);
    const second = fail(first.nextState);
    expect(second.nextState.tribulation?.weaknessRemainingMs).toBe(600000);
    expect(second.nextState.realm.cultivationMicro).not.toBe(p.realm.cultivationMicro);
    for (const policy of ['off', 'period', 'realm'] as const) {
      const q = act(p, { op: 'protect', policy });
      expect(fail(q).nextState.tribulation?.weaknessRemainingMs).toBe(600000);
    }
    const r = first.nextState;
    r.realm.layer = 10;
    const crossed = g.attemptManualTribulation(ready(r), { authoritativeRoll: 0 });
    expect(crossed.nextState.realm.periodIndex).toBe(1);
    expect(g.getTribulationPlan(crossed.nextState)?.protectedBySoul).toBe(true);
  });
});
