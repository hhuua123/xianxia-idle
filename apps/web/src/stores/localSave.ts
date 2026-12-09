import { migratePetsV3 } from '@xianxia/shared';
import {validForging} from '@xianxia/shared';
import { normalizeAlchemy, migrateCaveArrayBalance, normalizePets, validPetSave, freshPets, purgeRetiredItems } from '@xianxia/shared';
/** Phase 1 本地临时存档：可被本机修改，不提供防作弊保证。
 * Phase 4 用服务端权威存档/时间/随机与版本重放替换本适配层。
 * 只读取本期版本；损坏或不兼容数据保留原键，不静默覆盖。 */
import {
  validBestiaryProgress,
  backfillBestiaryHistory,
  SECT_IDS,
  migrateNumericState,
  migrateMapProgress,
  validNumericState,
  validSavedResources,
  inspectSavedDenomination,
  inspectRawSaveShape,
  prepareCloudPlayerSave,
  hasLegacyRealmSet,
  lobbyIdentityDefaults,
  validIdentityState,
  getCultivationStorageCap,
  validEventState,
  createInitialFairPurchases,
  createInitialTrials,
  SKILLS,
  createInitialNatalArtifact,
  createInitialMapProgress,
  createInitialStaminaState,
  validMapState,
  SKILL_CONFIG,
  getSkillConfig,
  createInitialSkillsState,
  createLegacySkillsState,
  GONGFA_MIGRATION_ID,
  migrateLegacyGongfa,
  validLegacyGongfaSnapshot,
  SKILL_SYSTEM_VERSION,
  createInitialEquipmentSlots,
  validLoadoutState,
  createInitialSectState,
  validInventoryState,
  validSectState,
  migrateSectDuty,
  migrateCommerceState,
  createInitialCommerce,
  validCommerceState,
  addItem,
  getInventoryPillCounts,
  CAVE_FACILITIES,
  facilityMaxLevel, validQiEconomyState, QI_ECONOMY,
  CAVE_SERVANTS_TOTAL_MAX, getCaveServantTotal,
  ENCOUNTERS,
  REALMS,
  createInitialPlayerState,
  getRealmConfig,
  getSpiritArrayLevel,
  expPerLayerMicro,
  type PlayerState,
  type SectId,
  caveV2StaffCap,
} from '@xianxia/shared';
import { canWriteLocalSave, localWriterMessage } from './localWriter';
export const LEGACY_LOCAL_SAVE_KEY = 'xianxia-local-save-v1';
export const PRE_REVISION_SAVE_KEY = 'xianxia-local-save-gongfa-v1';
export const LOCAL_SAVE_KEY = 'xianxia-local-save-gongfa-v1-r1';
const PREVIOUS_SLOT_BACKUP = `${LEGACY_LOCAL_SAVE_KEY}-pre-gongfa-slot`;
const PRE_REVISION_BACKUP = `${PRE_REVISION_SAVE_KEY}-pre-r1`;
const LOCK_SLOT_BACKUP = `${LOCAL_SAVE_KEY}-pre-indexed-db`;
export const LOCAL_SAVE_REPLACED = '本地存档已在另一标签页重置。';
export const LOCAL_SAVE_STALE = '本地存档已由另一标签页更新，本次操作未保存，请重新确认。';
export const LOCAL_SAVE_FAILED = '本地保存失败，操作未提交。请检查浏览器存储空间后重试。';
export const LOCAL_SAVE_UNREADABLE = '本地存档无法读取，原数据已保留。自动保存已暂停，关闭页面后临时进度不会保存。';
export const LOCAL_SAVE_READ_FAILED = '暂时无法读取浏览器存储。请重试读取本地存档。';
const LOCAL_SAVE_BACKUP_FAILED = '暂时无法备份本地存档，自动保存已暂停。请检查存储空间后重试读取。';
export const SECT_DESK_STORAGE_PREFIX = 'xianxia-sect-desk:';
export interface LocalSave {
  player: PlayerState;
  savedAtMs: number;
  pendingMs: number;
  devNonce: number;
  /** Changes on explicit reset so an older tab cannot save over the new character. */
  resetId?: string;
  revision?: number;
  /** Exact source bytes used to plan the first import in this storage backend. */
  sourceValue?: string | null;
  /** 旧入口兼容的只读投影；schema7持久化仅以 player.inventory 为准。 */
  pills: Record<string, number>;
}
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export function getLocalSaveResetId(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const raw: unknown = JSON.parse(value);
    return record(raw) && typeof raw.resetId === 'string' ? raw.resetId : undefined;
  } catch {
    return undefined;
  }
}

export function clearSectDeskSelections() {
  try {
    for (const id of SECT_IDS) sessionStorage.removeItem(`${SECT_DESK_STORAGE_PREFIX}${id}`);
  } catch {
    // Session preferences are optional even when player storage is available.
  }
}

