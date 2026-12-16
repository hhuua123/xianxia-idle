import { it, expect } from 'vitest';
import * as g from '../index';
const seed = { keyLow: 4, keyHigh: 9 },
  now = 1800000000000,
  m = g.unitsToMicros,
  h = g.HOUR;
function fixture() {
  let p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'foundation';
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.joinSect(p, 'qingyun').nextState;
  p.resources.spiritStone = m(10000);
  p.resources.herb = m(3000);
  p.spiritArrayLevel = 10;
  for (const id of g.CAVE_V2_IDS) p.caveFacilityLevels[id] = 21;
  p.estate = {
    ...g.getEstate(p),
    rank: 2,
    paid: 2250,
    placedAt: p.age,
    puppet: {
      ...g.getPuppet(p),
      drawing: 'learned',
      units: [{ parts: Array(9).fill(10), grade: 1, duty: { kind: 'idle' } }],
    },
  };
  for (const row of g.getPuppet(p).stock) row.fill(20);
  expect(g.validEstate(p.estate)).toBe(true);
  expect(g.validPlayerSaveState(p)).toBe(true);
  return p;
}
function run(p: g.PlayerState, action: g.GardenAction, revision = g.getEstate(p).revision) {
  return g.replayAction(
    p,
    { kind: 'growth', command: { type: 'estate', intent: { type: 'garden', action }, revision } },
    seed,
  );
}
function act(p: g.PlayerState, a: g.GardenAction) {
  const r = run(p, a);
  expect(r.ok, r.reason).toBe(true);
  expect(g.validPlayerSaveState(JSON.parse(JSON.stringify(r.nextState)))).toBe(true);
  return r.nextState;
}
function stocked() {
  const p = fixture();
  p.estate!.garden = g.getGarden(p);
  for (const id in g.goods) p.estate!.garden.stock[id] = 4;
  return p;
}
const tick = (p: g.PlayerState, ms: number, eligible = ms) =>
  g.applyCultivationTime(p, ms, eligible, seed).nextState;
