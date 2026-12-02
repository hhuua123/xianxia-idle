import { getLegacyRealmConfig, TIME } from './config';
import { CULTIVATION_MICROS_PER_POINT, RESOURCE_MICROS_PER_UNIT } from './precision';
import { validCultivationRealm, validCultivationV3 } from './cultivationMoney';
import { RESOURCE_IDS, type PlayerState } from '../types/player';
/** Integer weight precision, not spendable cultivation. */
export const CULTIVATION_WORK_SCALE = 1_000_000;
export function wholeCultivationMicro(value: number) {
  return Math.floor(value / CULTIVATION_MICROS_PER_POINT) * CULTIVATION_MICROS_PER_POINT;
}
export function wholeSpiritStoneMicro(value: number) {
  return Math.floor(value / RESOURCE_MICROS_PER_UNIT) * RESOURCE_MICROS_PER_UNIT;
}
/** Old rewards keep their fraction of a layer after each realm's denomination change. */
export function cultivationRewardMicro(
  state: Pick<PlayerState, 'realm'>,
  legacyPoints: number,
) {
  const cfg = getLegacyRealmConfig(state.realm.realmId);
  return (
    Number(
      (BigInt(Math.floor(legacyPoints * CULTIVATION_MICROS_PER_POINT)) *
        BigInt(cfg.expPerLayer)) /
        (BigInt(cfg.legacyExpPerLayer) * BigInt(CULTIVATION_MICROS_PER_POINT)),
    ) * CULTIVATION_MICROS_PER_POINT
  );
}
/** Pure, idempotent JSON migration. Never reinterpret a current-version balance. */
export function migrateNumericState(state: PlayerState): PlayerState {
  if (state.numericVersion === 3) return state;
  if (state.cultivationRulesVersion !== undefined) throw new Error('Unexpected cultivation rules version');
  if (state.numericVersion === 2) return state;
  if (state.numericVersion !== undefined && (state.numericVersion as number) !== 1)
    throw new Error('Unknown numeric version');
  if (
    !validCultivationRealm(state) ||
    typeof state.realm.cultivationMicro !== 'number' ||
    !Number.isSafeInteger(state.realm.cultivationMicro) ||
    state.realm.cultivationMicro < 0 ||
    !Number.isSafeInteger(state.resources.spiritStone) ||
    state.resources.spiritStone < 0
  )
    throw new Error('Invalid legacy balances');
  const cfg = getLegacyRealmConfig(state.realm.realmId);
  const cultivationMicro =
    Number(
      (BigInt(state.realm.cultivationMicro) * BigInt(cfg.expPerLayer)) /
        (BigInt(cfg.legacyExpPerLayer) * BigInt(CULTIVATION_MICROS_PER_POINT)),
    ) * CULTIVATION_MICROS_PER_POINT;
  return {
    ...state,
    numericVersion: 2,
    cultivationRoundProgressSec: 0,
    cultivationRoundWork: 0,
    realm: { ...state.realm, cultivationMicro },
    resources: {
      ...state.resources,
      spiritStone: wholeSpiritStoneMicro(state.resources.spiritStone),
    },
  };
}
export function validNumericState(state: PlayerState) {
  return (
    Number.isSafeInteger(state.resources.spiritStone) &&
    state.resources.spiritStone >= 0 &&
    state.resources.spiritStone % RESOURCE_MICROS_PER_UNIT === 0 &&
    (state.numericVersion === 3 ? validCultivationV3(state) : state.numericVersion === 2 &&
    state.cultivationRulesVersion === undefined &&
    validCultivationRealm(state) &&
    typeof state.realm.cultivationMicro === 'number' &&
    Number.isSafeInteger(state.realm.cultivationMicro) &&
    state.realm.cultivationMicro >= 0 &&
    state.realm.cultivationMicro % CULTIVATION_MICROS_PER_POINT === 0 &&
    Number.isInteger(state.cultivationRoundProgressSec) &&
    state.cultivationRoundProgressSec >= 0 &&
    state.cultivationRoundProgressSec < TIME.cultivationRoundSeconds &&
    Number.isSafeInteger(state.cultivationRoundWork) &&
    state.cultivationRoundWork >= 0 &&
    (state.cultivationRoundProgressSec !== 0 || state.cultivationRoundWork === 0))
  );
}

export function validSavedResources(value: PlayerState['resources']) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === RESOURCE_IDS.length &&
    RESOURCE_IDS.every((id) => Object.hasOwn(value, id) &&
      Number.isSafeInteger(value[id]) && value[id] >= 0);
}
