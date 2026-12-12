import { describe, expect, it } from 'vitest';
import {
  applyCultivationTime, attemptMidStageBreakthrough, attemptRealmBreakthrough,
  computeCombatStats, createInitialPlayerState, CULTIVATION_CURVE, CULTIVATION_CURVE_V12,
  getBreakthroughStatus, getCultivationIndex, getLegacyRealmConfig, migrateCultivationRulesV2,
  migrateCultivationV3, settleCultivationCutover, settleCultivationRulesCutover, testSpiritRoots, validNumericState,
  type PlayerState,
} from '..';

const T0 = 1_800_000_000_000;
const T1 = T0 + 2000;
const HOUR = 3_600_000;
const points = (value: number) => (BigInt(value) * 57600n).toString();

function historicalAt(index: number, balance = 0) {
  const { realmId, periodIndex, layer } = CULTIVATION_CURVE[index];
  const player = createInitialPlayerState();
  player.realm = { realmId, periodIndex, layer, cultivationMicro: balance * 57600 };
  player.lifespan.base = getLegacyRealmConfig(realmId).baseLifespan;
  return player;
}

function rules2(player = createInitialPlayerState()) {
  return migrateCultivationRulesV2(migrateCultivationV3(player, T0), T1);
}

describe('V1.2 production engine', () => {
  it('requires four confirmations in 48 minutes, preserves all four exact boundaries and opens qi0', () => {
    let player = rules2();
    const done = testSpiritRoots(player, 1, 2);
    expect(done.ok).toBe(true);
    expect(testSpiritRoots(done.nextState, 1, 2).ok).toBe(false);
    player = done.nextState;
    let elapsed = 0;
    for (const [duration, cost, realm, period] of [
      [120, 240, 'body', 0], [480, 1200, 'body', 1],
      [840, 2520, 'body', 2], [1440, 5040, 'qi', 0],
    ] as const) {
      const before = applyCultivationTime(player, duration * 1000 - 1);
      expect(before.summary.layersAdvanced).toBe(0);
      expect(getBreakthroughStatus(before.nextState).ready).toBe(false);
      const ready = applyCultivationTime(before.nextState, 1).nextState;
      expect(ready.realm).toMatchObject({layer:1, cultivationMicro:points(cost)});
      const periodGate = player.realm.realmId === 'body' && player.realm.periodIndex < 2;
      if (!periodGate) {
        const options = { authoritativeRoll: 0.999, pillCount: 1 };
        expect(attemptRealmBreakthrough(ready, options)).toMatchObject({ok:false,nextState:ready});
        expect(attemptRealmBreakthrough(ready, {authoritativeRoll:0}))
          .toEqual(attemptRealmBreakthrough(ready, {authoritativeRoll:0.999}));
      }
      const result = periodGate ? attemptMidStageBreakthrough(ready) : attemptRealmBreakthrough(ready);
      expect(result.ok).toBe(true);
      expect(result.detail?.consumedCultivationMicro).toBe(points(cost));
      player = result.nextState;
      expect(player.realm).toEqual({realmId:realm,periodIndex:period,layer:1,cultivationMicro:'0'});
      expect(player.injury.active).toBe(false);
      expect(validNumericState(player)).toBe(true);
      elapsed += duration;
    }
    expect(elapsed).toBe(2880);
    expect(player.age).toBe(16.4);
    expect(getCultivationIndex(player.realm)).toBe(0);
    expect(player.cultivationV3?.ledger.spentMicro).toBe(points(9000));
  });

  it('uses 518400 real engine rounds incl. formal gates and keeps the old tail unchanged', () => {
    let player = rules2(historicalAt(0));
    let seconds = 0;
    expect(CULTIVATION_CURVE_V12.slice(120)).toEqual(CULTIVATION_CURVE.slice(120));
    for (const [duration, gate] of [[70875,29],[202640,59],[784390,109],[238095,120]]) {
      const tick = applyCultivationTime(player, duration * 2000);
      player = tick.nextState;
      seconds += duration * 2;
      expect(getCultivationIndex(player.realm)).toBe(gate);
      if (gate < 120) {
        expect(getBreakthroughStatus(player)).toMatchObject({ready:true,kind:'realm-tribulation'});
        const failure = attemptRealmBreakthrough(player, {authoritativeRoll:0.999});
        expect(failure.detail).toMatchObject({success:false,kind:'realm-tribulation'});
        player = attemptRealmBreakthrough(player, {authoritativeRoll:0}).nextState;
      }
      expect(player.realm.cultivationMicro).toBe('0');
    }
    expect(seconds).toBe(720 * 3600);
    expect(player.age).toBe(376);
    expect(player.cultivationV3?.ledger.spentMicro).toBe(points(1170544158));
    const tail = applyCultivationTime(player, 50_670_000);
    expect(getCultivationIndex(tail.nextState.realm)).toBe(121);
    expect(tail.nextState.realm.cultivationMicro).toBe(points(5000));
    const start = rules2(historicalAt(0));
    const before = applyCultivationTime(start, 2399999);
    expect(getCultivationIndex(before.nextState.realm)).toBe(0);
    expect(getCultivationIndex(applyCultivationTime(before.nextState, 1).nextState.realm)).toBe(1);
    const offline = applyCultivationTime(start, 36 * HOUR);
    expect(getCultivationIndex(offline.nextState.realm)).toBe(28);
    expect(offline.nextState.realm.cultivationMicro).toBe(points(61692));
    expect(offline.nextState.cultivationV3?.ledger.spentMicro).toBe(points(1208633));
    expect(offline.summary.nonCultivationElapsedMs).toBe(24 * HOUR);
  });

  it.each([
    ['mortal',0,4,288,84], ['body',0,3,3240,300], ['body',1,10,6480,2520], ['body',2,10,64800,9576],
  ] as const)('preserves completed %s period %s/layer %s progress and combat anchor', (realmId,periodIndex,layer,amount,result) => {
    const old = createInitialPlayerState();
    old.realm = {realmId,periodIndex,layer,cultivationMicro:amount*57600};
    const v1 = migrateCultivationV3(old, T0, 375);
    const next = migrateCultivationRulesV2(v1, T1);
    expect(next.realm).toEqual({realmId,periodIndex,layer:1,cultivationMicro:points(result)});
    expect(next.cultivationV3?.work).toBe(v1.cultivationV3?.work);
    expect(next.cultivationV3?.phaseMs).toBe(v1.cultivationV3?.phaseMs);
    expect(next.cultivationV3?.migration).toEqual(v1.cultivationV3?.migration);
    expect(migrateCultivationRulesV2(next,T1)).toBe(next);
    if (layer === 10) expect(computeCombatStats(next)).toEqual(computeCombatStats(v1));
    if (periodIndex === 2) expect(attemptRealmBreakthrough(next).nextState.realm.cultivationMicro).toBe(points(4536));
  });

  it('composes exact 4/31 → 5/31 carry and keeps the first-day economy window across all three segments', () => {
    const old = historicalAt(110, 1);
    const first = migrateCultivationV3(old, T0);
    expect(first.cultivationV3?.remainder).toEqual({numerator:'4',denominator:'31'});
    const second = migrateCultivationRulesV2(first, T1);
    expect(second.realm.cultivationMicro).toBe('2655841');
    expect(second.cultivationV3?.remainder).toEqual({numerator:'5',denominator:'31'});
    const recorded = second.cultivationV3?.rulesMigration;
    expect(recorded?.oldRemainder).toEqual({numerator:'4',denominator:'31'});
    for (const [elapsed, legacy, middle] of [
      [80*HOUR, 8*HOUR+123, 31*HOUR+456], [36*HOUR, 1, 2], [36*HOUR, 5, 0],
    ]) {
      const result = settleCultivationCutover(old,elapsed,legacy,0,T0,
        {prefixMs:legacy+middle,effectiveAt:T0+middle});
      expect(result.summary.nonCultivationElapsedMs).toBe(24*HOUR);
      expect(result.summary.appliedSeconds).toBe(elapsed/1000);
      expect(validNumericState(result.nextState)).toBe(true);
    }
    const cut = settleCultivationRulesCutover(first, 36*HOUR, 29*HOUR, T1);
    expect(cut.summary.nonCultivationElapsedMs).toBe(24*HOUR);
  });

  it('holds excess at each tutorial gate and rejects illegal new teaching layers', () => {
    let player = rules2();
    player = testSpiritRoots(player, 1, 2).nextState;
    player = applyCultivationTime(player, 60*60_000).nextState;
    const body = attemptRealmBreakthrough(player).nextState;
    expect(body.realm).toEqual({realmId:'body',periodIndex:0,layer:1,cultivationMicro:points(2160)});
    expect(attemptMidStageBreakthrough(body).nextState.realm.periodIndex).toBe(1);
    const invalid: PlayerState = {...body, realm:{...body.realm,layer:2}};
    expect(validNumericState(invalid)).toBe(false);
  });
});

it('调速跨越半轮时保留切换前的收益，后续轮次只用新速率', () => {
  const p = rules2(historicalAt(0));
  const split = applyCultivationTime(p, 10000, undefined, undefined, 2500);
  expect(split.nextState.realm.cultivationMicro).toBe(points(50));
  const first = applyCultivationTime(p, 2500, undefined, undefined, 2500);
  expect(applyCultivationTime(first.nextState, 7500).nextState).toEqual(split.nextState);
});
