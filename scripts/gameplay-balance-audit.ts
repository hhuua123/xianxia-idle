// Run with pnpm audit:game. Fixtures measure isolated effects, not actual player distribution.
import './lifespan-audit';
import { advanceCultivationV3 } from '../packages/shared/engine/cultivationV3';
import assert from 'node:assert/strict';
import * as g from '../packages/shared/index';

const now = 1800000000000;
const grades = { mortal: 0, body: 0, qi: 1, foundation: 2, jindan: 3, yuanying: 4 };
const slots = ['weapon', 'armor', 'helm', 'ring', 'boots', 'necklace'];
function player(id: g.RealmId, period = 0, layer = 1, equipped = false) {
  let p = g.applyDailyStaminaReset(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
    g.getMapDayKey(now / 1000),
  );
  p.realm = { ...p.realm, realmId: id, periodIndex: period, layer };
  p.lifespan.base = g.getRealmConfig(id).baseLifespan;
  for (const slot of equipped && grades[id] ? slots : []) {
    const result = g.addItem(p, 'starter_' + grades[id] + '_' + slot);
    assert(result.ok);
    const wear = g.equipGear(result.nextState, result.nextState.inventory.at(-1)!.instanceId);
    assert(wear.ok);
    p = wear.nextState;
  }
  return p;
}
function capped(player: g.PlayerState, firstPoolOnly = false) {
  const p = g.clonePlayerState(player);
  for (const pool of g.SYSTEM_CONFIG.pools) {
    if (g.getSystemPoolStatus(p, pool) !== 'open') continue;
    for (const entry of pool.entries)
      if (entry.type === 'fragment') {
        p.system!.subsystems[entry.system] = { tier: entry.tier, level: g.SYSTEM_CONFIG.maxLevel };
      }
    if (firstPoolOnly) break;
  }
  assert(g.validSystemState(p));
  return p;
}
const power = (p: g.PlayerState) => g.computeCombatStats(p).power;
const pct = (n: number) => Number((100 * n).toFixed(1));
const compare = (a: g.PlayerState, b: g.PlayerState) => pct(power(b) / power(a) - 1);
const result = [];
for (const r of g.REALMS) {
  const first = player(r.id),
    dressed = player(r.id, 0, 1, true);
  const max = capped(dressed);
  const advanced = g.clonePlayerState(max);
  for (const entry of Object.values(advanced.equipmentSlots))
    if (entry) entry.enhanceLevel = g.CRAFTING_CONFIG.enhancement.maxLevel;
  const numbers = g.computeCombatStats(advanced);
  for (const id of g.COMBAT_STAT_IDS) {
    assert(Number.isFinite(numbers[id]) && numbers[id] >= 0);
    const { stats, steps } = g.computeCombatStatsWithBreakdown(advanced, id);
    assert.equal(stats[id], steps.at(-1)?.after);
    assert.equal(numbers[id], stats[id]);
  }
  assert(power(first) <= power(dressed) && power(dressed) <= power(max) && power(max) <= numbers.power);
  result.push({
    realm: r.name,
    base: power(first),
    bronzeGainPct: compare(first, capped(first, true)),
    equipped: power(dressed),
    bothPools: power(max),
    gainPct: compare(dressed, max),
    enhanced: numbers.power,
  });
}
console.table(result);
for (const [i, row] of result.entries()) {
  assert(row.gainPct <= 26 && (!result[i + 1] || row.bothPools < result[i + 1].equipped), row.realm);
}
const stages = new Map<string, { oldHours: number; hours: number }>();
for (const row of g.CULTIVATION_CURVE_V12) {
  if (!row.runtimeNextCostPoints) continue;
  const p = player(row.realmId, row.periodIndex, row.layer);
  const { basePerRoundPoints, nextCostPoints } = g.getCultivationProgress(p);
  assert.equal(Number(basePerRoundPoints), Number(row.basePerRoundPoints) / 2);
  const oldRounds = Number(row.runtimeNextCostPoints) / Number(basePerRoundPoints);
  const rounds = Number(nextCostPoints) / Number(basePerRoundPoints);
  assert.equal(rounds, oldRounds * (row.realmId === 'jindan' || row.realmId === 'yuanying' ? 2 : 1));
  const key = row.realmId + (row.n >= 120 ? ' tail' : '');
  const stage = stages.get(key) ?? {oldHours: 0, hours: 0};
  stage.oldHours += (oldRounds * 5) / 3600;
  stage.hours += (rounds * 5) / 3600;
  stages.set(key, stage);
}
let age = 16 + 48 / 120;
console.table(
  [...stages].map(([realm, {oldHours, hours}]) => {
    age += hours / 2;
    const lifespan = g.getRealmConfig(
      realm === 'yuanying tail' ? 'yuanying' : (realm as g.RealmId),
    ).baseLifespan;
    assert(age < lifespan, realm);
    return {
      realm,
      oldHours: +oldHours.toFixed(2),
      hours: +hours.toFixed(2),
      age: +age.toFixed(2),
      lifespan,
    };
  }),
);
const thresholds = g.petCapacity('yuanying');
const progress = g.newPetV3Progress(4, () => 0.5);
progress.node = g.PET_V3.gradeCaps[3];
for (const id of g.COMBAT_STAT_IDS) progress.multipliers[id] = Math.max(...g.PET_V3.multipliers);
progress.potentialRanks.emperor = 7;
const royal = (speciesId: g.PetSpecies) =>
  g.petV3OwnerBonuses(Array.from({ length: thresholds }, () => ({ speciesId, progress })));
