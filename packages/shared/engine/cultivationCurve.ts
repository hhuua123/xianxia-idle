import balance from '../config/balanceV021.json';
import curve from '../config/cultivationCurve.json';
import curveV12 from '../config/cultivationCurveV12.json';
import tutorialV12 from '../config/cultivationTutorialV12.json';
import { getLegacyRealmConfig } from './config';
import { isCultivationAmount } from './cultivationMoney';
import type { PlayerState, RealmId } from '../types/player';

const START = { qi: 0, foundation: 30, jindan: 60, yuanying: 110 } as const;
const TERMINAL_INDEX = 159;
type IndexedRealm = keyof typeof START;

export type CultivationCurveRow = {
  n: number;
  realmId: IndexedRealm;
  periodIndex: number;
  layer: number;
  basePerRoundPoints: string;
  runtimeNextCostPoints: string | null;
  migrationReferenceCostPoints: string;
  baselineAllocatedRounds: number | null;
  balanceStatus: string;
};

export const CULTIVATION_RULES_VERSION = 2;
export function validateCultivationCurve(raw: unknown, rules: 1 | 2 = 1): readonly CultivationCurveRow[] {
  if (!Array.isArray(raw) || raw.length !== TERMINAL_INDEX + 1)
    throw new Error('[cultivationCurve] expected every currently playable layer');
  let totalRounds = 0;
  let totalCosts = 0n;
  const rows: CultivationCurveRow[] = [];
  for (const [index, value] of raw.entries()) {
    const row = value as CultivationCurveRow;
    const realm = index < 30 ? 'qi' : index < 60 ? 'foundation' : index < 110 ? 'jindan' : 'yuanying';
    const relativeIndex = index - START[realm];
    const status = index < 120 ? 'verified_baseline' : index === 120 ? 'verified_boundary_anchor' :
      index < TERMINAL_INDEX ? 'provisional_existing_realm_compatibility' : 'current_terminal_no_next_transition';
    if (!row || row.n !== index || row.realmId !== realm || row.periodIndex !== Math.floor(relativeIndex / 10) ||
        row.layer !== relativeIndex % 10 + 1 || row.balanceStatus !== status ||
        !isCultivationAmount(row.basePerRoundPoints) || row.basePerRoundPoints === '0' ||
        !isCultivationAmount(row.migrationReferenceCostPoints) || row.migrationReferenceCostPoints === '0' ||
        row.runtimeNextCostPoints !== (index === TERMINAL_INDEX ? null : row.migrationReferenceCostPoints))
      throw new Error(`[cultivationCurve] invalid row ${index}`);
    if (index < 120) {
      const rounds = row.baselineAllocatedRounds;
      if (rounds === null || !Number.isSafeInteger(rounds) || rounds <= 0 ||
          BigInt(rounds) * BigInt(row.basePerRoundPoints) !== BigInt(row.migrationReferenceCostPoints))
        throw new Error(`[cultivationCurve] invalid baseline round budget ${index}`);
      totalRounds += rounds;
      totalCosts += BigInt(row.migrationReferenceCostPoints);
    } else if (row.baselineAllocatedRounds !== null) throw new Error('[cultivationCurve] timing endpoint exceeded');
    if (index > 0 &&
        (BigInt(row.basePerRoundPoints) <= BigInt(rows[index - 1].basePerRoundPoints) ||
          BigInt(row.migrationReferenceCostPoints) <= BigInt(rows[index - 1].migrationReferenceCostPoints)))
      throw new Error('[cultivationCurve] non-increasing curve');
    rows.push(Object.freeze({ ...row }));
  }
  if (totalRounds !== 259200 || totalCosts !== (rules === 1 ? 1031794339n : 1170544158n))
    throw new Error('[cultivationCurve] incorrect timing budget');
  if (rows[0].basePerRoundPoints !== '40' || rows[120].basePerRoundPoints !== '15000' ||
      rows[120].runtimeNextCostPoints !== '76000000' || rows[159].basePerRoundPoints !== '20631' ||
      rows[159].migrationReferenceCostPoints !== '126580659')
    throw new Error('[cultivationCurve] incorrect boundary anchors');
  return Object.freeze(rows);
}

