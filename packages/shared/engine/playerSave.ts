import {validFoundry} from './foundry';
import {validMifa} from './mifaRules';
import { getSystemPoolStatus } from './system';
import { SYSTEM_CONFIG } from './systemConfig';
import { validDailyRealmState } from './secretRealms';
import { validEnhancementPity } from './crafting';
import {validTravel} from './cloudTravel';
import { validDisciples } from './disciples';
import { validSpiritEyes } from './spiritEyes';
import { validSumeruState } from './sumeru';
import { validFishing } from './fishing';
import { validStoryState } from './story';
import { validSystemState } from './systemEffects';
import { migratePetsV3 } from './petV3Migration';
import { PROGRESSION, validDailySupplies } from './progressionSupplies';
import { validForging } from './forging';
import { validWorldMail } from './worldLetters';
import { puppetUnits } from '../types/puppet';
import { addItem } from './inventory';
import { puppetCapacity,puppetRules } from '../config/puppet';
import {soulUnlocked} from './soulEffects';
import { validEstate } from '../types/estate';
import { validAlchemy, normalizeAlchemy } from './alchemy';
import { validBestiaryProgress } from './bestiaryProgress';
import { backfillBestiaryHistory } from './bestiaryHistory';
import tribulationRates from '../config/tribulationRates.json';
import { normalizePets, validPetSave } from './petState';
import { purgeRetiredItems } from './retiredItems';
import { validQiEconomyState } from './qiEconomy';
import { getCaveServantTotal, migrateCaveArrayBalance } from './qiV2';
import { caveV2StaffCap } from './qiV2Config';
import { QI_ECONOMY } from './qiConfig';
import type { PlayerState } from '../types/player';
import { CAVE_FACILITIES, CAVE_SERVANTS_TOTAL_MAX, facilityMaxLevel } from './cave';
import { getLegacyRealmConfig, getRealmConfig, REALMS, TIME } from './config';
import { validCommerceState } from './commerce';
import { getCultivationStorageCap } from './cultivation';
import { ENCOUNTERS } from './encounter';
import { validEventState } from './eventState';
import { getGongfa } from './gongfaConfig';
import { validLegacyGongfaSnapshot } from './gongfaMigration';
import { validMapState } from './mapState';
import { hasLegacyRealmSet, migrateMapProgress, migrateExpeditionProgress } from './mapMigration';
import { migrateNumericState, validNumericState, validSavedResources } from './numeric';
import { validLoadoutState } from './skill';
import { getLegacySkillConfig, SKILL_CONFIG } from './skillConfig';
import { validSectDutyState } from './sectDuty';
import { getSpiritArrayLevel, SPIRIT_ELEMENTS } from './spiritRoot';
import { createInitialPlayerState, lobbyIdentityDefaults, migrateCommerceState, migrateSectDuty } from './state';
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
    if (!validFoundry(state)||!validMifa(state)||!validDailyRealmState(state.dailyRealms)||!validEnhancementPity(state)) return false;
    if (!validTravel(state.travel)) return false;
    if (!validDisciples(state)||!validSpiritEyes(state.spiritEyes)||!validSumeruState(state.sumeru)||!validFishing(state.fishing)||!validStoryState(state.story)||!validSystemState(state)||!validPetSave(state)||!validBestiaryProgress(state.bestiary)) return false;
    if ((state.estate?.soul || state.tribulation?.escaped) && !soulUnlocked(state)) return false;
    if (state.tribulation !== undefined && (!record(state.tribulation) || state.numericVersion !== 3 ||
        state.tribulation.version !== 1 || (state.tribulation.escaped!==undefined&&typeof state.tribulation.escaped!=="boolean") || !integer(state.tribulation.weaknessRemainingMs) ||
        state.tribulation.weaknessRemainingMs > tribulationRates.weaknessMs)) return false;
    const { lifespan, injury, spiritRoots, encounter, cultivationBuff } = state;
    if (
      !validSavedResources(state.resources) || !validWorldMail(state.readWorldLetters) || !validEstate(state.estate) || !validAlchemy(state) || !validForging(state) || !validDailySupplies(state) ||
      puppetUnits(state.estate?.puppet).length > puppetCapacity(state.realm.realmId) ||
      !validSavedCultivation(state) ||
      !validQiEconomyState(state) ||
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
      !integer(state.spiritQi) || (state.qiEconomyRulesVersion !== 2 && state.spiritQi > getSpiritArrayLevel(state.spiritArrayLevel, state.qiEconomyRulesVersion).poolCapacity) ||
      !record(spiritRoots.stages) || Object.keys(spiritRoots.stages).length !== SPIRIT_ELEMENTS.length ||
      !SPIRIT_ELEMENTS.every(({ id }) => integer(spiritRoots.stages[id]) && spiritRoots.stages[id] <= (state.qiV2 ? 70 : state.qiEconomyRulesVersion ? QI_ECONOMY.scope.rootMaxChuanguo : 20)) ||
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
      CAVE_FACILITIES.some(facility => {
        const { id, maxServants } = facility;
        return !integer(state.caveServants[id]) || state.caveServants[id] > (state.qiV2 ? caveV2StaffCap(state, id) : maxServants) ||
        !integer(state.caveFacilityLevels[id]) || state.caveFacilityLevels[id] < 1 ||
        state.caveFacilityLevels[id] > facilityMaxLevel(facility, state.qiEconomyRulesVersion);
      }) ||
      Object.values(state.caveServants).reduce((sum, servants) => sum + servants, 0) > (state.qiV2 ? getCaveServantTotal(state) : CAVE_SERVANTS_TOTAL_MAX) ||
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

const identityKeys = ['immortalFate', 'reputation', 'equippedTitleId', 'unlockedTitleIds'];
const roundKeys = ['cultivationRoundProgressSec', 'cultivationRoundWork'];
const eraKeys = new Set(['artifacts', ...identityKeys, ...roundKeys, 'numericVersion', 'commerce',
  'skillSystemVersion', 'migrationStudyQiCredit', 'legacyBookAllowance', 'pets', 'petSystemVersion', 'bestiary']);
const sample = createInitialPlayerState();
const requiredRoot = Object.keys(sample).filter((key) => !eraKeys.has(key));
const requiredGroups = [
  ...(['realm', 'lifespan', 'injury', 'spiritRoots', 'skills', 'equipmentSlots', 'encounter',
    'trials', 'companions', 'stamina',
    'caveServants', 'caveFacilityLevels'] as const).map((key) => ({
      key, fields: Object.keys(sample[key]).filter(field=>key!=='trials'||!['wendingDailyFloor','wendingDayKey','wendingSweepDay'].includes(field)),
    })),
  { key: 'sect' as const, fields: Object.keys(sample.sect).filter((key) => !['activeDuty', 'dutyHistory', 'retreatDay'].includes(key)) },
  { key: 'mapProgress' as const, fields: Object.keys(sample.mapProgress).filter(
    (key) => !['currentMapNodeId', 'dailyRunsByRealm', 'visitedRealmIds', 'expeditionRulesVersion'].includes(key)) },
];

function hasWholeGroup(value: object, keys: readonly string[]) {
  const count = keys.filter((key) => Object.hasOwn(value, key)).length;
  if (count !== 0 && count !== keys.length) throw new Error('Incomplete historical field group');
  return count === keys.length;
}

/** Validate the denomination markers in the raw snapshot, before filling any defaults. */
export function inspectSavedDenomination(raw: PlayerState) {
  if (!record(raw.realm) || !validSavedResources(raw.resources))
    throw new Error('Invalid raw resources or realm');
  const identity = hasWholeGroup(raw, identityKeys);
  const rounds = hasWholeGroup(raw, roundKeys);
  const version: unknown = raw.numericVersion;
  if (version !== undefined && version !== 1 && version !== 2 && version !== 3)
    throw new Error('Unknown numeric version');
  const numericV2 = version === 2 || version === 3;
  if (rounds !== numericV2 || (numericV2 && (!integer(raw.cultivationRoundProgressSec) ||
      raw.cultivationRoundProgressSec >= TIME.cultivationRoundSeconds || !integer(raw.cultivationRoundWork))) ||
      (!numericV2 && (typeof raw.realm.cultivationMicro !== 'number' || !integer(raw.realm.cultivationMicro))) ||
      (version !== 3 && (Object.hasOwn(raw, 'cultivationV3') || Object.hasOwn(raw, 'cultivationRulesVersion'))))
    throw new Error('Invalid raw numeric layout');
  return { identity, numericV2, version };
}

/** The local v1–6 envelopes identify which features had not shipped yet. */
export function inspectRawSaveShape(raw: PlayerState, notIntroduced: ReadonlySet<string> = new Set(),
  welcomeGiftRequired = true) {
  if (!record(raw) || !requiredRoot.every((key) => notIntroduced.has(key) || Object.hasOwn(raw, key)) ||
      !requiredGroups.every(({ key, fields }) => notIntroduced.has(key) ||
        (record(raw[key]) && fields.every((field) => (key === 'sect' && field === 'welcomeGiftClaimed' && !welcomeGiftRequired) ||
          Object.hasOwn(raw[key], field)))) ||
      (!notIntroduced.has('mapProgress') && (!record(raw.mapProgress.realms) ||
        Object.values(raw.mapProgress.realms).some((realm) => !record(realm) ||
          !['exploration', 'claimedMilestones', 'bossDefeated'].every((key) => Object.hasOwn(realm, key))))))
    throw new Error('Invalid raw player snapshot');
}

/** Check the raw wire layout before either structural or numeric migration. */
function cloudSaveEra(raw: PlayerState) {
  inspectRawSaveShape(raw);
  const { identity, numericV2, version } = inspectSavedDenomination(raw);

  const atlas = Object.hasOwn(raw.mapProgress, 'currentMapNodeId');
  const atlasLedger = hasWholeGroup(raw.mapProgress, ['dailyRunsByRealm', 'visitedRealmIds']);
  const duty = hasWholeGroup(raw.sect, ['activeDuty', 'dutyHistory']);
  const commerce = Object.hasOwn(raw, 'commerce');
  const gongfa = Object.hasOwn(raw, 'skillSystemVersion');
  const layout = [identity, numericV2, atlas, atlasLedger, duty, commerce];
  // Each release introduced the next group. Historical snapshots are prefixes
  // of that sequence; V3 and Gongfa both require all groups.
  if (layout.some((present, index) => present && index > 0 && !layout[index - 1]) ||
      ((version === 3 || gongfa) && !commerce) || (!gongfa &&
        ['migrationStudyQiCredit', 'legacyBookAllowance'].some((key) => Object.hasOwn(raw, key))))
    throw new Error('Inconsistent cloud save era');
  if ((identity && !validIdentityState(raw)) || (duty && !validSectDutyState(raw.sect)) ||
      (commerce && !validCommerceState(raw.commerce)) || (atlasLedger && !validMapState(raw)) ||
      (!atlas && !hasLegacyRealmSet(raw.mapProgress.realms)))
    throw new Error('Invalid fields in historical layout');
  return { identity, atlasLedger, duty, commerce };
}

export function prepareCloudPlayerSave(input: PlayerState) {
  // 先清掉已下架物品，否则老存档会因"未知物品"在校验时被判为损坏。
  const raw = migrateExpeditionProgress(purgeRetiredItems(input));
  const era = cloudSaveEra(raw);
  let prepared = raw;
  // 下架的限购记录和收藏加成不再入档。保留实物、已学功法与品阶。
  const retired = ['fairPurchases', 'daoCodex', 'legacyCodexGrants'];
  if (retired.some((key) => Object.hasOwn(raw, key))) {
    prepared = { ...raw };
    for (const key of retired) Reflect.deleteProperty(prepared, key);
  }
  if (!Object.hasOwn(raw,'artifacts')) {
    prepared = {...prepared, artifacts:createInitialPlayerState().artifacts};
    // Discard the removed prototype. Never award an item for it.
    Reflect.deleteProperty(prepared,'natalArtifact');
  }
  // 原宗门令牌按境界日售 30 至 180 枚。旧日已购超出新限额时只封顶计数，保留纳戒实物。
  const purchases=prepared.dailySupplies, priorTokens=purchases?.counts?.map_token;
  if (purchases && priorTokens!==undefined && Number.isSafeInteger(priorTokens) && priorTokens<=180) {
    const limit=PROGRESSION.supplies.find(s=>s.itemId==='map_token')!.limits.qi;
    if (priorTokens>limit) prepared={...prepared,dailySupplies:{...purchases,counts:{...purchases.counts,map_token:limit}}};
  }
  if (!era.atlasLedger) prepared = migrateMapProgress(prepared);
  if (!era.duty) prepared = migrateSectDuty(prepared);
  if (!era.commerce) prepared = migrateCommerceState(prepared);
  if (!era.identity) prepared = { ...prepared, ...lobbyIdentityDefaults(prepared) };
  // Both settlement paths need the same cap, including pre-V3 denomination cutovers.
  const id = prepared.realm.realmId;
  const base = getRealmConfig(id).baseLifespan;
  if (prepared.lifespan.base === getLegacyRealmConfig(id).baseLifespan && base > prepared.lifespan.base)
    prepared = { ...prepared, lifespan: { ...prepared.lifespan, base } };
  // 原练气存档可以保留已学等级和投入，筑基前仅移出阵容。
  if (id === 'qi' && raw.skillSystemVersion !== undefined) {
    const skills = prepared.skills;
    const green = (key: string) => skills.learned[key]?.manualTier === 'green';
    if ((skills.originSkillId && green(skills.originSkillId)) ||
        skills.activeSkillIds.some(green) || skills.passiveSkillIds.some(green)) {
      prepared = {...prepared, skills: {...skills,
        originSkillId: skills.originSkillId && green(skills.originSkillId)
          ? (skills.learned.gf_common_origin ? 'gf_common_origin' : null) : skills.originSkillId,
        activeSkillIds: skills.activeSkillIds.filter(key => !green(key)),
        passiveSkillIds: skills.passiveSkillIds.filter(key => !green(key)),
      }};
    }
  }
  const state = raw.skillSystemVersion === undefined ? migrateNumericState(prepared) : prepared;
  if (!validPlayerSaveState(state)) throw new Error('Invalid saved player');
  let upgraded=state;
  // Record only pools the old save could use before the fragment requirement.
  if (!state.commerce.qixian) {
    const qixian = {day:state.stamina.lastResetDayKey,daily:{},lifetime:{} as Record<string,number>};
    const probe = {...state,commerce:{...state.commerce,qixian}};
    for (const pool of SYSTEM_CONFIG.pools) {
      if (!pool.requires || !pool.entries.length) continue;
      const key='fragment_'+pool.id;
      qixian.lifetime[key]=1;
      if(getSystemPoolStatus(probe,pool)!=='open')delete qixian.lifetime[key];
    }
    upgraded=probe;
  }
  // Earlier auctions recorded ownership without placing the drawing in the ring.
  if (upgraded.estate?.puppet?.drawing==='owned' && !upgraded.inventory.some(i=>i.itemId===puppetRules.drawing.itemId)) {
    const drawing=addItem(upgraded,puppetRules.drawing.itemId);
    if(drawing.ok) upgraded=drawing.nextState;
  }
  const migrated=backfillBestiaryHistory(normalizeAlchemy(migratePetsV3(normalizePets(migrateCaveArrayBalance(upgraded)))));
  if (!validPlayerSaveState(migrated)) throw new Error('Invalid migrated player');
  return { state: migrated, originalDenomination: prepared };
}
