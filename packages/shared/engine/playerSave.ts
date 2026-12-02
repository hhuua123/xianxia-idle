import type { PlayerState } from '../types/player';
import { CAVE_FACILITIES, CAVE_SERVANTS_TOTAL_MAX } from './cave';
import { REALMS } from './config';
import { validCommerceState } from './commerce';
import { getCultivationStorageCap } from './cultivation';
import { ENCOUNTERS } from './encounter';
import { validEventState } from './eventState';
import { getGongfa } from './gongfaConfig';
import { validLegacyGongfaSnapshot } from './gongfaMigration';
import { validMapState } from './mapState';
import { migrateMapProgress } from './mapMigration';
import { migrateNumericState, validNumericState, validSavedResources } from './numeric';
import { validLoadoutState } from './skill';
import { getLegacySkillConfig, SKILL_CONFIG } from './skillConfig';
import { getSpiritArrayLevel, SPIRIT_ELEMENTS } from './spiritRoot';
import { lobbyIdentityDefaults, migrateCommerceState, migrateSectDuty } from './state';
import { validIdentityState } from './title';

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const integer = (value: number) => Number.isSafeInteger(value) && value >= 0;
const nonnegative = (value: number) => Number.isFinite(value) && value >= 0;

function validSavedCultivationBuff(value: PlayerState['cultivationBuff']) {
  return value === null || (record(value) && value.efficiencyRate === 2 &&
    integer(value.remainingSeconds) && value.remainingSeconds > 0);
}

function validSavedCultivation(state: PlayerState) {
  if (!validNumericState(state)) return false;
  if (state.numericVersion === 2) {
    const balance = state.realm.cultivationMicro;
    return state.cultivationV3 === undefined && typeof balance === 'number' &&
      balance <= getCultivationStorageCap(state);
  }
  const migration = state.cultivationV3!.migration;
  if (!validSavedCultivationBuff(migration.cultivationBuff) ||
      state.cultivationRoundProgressSec !== 0 || state.cultivationRoundWork !== 0 ||
      !integer(migration.originSkillLevel)) return false;
  if (migration.originSkillId === null) return migration.originSkillLevel === 0;
  const modern = getGongfa(migration.originSkillId);
  const max = modern?.category === 'origin' ? modern.forms[0].maxLevel :
    getLegacySkillConfig(migration.originSkillId)?.track === 'origin' ? SKILL_CONFIG.maxLevel : 0;
  return migration.originSkillLevel >= 1 && migration.originSkillLevel <= max;
}

