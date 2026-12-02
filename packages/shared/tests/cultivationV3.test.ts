import { describe, expect, it } from 'vitest';
import {
  integrateCultivationRate,
  cultivationAgeMs,
} from '../engine/cultivationV3';
import {
  applyCultivationTime, attemptMidStageBreakthrough, attemptRealmBreakthrough,
  createInitialPlayerState, clonePlayerState, CULTIVATION_CURVE, CULTIVATION_MICROS_PER_POINT,
  CULTIVATION_WORK_DENOMINATOR, cultivationFailureLoss, getBreakthroughStatus, getCultivationIndex, getCultivationProgress,
  getLegacyRealmConfig, isCultivationAmount, migrateCultivationV3, parseCultivationAmount,
  settleCultivationCutover, succeedAction, validNumericState, validateCultivationCurve,
  type PlayerState,
} from '..';

const MICRO = BigInt(CULTIVATION_MICROS_PER_POINT);
const points = (n: bigint) => (n * MICRO).toString();
const DAY = 86_400_000;
const EFFECTIVE = 1_800_000_000_000;

function legacyAt(index: number, oldPoints = 0) {
  const player = createInitialPlayerState();
  const row = CULTIVATION_CURVE[index];
  player.realm = { realmId: row.realmId, periodIndex: row.periodIndex, layer: row.layer,
    cultivationMicro: oldPoints * CULTIVATION_MICROS_PER_POINT };
  player.lifespan.base = getLegacyRealmConfig(row.realmId).baseLifespan;
  return player;
}

function at(index: number, initialMicro = '0') {
  const player = migrateCultivationV3(legacyAt(index), EFFECTIVE);
  player.realm.cultivationMicro = initialMicro;
  player.cultivationV3!.ledger.openingMicro = initialMicro;
  return player;
}

describe('canonical cultivation curve', () => {
  it('contains every current layer with exactly the timed budget and no future realm', () => {
    expect(CULTIVATION_CURVE).toHaveLength(160);
    expect(CULTIVATION_CURVE[120]).toMatchObject({basePerRoundPoints:'15000',runtimeNextCostPoints:'76000000'});
    expect(CULTIVATION_CURVE[159]).toMatchObject({basePerRoundPoints:'20631',runtimeNextCostPoints:null,
      migrationReferenceCostPoints:'126580659'});
    expect(() => validateCultivationCurve(CULTIVATION_CURVE.slice(1))).toThrow();
    const duplicated = CULTIVATION_CURVE.map((r) => ({...r}));
    duplicated[3].n = 2;
    expect(() => validateCultivationCurve(duplicated)).toThrow();
  });

  it('runs 360 hours through the actual shared engine and three explicit successful realm actions', () => {
    let player = at(0);
    let totalMs = 0;
    for (const [gate, hours, spending] of [[29,30,'2173166'], [59,72,'24279553'], [109,198,'526207891']] as const) {
      const elapsed = hours * 3_600_000;
      totalMs += elapsed;
      const interval = applyCultivationTime(player, elapsed);
      player = interval.nextState;
      expect(getCultivationIndex(player.realm)).toBe(gate);
      expect(getBreakthroughStatus(player)).toMatchObject({ready:true,kind:'realm-tribulation'});
      expect(BigInt(player.cultivationV3!.ledger.spentMicro) + BigInt(player.realm.cultivationMicro))
        .toBe(BigInt(player.cultivationV3!.ledger.naturalMicro));
      expect(interval.summary.cultivationElapsedMs).toBe(elapsed);
      const transition = attemptRealmBreakthrough(player, {authoritativeRoll:0});
      expect(transition.ok).toBe(true);
      expect(transition.detail).toMatchObject({success:true,consumedCultivationMicro:points(BigInt(CULTIVATION_CURVE[gate].runtimeNextCostPoints!))});
      player = transition.nextState;
      expect(player.realm.cultivationMicro).toBe('0');
      expect(validNumericState(player)).toBe(true);
      // The stages must still have their configured lifespan when the next segment starts.
      expect(player.age).toBeLessThan(player.lifespan.base);
      expect(BigInt(player.cultivationV3!.ledger.spentMicro)).toBe(BigInt(spending) * MICRO);
    }
    const remainder = applyCultivationTime(player, 60 * 3_600_000);
    totalMs += remainder.summary.cultivationElapsedMs!;
    expect(totalMs).toBe(1296000000);
    expect(totalMs / 5000).toBe(259200);
    expect(getCultivationIndex(remainder.nextState.realm)).toBe(120);
    expect(remainder.nextState.age).toBe(196);
    expect(remainder.nextState.realm.cultivationMicro).toBe('0');
    expect(remainder.nextState.cultivationV3!.ledger).toEqual({
      openingMicro:'0',naturalMicro:'59431353926400',spentMicro:'59431353926400',lostMicro:'0',
    });
  });

  it('does not misprice the boundary round, or pass a waiting major realm during 36 hours offline', () => {
    const player = at(0);
    const before = applyCultivationTime(player, 1799999);
    expect(getCultivationIndex(before.nextState.realm)).toBe(0);
    expect(before.nextState.realm.cultivationMicro).toBe(points(14360n));
    expect(before.nextState.cultivationV3!.phaseMs).toBe(4999);
    const boundary = applyCultivationTime(before.nextState, 1);
    expect(getCultivationIndex(boundary.nextState.realm)).toBe(1);
    expect(boundary.nextState.realm.cultivationMicro).toBe('0');
    expect(getCultivationProgress(boundary.nextState).basePerRoundPoints).toBe('42');
    expect(applyCultivationTime(boundary.nextState, 5000).nextState.realm.cultivationMicro).toBe('2419200');
    const offline = applyCultivationTime(player, 129600000);
    expect(getCultivationIndex(offline.nextState.realm)).toBe(29);
    expect(offline.nextState.realm.cultivationMicro).toBe('52254720000');
    expect(offline.nextState.age).toBe(34);
    expect(offline.nextState.cultivationV3!.ledger.spentMicro).toBe(points(1991726n));
    expect(offline.summary.nonCultivationElapsedMs).toBe(DAY);
  });
});