const integer = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
function storedRevision(parsed: unknown) {
  if (!record(parsed)) throw new Error('Invalid save envelope');
  if (!Object.hasOwn(parsed, 'revision')) return 0;
  if (!integer(parsed.revision)) throw new Error('Invalid save revision');
  return parsed.revision;
}
function matchesTemplate(v: unknown, sample: unknown): boolean {
  if (sample === null) return v === null;
  if (Array.isArray(sample)) return Array.isArray(v);
  if (record(sample))
    return (
      record(v) && Object.keys(sample).every((k) => matchesTemplate(v[k], sample[k]))
    );
  if (typeof sample === 'number')
    return typeof v === 'number' && Number.isFinite(v) && v >= (sample < 0 ? -1 : 0);
  return typeof v === typeof sample;
}
export function validLocalPlayer(raw: unknown, allowLegacyGongfa = false): raw is PlayerState {
  if (!record(raw)) return false;
  let normalized: PlayerState;
  try {
    normalized = migrateCommerceState(migrateSectDuty(migrateMapProgress(migrateNumericState(raw as unknown as PlayerState))));
  } catch {
    return false;
  }
  // 特殊字段逐一校验；普通嵌套对象先按初始存档结构验证。
  const candidate = {
    ...normalized,
    ...(allowLegacyGongfa && normalized.skillSystemVersion === undefined ? {
      skillSystemVersion: SKILL_SYSTEM_VERSION, migrationStudyQiCredit: 0,
      legacyCodexGrants: {}, legacyBookAllowance: {},
    } : {}),
    ...lobbyIdentityDefaults(raw as Partial<PlayerState>),
    realm: {...normalized.realm, cultivationMicro: normalized.numericVersion === 3 ? 0 : normalized.realm.cultivationMicro},
    cultivationBuff: null,
    fairPurchases: createInitialFairPurchases(),
    trials: createInitialTrials(),
    natalArtifact: createInitialNatalArtifact(),
    companions: { owned: [], activeIds: [] },
    petSystemVersion: 2,
    pets: {...freshPets(),rulesVersion:3},
    daoCodex: [],
    bestiary: {version:1,seenIds:[],historyVersion:1},
    craftingNonce: 0,
    mapProgress: createInitialMapProgress(),
    stamina: createInitialStaminaState(),
    sect: createInitialSectState(),
    commerce: createInitialCommerce(),
    skills: createInitialSkillsState(),
    equipmentSlots: createInitialEquipmentSlots(),
  };
  if (!matchesTemplate(candidate, createInitialPlayerState())) return false;
  const p = {
    ...normalized,
    ...lobbyIdentityDefaults(normalized),
  } as unknown as PlayerState;
  try {
    if (
      !validPetSave(p) || !validBestiaryProgress(p.bestiary) ||
      !validNumericState(p) ||
      !validIdentityState(p) ||
      !validInventoryState(p) ||
      !validEventState(p) ||
      !validForging(raw as unknown as PlayerState) || !validSectState(migrateSectDuty(raw as unknown as PlayerState).sect) ||
      !(allowLegacyGongfa && p.skillSystemVersion === undefined ? validLegacyGongfaSnapshot(p) : validLoadoutState(p)) ||
      !validMapState(p) ||
      !validCommerceState(p.commerce)
    )
      return false;
    if (
      !REALMS.some((r) => r.id === p.realm.realmId) ||
      !['chuanguo', 'dajin', 'lingjie'].includes(p.worldLayer)
    )
      return false;
    const realm = getRealmConfig(p.realm.realmId);
    if (
      !integer(p.realm.layer) ||
      p.realm.layer < 1 ||
      p.realm.layer > realm.layersPerPeriod ||
      !integer(p.realm.periodIndex) ||
      p.realm.periodIndex >= realm.periodNames.length ||
      (p.numericVersion !== 3 &&
       (!integer(p.realm.cultivationMicro) || p.realm.cultivationMicro > getCultivationStorageCap(p)))
    )
      return false;
    if (
      !integer(p.version) ||
      !integer(p.reincarnationCount) ||
      !integer(p.breakthroughFailCount) ||
      !integer(p.lastSyncAt)
    )
      return false;
    if (!validSavedResources(p.resources) || !validQiEconomyState(p)) return false;
    if (
      !integer(p.spiritArrayLevel) ||
      p.spiritArrayLevel < 1 ||
      !integer(p.spiritQi) ||
      p.spiritQi > getSpiritArrayLevel(p.spiritArrayLevel, p.qiEconomyRulesVersion).poolCapacity
    )
      return false;
    if (
      !Object.values(p.spiritRoots.stages).every((v) => integer(v) && v <= (p.qiV2 ? 70 : p.qiEconomyRulesVersion ? QI_ECONOMY.scope.rootMaxChuanguo : 20)) ||
      p.spiritRoots.affinity.some(
        (v) => !['metal', 'wood', 'water', 'fire', 'earth'].includes(v),
      ) ||
      new Set(p.spiritRoots.affinity).size !== p.spiritRoots.affinity.length ||
      p.spiritRoots.affinity.length > 2
    )
      return false;
    if (
      Object.entries(p.pillsUsedByRealm).some(
        ([k, v]) => !REALMS.some((r) => r.id === k) || !integer(v) || v > 3,
      )
    )
      return false;
    if (
      CAVE_FACILITIES.some(
        (f) =>
          !integer(p.caveServants[f.id]) ||
          p.caveServants[f.id] > (p.qiV2 ? caveV2StaffCap(p, f.id) : f.maxServants) ||
          !integer(p.caveFacilityLevels[f.id]) ||
          p.caveFacilityLevels[f.id] < 1 ||
          p.caveFacilityLevels[f.id] > facilityMaxLevel(f, p.qiEconomyRulesVersion),
      ) ||
      Object.values(p.caveServants).reduce((a, b) => a + b, 0) > (p.qiV2 ? getCaveServantTotal(p) : CAVE_SERVANTS_TOTAL_MAX)
    )
      return false;
    if (
      raw.cultivationBuff !== null &&
      (!record(raw.cultivationBuff) ||
        raw.cultivationBuff.efficiencyRate !== 2 ||
        !integer(raw.cultivationBuff.remainingSeconds) ||
        raw.cultivationBuff.remainingSeconds <= 0)
    )
      return false;
    const encounter = p.encounter;
    if (
      !integer(encounter.elapsedCaveSeconds) ||
      !integer(encounter.triggerCount) ||
      encounter.triggerCount !==
        Math.floor(encounter.elapsedCaveSeconds / ENCOUNTERS.intervalSeconds) ||
      encounter.pending.length > ENCOUNTERS.maxPending
    )
      return false;
    if (
      new Set(encounter.pending.map((v) => (record(v) ? v.instanceId : undefined))).size !==
      encounter.pending.length
    )
      return false;
    return encounter.pending.every(
      (v) =>
        record(v) &&
        integer(v.instanceId) &&
        v.instanceId > 0 &&
        v.instanceId <= encounter.triggerCount &&
        ENCOUNTERS.entries.some((e) => e.id === v.encounterId) &&
        integer(v.triggeredAtElapsedSeconds) &&
        v.triggeredAtElapsedSeconds <= encounter.elapsedCaveSeconds,
    );
  } catch {
    return false;
  }
}
let preserveUnreadableSave = false;
export type SaveSlots = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
export type LocalSaveIdentity = {
  key: string;
  raw: string;
  storage: 'localStorage' | 'indexedDB';
};
export type LocalSaveProblem = { error: string; damaged?: LocalSaveIdentity; revision?: number };
export type LoadedLocalSave = { save?: LocalSave } & Partial<LocalSaveProblem>;

function saveSource(slots: SaveSlots) {
  const current = slots.getItem(LOCAL_SAVE_KEY);
  const local = 'localStorage' as const;
  if (current !== null) return { key: LOCAL_SAVE_KEY, current, value: current, backup: null,
    storage: slots === localStorage ? local : 'indexedDB' as const };
  const locked = slots !== localStorage ? localStorage.getItem(LOCAL_SAVE_KEY) : null;
  if (locked !== null) return { key: LOCAL_SAVE_KEY, current, value: locked, backup: LOCK_SLOT_BACKUP, storage: local };
  const previous = localStorage.getItem(PRE_REVISION_SAVE_KEY);
  if (previous !== null) return { key: PRE_REVISION_SAVE_KEY, current, value: previous, backup: PRE_REVISION_BACKUP, storage: local };
  return { key: LEGACY_LOCAL_SAVE_KEY, current, value: localStorage.getItem(LEGACY_LOCAL_SAVE_KEY), backup: PREVIOUS_SLOT_BACKUP, storage: local };
}