assert(pct(royal('wolf').attack) === 3 && pct(royal('turtle').physicalResist) === 9);
console.log('最高境界同种满阶契约压力样本（各自独立）', {
  capacity: thresholds,
  attackPct: pct(royal('wolf').attack),
  defensePct: pct(royal('turtle').physicalResist),
});
const paths = g.MAP_CONFIG.expedition.paths;
const tests = [];
for (const cfg of g.SECRET_REALMS) {
  const base = player(cfg.requiredRealm, cfg.requiredPeriod, 1, true);
  base.mapProgress.currentMapNodeId = cfg.id;
  for (const prev of g.SECRET_REALMS)
    if (prev.order < cfg.order)
      base.mapProgress.realms[prev.id] = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
  base.mapProgress.realms[cfg.id].exploration = 29;
  function battle(p: g.PlayerState) {
    let wins = 0,
      turns = 0;
    const samples = 64;
    for (let k = 1; k <= samples; k++) {
      const run = g.exploreSecretRealm(p, cfg.id, { keyLow: k, keyHigh: 9 });
      assert(run.ok, run.reason);
      const battle = run.detail!.battles[0].report;
      wins += Number(battle.winner === 'player');
      turns += battle.totalRounds;
    }
    return { wins: pct(wins / samples), turns: Number((turns / samples).toFixed(2)) };
  }
  const start = battle(base),
    after = battle(capped(base));
  const d = cfg.drops;
  const price = (id: string) => g.getItemConfig(id)?.sellPrice ?? 0;
  const value = (rule: Pick<g.ExpeditionPathRule, 'itemBp' | 'stoneBp' | 'gearBp' | 'rolls'>) => {
    let total = 0;
    for (let n = d.spiritStoneMin; n <= d.spiritStoneMax; n++)
      total += Math.floor((n * rule.stoneBp) / 10000) / (1 + d.spiritStoneMax - d.spiritStoneMin);
    for (const e of d.items)
      total +=
        ((price(e.itemId) * (e.min + e.max)) / 2) *
        Math.min(1, (e.chanceBp * (rule.itemBp[e.itemId.replace(/_\d+$/, '')] ?? 10000)) / 1e8);
    total +=
      (d.equipment.itemIds.reduce((sum, id) => sum + price(id), 0) / d.equipment.itemIds.length) *
      Math.min(1, (d.equipment.chanceBp * rule.gearBp) / 1e8);
    return total * rule.rolls;
  };
  const neutral = value({ stoneBp: 10000, gearBp: 10000, itemBp: {}, rolls: 1 });
  tests.push({
    name: cfg.name,
    beforeWinPct: start.wins,
    afterWinPct: after.wins,
    beforeRounds: start.turns,
    afterRounds: after.turns,
    herbPct: pct(value(paths.herbSlope) / neutral),
    beastPct: pct(value(paths.beastDen) / neutral),
  });
}
console.table(tests);
for (const row of tests) assert(row.herbPct > 85 && row.herbPct < 97, row.name);