describe('exact round and settlement', () => {
  it('integrates a 100 then 150 rate into 130 points for the completed round', () => {
    const before = integrateCultivationRate(100n * MICRO, 2000);
    expect(before / CULTIVATION_WORK_DENOMINATOR).toBe(2304000n);
    expect((before + integrateCultivationRate(150n * MICRO, 3000)) / CULTIVATION_WORK_DENOMINATOR).toBe(7488000n);
  });

  it('credits only completed rounds, integrates changing penalties, and is millisecond-partition invariant', () => {
    const p = at(0);
    p.injury = {active:true,healAtAge:p.age+2000/7200000};
    const partial = applyCultivationTime(p, 2000);
    expect(partial.nextState.realm.cultivationMicro).toBe('0');
    expect(partial.nextState.cultivationV3!.phaseMs).toBe(2000);
    const full = applyCultivationTime(p, 5000);
    expect(full.nextState.realm.cultivationMicro).toBe(points(32n)); // half rate for 2s, full rate for 3s
    expect(full.nextState.injury.active).toBe(false);
    const select = (x: PlayerState) => [x.realm,x.age,x.injury,x.cultivationV3];
    let oneMs = p;
    for (let i=0; i<5000; i++) oneMs = applyCultivationTime(oneMs, 1).nextState;
    expect(select(oneMs)).toEqual(select(full.nextState));
    let mixed = p;
    for (const ms of [1, 999, 1100, 1300, 1600]) mixed = applyCultivationTime(mixed, ms).nextState;
    expect(select(mixed)).toEqual(select(full.nextState));
  });

  it('uses each negative multiplier, and no origin, tide, or old buff increases V3 cultivation', () => {
    const p = at(0);
    p.age = 21;
    p.skills.learned.gf_common_origin.level = 3;
    p.cultivationBuff = {efficiencyRate:2, remainingSeconds:86400};
    for (const [injured, decaying, result] of [[false,false,40], [true,false,20],
      [false,true,10], [true,true,5]] as const) {
      p.injury = injured ? {active:true,healAtAge:22} : {active:false,healAtAge:0};
      p.lifespan.base = decaying ? 21 : 130;
      expect(applyCultivationTime(p, 5000).nextState.realm.cultivationMicro).toBe(points(BigInt(result)));
      expect(getCultivationProgress(p).effectivePerRoundMicro).toBe(points(BigInt(result)));
    }
  });

  it('preserves all manual-gate savings, debits failure per gate, preserves phase, and ends at n159', () => {
    const balance = points(10_000_000_000n);
    const p = at(29, balance);
    p.cultivationV3!.phaseMs = 333;
    const failed = attemptRealmBreakthrough(p, {authoritativeRoll:.99});
    const failedDebit = cultivationFailureLoss(BigInt(balance), BigInt(getCultivationProgress(p).nextCostMicro!), 1n, 4n);
    expect(failed.detail).toMatchObject({success:false,consumedCultivationMicro:failedDebit.toString()});
    expect(BigInt(failed.nextState.realm.cultivationMicro)).toBe(BigInt(balance)-failedDebit);
    expect(failed.nextState.cultivationV3!.phaseMs).toBe(333);
    const success = attemptRealmBreakthrough(p, {authoritativeRoll:0});
    expect(success.detail).toMatchObject({success:true,consumedCultivationMicro:getCultivationProgress(p).nextCostMicro});
    expect(getCultivationIndex(success.nextState.realm)).toBe(59);
    expect(BigInt(success.nextState.realm.cultivationMicro)).toBeGreaterThan(0n);
    const terminal = applyCultivationTime(at(159, balance), 5000).nextState;
    expect(getCultivationIndex(terminal.realm)).toBe(159);
    expect(terminal.realm.cultivationMicro).toBe(points(10000020631n));
    expect(getBreakthroughStatus(terminal).reason).toBe('terminal_realm');
    expect(cultivationFailureLoss(576000000n, 57600000n, 1n, 4n)).toBe(14400000n);
  });

  it('retains the teaching manual period with the same legacy cost and preserves overflow', () => {
    const legacy = createInitialPlayerState();
    const body = getLegacyRealmConfig('body');
    legacy.realm = {realmId:'body', periodIndex:0,layer:10,
      cultivationMicro:(body.expPerLayer+2) * CULTIVATION_MICROS_PER_POINT};
    const migrated = migrateCultivationV3(legacy,EFFECTIVE,900);
    expect(getBreakthroughStatus(migrated).kind).toBe('mid-stage');
    const action = attemptMidStageBreakthrough(migrated);
    expect(action.nextState.realm).toMatchObject({realmId:'body',periodIndex:1,layer:1,cultivationMicro:points(2n)});
    expect(action.nextState.cultivationV3!.phaseMs).toBe(900);
  });
});