export const sameSaveIdentity = (left?: LocalSaveIdentity, right?: LocalSaveIdentity) =>
  left?.key === right?.key && left?.raw === right?.raw && left?.storage === right?.storage;

function validateSaveEnvelope(raw: unknown) {
  if (!record(raw) || !integer(raw.schemaVersion) || raw.schemaVersion < 1 || raw.schemaVersion > 9 ||
      !record(raw.player) || !integer(raw.savedAtMs) || !integer(raw.pendingMs) || raw.pendingMs >= 1000 ||
      !integer(raw.devNonce) || raw.devNonce > 4294967295 ||
      (Object.hasOwn(raw, 'revision') && !integer(raw.revision)) ||
      (Object.hasOwn(raw, 'resetId') && typeof raw.resetId !== 'string') ||
      (raw.schemaVersion === 1 && (!record(raw.pills) || !Object.values(raw.pills).every(integer))) ||
      (raw.schemaVersion >= 8 ? raw.player.numericVersion !== 3 || raw.pendingMs !== 0 : raw.player.numericVersion === 3) ||
      (raw.schemaVersion === 9 ? raw.player.qiEconomyRulesVersion !== 1 && raw.player.qiEconomyRulesVersion !== 2 : Object.hasOwn(raw.player, 'qiEconomyRulesVersion')))
    throw new Error('Invalid local envelope');
  return {
    // 已下架物品在读档入口统一清掉，后续校验与迁移只会看到仍在配置里的物品。
    ...raw, schemaVersion: raw.schemaVersion, player: purgeRetiredItems(raw.player as unknown as PlayerState) as unknown as Record<string, unknown>, savedAtMs: raw.savedAtMs,
    pendingMs: raw.pendingMs, devNonce: raw.devNonce, resetId: raw.resetId, revision: raw.revision,
  };
}

function publishedPlayer(envelope: ReturnType<typeof validateSaveEnvelope>) {
  if (envelope.schemaVersion < 7 || !integer(envelope.revision) || envelope.revision < 1 ||
      envelope.player.skillSystemVersion !== SKILL_SYSTEM_VERSION)
    throw new Error('Inconsistent published local save');
  const player = envelope.player as unknown as PlayerState;
  // The explicit current stamp selects the shared validation-only branch.
  // Both an installed primary and its IndexedDB import obey the same contract.
  const prepared=prepareCloudPlayerSave(player).state;
  return {...player,mapProgress:prepared.mapProgress};
}

function checkEarlyLocalLayout(player: Record<string, unknown>, schema: number) {
  const raw = player as unknown as PlayerState;
  const { identity, numericV2 } = inspectSavedDenomination(raw);
  const groups = [
    { since: 2, keys: ['inventory', 'inventoryNextId', 'sect'] },
    { since: 4, keys: ['skills', 'equipmentSlots'] },
    { since: 5, keys: ['mapProgress', 'stamina'] },
    { since: 6, keys: ['natalArtifact', 'companions', 'daoCodex', 'craftingNonce'] },
    { since: 7, keys: ['fairPurchases', 'trials'] },
  ];
  inspectRawSaveShape(raw, new Set(groups.filter(({ since }) => schema < since).flatMap(({ keys }) => keys)), schema >= 3);
  if (identity || numericV2 || ['commerce', 'skillSystemVersion', 'migrationStudyQiCredit',
    'legacyCodexGrants', 'legacyBookAllowance'].some((key) => Object.hasOwn(player, key)) ||
      groups.some(({ since, keys }) => keys.some((key) => Object.hasOwn(player, key) !== (schema >= since))) ||
      (schema >= 2 && (!record(raw.sect) || Object.hasOwn(raw.sect, 'welcomeGiftClaimed') !== (schema >= 3) ||
        Object.hasOwn(raw.sect, 'activeDuty') || Object.hasOwn(raw.sect, 'dutyHistory'))) ||
      (schema >= 2 && schema < 6 && (!Array.isArray(raw.inventory) ||
        [...raw.inventory, ...Object.values(raw.equipmentSlots ?? {})].some((item) =>
          item !== null && (!record(item) || Object.hasOwn(item, 'enhanceLevel'))))) ||
      (schema >= 5 && (!record(raw.mapProgress) || !record(raw.mapProgress.realms) ||
        !hasLegacyRealmSet(raw.mapProgress.realms) || ['currentMapNodeId', 'dailyRunsByRealm', 'visitedRealmIds']
          .some((key) => Object.hasOwn(raw.mapProgress, key)))))
    throw new Error('Inconsistent early local save era');
}

function localGongfaFingerprint(value: string) {
  let checksum = 2166136261;
  for (let i = 0; i < value.length; i++)
    checksum = Math.imul(checksum ^ value.charCodeAt(i), 16777619);
  return (checksum >>> 0).toString(16).padStart(8, '0');
}