export const CULTIVATION_CURVE = validateCultivationCurve(curve);

export const CULTIVATION_CURVE_V12 = validateCultivationCurve(curveV12, 2);

// Only reprice transitions. Rates and historical balance conversions use the original curve.
function transitionCost(points: string, realm: RealmId, rules: 1 | 2 = 1): string {
  if (rules !== 2 || realm === 'mortal' || realm === 'body') return points;
  const multiplier = balance.cultivationCostMultiplier[realm];
  return multiplier === 1 ? points : (BigInt(points) * BigInt(multiplier)).toString();
}

type CultivationRealm = Pick<PlayerState['realm'], 'realmId' | 'layer' | 'periodIndex'>;
type CultivationProfileState = {realm: CultivationRealm; cultivationRulesVersion?: 1 | 2};
export function getCultivationTutorial(state: CultivationProfileState) {
  if (state.cultivationRulesVersion !== 2) return undefined;
  return tutorialV12.find((row) => row.realmId === state.realm.realmId && row.periodIndex === state.realm.periodIndex);
}

export function getCultivationIndex(realm: CultivationRealm) {
  if (!Object.hasOwn(START, realm.realmId)) return null;
  const row = CULTIVATION_CURVE[START[realm.realmId as IndexedRealm] + 10 * realm.periodIndex + realm.layer - 1];
  if (!row || row.realmId !== realm.realmId || row.periodIndex !== realm.periodIndex || row.layer !== realm.layer)
    throw new Error('Invalid indexed cultivation realm');
  return row.n;
}

export function getCultivationLayer(realm: CultivationRealm, rules: 1 | 2 = 1): {
  index: number | null;
  basePerRoundPoints: string;
  nextCostPoints: string | null;
  migrationReferenceCostPoints: string;
  balanceStatus: string;
  manual: 'period' | 'realm' | null;
} {
  const index = getCultivationIndex(realm);
  const tutorial = getCultivationTutorial({ realm, cultivationRulesVersion: rules });
  const config = getLegacyRealmConfig(realm.realmId as RealmId);
  if (tutorial) return {
    index, basePerRoundPoints: tutorial.basePerRoundPoints, nextCostPoints: tutorial.nextCostPoints,
    migrationReferenceCostPoints: tutorial.nextCostPoints, balanceStatus: 'teaching_v12',
    manual: realm.periodIndex < config.periodNames.length - 1 ? 'period' : 'realm',
  };
  const endOfPeriod = realm.layer === config.layersPerPeriod;
  const endOfRealm = endOfPeriod && realm.periodIndex === config.periodNames.length - 1;
  const row = index === null ? null : (rules === 2 ? CULTIVATION_CURVE_V12 : CULTIVATION_CURVE)[index];
  const baseCost = row ? row.runtimeNextCostPoints : String(config.expPerLayer);
  return {
    index,
    basePerRoundPoints: row?.basePerRoundPoints ?? String(config.cultivationPerRound),
    nextCostPoints: baseCost === null ? null : transitionCost(baseCost, realm.realmId, rules),
    migrationReferenceCostPoints: row?.migrationReferenceCostPoints ?? String(config.expPerLayer),
    balanceStatus: row?.balanceStatus ?? 'legacy_teaching',
    manual: endOfRealm && config.nextRealmId ? 'realm' : !row && endOfPeriod && !endOfRealm ? 'period' : null,
  };
}

/** Storage is ten times the last-layer transition cost of the current period. */
export function getCultivationPeriodCapPoints(state: CultivationProfileState): string {
  const config = getLegacyRealmConfig(state.realm.realmId);
  const finalLayer = getCultivationLayer({ ...state.realm, layer: config.layersPerPeriod }, state.cultivationRulesVersion);
  // The last playable layer has no next gate, but its period still has storage.
  const cost = finalLayer.nextCostPoints ??
    transitionCost(finalLayer.migrationReferenceCostPoints, state.realm.realmId, state.cultivationRulesVersion);
  return (BigInt(cost) * 10n).toString();
}
