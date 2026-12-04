import { expect, it } from 'vitest';
import { applyCultivationTime, createInitialPlayerState, migrateCultivationV3, migrateCultivationRulesV2,
  migrateQiEconomyV2, getCultivationPeriodCapPoints, getCultivationLayer, getCultivationRateSources,
  getCultivationProgress, attemptRealmBreakthrough, CULTIVATION_MICROS_PER_POINT, validNumericState } from '../index';
const micro = BigInt(CULTIVATION_MICROS_PER_POINT);
const state = () => {
  const p = migrateQiEconomyV2(migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(), 1), 1), 1, true);
  p.realm = { realmId: 'qi', periodIndex: 2, layer: 10, cultivationMicro: '0' };
  p.lifespan.base = 130;
  return p;
};
function balance(p: ReturnType<typeof state>, points: bigint) {
  p.realm.cultivationMicro = (points * micro).toString();
  p.cultivationV3!.ledger.openingMicro = p.realm.cultivationMicro;
}
it('manual breakthrough gate keeps earning until ten times the current period transition cost', () => {
  const p = state();
  const required = BigInt(getCultivationLayer(p.realm, 2).nextCostPoints!);
  expect(getCultivationPeriodCapPoints(p)).toBe((required * 10n).toString());
  balance(p, required);
  const earned = applyCultivationTime(p, 5000);
  expect(BigInt(earned.nextState.realm.cultivationMicro)).toBeGreaterThan(required * micro);
  expect(earned.nextState.realm.realmId).toBe('qi');
  balance(p, required * 10n - 1n);
  const filled = applyCultivationTime(p, 5000);
  expect(filled.nextState.realm.cultivationMicro).toBe((required * 10n * micro).toString());
  expect(filled.summary.cultivationGainedMicro).toBe(micro.toString());
  expect(BigInt(filled.nextState.cultivationV3!.ledger.lostMicro)).toBeGreaterThan(0n);
  const full = applyCultivationTime(filled.nextState, 5000);
  expect(full.summary.cultivationGainedMicro).toBe('0');
  expect(validNumericState(full.nextState)).toBe(true);
  const promoted = attemptRealmBreakthrough(full.nextState, { authoritativeRoll: 0 });
  expect(promoted.ok).toBe(true);
  expect(promoted.nextState.realm.realmId).toBe('foundation');
  expect(BigInt(promoted.nextState.realm.cultivationMicro)).toBeGreaterThan(0n);
  expect(validNumericState(promoted.nextState)).toBe(true);
});
it('period cap differs between periods and remains identical across their small layers', () => {
  const p = state();
  p.realm.periodIndex = 0;
  const cap = getCultivationPeriodCapPoints(p);
  p.realm.layer = 1;
  expect(getCultivationPeriodCapPoints(p)).toBe(cap);
  p.realm.periodIndex = 1;
  expect(BigInt(getCultivationPeriodCapPoints(p))).toBeGreaterThan(BigInt(cap));
});
it('single long settlement and split settlements have identical full storage and loss ledger', () => {
  const p = state();
  balance(p, BigInt(getCultivationPeriodCapPoints(p)) - 5n);
  const one = applyCultivationTime(p, 60000).nextState;
  let split = p;
  for (let i = 0; i < 120; i++) split = applyCultivationTime(split, 500).nextState;
  expect(split.realm).toEqual(one.realm);
  expect(split.cultivationV3).toEqual(one.cultivationV3);
  expect(split.spiritQi).toBe(one.spiritQi);
});
it('source breakdown is exactly the engine rate, including injury and age penalties', () => {
  for (const injured of [false, true]) for (const old of [false, true]) {
    const p = state();
    p.injury = { active: injured, healAtAge: 1000 };
    if (old) p.age = 131;
    const sum = getCultivationRateSources(p).reduce((a, row) => a + BigInt(row.micro), 0n);
    expect(sum.toString()).toBe(getCultivationProgress(p).effectivePerRoundMicro);
  }
});