function inspectLocalSave(source: ReturnType<typeof saveSource>, preserveV1ForCutover = false, captureQiSource = false):
  LoadedLocalSave & { archives?: { key: string; ifMissing?: boolean }[] } {
  const { key, current, value, backup, storage } = source;
  if (value === null) return {};
  let revision = 0;
  try {
    const parsed: unknown = JSON.parse(value);
    if (key === LOCAL_SAVE_KEY) revision = storedRevision(parsed);
    const envelope = validateSaveEnvelope(parsed);
    const { schemaVersion, savedAtMs, pendingMs, devNonce, resetId, player: originalPlayer } = envelope;
    const archives: { key: string; ifMissing?: boolean }[] = [];
    const load = (player: PlayerState) => {
      if (backup) archives.push({ key: backup });
      if(record(originalPlayer.mapProgress)&&originalPlayer.mapProgress.expeditionRulesVersion!==2)
        archives.push({key:`${LOCAL_SAVE_KEY}-pre-expedition-30-v2`,ifMissing:true});
      if (record(originalPlayer.pets) && originalPlayer.pets.rulesVersion !== 3) archives.push({key:`${LOCAL_SAVE_KEY}-pre-pet-v3`,ifMissing:true});
      if(!record(originalPlayer.bestiary)||originalPlayer.bestiary.historyVersion!==1)
        archives.push({key:`${LOCAL_SAVE_KEY}-pre-bestiary-history-v1`,ifMissing:true});
      return { save: {
        player: backfillBestiaryHistory(normalizeAlchemy(migratePetsV3(normalizePets(migrateCaveArrayBalance(player))))), savedAtMs, pendingMs, devNonce, revision,
        ...(current === null || (captureQiSource && key === LOCAL_SAVE_KEY && schemaVersion < 9) ? { sourceValue: value } : {}),
        ...(typeof resetId === 'string' ? { resetId } : {}),
        pills: getInventoryPillCounts(player),
      }, archives };
    };
    if (key === LOCAL_SAVE_KEY) return load(publishedPlayer(envelope));

    let raw: unknown = envelope;
    const rawPlayer = originalPlayer as unknown as PlayerState;
    const era = schemaVersion >= 7 ? prepareCloudPlayerSave(rawPlayer) : undefined;
    if (!era) checkEarlyLocalLayout(originalPlayer, schemaVersion);
    const originalV1 =
      (originalPlayer.numericVersion === undefined || originalPlayer.numericVersion === 1) &&
      record(originalPlayer.realm) && integer(originalPlayer.realm.cultivationMicro) &&
      record(originalPlayer.resources) && integer(originalPlayer.resources.spiritStone)
      ? {version:originalPlayer.numericVersion, balance:originalPlayer.realm.cultivationMicro,
        stones:originalPlayer.resources.spiritStone}
      : null;
    if (
      record(raw) &&
      [1, 2, 3, 4, 5, 6].includes(raw.schemaVersion as number) &&
      record(raw.player) &&
      raw.player.fairPurchases === undefined &&
      raw.player.trials === undefined
    ) {
      raw = {
        ...raw,
        player: {
          ...raw.player,
          fairPurchases: createInitialFairPurchases(),
          trials: createInitialTrials(),
        },
      };
    }

    if (
      record(raw) &&
      [1, 2, 3, 4, 5].includes(raw.schemaVersion as number) &&
      record(raw.player) &&
      raw.player.natalArtifact === undefined &&
      raw.player.companions === undefined &&
      raw.player.daoCodex === undefined &&
      raw.player.craftingNonce === undefined
    ) {
      const old = raw.player,
        artifact = createInitialNatalArtifact();
      if (record(old.realm))
        artifact.unlocked = ['foundation', 'jindan', 'yuanying'].includes(
          old.realm.realmId as string,
        );
      const skills =
        record(old.skills) && record(old.skills.learned)
          ? old.skills.learned
          : record(old.sect) && record(old.sect.manuals)
            ? old.sect.manuals
            : {};
      const daoCodex = Object.entries(skills)
        .filter(([id, p]) => SKILLS.some((s) => s.id === id) && record(p) && p.level === 9)
        .map(([id]) => id);
      const upgradeItem = (item: unknown) =>
        record(item) ? { ...item, enhanceLevel: 0 } : item;
      raw = {
        ...raw,
        player: {
          ...old,
          natalArtifact: artifact,
          companions: { owned: [], activeIds: [] },
          daoCodex,
          craftingNonce: 0,
          ...(Array.isArray(old.inventory)
            ? { inventory: old.inventory.map(upgradeItem) }
            : {}),
          ...(record(old.equipmentSlots)
            ? {
                equipmentSlots: Object.fromEntries(
                  Object.entries(old.equipmentSlots).map(([k, v]) => [
                    k,
                    v === null ? null : upgradeItem(v),
                  ]),
                ),
              }
            : {}),
        },
      };
    }
    if (
      record(raw) &&
      [1, 2, 3, 4].includes(raw.schemaVersion as number) &&
      record(raw.player) &&
      raw.player.mapProgress === undefined &&
      raw.player.stamina === undefined
    ) {
      raw = {
        ...raw,
        player: {
          ...raw.player,
          mapProgress: createInitialMapProgress(),
          stamina: createInitialStaminaState(),
        },
      };
    }
    // Phase 2.1以前没有三轨/装备槽。只迁移完整缺失字段的旧版本，半损坏新档不重置。
    if (
      record(raw) &&
      [1, 2, 3].includes(raw.schemaVersion as number) &&
      record(raw.player) &&
      raw.player.skills === undefined &&
      raw.player.equipmentSlots === undefined
    ) {
      const skills = createLegacySkillsState();
      if (record(raw.player.sect) && record(raw.player.sect.manuals)) {
        for (const [id, progress] of Object.entries(raw.player.sect.manuals)) {
          const cfg = getSkillConfig(id);
          if (
            !cfg?.sectId ||
            cfg.sectId !== raw.player.sect.currentSectId ||
            !record(progress) ||
            !integer(progress.level) ||
            progress.level < 1 ||
            progress.level > SKILL_CONFIG.maxLevel
          )
            throw new Error('invalid_legacy_skill');
          skills.learned[id] = { level: progress.level };
          skills.originSkillId = id;
        }
      }
      raw = {
        ...raw,
        player: {
          ...raw.player,
          skills,
          equipmentSlots: createInitialEquipmentSlots(),
        },
      };
    }
    let migratedPlayer: PlayerState | undefined;
    if (
      record(raw) &&
      raw.schemaVersion === 1 &&
      record(raw.player) &&
      raw.player.inventory === undefined &&
      raw.player.inventoryNextId === undefined &&
      raw.player.sect === undefined
    ) {
      const candidate = {
        ...raw.player,
        inventory: [],
        inventoryNextId: 1,
        sect: createInitialSectState(),
      };
      if (
        !validLocalPlayer(candidate, true) ||
        !record(raw.pills) ||
        !Object.values(raw.pills).every(integer)
      )
        throw new Error('invalid_legacy_save');
      migratedPlayer = candidate;
      for (const [id, quantity] of Object.entries(raw.pills)) {
        if (!quantity) continue;
        const result = addItem(migratedPlayer, id, quantity as number);
        if (!result.ok) throw new Error('invalid_legacy_items');
        migratedPlayer = result.nextState;
      }
      // 升级前保留原始存档；备份失败则不覆盖旧档。
    }
    if (
      !migratedPlayer &&
      record(raw) &&
      [1, 2].includes(raw.schemaVersion as number) &&
      record(raw.player) &&
      record(raw.player.sect)
    ) {
      const old = raw.player.sect;
      // 旧版没有领取历史。只有单调实例号从未使用、且完全无宗门活动才可证明未领。
      // 其余旧档不能凭物品缺失/中立关系推断未领，否则“卖礼→消仇→迁移”可再次领奖。
      const provenNew =
        raw.player.inventoryNextId === 1 &&
        Array.isArray(raw.player.inventory) &&
        raw.player.inventory.length === 0 &&
        old.currentSectId === null &&
        old.rank === null &&
        old.contribution === 0 &&
        old.reputation === 0 &&
        record(old.sectRelations) &&
        SECT_IDS.every(
          (id) =>
            old.sectRelations &&
            (old.sectRelations as Record<string, unknown>)[id] === 'neutral',
        ) &&
        record(old.manuals) &&
        Object.keys(old.manuals).length === 0 &&
        [old.salaryDay, old.preachDay, old.bountyDay].every((day) => day === -1) &&
        Array.isArray(old.completedBountyIds) &&
        old.completedBountyIds.length === 0;
      const candidate = {
        ...raw.player,
        sect: { ...old, welcomeGiftClaimed: provenNew ? [] : [...SECT_IDS] },
      };
      if (!validLocalPlayer(candidate, true)) throw new Error('invalid_legacy_sect_save');
      migratedPlayer = candidate;
    }
    const oldPlayer = migratedPlayer ?? (record(raw) ? raw.player : undefined);
    const identityPlayer = record(oldPlayer)
      ? {
          ...oldPlayer,
          ...lobbyIdentityDefaults(oldPlayer as Partial<PlayerState>),
        }
      : oldPlayer;
    let player = era?.state ?? (identityPlayer
      ? migrateCommerceState(migrateSectDuty(migrateMapProgress(migrateNumericState(identityPlayer as PlayerState))))
      : undefined);
    if (!validLocalPlayer(player, true)) throw new Error('Invalid prepared local save');
    if (!player.skillSystemVersion) {
      const fingerprint = localGongfaFingerprint(value);
      const result = migrateLegacyGongfa(player, `local:${fingerprint}`);
      archives.push({ key: `${LEGACY_LOCAL_SAVE_KEY}-pre-gongfa-${fingerprint}` });
      player = result;
    }
    for (let target = schemaVersion + 1; target <= 7; target++)
      archives.push({ key: `${LOCAL_SAVE_KEY}-pre-v${target}`, ifMissing: true });
    if (originalV1) archives.push({ key: `${LOCAL_SAVE_KEY}-pre-cultivation-v2`, ifMissing: true });
    // Hydrate other historical fields normally, but feed the original denomination
    // into a direct V1→V3 cutover to retain the exact source amount in its ledger.
    const cutoverPlayer = preserveV1ForCutover && originalV1
      ? Object.assign(player, {
        numericVersion:originalV1.version,
        realm:{...player.realm,cultivationMicro:originalV1.balance},
        resources:{...player.resources,spiritStone:originalV1.stones},
      })
      : player;
    return load(cutoverPlayer);
  } catch {
    return {
      error: LOCAL_SAVE_UNREADABLE,
      revision,
      damaged: { key, raw: value, storage },
    };
  }
}