describe('legacy cutover and numeric invariants', () => {
  it('preserves submicro 4/31, incomplete old work, and is idempotent', () => {
    const legacy = legacyAt(110,1);
    legacy.cultivationRoundProgressSec = 2;
    legacy.cultivationRoundWork = 200000000;
    const v3 = migrateCultivationV3(legacy,EFFECTIVE);
    expect(v3.realm.cultivationMicro).toBe('2168612');
    expect(v3.cultivationV3).toMatchObject({phaseMs:2000,work:'921600000000000',
      remainder:{numerator:'4',denominator:'31'}});
    expect(migrateCultivationV3(v3,EFFECTIVE)).toBe(v3);
    const settled = applyCultivationTime(v3,5000);
    expect(settled.nextState.cultivationV3!.remainder).toEqual({numerator:'4',denominator:'31'});
    expect(validNumericState(settled.nextState)).toBe(true);
    const terminal = migrateCultivationV3(legacyAt(159,8928000),EFFECTIVE);
    expect(terminal.realm.cultivationMicro).toBe('72910459584000');
    expect(getCultivationProgress(terminal).nextCostPoints).toBeNull();
  });

  it('carries migrated fractions into subsequent awards instead of orphaning them', () => {
    const v3 = migrateCultivationV3(legacyAt(110,1),EFFECTIVE);
    v3.cultivationV3!.phaseMs = 1000;
    v3.cultivationV3!.work = (CULTIVATION_WORK_DENOMINATOR * 9n / 10n).toString();
    const credit = applyCultivationTime(v3,4000);
    const integral = BigInt(getCultivationProgress(v3).effectivePerRoundMicro) * 4n / 5n;
    expect(credit.summary.cultivationGainedMicro).toBe((integral + 1n).toString());
    expect(credit.nextState.cultivationV3!.remainder).toEqual({numerator:'9',denominator:'310'});
  });

  it('keeps the frozen V1→V2 denomination before V3 and normalizes affordable opening layers', () => {
    const old = legacyAt(0, 10);
    Object.assign(old, {numericVersion: 1});
    const migrated = settleCultivationCutover(old,0,0,0,EFFECTIVE).nextState;
    expect(migrated.realm.cultivationMicro).toBe('414720000');
    expect(migrated.cultivationV3!.migration).toMatchObject({
      fromVersion:1,sourceV1BalanceMicro:'576000',oldBalanceMicro:'331776000',
      oldCostPoints:'11520',newReferenceCostPoints:'14400',
    });
    const affordable = settleCultivationCutover(legacyAt(0,11520),0,0,0,EFFECTIVE);
    expect(getCultivationIndex(affordable.nextState.realm)).toBe(1);
    expect(affordable.nextState.realm.cultivationMicro).toBe('0');
    expect(affordable.summary.cultivationSpentMicro).toBe(points(14400n));
    expect(affordable.summary.layersAdvanced).toBe(1);
  });

  it('settles eligible spirit qi at the same fractional lifespan boundary as legacy', () => {
    const legacy = legacyAt(0);
    legacy.lifespan.base = legacy.age+2500/7200000;
    const current = migrateCultivationV3(legacy,EFFECTIVE);
    const one = applyCultivationTime(current,5000);
    const split = applyCultivationTime(applyCultivationTime(current,2300).nextState,2700);
    expect(one.nextState.spiritQi).toBe(13); // 2.5s × 4, plus 2.5s × 1 rounded as before.
    expect(split.nextState.spiritQi).toBe(one.nextState.spiritQi);
  });

  it('uses health during the eligible resource window, not decay reached after it', () => {
    const p = at(0);
    p.lifespan.base = p.age+DAY/7200000+1;
    const result = applyCultivationTime(p,3*DAY);
    expect(result.nextState.age).toBe(52);
    expect(result.summary.isDecaying).toBe(true);
    expect(result.nextState.spiritQi).toBe(200000); // Healthy first-day rate hits the configured pool cap.
    expect(result.summary.nonCultivationElapsedMs).toBe(DAY);
  });

  it('isolates the old fractional interval and keeps a single external resource window', () => {
    const old = legacyAt(0);
    old.spiritQi = 0;
    const oldPrefix = 8 * 3600000 + 789;
    const entire = 4 * DAY;
    const result = settleCultivationCutover(old,entire,oldPrefix,123,EFFECTIVE);
    expect(result.summary.nonCultivationElapsedMs).toBe(DAY);
    expect(result.nextState.encounter.elapsedCaveSeconds).toBe(86400);
    expect(result.nextState.cultivationV3!.migration.phaseMs).toBe(912);
    expect(result.summary.legacyCultivationElapsedMs).toBe(oldPrefix+123);
    expect(result.summary.cultivationElapsedMs).toBe(entire-oldPrefix);
    expect(cultivationAgeMs(result.nextState.age)-cultivationAgeMs(old.age)).toBe(entire+123);
    expect(validNumericState(result.nextState)).toBe(true);
    expect(applyCultivationTime(result.nextState,1000).nextState.encounter.elapsedCaveSeconds).toBe(86401);
  });

  it('rejects malformed canonical amounts and preserves balances past 2^53 through JSON, clone and action', () => {
    for (const value of ['', '00','01','-1','+1','1.0','1e6',' 1','NaN','Infinity', 1])
      expect(isCultivationAmount(value)).toBe(false);
    const p = at(159,'9007199254740993');
    const roundTrip = JSON.parse(JSON.stringify(p)) as PlayerState;
    const clone = clonePlayerState(roundTrip);
    const action = succeedAction(clone, {id:'test-non-cultivation'});
    expect(validNumericState(action.nextState)).toBe(true);
    expect(parseCultivationAmount(action.nextState.realm.cultivationMicro)+1n).toBe(9007199254740994n);
    expect(validNumericState({...p,realm:{...p.realm,cultivationMicro:'01'}})).toBe(false);
  });
});
