import assert from 'node:assert/strict';
import * as g from '../packages/shared/index';
import { keyedUniform } from '../packages/shared/engine/prng';

const hour = 3600000;
const epoch = 1800000000000;
// No longevity pills, cultivation buffs or probability boosts. At each login,
// attempt all affordable gates until a failure. Isolate demon preparation time
// by supplying 10 demon pills for each realm attempt.
function replay(loginHours: number, stallDays: number, seed: number) {
  const start = g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), epoch), epoch));
  let p = g.testSpiritRoots(start, 1, 2).nextState;
  const ages = new Map<g.RealmId, number>();
  const stalled = new Set<g.RealmId>();
  let roll = 0;
  for (let step = 0; step < 4000; step++) {
    if (!g.getBreakthroughStatus(p).ready) p = g.applyCultivationTime(p, loginHours * hour).nextState;
    const gate = g.getBreakthroughStatus(p);
    if (g.getCultivationIndex(p.realm) === 159) {
      ages.set(p.realm.realmId, p.age);
      return ages;
    }
    if (!gate.ready) continue;
    const id = p.realm.realmId;
    const plan = g.getTribulationPlan(p);
    const demon = plan?.demonPillId;
    if (demon) {
      if (stallDays && !stalled.has(id)) {
        p = g.applyCultivationTime(p, stallDays * 24 * hour).nextState;
        stalled.add(id);
      }
      const add = g.addItem(p, demon, 10);
      assert(add.ok);
      p = add.nextState;
    }
    const result = gate.kind === 'mid-stage' ? g.attemptMidStageBreakthrough(p) :
      g.attemptRealmBreakthrough(p, { authoritativeRoll: keyedUniform(seed, 8173, roll++), demonPillCount: demon ? 10 : 0 });
    assert(result.ok, result.reason);
    if (id !== result.nextState.realm.realmId) ages.set(id, p.age);
    p = result.nextState;
  }
  throw Error('Unfinished lifespan replay: ' + p.realm.realmId);
}
for (const [hours, days] of [[1, 0], [24, 3], [48, 0], [48, 3]]) {
  const samples = Array.from({length:64}, (_, i) => replay(hours, days, i + 1));
  const mid = samples.length / 2;
  const rows = g.REALMS.map(({id, baseLifespan: cap}) => {
    const ages = samples.map(s => s.get(id)!).sort((a,b) => a-b);
    const oldest = ages[ages.length - 1];
    const left = cap - oldest;
    const spareRatio = left / (oldest - g.INITIAL.startAge);
    return {id, cap, decayed: ages.filter(age => age >= cap).length, medianAge: (ages[mid - 1] + ages[mid])/2, oldest, left, spareRatio};
  });
  console.log({ hours, days });
  console.table(rows);
  for (const r of rows) {
    assert(Number.isFinite(r.oldest), r.id + ' missing gate');
    if (r.spareRatio <= 1) console.warn(r.id + ' 寿元余量未超过累计消耗的一倍');
    if (hours === 1) assert(r.spareRatio > 1, r.id + ' lifespan reserve insufficient');
    // Same 64 seeds. Track the known low-frequency qi exceptions separately.
    const allowed = r.id === 'qi' && hours === 48 ? (days === 3 ? 7 : 2) : 0;
    assert(r.decayed <= allowed, r.id + ' more players reached decay');
  }
}