export function readLocalSave(preserveV1ForCutover = false, slots: SaveSlots = localStorage,
  archive = canWriteLocalSave(), captureQiSource = false): LoadedLocalSave {
  let source: ReturnType<typeof saveSource>;
  try { source = saveSource(slots); }
  catch { return { error: LOCAL_SAVE_READ_FAILED }; }
  const { archives, ...loaded } = inspectLocalSave(source, preserveV1ForCutover, captureQiSource);
  preserveUnreadableSave = !!loaded.damaged;
  if (archive && source.value !== null) {
    try {
      for (const { key, ifMissing } of archives ?? []) {
        const current = slots.getItem(key);
        if (ifMissing ? !current : current !== source.value) slots.setItem(key, source.value);
      }
    } catch { return { error: LOCAL_SAVE_BACKUP_FAILED }; }
  }
  return loaded;
}
export function allowSaveReset() {
  preserveUnreadableSave = false;
}
export function writeLocalSave(save: LocalSave, slots: SaveSlots = localStorage): string | null {
  return persistLocalSave(save, false, slots);
}

export function replaceLocalSave(save: LocalSave & { resetId: string }, slots: SaveSlots = localStorage) {
  const error = persistLocalSave(save, true, slots);
  if (error) return { ok: false as const, error };
  if (slots === localStorage) allowSaveReset();
  return { ok: true as const, warning: clearLocalSaveBackups(slots), revision: INITIAL_ROLE_REVISION };
}

const INITIAL_ROLE_REVISION = 1;
const qiBackupKey = `${LOCAL_SAVE_KEY}-pre-qi-economy-v1`;
const qiBackupHistoryPrefix = `${qiBackupKey}-source-`;

function retainQiBackup(slots: SaveSlots, raw: string, revision: number | 'unreadable') {
  const key = qiBackupHistoryPrefix + revision;
  // Revisions can be reused after a role reset or on an imported lineage.
  let ordinal = 0;
  for (;;) {
    const candidate = ordinal === 0 ? key : `${key}-${ordinal}`;
    const existing = slots.getItem(candidate);
    if (existing === raw) return candidate;
    if (existing === null) {
      slots.setItem(candidate, raw);
      return candidate;
    }
    ordinal++;
  }
}