// Daily free ten-pull only. Keep realm, gear and all other gains fixed, spend XP on combat first.
const milestones = [1, 3, 7, 14, 30, 45, 60];
const samples = 64;
const deltas = milestones.map(() => [] as number[]);
const ironOpens: number[] = [];
for (let k = 1; k <= samples; k++) {
  let p = player('qi', 0, 1, true);
  const start = power(p);
  let unlocked = false;
  for (let day = 1; day <= milestones.at(-1)!; day++) {
    if (day > 1) p = g.applyDailyStaminaReset(p, p.stamina.lastResetDayKey + 1);
    const pool = g.SYSTEM_CONFIG.pools.filter((x) => g.getSystemPoolStatus(p, x) === 'open').at(-1)!;
    if (!unlocked && pool.id === 'iron') {
      ironOpens.push(day);
      unlocked = true;
    }
    const seed = { keyLow: k, keyHigh: day };
    const result = g.executeSystem(p, { type: 'draw', pool: pool.id, count: 10 }, seed);
    assert(result.ok && result.nextState.system?.lastDraw?.free);
    p = result.nextState;
    const entries = pool.entries.filter((e) => e.type === 'fragment');
    for (const entry of entries) {
      if (
        (p.system!.fragments[g.fragmentKey(entry.system, entry.tier)] ?? 0) < g.SYSTEM_CONFIG.fragmentsPerTier
      )
        continue;
      const opened = g.executeSystem(p, { type: 'synthesize', system: entry.system }, seed);
      assert(opened.ok, opened.reason);
      p = opened.nextState;
    }
    const priority = (id: string) => (id === 'atk' ? 0 : id === 'hp' ? 1 : 2);
    for (const e of entries.sort((a, b) => priority(a.system) - priority(b.system))) {
      const sub = p.system!.subsystems[e.system];
      if (
        !sub ||
        sub.level >= g.SYSTEM_CONFIG.maxLevel ||
        p.system!.exp < g.systemLevelCost(sub.tier, sub.level)
      )
        continue;
      const up = g.executeSystem(p, { type: 'levelUp', system: e.system, times: 10 }, seed);
      assert(up.ok, up.reason);
      p = up.nextState;
    }
    const index = milestones.indexOf(day);
    if (index !== -1) deltas[index].push(pct(power(p) / start - 1));
  }
}
const quantile = (values: number[], q: number) =>
  values.sort((a, b) => a - b)[Math.ceil(values.length * q) - 1];
console.table(
  milestones.map((day, i) => ({
    day,
    p10: quantile(deltas[i], 0.1),
    median: quantile(deltas[i], 0.5),
    p90: quantile(deltas[i], 0.9),
    iron: ironOpens.filter((d) => d <= day).length,
  })),
);

// Replay both schedules from the same fresh stage at one-minute resolution.
for (const id of ['qi', 'foundation'] as const) {
  const t: number[][] = [[], []];
  for (let k = 1; k <= 16; k++)
    for (const old of [true, false]) {
      let p = player(id);
      for (let minute = 1; minute <= 9000; minute++) {
        p = advanceCultivationV3(
          p,
          60000,
          { keyLow: (k * 2654435761) >>> 0, keyHigh: k * 8173 },
          old ? 60000 : 0,
        ).next;
        if (g.getBreakthroughStatus(p).ready) {
          assert(p.realm.layer === 10 && p.realm.periodIndex === 2);
          t[old ? 0 : 1].push(minute / 60);
          break;
        }
      }
    }
  const means = t.map((x) => x.reduce((a, b) => a + b, 0) / x.length);
  assert(t.every((x) => x.length === 16) && Math.abs(means[1] / means[0] - 2) < 0.05);
  console.log(id, { oldHours: means[0], newHours: means[1], ratio: means[1] / means[0] });
}
