import balance from '../config/balanceV021.json';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { QI_V2, qiV2Array, qiV2PoolUnlock, qiV2PoolCapacity } from './qiV2Config';
import { getQiCultivationBonusBp } from './qiConfig';
import { emptyQiIncome, postQiWork, qiWorkFor, type QiIncome } from './qiEconomy';
import { DECAY, getLegacyRealmConfig, INJURY, TIME } from './config';
import { getCultivationLayer, getCultivationPeriodCapPoints } from './cultivationCurve';
import {
  CULTIVATION_ROUND_MS, CULTIVATION_WORK_DENOMINATOR, legacyCultivationAmount,
  parseCultivationAmount, splitCultivationFraction, validCultivationRealm,
} from './cultivationMoney';
import { getWorldCycleStatus, CYCLE_CONFIG } from './cycleConfig';
import { CULTIVATION_WORK_SCALE, migrateNumericState, validNumericState } from './numeric';
import { CULTIVATION_MICROS_PER_POINT } from './precision';
import { clonePlayerState } from './state';
import { getOriginCultivationMultiplier } from './stats';
import type { PlayerState } from '../types/player';

export type CultivationRandomSeed = { keyLow: number; keyHigh: number };
// Public local-only simulation key. Online settlement explicitly supplies a server-private key.
const LOCAL_CULTIVATION_SEED: CultivationRandomSeed = {keyLow: 0x3a97bc12, keyHigh: 0x65d18ef0};
export function cultivationVarianceBounds(baseMicro: string, enabled = true) {
  const { minBasisPoints, maxBasisPoints } = QI_V2.cultivationVariance;
  return { minMicro: (BigInt(baseMicro) * BigInt(enabled ? minBasisPoints : 10000) / 10000n).toString(),
    maxMicro: (BigInt(baseMicro) * BigInt(enabled ? maxBasisPoints : 10000) / 10000n).toString() };
}
function roundFactor(state: PlayerState, seed: CultivationRandomSeed) {
  if (!state.qiV2) return 10000n;
  const v = state.cultivationV3!;
  const round = v.randomRound ?? 0;
  if (!Number.isSafeInteger(round) || round < 0 || round >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid cultivation round');
  const { minBasisPoints, maxBasisPoints } = QI_V2.cultivationVariance;
  const roll = keyedUniform(seed.keyLow, seed.keyHigh, round % 0x100000000);
  v.randomRound = round + 1;
  return BigInt(minBasisPoints + Math.floor(roll * (maxBasisPoints - minBasisPoints + 1)));
}

const MICRO = BigInt(CULTIVATION_MICROS_PER_POINT);
const AGE_MS_PER_YEAR = TIME.realSecondsPerGameYear * 1000;
export const cultivationAgeMs = (years: number) => {
  const ms = Math.round(years * AGE_MS_PER_YEAR);
  if (!Number.isSafeInteger(ms) || ms < 0) throw new Error('Invalid cultivation age');
  return ms;
};

export function getV3RateMicro(state: PlayerState, basePoints: string): bigint {
  const injury = state.injury.active && cultivationAgeMs(state.age) < cultivationAgeMs(state.injury.healAtAge);
  const decaying = cultivationAgeMs(state.age) >= cultivationAgeMs(state.lifespan.base + state.lifespan.bonusYears);
  return rateWithPenalty(state, basePoints, penaltyEighths(injury, decaying));
}

/** The UI reads the same exact rates as settlement; no duplicate gain formulas in React. */
export function getCultivationRateSources(state: PlayerState) {
  const base = getCultivationLayer(state.realm, state.cultivationRulesVersion).basePerRoundPoints;
  const raw = baseCultivationMicro(state, base);
  const boosted = rateWithPenalty(state, base, 8n);
  const injured = state.injury.active && cultivationAgeMs(state.age) < cultivationAgeMs(state.injury.healAtAge);
  const afterInjury = rateWithPenalty(state, base, penaltyEighths(injured, false));
  const effective = getV3RateMicro(state, base);
  return [
    { id: 'base', name: '基础修炼', micro: raw.toString() },
    { id: 'array', name: '聚灵阵加成', micro: (boosted - raw).toString() },
    ...(injured ? [{ id: 'injury', name: '重伤减益', micro: (afterInjury - boosted).toString() }] : []),
    ...(effective !== afterInjury ? [{ id: 'decay', name: '寿元衰朽', micro: (effective - afterInjury).toString() }] : []),
  ];
}

export function baseCultivationMicro(state:PlayerState, basePoints:string) {
  // Keep historical settlements and saved partial rounds in their original units.
  return BigInt(basePoints) * MICRO / (state.cultivationRulesVersion === 2 ? BigInt(balance.cultivationDurationMultiplier) : 1n);
}

function rateWithPenalty(state: PlayerState, basePoints: string, penalty: bigint, oldPace = false) {
  const base = oldPace ? BigInt(basePoints) * MICRO : baseCultivationMicro(state, basePoints);
  return base * BigInt(10_000 + getQiCultivationBonusBp(state)) * penalty / 80_000n;
}

function penaltyEighths(injury: boolean, decaying: boolean): bigint {
  return BigInt(8 * (injury ? INJURY.cultivationEfficiencyRate : 1) *
    (decaying ? DECAY.cultivationEfficiencyRate : 1));
}

export function getLegacyCultivationWeight(state: PlayerState, injured: boolean, decaying: boolean, age: number, buff: boolean): number {
  const multiplier =
    (getWorldCycleStatus(age).type === 'spirit_tide' ? CYCLE_CONFIG.spiritTideMultiplier : 1) *
    getOriginCultivationMultiplier(state) *
    (buff && state.cultivationBuff ? state.cultivationBuff.efficiencyRate : 1) *
    (injured ? INJURY.cultivationEfficiencyRate : 1) *
    (decaying ? DECAY.cultivationEfficiencyRate : 1);
  return getLegacyRealmConfig(state.realm.realmId).cultivationPerRound *
    Math.round(multiplier * CULTIVATION_WORK_SCALE);
}

/** Retains the old rounding grid, except that incomplete old work is preserved at its exact value. */
export function migrateCultivationV3(input: PlayerState, effectiveAt: number, legacyPendingMs = 0): PlayerState {
  if (input.numericVersion === 3) {
    if (!validNumericState(input)) throw new Error('Invalid cultivation v3 state');
    return input;
  }
  if (!Number.isSafeInteger(effectiveAt) || effectiveAt < 0 ||
      !Number.isSafeInteger(legacyPendingMs) || legacyPendingMs < 0 || legacyPendingMs >= 1000 ||
      !validCultivationRealm(input))
    throw new Error('Invalid cultivation migration boundary');
  const old = migrateNumericState(input);
  if (!validNumericState(old)) throw new Error('Invalid cultivation legacy state');
  const config = getLegacyRealmConfig(old.realm.realmId);
  const layer = getCultivationLayer(old.realm);
  const oldBalance = legacyCultivationAmount(old.realm.cultivationMicro);
  const { integer, remainder } = splitCultivationFraction(
    BigInt(oldBalance) * BigInt(layer.migrationReferenceCostPoints), BigInt(config.expPerLayer),
  );
  const start = cultivationAgeMs(old.age);
  const end = start + legacyPendingMs;
  const heal = old.injury.active ? cultivationAgeMs(old.injury.healAtAge) : end;
  const cap = cultivationAgeMs(old.lifespan.base + old.lifespan.bonusYears);
  // Legacy work denominates points over 5s × 1e6. Preserve its already-earned value.
  const workScale = CULTIVATION_WORK_DENOMINATOR / BigInt(TIME.cultivationRoundSeconds * CULTIVATION_WORK_SCALE);
  let work = BigInt(old.cultivationRoundWork) * MICRO * workScale;
  const cycleLength = CYCLE_CONFIG.periodYears * AGE_MS_PER_YEAR;
  const cycleStart = Math.floor(start / cycleLength) * cycleLength;
  const cuts = [start, end, heal, cap, cycleStart + CYCLE_CONFIG.calmYears * AGE_MS_PER_YEAR,
    cycleStart + cycleLength].filter((ms) => ms >= start && ms <= end).sort((a, b) => a - b);
  for (let j = 1; j < cuts.length; j++) {
    const from = cuts[j - 1];
    if (cuts[j] > from) {
      work += BigInt(getLegacyCultivationWeight(old, old.injury.active && from < heal,
        from >= cap, from / AGE_MS_PER_YEAR, !!old.cultivationBuff?.remainingSeconds)) *
        BigInt(cuts[j] - from) * MICRO * workScale / 1000n;
    }
  }
  const phaseMs = old.cultivationRoundProgressSec * 1000 + legacyPendingMs;
  const originSkillId = old.gongfaMigration ? old.gongfaMigration.legacyOriginSkillId : old.skills.originSkillId;
  return {
    ...old,
    numericVersion: 3,
    age: end / AGE_MS_PER_YEAR,
    injury: old.injury.active && end >= heal ? {active:false,healAtAge:0} : {...old.injury},
    cultivationRoundProgressSec: 0, cultivationRoundWork: 0,
    realm: {...old.realm, cultivationMicro: integer.toString()},
    cultivationV3: {
      phaseMs, work: work.toString(), remainder, nonCultivationPendingMs: legacyPendingMs,
      ledger: { openingMicro: integer.toString(), naturalMicro: '0', spentMicro: '0', lostMicro: '0' },
      migration: {
        effectiveAt, fromVersion: input.numericVersion === 2 ? 2 : 1,
        ...(input.numericVersion === 2 ? {} : {sourceV1BalanceMicro: String(legacyCultivationAmount(input.realm.cultivationMicro))}),
        oldBalanceMicro: String(oldBalance),
        oldCostPoints: String(config.expPerLayer), newReferenceCostPoints: layer.migrationReferenceCostPoints,
        initialRemainder: {...remainder}, phaseMs, work: work.toString(),
        originSkillId, originSkillLevel: old.gongfaMigration?.legacyOriginLevel ??
          (originSkillId ? old.skills.learned[originSkillId]?.level ?? 0 : 0),
        cultivationBuff: old.cultivationBuff ? {...old.cultivationBuff} : null,
      },
    },
  };
}

/** Reprice posted progress once. Unposted work remains denominated in exact micro-units. */
export function migrateCultivationRulesV2(state: PlayerState, effectiveAt: number): PlayerState {
  if (state.numericVersion !== 3 || !validNumericState(state))
    throw new Error('Invalid source cultivation state');
  if (state.cultivationRulesVersion === 2) return state;
  if (!Number.isSafeInteger(effectiveAt) || effectiveAt < state.cultivationV3!.migration.effectiveAt)
    throw new Error('Invalid cultivation rules cutover');

  const next = clonePlayerState(state);
  const v3 = next.cultivationV3!;
  const oldProfile = getCultivationLayer(state.realm, 1);
  const teaching = oldProfile.index === null;
  if (teaching) next.realm.layer = 1;
  const oldCost = oldProfile.migrationReferenceCostPoints;
  const newCost = getCultivationLayer(next.realm, 2).migrationReferenceCostPoints;
  const oldAmount = parseCultivationAmount(state.realm.cultivationMicro);
  const carry = BigInt(v3.remainder.denominator);
  const layers = getLegacyRealmConfig(state.realm.realmId).layersPerPeriod;
  const completed = teaching ? BigInt(state.realm.layer - 1) * cultivationCostMicro(oldCost) : 0n;
  const { integer, remainder } = splitCultivationFraction(
    ((oldAmount + completed) * carry + BigInt(v3.remainder.numerator)) * BigInt(newCost),
    carry * BigInt(oldCost) * BigInt(teaching ? layers : 1),
  );
  next.realm.cultivationMicro = integer.toString();
  next.cultivationRulesVersion = 2;
  v3.ledger.rebalanceCreditMicro = (integer > oldAmount ? integer - oldAmount : 0n).toString();
  v3.ledger.rebalanceDebitMicro = (integer < oldAmount ? oldAmount - integer : 0n).toString();
  v3.rulesMigration = {
    effectiveAt, fromRulesVersion: 1, targetRulesVersion: 2,
    fromRealm: { ...state.realm }, toRealm: { ...next.realm },
    oldCostPoints: oldCost, newCostPoints: newCost,
    oldRemainder: { ...v3.remainder }, newRemainder: { ...remainder },
    phaseMs: v3.phaseMs, work: v3.work,
  };
  v3.remainder = remainder;
  if (!validNumericState(next)) throw new Error('Invalid target cultivation state');
  return next;
}

export function cultivationCostMicro(nextCostPoints: string): bigint {
  return BigInt(nextCostPoints) * MICRO;
}

export function debitCultivationV3(state: PlayerState, amount: bigint, loss = false): void {
  const ledger = state.cultivationV3!.ledger;
  const balance = parseCultivationAmount(state.realm.cultivationMicro);
  if (amount < 0n || amount > balance) throw new Error('Insufficient cultivation balance');
  state.realm.cultivationMicro = (balance - amount).toString();
  const key = loss ? 'lostMicro' : 'spentMicro';
  ledger[key] = (BigInt(ledger[key]) + amount).toString();
}

/** Only layers within the current major realm can be traversed with one action. */
export function advanceCultivationLayersV3(state: PlayerState): number {
  if (state.tribulation?.version === 1) return 0;
  let count = 0;
  while (true) {
    const step = getCultivationLayer(state.realm, state.cultivationRulesVersion);
    if (step.manual || step.nextCostPoints === null) return count;
    const cost = cultivationCostMicro(step.nextCostPoints);
    if (parseCultivationAmount(state.realm.cultivationMicro) < cost) return count;
    debitCultivationV3(state, cost);
    if (state.realm.layer === getLegacyRealmConfig(state.realm.realmId).layersPerPeriod) {
      state.realm.periodIndex++;
      state.realm.layer = 1;
    } else state.realm.layer++;
    count++;
  }
}

function awardWork(state: PlayerState, work: bigint, factor = 10000n): void {
  const v3 = state.cultivationV3!;
  const denominator = BigInt(v3.remainder.denominator);
  const { integer, remainder } = splitCultivationFraction(
    work * denominator * factor + BigInt(v3.remainder.numerator) * CULTIVATION_WORK_DENOMINATOR * 10000n,
    CULTIVATION_WORK_DENOMINATOR * denominator * 10000n,
  );
  v3.remainder = remainder;
  v3.ledger.naturalMicro = (BigInt(v3.ledger.naturalMicro) + integer).toString();
  state.realm.cultivationMicro = (parseCultivationAmount(state.realm.cultivationMicro) + integer).toString();
}

export function integrateCultivationRate(rateMicro: bigint, durationMs: number): bigint {
  if (rateMicro < 0n || !Number.isSafeInteger(durationMs) || durationMs < 0)
    throw new Error('Invalid cultivation work segment');
  return rateMicro * (CULTIVATION_WORK_DENOMINATOR / BigInt(CULTIVATION_ROUND_MS)) * BigInt(durationMs);
}

function postQiV2(state: PlayerState, rounds: number, income: QiIncome) {
  const row = qiV2Array(state.spiritArrayLevel);
  const produced = row.perRound * rounds;
  if (!Number.isSafeInteger(income.produced + produced)) throw new Error('Qi income exceeds range');
  const base = Math.min(produced, Math.max(0,row.capacity-state.spiritQi));
  const overflow = produced-base;
  state.spiritQi += base;
  if (row.level >= qiV2PoolUnlock(state)) {
    const cap=qiV2PoolCapacity(state);
    const room=cap===null?BigInt(overflow):BigInt(cap)-BigInt(state.qiV2!.pool);
    const stored=Number(room<BigInt(overflow)?room:BigInt(overflow));
    state.qiV2!.pool=(BigInt(state.qiV2!.pool)+BigInt(stored)).toString();
    income.reserve+=stored;income.lost+=overflow-stored;
    state.qiV2!.lost=(BigInt(state.qiV2!.lost)+BigInt(overflow-stored)).toString();
  } else {
    state.qiV2!.lost = (BigInt(state.qiV2!.lost) + BigInt(overflow)).toString();
    income.lost += overflow;
  }
  income.base += base;
  income.produced += produced;
}

function completeSegment(state: PlayerState, remainingMs: number, penalty: bigint, decaying: boolean, income: QiIncome, seed: CultivationRandomSeed, oldPace: boolean): number {
  const v3 = state.cultivationV3!;
  let layers = 0;
  while (remainingMs > 0) {
    const step = getCultivationLayer(state.realm, state.cultivationRulesVersion);
    const rateMicro = rateWithPenalty(state, step.basePerRoundPoints, penalty, oldPace);
    const qi = state.qiEconomy;
    if (v3.phaseMs !== 0 || remainingMs < CULTIVATION_ROUND_MS) {
      const slice = Math.min(remainingMs, CULTIVATION_ROUND_MS - v3.phaseMs);
      const work = BigInt(v3.work) + integrateCultivationRate(rateMicro, slice);
      const qiWork = qi ? BigInt(qi.roundWork) + qiWorkFor(state, slice, decaying) : 0n;
      v3.phaseMs += slice;
      remainingMs -= slice;
      if (v3.phaseMs < CULTIVATION_ROUND_MS) {
        v3.work = work.toString();
        if (qi) qi.roundWork = Number(qiWork);
        continue;
      }
      awardWork(state, work, roundFactor(state, seed));
      if (qi) postQiWork(state, qiWork, income);
      if (state.qiV2) postQiV2(state,1,income);
      v3.phaseMs = 0;
      v3.work = '0';
    } else {
      let rounds = state.qiV2 ? 1n : BigInt(Math.floor(remainingMs / CULTIVATION_ROUND_MS));
      const roundWork = integrateCultivationRate(rateMicro, CULTIVATION_ROUND_MS);
      if (!state.tribulation && !step.manual && step.nextCostPoints !== null) {
        const target = cultivationCostMicro(step.nextCostPoints) - parseCultivationAmount(state.realm.cultivationMicro);
        const carryDenominator = BigInt(v3.remainder.denominator);
        const missingWork = (target * carryDenominator - BigInt(v3.remainder.numerator)) *
          CULTIVATION_WORK_DENOMINATOR;
        const oneRound = roundWork * carryDenominator;
        const untilPromotion = missingWork <= 0n ? 1n : (missingWork + oneRound - 1n) / oneRound;
        if (untilPromotion < rounds) rounds = untilPromotion;
      }
      awardWork(state, roundWork * rounds, roundFactor(state, seed));
      const elapsed = Number(rounds) * CULTIVATION_ROUND_MS;
      if (qi) postQiWork(state, qiWorkFor(state, elapsed, decaying), income);
      if (state.qiV2) postQiV2(state,Number(rounds),income);
      remainingMs -= elapsed;
    }
    layers += advanceCultivationLayersV3(state);
    const storageCap = cultivationCostMicro(getCultivationPeriodCapPoints(state));
    const overflow = parseCultivationAmount(state.realm.cultivationMicro) - storageCap;
    if (overflow >= 0n) {
      if (overflow > 0n) debitCultivationV3(state, overflow, true);
      // Fractional work beyond a full store cannot be reclaimed after breakthrough.
      v3.remainder = { numerator: '0', denominator: '1' };
    }
  }
  return layers;
}

export function advanceCultivationV3(state: PlayerState, elapsedMs: number, seed = LOCAL_CULTIVATION_SEED, previousPaceMs = 0) {
  if (!isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh)) throw new Error("Invalid cultivation seed");
  if (state.numericVersion !== 3 || !state.cultivationV3 ||
      !Number.isSafeInteger(elapsedMs) || elapsedMs < 0)
    throw new Error('Invalid cultivation v3 interval');
  const next = clonePlayerState(state);
  if (next.tribulation) next.tribulation.weaknessRemainingMs = Math.max(0, next.tribulation.weaknessRemainingMs - elapsedMs);
  const start = cultivationAgeMs(state.age);
  const end = start + elapsedMs;
  if (!Number.isSafeInteger(end)) throw new Error('Cultivation age exceeds safe range');
  const cap = cultivationAgeMs(state.lifespan.base + state.lifespan.bonusYears);
  const heal = state.injury.active ? cultivationAgeMs(state.injury.healAtAge) : Number.POSITIVE_INFINITY;
  if (!Number.isSafeInteger(previousPaceMs) || previousPaceMs < 0 || previousPaceMs > elapsedMs)
    throw Error('Invalid cultivation pace boundary');
  const change = start + previousPaceMs;
  const cuts = [start, end, cap, heal, change].filter((ms) => ms >= start && ms <= end).sort((a, b) => a - b);
  let layersAdvanced = 0;
  const qiIncome = emptyQiIncome();
  for (let j = 1; j < cuts.length; j++) {
    const from = cuts[j - 1];
    layersAdvanced += completeSegment(next, cuts[j] - from,
      penaltyEighths(state.injury.active && from < heal, from >= cap), from >= cap, qiIncome, seed, from < change);
  }
  next.age = end / AGE_MS_PER_YEAR;
  const healedInjury = state.injury.active && end >= heal;
  if (healedInjury) next.injury = {active:false,healAtAge:0};
  const previous = state.cultivationV3.ledger;
  const current = next.cultivationV3!.ledger;
  return { next, layersAdvanced, healedInjury, qiIncome, isDecaying: end >= cap,
    gained: (() => {
      const admitted = BigInt(current.naturalMicro) - BigInt(previous.naturalMicro)
        - (BigInt(current.lostMicro) - BigInt(previous.lostMicro));
      return (admitted > 0n ? admitted : 0n).toString();
    })(),
    spent: (BigInt(current.spentMicro) - BigInt(previous.spentMicro)).toString() };
}
