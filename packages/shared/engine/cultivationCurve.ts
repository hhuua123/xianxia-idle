import curve from '../config/cultivationCurve.json';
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

export function validateCultivationCurve(raw: unknown): readonly CultivationCurveRow[] {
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
  if (totalRounds !== 259200 || totalCosts !== 1031794339n)
    throw new Error('[cultivationCurve] incorrect timing budget');
  if (rows[0].basePerRoundPoints !== '40' || rows[120].basePerRoundPoints !== '15000' ||
      rows[120].runtimeNextCostPoints !== '76000000' || rows[159].basePerRoundPoints !== '20631' ||
      rows[159].migrationReferenceCostPoints !== '126580659')
    throw new Error('[cultivationCurve] incorrect boundary anchors');
  return Object.freeze(rows);
}

export const CULTIVATION_CURVE = validateCultivationCurve(curve);

export function getCultivationIndex(realm: Pick<PlayerState['realm'], 'realmId' | 'layer' | 'periodIndex'>) {
  if (!Object.hasOwn(START, realm.realmId)) return null;
  const row = CULTIVATION_CURVE[START[realm.realmId as IndexedRealm] + 10 * realm.periodIndex + realm.layer - 1];
  if (!row || row.realmId !== realm.realmId || row.periodIndex !== realm.periodIndex || row.layer !== realm.layer)
    throw new Error('Invalid indexed cultivation realm');
  return row.n;
}

export function getCultivationLayer(realm: Pick<PlayerState['realm'], 'realmId' | 'layer' | 'periodIndex'>): {
  index: number | null;
  basePerRoundPoints: string;
  nextCostPoints: string | null;
  migrationReferenceCostPoints: string;
  balanceStatus: string;
  manual: 'period' | 'realm' | null;
} {
  const index = getCultivationIndex(realm);
  const config = getLegacyRealmConfig(realm.realmId as RealmId);
  const endOfPeriod = realm.layer === config.layersPerPeriod;
  const endOfRealm = endOfPeriod && realm.periodIndex === config.periodNames.length - 1;
  const row = index === null ? null : CULTIVATION_CURVE[index];
  return {
    index,
    basePerRoundPoints: row?.basePerRoundPoints ?? String(config.cultivationPerRound),
    nextCostPoints: row ? row.runtimeNextCostPoints : String(config.expPerLayer),
    migrationReferenceCostPoints: row?.migrationReferenceCostPoints ?? String(config.expPerLayer),
    balanceStatus: row?.balanceStatus ?? 'legacy_teaching',
    manual: endOfRealm && config.nextRealmId ? 'realm' : !row && endOfPeriod && !endOfRealm ? 'period' : null,
  };
}
