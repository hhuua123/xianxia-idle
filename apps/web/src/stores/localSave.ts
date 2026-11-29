/** Phase 1 本地临时存档：可被本机修改，不提供防作弊保证。
 * Phase 4 用服务端权威存档/时间/随机与版本重放替换本适配层。
 * 只读取本期版本；损坏或不兼容数据保留原键，不静默覆盖。 */
import {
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
export const LOCAL_SAVE_KEY = 'xianxia-local-save-v1';
export interface LocalSave {
  player: PlayerState;
  savedAtMs: number;
  pendingMs: number;
  devNonce: number;
  pills: Record<string, number>;
}
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
function matchesTemplate(v: unknown, sample: unknown): boolean {
  if (sample === null) return v === null;
  if (Array.isArray(sample)) return Array.isArray(v);
  if (record(sample))
    return record(v) && Object.keys(sample).every((k) => matchesTemplate(v[k], sample[k]));
  if (typeof sample === 'number') return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  return typeof v === typeof sample;
}
export function validLocalPlayer(raw: unknown): raw is PlayerState {
  if (!record(raw)) return false;
  // 特殊字段逐一校验；普通嵌套对象先按初始存档结构验证。
  const candidate = { ...raw, cultivationBuff: null };
  if (!matchesTemplate(candidate, createInitialPlayerState())) return false;
  const p = raw as unknown as PlayerState;
  try {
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
      !integer(p.realm.cultivationMicro) ||
      p.realm.cultivationMicro > expPerLayerMicro(realm)
    )
      return false;
    if (
      !integer(p.version) ||
      !integer(p.reincarnationCount) ||
      !integer(p.breakthroughFailCount) ||
      !integer(p.lastSyncAt)
    )
      return false;
    if (!Object.values(p.resources).every(integer)) return false;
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
export function readLocalSave(): { save?: LocalSave; error?: string } {
  try {
    const value = localStorage.getItem(LOCAL_SAVE_KEY);
    if (!value) return {};
    const raw: unknown = JSON.parse(value);
    if (
      !record(raw) ||
      raw.schemaVersion !== 1 ||
      !validLocalPlayer(raw.player) ||
      !integer(raw.savedAtMs) ||
      !integer(raw.pendingMs) ||
      raw.pendingMs >= 1000 ||
      !integer(raw.devNonce) ||
      raw.devNonce > 4294967295 ||
      !record(raw.pills) ||
      !Object.values(raw.pills).every(integer)
    )
      throw new Error('invalid_save');
    preserveUnreadableSave = false;
    return {
      save: {
        player: raw.player,
        savedAtMs: raw.savedAtMs,
        pendingMs: raw.pendingMs,
        devNonce: raw.devNonce,
        pills: raw.pills as Record<string, number>,
      },
    };
  } catch {
    preserveUnreadableSave = true;
    return {
      error: '本地存档无法读取，原数据已保留；当前使用临时进度。可在调试器重置存档。',
    };
  }
}
export function allowSaveReset() {
  preserveUnreadableSave = false;
}
export function writeLocalSave(save: LocalSave): string | null {
  if (preserveUnreadableSave) return '原存档无法读取，自动保存已暂停；重置存档可恢复。';
  try {
    localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify({ schemaVersion: 1, ...save }));
    return null;
  } catch {
    return '本地保存失败，请检查浏览器存储空间与隐私设置，当前进度仍在内存中。';
  }
}