it('grants one field, charges refined materials once and enforces realm and crop limits', () => {
  let p = fixture();
  expect(run(p, { op: 'open', slot: 3 }).ok).toBe(false);
  expect(run(p, { op: 'open', slot: 12 }).ok).toBe(false);
  expect(run(p, { op: 'plant', slot: 0, crop: 'lotus' }).ok).toBe(false);
  const next = act(p, { op: 'open', slot: 1 });
  expect(g.getPuppet(p).stock[1][0]).toBe(20);
  expect(g.getPuppet(next).stock[3][0]).toBe(18);
  expect(next.resources.spiritStone).toBe(m(9800));
  expect(run(next, { op: 'open', slot: 2 }, 0).ok).toBe(false);
  p = act(next, { op: 'plant', slot: 0, crop: 'sunflower' });
  p = act(p, { op: 'harvest' });
  expect(g.getGarden(p).stock.sunflower).toBe(1);
  p = act(p, { op: 'plant', slot: 1, crop: 'lingzhi' });
  expect(run(p, { op: 'harvest' }).ok).toBe(false);
  p.realm.realmId = 'jindan';
  p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
  p = act(p, { op: 'open', slot: 12 });
  expect(run(p, { op: 'plant', slot: 12, crop: 'wind' }).ok).toBe(false);
  p = act(p, { op: 'plant', slot: 12, crop: 'lotus' });
  p = act(p, { op: 'fertilize', slot: 12 });
  expect(g.getGarden(p).plots[12]?.elapsed).toBe(12 * h);
  expect(run(p, { op: 'fertilize', slot: 12 }).ok).toBe(false);
});
it('a keeper repeats only selected crops during the eligible window, consuming one fertilizer per crop', () => {
  let p = fixture();
  p.estate!.planted = true;
  p = act(p, { op: 'plant', slot: 0, crop: 'lingzhi' });
  const manage = { op: 'manage', slot: 0, repeat: true, fertilize: true } as const;
  expect(run(p, manage).ok).toBe(false);
  p = g.replayAction(
    p,
    {
      kind: 'growth',
      command: {
        type: 'estate',
        intent: { type: 'puppet', action: { op: 'assign', slot: 1, duty: { kind: 'garden' } } },
        revision: p.estate!.revision,
      },
    },
    seed,
  ).nextState;
  p = act(p, manage);
  const next = tick(p, 17 * h, 3 * h);
  expect(g.getGarden(next).stock.lingzhi).toBe(2);
  expect(g.getGarden(next).plots[0]?.elapsed).toBe(h / 2);
  expect(g.getPuppet(next).stock[3][0]).toBe(17);
  expect(g.getGarden(p).stock.lingzhi).toBeUndefined();
  expect(g.validPlayerSaveState(next)).toBe(true);
});
it('baths apply permanent attributes with independent caps, substitute and atomic deductions', () => {
  let p = stocked();
  const old = g.computeCombatStats(p);
  for (const id of Object.keys(g.baths) as g.Bath[])
    p = act(p, { op: 'bath', id, rank: 0, substitute: id === 'mind' });
  const updated = g.computeCombatStats(p);
  for (const b of Object.values(g.baths)) expect(updated[b.stat]).toBeGreaterThan(old[b.stat]);
  expect(g.getGarden(p).stock.nine).toBe(3);
  expect(g.getPuppet(p).stock[2][0]).toBe(19);
  g.getGarden(p).baths[0].jade = 20;
  expect(run(p, { op: 'bath', id: 'jade', rank: 0, substitute: true }).ok).toBe(false);
  expect(run(p, { op: 'bath', id: 'jade', rank: 1 }).ok).toBe(false);
  g.getPuppet(p).stock[2][0] = 0;
  const failed = run(p, { op: 'bath', id: 'gold', rank: 0 });
  expect(failed.ok).toBe(false);
  expect(failed.nextState).toEqual(p);
});
it('tea overrides thought incense, time boundaries and fractional progress are stable', () => {
  let p = stocked();
  p.mifa = {
    active: 'sun',
    books: [{ id: 'sun', tier: 1, level: 1, xp: 0, ms: 0 }],
    gates: [],
    work: 0,
  };
  p = act(p, { op: 'tree', id: 'wisdom' });
  p = act(p, { op: 'use', id: 'thought' });
  p = act(p, { op: 'use', id: 'tea' });
  expect(g.gardenMifaRate(p)).toBe(151);
  const garden = g.getGarden(p);
  garden.incense!.left = 4201;
  garden.tea = 2401;
  garden.trees.wisdom.age = g.treeAgeMs(100) - 3601;
  const next = tick(p, 5201);
  const sliced = [2401, 1200, 600, 1000].reduce((s, ms) => tick(s, ms), p);
  expect(g.getGarden(next)).toEqual(g.getGarden(sliced));
  expect(next.mifa).toEqual(sliced.mifa);
  expect(next.mifa!.books[0].ms).toBe(Math.floor(2401 * 1.51 + 1200 * 1.26 + 600 * 1.28 + 1000 * 1.03));
  expect(g.gardenMifaRate(next)).toBe(103);
  expect(g.validPlayerSaveState(next)).toBe(true);
});
it('auto incense stops at exhaustion, replacing requires the right current scent', () => {
  let p = stocked();
  p = act(p, { op: 'make', id: 'focus', count: 2 });
  p = act(p, { op: 'use', id: 'focus' });
  expect(run(p, { op: 'use', id: 'gather' }).ok).toBe(false);
  p = act(p, { op: 'auto', enabled: true });
  g.getGarden(p).incense!.left = 2200;
  const one = tick(p, 5000, 3000);
  expect(g.getGarden(one).incense!.left).toBe(8 * h - 800);
  expect(g.getGarden(one).stock.focus).toBe(4);
  const q = act(one, { op: 'use', id: 'gather', replace: 'focus' });
  expect(g.gardenQiBp(q)).toBe(1500);
  expect(g.gardenCultivationBp(q)).toBe(0);
  expect(g.getGarden(q).auto).toBe(false);
  const off = g.getGarden(p);
  off.stock.focus = 0;
  expect(g.getGarden(tick(p, 2300)).incense).toBeNull();
});
it('only one tree grows, its clock is capped but changing trees uses wall time and fruits can only be claimed once', () => {
  let p = stocked();
  p = act(p, { op: 'tree', id: 'life' });
  expect(run(p, { op: 'tree', id: 'origin' }).ok).toBe(false);
  expect(g.gardenRewardTree(p, 'vine')).toBe(true);
  expect(g.gardenRewardTree(p, 'vine')).toBe(false);
  expect(run(p, { op: 'tree', id: 'vine' }).ok).toBe(false);
  p = act(p, { op: 'feed', id: 'life', tier: 4 });
  expect(g.treeBonus(p, 'life')).toBe(4);
  const a = g.getGarden(p);
  a.trees.life.fruitMs = 360 * h - 1000;
  p = tick(p, 25 * h, 1000);
  expect(g.getGarden(p).trees.vine.age).toBe(0);
  expect(g.getGarden(p).trees.life.age).toBe(g.treeAgeMs(3000) + 1000);
  p = act(p, { op: 'pick', id: 'life' });
  expect(run(p, { op: 'pick', id: 'life' }).ok).toBe(false);
  p = act(p, { op: 'fruit', id: 'lifeFruit' });
  expect(p.lifespan.bonusYears).toBe(30);
  p = act(p, { op: 'tree', id: 'vine' });
  expect(g.treeBonus(p, 'life')).toBe(0);
  expect(g.treeBonus(p, 'vine')).toBe(2);
});
it('aided alchemy reserves stock for each furnace and delivers after the accelerated interval', () => {
  let p = stocked();
  const recipeId = 'foundation_breakthrough';
  p.alchemy = { ...g.freshAlchemy(), rank: 1, apprenticed: true, learnedRecipes: [recipeId] };
  p = g.addItem(g.addItem(p, 'lingcao_2', 40).nextState, 'jingpo_2', 6).nextState;
  p = act(p, { op: 'use', id: 'craft' });
  const intent = { type: 'craft' as const, recipeId, batches: 2, dew: 'sunflower' as const };
  const result = g.executeAlchemy(p, { intent, actionId: 1, quote: g.alchemyQuote(p, intent) }, seed);
  expect(result.ok, result.reason).toBe(true);
  p = result.nextState;
  expect(g.getGarden(p).stock.sunflower).toBe(2);
  expect(g.countUnlockedItem(p, 'jingpo_2')).toBe(0);
  expect(g.gardenWorkshopRemaining(p, g.ALCHEMY.batchDurationMs)).toBe(720000);
  p = tick(p, 719999);
  const collect = { type: 'collect' as const };
  const pickup = (s: g.PlayerState) =>
    g.executeAlchemy(s, { intent: collect, actionId: 2, quote: g.alchemyQuote(s, collect) }, seed);
  expect(pickup(p).ok).toBe(false);
  p = tick(p, 1);
  expect(pickup(p).ok).toBe(true);
  expect(g.validPlayerSaveState(pickup(p).nextState)).toBe(true);
});
it('a completed trip, a successful reception and the auction each grant a distinct tree', () => {
  let p = fixture();
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(now / 1000)));
  p.travel = g.travelState(p);
  p.travel.active = {
    zone: 0,
    path: [2],
    line: '',
    loot: [],
    turn: 0,
    result: '回程',
    next: null,
    game: null,
    puzzle: null,
  };
  const r = g.executeTravel(p, p.travel.seq, { type: 'finish' }, seed, now);
  expect(r.ok, r.reason).toBe(true);
  p = r.nextState;
  expect(g.getGarden(p).trees.wisdom).toBeDefined();
  const day = p.sect.dayIndex;
  p.reputation = p.sect.reputation = 300;
  p.estate!.visitors = { day, grade: 2, entries: [{ id: 'elder' }] };
  const guest = (op: 'accept' | 'decline') =>
    g.executeEstate(p, { type: 'visit', day, action: { id: 'elder', op } }, p.estate!.revision, seed)
      .nextState;
  expect(g.getGarden(guest('decline')).trees.vine).toBeUndefined();
  p = guest('accept');
  expect(g.getGarden(p).trees.vine).toBeDefined();
  expect(p.estate!.visitors?.entries[0].receipt?.seed).toBe(true);
  const buy = { op: 'seed', id: 'flame', day } as const;
  expect(run(p, buy).ok).toBe(false);
  p = g.executeEstate(
    p,
    { type: 'auction', op: 'open', day, index: 0, price: 0 },
    p.estate!.revision,
    seed,
  ).nextState;
  const balance = p.resources.spiritStone;
  p = act(p, buy);
  expect(g.getGarden(p).trees.flame).toBeDefined();
  expect(p.resources.spiritStone).toBe(balance - m(g.GARDEN.seedPrice));
  expect(run(p, buy).ok).toBe(false);
  expect(g.getGarden(p).active).toBeNull();
});
it('herbs and seeds survive a validated round trip from an already harvested plot', () => {
  let p = fixture();
  p.estate!.planted = true;
  p.estate!.dew = 'sunflower';
  p = act(p, { op: 'plant', slot: 0, crop: 'wind' });
  expect(g.getGarden(p).stock.sunflower).toBe(1);
  const saved = g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(p))).state;
  expect(g.getGarden(saved)).toEqual(g.getGarden(p));
  expect(run(saved, { op: 'plant', slot: 0, crop: 'sunflower' }).ok).toBe(false);
});
