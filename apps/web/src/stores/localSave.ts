/** Phase 1 本地临时存档：可被本机修改，不提供防作弊保证。
 * Phase 4 用服务端权威存档/时间/随机与版本重放替换本适配层。
 * 只读取本期版本；损坏或不兼容数据保留原键，不静默覆盖。 */
import {
  SECT_IDS,
  migrateNumericState,
  migrateMapProgress,
  validNumericState,
  validSavedResources,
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
  CAVE_SERVANTS_TOTAL_MAX,
  ENCOUNTERS,
  REALMS,
  createInitialPlayerState,
  getRealmConfig,
  getSpiritArrayLevel,
  expPerLayerMicro,
  type PlayerState,
} from '@xianxia/shared';
import { canWriteLocalSave, localWriterMessage } from './localWriter';
export const LEGACY_LOCAL_SAVE_KEY = 'xianxia-local-save-v1';
export const PRE_REVISION_SAVE_KEY = 'xianxia-local-save-gongfa-v1';
export const LOCAL_SAVE_KEY = 'xianxia-local-save-gongfa-v1-r1';
const PREVIOUS_SLOT_BACKUP = `${LEGACY_LOCAL_SAVE_KEY}-pre-gongfa-slot`;
const PRE_REVISION_BACKUP = `${PRE_REVISION_SAVE_KEY}-pre-r1`;
export const LOCAL_SAVE_REPLACED = '本地存档已在另一标签页重置。';
export const LOCAL_SAVE_STALE = '本地存档已由另一标签页更新，本次操作未保存，请重新确认。';
export const SECT_DESK_STORAGE_PREFIX = 'xianxia-sect-desk:';
export interface LocalSave {
  player: PlayerState;
  savedAtMs: number;
  pendingMs: number;
  devNonce: number;
  /** Changes on explicit reset so an older tab cannot save over the new character. */
  resetId?: string;
  revision?: number;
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
function storedRevision(value: string | null) {
  if (value === null) return 0;
  const parsed: unknown = JSON.parse(value);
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
    daoCodex: [],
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
      !validNumericState(p) ||
      !validIdentityState(p) ||
      !validInventoryState(p) ||
      !validEventState(p) ||
      !validSectState(migrateSectDuty(raw as unknown as PlayerState).sect) ||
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
    if (!validSavedResources(p.resources)) return false;
    if (
      !integer(p.spiritArrayLevel) ||
      p.spiritArrayLevel < 1 ||
      !integer(p.spiritQi) ||
      p.spiritQi > getSpiritArrayLevel(p.spiritArrayLevel).poolCapacity
    )
      return false;
    if (
      !Object.values(p.spiritRoots.stages).every((v) => integer(v) && v <= 20) ||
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
          p.caveServants[f.id] > f.maxServants ||
          !integer(p.caveFacilityLevels[f.id]) ||
          p.caveFacilityLevels[f.id] < 1 ||
          p.caveFacilityLevels[f.id] > f.upgradeCosts.length + 1,
      ) ||
      Object.values(p.caveServants).reduce((a, b) => a + b, 0) > CAVE_SERVANTS_TOTAL_MAX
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
export function readLocalSave(preserveV1ForCutover = false): { save?: LocalSave; error?: string; revision?: number } {
  let revision = 0;
  try {
    const current = localStorage.getItem(LOCAL_SAVE_KEY);
    const previous = current === null ? localStorage.getItem(PRE_REVISION_SAVE_KEY) : null;
    const value = current ?? previous ?? localStorage.getItem(LEGACY_LOCAL_SAVE_KEY);
    revision = storedRevision(current);
    if (value === null) {
      preserveUnreadableSave = false;
      return {};
    }
    let raw: unknown = JSON.parse(value);
    const originalPlayer = record(raw) && record(raw.player) ? raw.player : null;
    const originalV1 = originalPlayer &&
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
      if (canWriteLocalSave() && !localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v2`))
        localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-v2`, value);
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
    let player = identityPlayer
      ? migrateCommerceState(migrateSectDuty(migrateMapProgress(migrateNumericState(identityPlayer as PlayerState))))
      : undefined;
    if (
      !record(raw) ||
      ![1, 2, 3, 4, 5, 6, 7, 8].includes(raw.schemaVersion as number) ||
      !validLocalPlayer(player, current === null) ||
      !integer(raw.savedAtMs) ||
      !integer(raw.pendingMs) ||
      raw.pendingMs >= 1000 ||
      (player.numericVersion === 3 && raw.pendingMs !== 0) ||
      (raw.schemaVersion === 8 && player.numericVersion !== 3) ||
      !integer(raw.devNonce) ||
      raw.devNonce > 4294967295 ||
      (raw.schemaVersion === 1 &&
        (!record(raw.pills) || !Object.values(raw.pills).every(integer)))
    )
      throw new Error('invalid_save');
    if (!player.skillSystemVersion) {
      let checksum = 2166136261;
      for (let i = 0; i < value.length; i++)
        checksum = Math.imul(checksum ^ value.charCodeAt(i), 16777619);
      const fingerprint = (checksum >>> 0).toString(16).padStart(8, '0');
      const result = migrateLegacyGongfa(player, `local:${fingerprint}`);
      if (canWriteLocalSave()) localStorage.setItem(`${LEGACY_LOCAL_SAVE_KEY}-pre-gongfa-${fingerprint}`, value);
      player = result;
    }
    if (
      canWriteLocalSave() && [1, 2].includes(raw.schemaVersion as number) &&
      !localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v3`)
    )
      localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-v3`, value);
    if (
      canWriteLocalSave() && [1, 2, 3].includes(raw.schemaVersion as number) &&
      !localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v4`)
    )
      localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-v4`, value);
    if (
      canWriteLocalSave() && [1, 2, 3, 4].includes(raw.schemaVersion as number) &&
      !localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v5`)
    )
      localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-v5`, value);
    if (
      canWriteLocalSave() && [1, 2, 3, 4, 5].includes(raw.schemaVersion as number) &&
      !localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v6`)
    )
      localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-v6`, value);
    if (canWriteLocalSave() && Number(raw.schemaVersion) < 7 && !localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v7`))
      localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-v7`, value);
    if (canWriteLocalSave() && originalV1 && !localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-cultivation-v2`))
      localStorage.setItem(`${LOCAL_SAVE_KEY}-pre-cultivation-v2`, value);
    // The original slot remains writable by older builds. Confirm a durable copy
    // before a current writer can publish to its independent slot.
    const backup = previous === null ? PREVIOUS_SLOT_BACKUP : PRE_REVISION_BACKUP;
    if (canWriteLocalSave() && current === null && localStorage.getItem(backup) !== value)
      localStorage.setItem(backup, value);
    // Hydrate other historical fields normally, but feed the original denomination
    // into a direct V1→V3 cutover to retain the exact source amount in its ledger.
    const cutoverPlayer = preserveV1ForCutover && originalV1
      ? Object.assign(player, {
        numericVersion:originalV1.version,
        realm:{...player.realm,cultivationMicro:originalV1.balance},
        resources:{...player.resources,spiritStone:originalV1.stones},
      })
      : player;
    preserveUnreadableSave = false;
    return {
      save: {
        player:cutoverPlayer,
        savedAtMs: raw.savedAtMs,
        pendingMs: raw.pendingMs,
        devNonce: raw.devNonce,
        revision,
        ...(typeof raw.resetId === 'string' ? { resetId: raw.resetId } : {}),
        pills: getInventoryPillCounts(player),
      },
    };
  } catch {
    preserveUnreadableSave = true;
    return {
      error: '本地存档无法读取，原数据已保留；当前使用临时进度。可在调试器重置存档。',
      revision,
    };
  }
}
export function allowSaveReset() {
  preserveUnreadableSave = false;
}
export function writeLocalSave(save: LocalSave): string | null {
  return persistLocalSave(save, false);
}

export function replaceLocalSave(save: LocalSave & { resetId: string }) {
  const error = persistLocalSave(save, true);
  if (error) return { ok: false as const, error };
  allowSaveReset();
  return { ok: true as const, warning: clearLocalSaveBackups() };
}

function clearLocalSaveBackups(): string | null {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
    for (const key of keys) {
      if (key?.startsWith(`${LOCAL_SAVE_KEY}-pre-`) || key?.startsWith(`${LEGACY_LOCAL_SAVE_KEY}-pre-`) || key === PRE_REVISION_BACKUP)
        localStorage.removeItem(key);
    }
    return null;
  } catch {
    return '本地角色已重置，部分旧存档备份未能清除。';
  }
}

function persistLocalSave(save: LocalSave, replacing: boolean): string | null {
  if (!canWriteLocalSave()) return localWriterMessage();
  try {
    const current = localStorage.getItem(LOCAL_SAVE_KEY);
    const previous = current === null ? localStorage.getItem(PRE_REVISION_SAVE_KEY) : null;
    const prior = current ?? previous ?? localStorage.getItem(LEGACY_LOCAL_SAVE_KEY);
    // Explicit reset can recover an unreadable main file. Every valid revision
    // still has to match, even for resets and lifecycle writes.
    let revision = 0;
    try {
      revision = current === null && replacing ? save.revision ?? 0 : storedRevision(current);
    } catch (error) {
      if (!replacing || !preserveUnreadableSave) throw error;
    }
    if (revision !== (save.revision ?? 0)) return LOCAL_SAVE_STALE;
    if (revision === Number.MAX_SAFE_INTEGER) throw new Error('Save revision exhausted');
    if (!replacing) {
      const currentResetId = getLocalSaveResetId(prior);
      if (currentResetId !== undefined && currentResetId !== save.resetId)
        return LOCAL_SAVE_REPLACED;
      if (preserveUnreadableSave) return '原存档无法读取，自动保存已暂停；重置存档可恢复。';
    }
    const { pills: _legacyProjection, ...persisted } = save;
    const isV3 = save.player.numericVersion === 3;
    if (isV3) {
      if (!validNumericState(save.player) || save.pendingMs !== 0) throw new Error('Invalid cultivation save');
      const backupKey = `${LOCAL_SAVE_KEY}-pre-cultivation-v3`;
      if (!replacing && prior) {
        const previous = JSON.parse(prior).player;
        if (previous?.numericVersion !== 3 && !localStorage.getItem(backupKey))
          localStorage.setItem(backupKey, prior);
        const rulesBackupKey = `${LOCAL_SAVE_KEY}-pre-cultivation-rules-v2`;
        if (save.player.cultivationRulesVersion === 2 && previous?.cultivationRulesVersion !== 2 &&
            !localStorage.getItem(rulesBackupKey))
          localStorage.setItem(rulesBackupKey, prior);
      }
    }
    const backup = previous === null ? PREVIOUS_SLOT_BACKUP : PRE_REVISION_BACKUP;
    if (!replacing && current === null && prior !== null && localStorage.getItem(backup) === null)
      localStorage.setItem(backup, prior);
    localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify({ schemaVersion: isV3 ? 8 : 7, ...persisted, revision: revision + 1 }));
    return null;
  } catch {
    return '本地保存失败，操作未提交。请检查浏览器存储空间后重试。';
  }
}