/** Validate a complete snapshot as stored, without filling in any defaults. */
export function validPlayerSaveState(state: PlayerState): boolean {
  try {
    const { lifespan, injury, spiritRoots, encounter, cultivationBuff } = state;
    if (
      !validSavedResources(state.resources) ||
      !validSavedCultivation(state) ||
      !validIdentityState(state) ||
      !(state.skillSystemVersion === undefined ? validLegacyGongfaSnapshot(state) : validLoadoutState(state)) ||
      !validMapState(state) || !validEventState(state) || !validCommerceState(state.commerce) ||
      !['chuanguo', 'dajin', 'lingjie'].includes(state.worldLayer) ||
      ![state.version, state.lastSyncAt, state.reincarnationCount, state.breakthroughFailCount,
        state.cultivationRoundProgressSec, state.cultivationRoundWork].every(integer) ||
      state.version < 1 ||
      !nonnegative(state.age) ||
      !nonnegative(lifespan.base) || lifespan.base === 0 || !nonnegative(lifespan.bonusYears) ||
      typeof injury.active !== 'boolean' || !nonnegative(injury.healAtAge) ||
      !integer(state.spiritQi) || state.spiritQi > getSpiritArrayLevel(state.spiritArrayLevel).poolCapacity ||
      !record(spiritRoots.stages) || Object.keys(spiritRoots.stages).length !== SPIRIT_ELEMENTS.length ||
      !SPIRIT_ELEMENTS.every(({ id }) => integer(spiritRoots.stages[id]) && spiritRoots.stages[id] <= 20) ||
      !Array.isArray(spiritRoots.affinity) || spiritRoots.affinity.length > 2 ||
      new Set(spiritRoots.affinity).size !== spiritRoots.affinity.length ||
      !spiritRoots.affinity.every((id) => SPIRIT_ELEMENTS.some((element) => element.id === id)) ||
      typeof spiritRoots.fateRemark !== 'string' ||
      !record(state.pillsUsedByRealm) || Object.entries(state.pillsUsedByRealm).some(
        ([id, count]) => !REALMS.some((realm) => realm.id === id) || !integer(count) || count > 3,
      ) ||
      !record(state.caveServants) || Object.keys(state.caveServants).length !== CAVE_FACILITIES.length ||
      !record(state.caveFacilityLevels) || Object.keys(state.caveFacilityLevels).length !== CAVE_FACILITIES.length ||
      typeof state.caveHalted !== 'boolean' ||
      CAVE_FACILITIES.some(({ id, maxServants, upgradeCosts }) =>
        !integer(state.caveServants[id]) || state.caveServants[id] > maxServants ||
        !integer(state.caveFacilityLevels[id]) || state.caveFacilityLevels[id] < 1 ||
        state.caveFacilityLevels[id] > upgradeCosts.length + 1) ||
      Object.values(state.caveServants).reduce((sum, servants) => sum + servants, 0) > CAVE_SERVANTS_TOTAL_MAX ||
      !validSavedCultivationBuff(cultivationBuff) ||
      !integer(encounter.elapsedCaveSeconds) ||
      encounter.triggerCount !== Math.floor(encounter.elapsedCaveSeconds / ENCOUNTERS.intervalSeconds) ||
      !Array.isArray(encounter.pending) || encounter.pending.length > ENCOUNTERS.maxPending ||
      new Set(encounter.pending.map(({ instanceId }) => instanceId)).size !== encounter.pending.length
    ) return false;
    return encounter.pending.every(({ instanceId, encounterId, triggeredAtElapsedSeconds }) =>
      integer(instanceId) && instanceId >= 1 && instanceId <= encounter.triggerCount &&
      ENCOUNTERS.entries.some(({ id }) => id === encounterId) &&
      integer(triggeredAtElapsedSeconds) && triggeredAtElapsedSeconds <= encounter.elapsedCaveSeconds);
  } catch {
    return false;
  }
}

/** Obsolete cloud layouts predate modern versions. Whole missing feature groups
 * can identify those layouts. A partial group or malformed present value is corruption. */
export function prepareCloudPlayerSave(raw: PlayerState) {
  if (!validSavedResources(raw.resources)) throw new Error('Invalid saved resources');
  let prepared = raw;
  if (raw.skillSystemVersion === undefined && raw.numericVersion !== 3) {
    if (raw.numericVersion !== 2 && ![raw.cultivationRoundProgressSec, raw.cultivationRoundWork]
      .every((value) => value === undefined || value === 0)) throw new Error('Invalid legacy cultivation progress');
    const dutyAbsent = raw.sect?.activeDuty === undefined && raw.sect?.dutyHistory === undefined;
    if (dutyAbsent && raw.commerce === undefined) prepared = migrateSectDuty(prepared);
    // The atlas preceded sect duties, which preceded commerce.
    if (dutyAbsent && raw.commerce === undefined &&
        raw.mapProgress?.dailyRunsByRealm === undefined && raw.mapProgress?.visitedRealmIds === undefined)
      prepared = migrateMapProgress(prepared);
    if (prepared.sect?.activeDuty !== undefined && prepared.sect?.dutyHistory !== undefined)
      prepared = migrateCommerceState(prepared);
    if ([raw.immortalFate, raw.reputation, raw.equippedTitleId, raw.unlockedTitleIds].every((v) => v === undefined))
      prepared = { ...prepared, ...lobbyIdentityDefaults(prepared) };
  }
  const state = raw.skillSystemVersion === undefined ? migrateNumericState(prepared) : raw;
  if (!validPlayerSaveState(state)) throw new Error('Invalid saved player');
  return { state, originalDenomination: prepared };
}
