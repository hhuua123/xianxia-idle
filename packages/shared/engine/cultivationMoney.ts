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

export function validCultivationRealm(state: Pick<PlayerState, 'realm'>): boolean {
  if (!state.realm) return false;
  try {
    const cfg = getRealmConfig(state.realm.realmId);
    return Number.isInteger(state.realm.periodIndex) && state.realm.periodIndex >= 0 &&
      state.realm.periodIndex < cfg.periodNames.length && Number.isInteger(state.realm.layer) &&
      state.realm.layer > 0 && state.realm.layer <= cfg.layersPerPeriod;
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
  const { openingMicro, naturalMicro, spentMicro, lostMicro } = v.ledger;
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
  return BigInt(openingMicro) + BigInt(naturalMicro) - BigInt(spentMicro) - BigInt(lostMicro) ===
    BigInt(state.realm.cultivationMicro);
}