function historicalQiRevision(raw: string) {
  try { return storedRevision(JSON.parse(raw)); }
  catch { return 'unreadable' as const; }
}
const recoveryPrefix = `${LOCAL_SAVE_KEY}-recovery-`;
const migrationBackupSuffixes = ['v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'cultivation-v2', 'cultivation-v3', 'cultivation-rules-v2', 'qi-economy-v1', 'qi-economy-v2', 'bestiary-history-v1'];
const migrationBackupKeys = new Set([
  PREVIOUS_SLOT_BACKUP, PRE_REVISION_BACKUP, LOCK_SLOT_BACKUP,
  ...[LEGACY_LOCAL_SAVE_KEY, PRE_REVISION_SAVE_KEY, LOCAL_SAVE_KEY].flatMap((key) =>
    migrationBackupSuffixes.map((suffix) => `${key}-pre-${suffix}`)),
]);
const gongfaMigrationBackup = /^xianxia-local-save-v1-pre-gongfa-[0-9a-f]{8}$/;
const storageLayers = (slots: SaveSlots) => slots === localStorage ? [localStorage] : [slots, localStorage];
const slotKeys = (slots: SaveSlots) => Array.from({ length: slots.length }, (_, index) => slots.key(index));

type GongfaReceipt = NonNullable<PlayerState['gongfaMigration']>;

function readSaveWithoutResetId(value: string) {
  try {
    const raw: unknown = JSON.parse(value);
    if (record(raw) && !Object.hasOwn(raw, 'resetId')) return raw;
  } catch { /* A truncated original can still be exported as-is. */ }
}

function matchingFields(left: unknown, right: object) {
  const entries = Object.entries(right);
  return record(left) && Object.keys(left).length === entries.length &&
    entries.every(([key, value]) => Object.hasOwn(left, key) && left[key] === value);
}

// The migration leaves every pending skill unbound. The first sect enrolment
// binds all of those skills to one school; later transfers do not rebind them.
function readFirstSectBinding(value: unknown, ancestor: GongfaReceipt): SectId | null | undefined {
  if (!record(value) || Object.keys(value).length !== Object.keys(ancestor).length ||
      value.id !== ancestor.id || value.sourceSnapshotHash !== ancestor.sourceSnapshotHash ||
      value.legacyOriginLevel !== ancestor.legacyOriginLevel || value.legacyOriginSkillId !== ancestor.legacyOriginSkillId ||
      !matchingFields(value.investments, ancestor.investments) || !record(value.pendingBySkill)) return;
  const keys = Object.keys(ancestor.pendingBySkill);
  const pending = value.pendingBySkill;
  if (Object.keys(pending).length !== keys.length) return;
  const binding = keys.length ? pending[keys[0]] : null;
  if (binding !== null && !SECT_IDS.includes(binding as SectId)) return;
  if (keys.every((id) => Object.hasOwn(pending, id) && pending[id] === binding)) return binding as SectId | null;
}

function inspectGongfaOrigin(entry: LocalSaveIdentity, fingerprint: string) {
  const parsed = readSaveWithoutResetId(entry.raw);
  if (!parsed || !record(parsed.player)) return;
  // The IndexedDB import backup is a copy of a published R1 slot. Other migration
  // backups can carry the old input read from the legacy or transitional slot.
  const key = entry.key === LOCK_SLOT_BACKUP ? LOCAL_SAVE_KEY
    : entry.key.startsWith(`${PRE_REVISION_SAVE_KEY}-pre-`)
      ? PRE_REVISION_SAVE_KEY : LEGACY_LOCAL_SAVE_KEY;
  if (gongfaMigrationBackup.test(entry.key) && !entry.key.endsWith(fingerprint)) return;
  if (entry.key.endsWith('-pre-cultivation-v2') && parsed.player.numericVersion !== undefined &&
      parsed.player.numericVersion !== 1) return;
  if (entry.key.endsWith('-pre-cultivation-v3') && parsed.player.numericVersion === 3) return;
  if (entry.key.endsWith('-pre-qi-economy-v1') && parsed.player.qiEconomyRulesVersion === 1) return;
  if (entry.key.endsWith('-pre-cultivation-rules-v2') && parsed.player.cultivationRulesVersion === 2) return;

  const result = inspectLocalSave({ key, current: entry.raw, backup: null, value: entry.raw, storage: entry.storage });
  // Require the real reader to migrate these bytes. It never creates a
  // migration receipt again from an already-stamped player.
  if (!result.archives?.some(({ key }) => key === `${LEGACY_LOCAL_SAVE_KEY}-pre-gongfa-${fingerprint}`)) return;
  const schemaBackup = /-pre-v[2-7]$/.exec(entry.key)?.[0];
  if (schemaBackup && !result.archives.some(({ key }) => key === LOCAL_SAVE_KEY + schemaBackup)) return;
  return result.save?.player.gongfaMigration;
}

function readSectGiftHistory(player: unknown) {
  if (!record(player) || !integer(player.reincarnationCount) ||
      !['chuanguo', 'dajin', 'lingjie'].some((layer) => layer === player.worldLayer) || !record(player.sect)) return;
  const { welcomeGiftClaimed, currentSectId } = player.sect;
  if (!Array.isArray(welcomeGiftClaimed) || new Set(welcomeGiftClaimed).size !== welcomeGiftClaimed.length ||
      !welcomeGiftClaimed.every((id: unknown) => SECT_IDS.some((sect) => sect === id)) ||
      (currentSectId !== null && !welcomeGiftClaimed.includes(currentSectId))) return;
  return {
    worldLayer: player.worldLayer, reincarnationCount: player.reincarnationCount,
    claims: welcomeGiftClaimed as readonly SectId[],
  };
}

type SectGiftHistory = NonNullable<ReturnType<typeof readSectGiftHistory>>;
const sameGiftHistoryGeneration = (a: SectGiftHistory, b: SectGiftHistory) =>
  a.worldLayer === b.worldLayer && a.reincarnationCount === b.reincarnationCount;
const isGiftHistoryPrefix = (before: SectGiftHistory, after: SectGiftHistory) =>
  before.claims.every((id, index) => after.claims[index] === id);

function findGongfaLineage(player: Record<string, unknown>, candidates: LocalSaveIdentity[]) {
  const receipt = player.gongfaMigration;
  if (player.skillSystemVersion !== SKILL_SYSTEM_VERSION || !record(receipt) || receipt.id !== GONGFA_MIGRATION_ID ||
      typeof receipt.sourceSnapshotHash !== 'string' || !/^local:[0-9a-f]{8}$/.test(receipt.sourceSnapshotHash)) return;
  const fingerprint = receipt.sourceSnapshotHash.slice('local:'.length);
  const sameFingerprint = candidates.filter(({ raw }) =>
    localGongfaFingerprint(raw) === fingerprint && !!readSaveWithoutResetId(raw));
  if (new Set(sameFingerprint.map(({ raw }) => raw)).size !== 1) return;
  const originals = new Set<LocalSaveIdentity>();
  let ancestor: GongfaReceipt | undefined;
  for (const entry of sameFingerprint) {
    const decoded = inspectGongfaOrigin(entry, fingerprint);
    if (!decoded) continue;
    ancestor = decoded;
    originals.add(entry);
  }
  if (!ancestor) return;
  const binding = readFirstSectBinding(receipt, ancestor);
  if (binding === undefined) return;
  return {
    originals, ancestor, binding,
    // Read the recorded history without the defaults for pre-gift saves.
    originalGifts: readSectGiftHistory(readSaveWithoutResetId(sameFingerprint[0].raw)?.player),
    currentGifts: readSectGiftHistory(player),
  };
}

function provenGongfaProgress(backup: LocalSaveIdentity, lineage: NonNullable<ReturnType<typeof findGongfaLineage>>) {
  const raw = readSaveWithoutResetId(backup.raw);
  try {
    const envelope = validateSaveEnvelope(raw);
    if (envelope.schemaVersion < 7 || envelope.player.skillSystemVersion !== SKILL_SYSTEM_VERSION) return false;
    const player = backup.key === LOCK_SLOT_BACKUP ? publishedPlayer(envelope)
      : prepareCloudPlayerSave(envelope.player as unknown as PlayerState).state;
    const binding = readFirstSectBinding(player.gongfaMigration, lineage.ancestor);
    if (binding !== null && binding !== lineage.binding) return false;

    // Matching first bindings can still fork at a later sect. Compare the
    // append-only gifts whenever both snapshots record the same lifetime.
    const before = readSectGiftHistory(player);
    const { currentGifts, originalGifts } = lineage;
    if (!before || !currentGifts || !sameGiftHistoryGeneration(before, currentGifts))
      return Object.keys(lineage.ancestor.pendingBySkill).length > 0;
    return isGiftHistoryPrefix(before, currentGifts) &&
      (!originalGifts || !sameGiftHistoryGeneration(originalGifts, before) || isGiftHistoryPrefix(originalGifts, before));
  } catch { return false; }
}

function recoveryPayload(source: LocalSaveIdentity, slots: SaveSlots) {
  const resetId = getLocalSaveResetId(source.raw);
  const unidentified = readSaveWithoutResetId(source.raw);
  const candidates: LocalSaveIdentity[] = [];
  for (const origin of storageLayers(slots)) {
    const storage = origin === localStorage ? 'localStorage' : 'indexedDB';
    for (const name of slotKeys(origin).sort()) {
      if (!name || !(migrationBackupKeys.has(name) || name.startsWith(qiBackupHistoryPrefix) || gongfaMigrationBackup.test(name))) continue;
      const raw = origin.getItem(name);
      if (raw !== null) candidates.push({ key: name, raw, storage });
    }
  }
  const lineage = record(unidentified?.player) && findGongfaLineage(unidentified.player, candidates);
  let qiSource: { key: string; revision: number } | undefined;
  try {
    const current: unknown = JSON.parse(source.raw);
    if (record(current) && record(current.qiMigrationSource) &&
        typeof current.qiMigrationSource.key === 'string' && current.qiMigrationSource.key.startsWith(qiBackupHistoryPrefix) &&
        integer(current.qiMigrationSource.revision))
      qiSource = {key:current.qiMigrationSource.key, revision:current.qiMigrationSource.revision};
  } catch { /* Broken primary bytes may not expose their source link. */ }
  const linkedQiSource = (entry: LocalSaveIdentity) => {
    if (!qiSource || entry.key !== qiSource.key || entry.storage !== source.storage) return false;
    try { return storedRevision(JSON.parse(entry.raw)) === qiSource.revision; }
    catch { return false; }
  };
  const backups = candidates.filter((entry) =>
    linkedQiSource(entry) || entry.raw === source.raw || (resetId && getLocalSaveResetId(entry.raw) === resetId) ||
    (lineage && (lineage.originals.has(entry) || provenGongfaProgress(entry, lineage))));
  return { format: 'xianxia-local-recovery-v1', source, backups };
}

function matchesLegacyRecoveryArchive(raw: string, expected: ReturnType<typeof recoveryPayload>) {
  if (expected.source.storage !== 'localStorage') return false;
  try {
    const old: unknown = JSON.parse(raw);
    if (!record(old) || Object.keys(old).length !== 3 || old.format !== expected.format ||
        !record(old.source) || Object.keys(old.source).length !== 2 || Object.hasOwn(old.source, 'storage') ||
        old.source.key !== expected.source.key || old.source.raw !== expected.source.raw ||
        !Array.isArray(old.backups) || old.backups.length !== expected.backups.length) return false;

    // Each member must occur once. Equal keys on different backends are distinct.
    const unmatched = new Map(expected.backups.map((entry) => [`${entry.storage}:${entry.key}`, entry.raw]));
    return old.backups.every((entry: unknown) => {
      if (!record(entry) || Object.keys(entry).length !== 3 || typeof entry.key !== 'string' ||
          typeof entry.raw !== 'string' || (entry.storage !== 'localStorage' && entry.storage !== 'indexedDB')) return false;
      const key = `${entry.storage}:${entry.key}`;
      return unmatched.get(key) === entry.raw && unmatched.delete(key);
    });
  } catch { return false; }
}

function findRecoveryArchive(slots: SaveSlots, bundle: ReturnType<typeof recoveryPayload>, original: string) {
  for (const origin of storageLayers(slots)) {
    for (const key of slotKeys(origin)) {
      if (!key?.startsWith(recoveryPrefix)) continue;
      const raw = origin.getItem(key);
      // The older synchronous writer could only read localStorage. An old IDB
      // archive alone cannot prove where its original primary was selected.
      if (raw !== null && (raw === original ||
          (origin === localStorage && matchesLegacyRecoveryArchive(raw, bundle)))) return { origin, key, raw };
    }
  }
}

export function readSaveRecovery(expected: LocalSaveIdentity, slots: SaveSlots = localStorage) {
  try {
    const { damaged } = inspectLocalSave(saveSource(slots));
    if (!damaged || !sameSaveIdentity(damaged, expected)) return { ok: false as const, error: LOCAL_SAVE_STALE };
    const bundle = recoveryPayload(damaged, slots);
    return { ok: true as const, raw: JSON.stringify(bundle), bundle };
  } catch {
    return { ok: false as const, error: LOCAL_SAVE_READ_FAILED };
  }
}

export function restartLocalSave(save: LocalSave & { resetId: string }, expected: LocalSaveIdentity, original: string,
  slots: SaveSlots = localStorage) {
  if (slots === localStorage && !canWriteLocalSave()) return { ok: false as const, error: localWriterMessage() };
  // The same read path inspects the selected source without publishing migrations.
  const current = readSaveRecovery(expected, slots);
  if (!current.ok) return current;
  if (current.raw !== original) return { ok: false as const, error: LOCAL_SAVE_STALE };
  let archive: NonNullable<ReturnType<typeof findRecoveryArchive>>;
  try {
    const existing = findRecoveryArchive(slots, current.bundle, original);
    archive = existing ?? { origin: slots, key: recoveryPrefix + save.resetId, raw: original };
    if (!existing) archive.origin.setItem(archive.key, archive.raw);
  } catch {
    return { ok: false as const, error: '无法备份原存档，尚未重新开始。请检查存储空间后重试。' };
  }
  const final = readSaveRecovery(expected, slots);
  if (!final.ok) return final;
  if (final.raw !== original) return { ok: false as const, error: LOCAL_SAVE_STALE };
  try {
    if (archive.origin.getItem(archive.key) !== archive.raw) return { ok: false as const, error: LOCAL_SAVE_STALE };
    slots.setItem(LOCAL_SAVE_KEY, serializeLocalSave(save, INITIAL_ROLE_REVISION));
    return { ok: true as const, warning: null, revision: INITIAL_ROLE_REVISION };
  } catch {
    return { ok: false as const, error: LOCAL_SAVE_FAILED };
  }
}

function clearLocalSaveBackups(slots: SaveSlots): string | null {
  try {
    const keys = Array.from({ length: slots.length }, (_, index) => slots.key(index));
    for (const key of keys) {
      if (key?.startsWith(`${LOCAL_SAVE_KEY}-pre-`) || key?.startsWith(`${LEGACY_LOCAL_SAVE_KEY}-pre-`) || key === PRE_REVISION_BACKUP)
        slots.removeItem(key);
    }
    return null;
  } catch {
    return '本地角色已重置，部分旧存档备份未能清除。';
  }
}

function serializeLocalSave(save: LocalSave, revision: number, qiMigrationSource?: { key: string; revision: number }) {
  const { pills: _legacyProjection, sourceValue: _sourceValue, ...persisted } = save;
  const isV3 = save.player.numericVersion === 3;
  if (isV3 && (!validNumericState(save.player) || save.pendingMs !== 0)) throw new Error('Invalid cultivation save');
  if (!validQiEconomyState(save.player)) throw new Error('Invalid Qi economy save');
  return JSON.stringify({ schemaVersion: save.player.qiEconomyRulesVersion ? 9 : isV3 ? 8 : 7, ...persisted, revision, ...(qiMigrationSource && { qiMigrationSource }) });
}

function persistLocalSave(save: LocalSave, replacing: boolean, slots: SaveSlots): string | null {
  if (slots === localStorage && !canWriteLocalSave()) return localWriterMessage();
  try {
    const { key, current, value: prior, backup } = saveSource(slots);
    // Explicit reset can recover an unreadable main file. Every valid revision
    // still has to match, even for resets and lifecycle writes.
    let revision = 0;
    let published: unknown;
    try {
      if (key === LOCAL_SAVE_KEY && prior !== null) {
        published = JSON.parse(prior) as unknown;
        revision = storedRevision(published);
      } else if (replacing) revision = save.revision ?? 0;
    } catch (error) {
      if (!replacing) return LOCAL_SAVE_UNREADABLE;
      if (!preserveUnreadableSave) throw error;
    }
    if (revision === 0 && replacing && preserveUnreadableSave) revision = save.revision ?? 0;
    if (revision !== (save.revision ?? 0)) return LOCAL_SAVE_STALE;
    if (!replacing && revision === Number.MAX_SAFE_INTEGER) throw new Error('Save revision exhausted');
    if (!replacing) {
      if (current === null && (save.sourceValue ?? null) !== prior) return LOCAL_SAVE_STALE;
      if (key === LOCAL_SAVE_KEY && prior !== null && !preserveUnreadableSave) {
        try { publishedPlayer(validateSaveEnvelope(published)); }
        catch { preserveUnreadableSave = true; return LOCAL_SAVE_UNREADABLE; }
      }
      const currentResetId = getLocalSaveResetId(prior);
      if (currentResetId !== undefined && currentResetId !== save.resetId)
        return LOCAL_SAVE_REPLACED;
      if (preserveUnreadableSave) return LOCAL_SAVE_UNREADABLE;
    }
    // Only a published primary can mark an archive as the source of a successful migration.
    // Retain the immutable source bytes before publishing that link in the primary write.
    if(!replacing&&prior&&save.player.mapProgress.expeditionRulesVersion===2){
      const previous=JSON.parse(prior).player;
      const expeditionBackupKey=`${LOCAL_SAVE_KEY}-pre-expedition-30-v2`;
      if(previous?.mapProgress?.expeditionRulesVersion!==2&&!slots.getItem(expeditionBackupKey))slots.setItem(expeditionBackupKey,prior);
    }
    if(!replacing&&prior&&save.player.bestiary?.historyVersion===1){
      const previous=JSON.parse(prior).player;
      const historyBackupKey=`${LOCAL_SAVE_KEY}-pre-bestiary-history-v1`;
      if(previous?.bestiary?.historyVersion!==1&&!slots.getItem(historyBackupKey))slots.setItem(historyBackupKey,prior);
    }
    let qiSource = !replacing && record(published) && record(published.qiMigrationSource) &&
      typeof published.qiMigrationSource.key === 'string' && published.qiMigrationSource.key.startsWith(qiBackupHistoryPrefix) &&
      integer(published.qiMigrationSource.revision)
      ? {key: published.qiMigrationSource.key, revision: published.qiMigrationSource.revision} : undefined;
    if (save.player.numericVersion === 3 && !replacing && prior) {
      const previous = JSON.parse(prior).player;
      const backupKey = `${LOCAL_SAVE_KEY}-pre-cultivation-v3`;
      if (previous?.numericVersion !== 3 && !slots.getItem(backupKey))
        slots.setItem(backupKey, prior);
      if (save.player.qiEconomyRulesVersion === 1 && previous?.qiEconomyRulesVersion !== 1) {
        if (save.sourceValue !== undefined && save.sourceValue !== prior) return LOCAL_SAVE_STALE;
        const older = slots.getItem(qiBackupKey);
        if (older !== null && older !== prior) retainQiBackup(slots, older, historicalQiRevision(older));
        qiSource = {key: retainQiBackup(slots, prior, revision), revision};
        if (older !== prior) slots.setItem(qiBackupKey, prior);
      }
      const qiV2BackupKey = `${LOCAL_SAVE_KEY}-pre-qi-economy-v2`;
      if (save.player.qiV2 && previous?.qiEconomyRulesVersion !== 2 && !slots.getItem(qiV2BackupKey))
        slots.setItem(qiV2BackupKey,prior);
      const rulesBackupKey = `${LOCAL_SAVE_KEY}-pre-cultivation-rules-v2`;
      if (save.player.cultivationRulesVersion === 2 && previous?.cultivationRulesVersion !== 2 &&
          !slots.getItem(rulesBackupKey))
        slots.setItem(rulesBackupKey, prior);
    }
    if (!replacing && backup && prior !== null && slots.getItem(backup) !== prior) slots.setItem(backup, prior);
    slots.setItem(LOCAL_SAVE_KEY, serializeLocalSave(save, replacing ? INITIAL_ROLE_REVISION : revision + 1, qiSource));
    return null;
  } catch {
    return LOCAL_SAVE_FAILED;
  }
}
