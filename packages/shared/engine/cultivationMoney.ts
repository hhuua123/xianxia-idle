import trials from '../config/trials.json';
import type { PlayerState, CultivationRemainder } from '../types/player';
import { getRealmConfig } from './config';

export const CULTIVATION_ROUND_MS = 5000;
export const CULTIVATION_WORK_DENOMINATOR = 400_000_000n;

export function isCultivationAmount(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value);
}

export function parseCultivationAmount(value: unknown): bigint {
  if (!isCultivationAmount(value)) throw new Error('Invalid canonical cultivation amount');
  return BigInt(value);
}

export function legacyCultivationAmount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid legacy cultivation amount');
  return value;
}

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

export function splitCultivationFraction(numerator: bigint, denominator: bigint) {
  if (numerator < 0n || denominator <= 0n) throw new Error('Invalid cultivation fraction');
  const integer = numerator / denominator;
  const fraction = numerator % denominator;
  const divisor = gcd(fraction, denominator);
  return { integer, remainder: {
    numerator: (fraction / divisor).toString(),
    denominator: (denominator / divisor).toString(),
  }};
}

function validRemainder(value: CultivationRemainder | undefined): boolean {
  return !!value && isCultivationAmount(value.numerator) && isCultivationAmount(value.denominator) &&
    BigInt(value.numerator) < BigInt(value.denominator) &&
    gcd(BigInt(value.numerator), BigInt(value.denominator)) === 1n;
}

export function validCultivationRealm(state: Pick<PlayerState, 'realm' | 'cultivationRulesVersion'>): boolean {
  if (!state.realm) return false;
  try {
    const cfg = getRealmConfig(state.realm.realmId);
    const teaching = state.cultivationRulesVersion === 2 && (cfg.id === 'mortal' || cfg.id === 'body');
    return Number.isInteger(state.realm.periodIndex) && state.realm.periodIndex >= 0 &&
      state.realm.periodIndex < cfg.periodNames.length && Number.isInteger(state.realm.layer) &&
      state.realm.layer > 0 && state.realm.layer <= (teaching ? 1 : cfg.layersPerPeriod);
  } catch {
    return false;
  }
}

export function validCultivationV3(state: PlayerState): boolean {
  const v = state.cultivationV3;
  if (state.numericVersion !== 3 || !v || !validCultivationRealm(state) ||
      !isCultivationAmount(state.realm.cultivationMicro) ||
      !Number.isInteger(v.phaseMs) || v.phaseMs < 0 || v.phaseMs >= CULTIVATION_ROUND_MS ||
      !Number.isInteger(v.nonCultivationPendingMs) || v.nonCultivationPendingMs < 0 ||
      v.nonCultivationPendingMs >= 1000 ||
      !isCultivationAmount(v.work) || (v.phaseMs === 0 && v.work !== '0') ||
      !validRemainder(v.remainder) || !v.ledger || !v.migration)
    return false;
  if(v.soulFixedWork!==undefined&&(!Number.isSafeInteger(v.soulFixedWork)||v.soulFixedWork<=0||v.soulFixedWork>270*8*v.phaseMs))return false;
  if (v.titlePointMs !== undefined && (!Number.isSafeInteger(v.titlePointMs) || v.titlePointMs <= 0 ||
      v.titlePointMs > v.phaseMs * Math.max(...trials.arena.stages.map(s => s.perRound)))) return false;
  if (v.artifactTitleBpMs !== undefined && (!Number.isSafeInteger(v.artifactTitleBpMs) || v.artifactTitleBpMs <= 0 ||
      v.artifactTitleBpMs > (v.titlePointMs ?? 0) * 1500)) return false;
  if (v.randomRound !== undefined && (!Number.isSafeInteger(v.randomRound) || v.randomRound < 0)) return false;
  const { openingMicro, naturalMicro, spentMicro, lostMicro } = v.ledger;
  const encounterMicro = v.ledger.encounterMicro ?? '0';
  const retreatMicro = v.ledger.retreatMicro ?? '0';
  if (!isCultivationAmount(encounterMicro) || !isCultivationAmount(retreatMicro)) return false;
  if (![openingMicro, naturalMicro, spentMicro, lostMicro].every(isCultivationAmount) ||
      ![1, 2].includes(v.migration.fromVersion) ||
      (v.migration.fromVersion === 1 && !isCultivationAmount(v.migration.sourceV1BalanceMicro)) ||
      !Number.isSafeInteger(v.migration.effectiveAt) || v.migration.effectiveAt < 0 ||
      !isCultivationAmount(v.migration.oldBalanceMicro) ||
      !isCultivationAmount(v.migration.oldCostPoints) || v.migration.oldCostPoints === '0' ||
      !isCultivationAmount(v.migration.newReferenceCostPoints) || v.migration.newReferenceCostPoints === '0' ||
      !isCultivationAmount(v.migration.work) || !Number.isInteger(v.migration.phaseMs) ||
      v.migration.phaseMs < 0 || v.migration.phaseMs >= CULTIVATION_ROUND_MS ||
      !validRemainder(v.migration.initialRemainder)) return false;
  const rules = state.cultivationRulesVersion;
  const credit = v.ledger.rebalanceCreditMicro ?? '0';
  const debit = v.ledger.rebalanceDebitMicro ?? '0';
  const migration = v.rulesMigration;
  if (rules === 2) {
    if (!migration || migration.fromRulesVersion !== 1 || migration.targetRulesVersion !== 2 ||
        !Number.isSafeInteger(migration.effectiveAt) || migration.effectiveAt < v.migration.effectiveAt ||
        !isCultivationAmount(credit) || !isCultivationAmount(debit) ||
        !validRemainder(migration.oldRemainder) || !validRemainder(migration.newRemainder) ||
        !validCultivationRealm({realm: migration.fromRealm}) ||
        !validCultivationRealm({realm: migration.toRealm, cultivationRulesVersion: 2}) ||
        ![migration.fromRealm.cultivationMicro, migration.toRealm.cultivationMicro,
          migration.oldCostPoints, migration.newCostPoints, migration.work].every(isCultivationAmount) ||
        migration.oldCostPoints === '0' || migration.newCostPoints === '0' ||
        !Number.isInteger(migration.phaseMs) || migration.phaseMs < 0 ||
        migration.phaseMs >= CULTIVATION_ROUND_MS || (migration.phaseMs === 0 && migration.work !== '0') ||
        BigInt(credit) - BigInt(debit) !==
          BigInt(migration.toRealm.cultivationMicro) - BigInt(migration.fromRealm.cultivationMicro))
      return false;
  } else if ((rules !== undefined && rules !== 1) || migration !== undefined ||
      v.ledger.rebalanceCreditMicro !== undefined || v.ledger.rebalanceDebitMicro !== undefined) return false;
  return BigInt(credit) - BigInt(debit) + BigInt(openingMicro) + BigInt(naturalMicro) + BigInt(encounterMicro) + BigInt(retreatMicro) - BigInt(spentMicro) - BigInt(lostMicro) ===
    BigInt(state.realm.cultivationMicro);
}
