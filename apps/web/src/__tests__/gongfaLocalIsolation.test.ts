import { beforeEach, expect, it, vi } from 'vitest';
import { betraySect, joinSect, migrateCultivationRulesV2, migrateCultivationV3, migrateLegacyGongfa, upgradeSkill,
  type PlayerState } from '@xianxia/shared';
import fixture from '../../../../packages/shared/tests/fixtures/gongfa/legacy-saves.json';
import { allowSaveReset, LEGACY_LOCAL_SAVE_KEY, LOCAL_SAVE_KEY, LOCAL_SAVE_STALE, LOCAL_SAVE_UNREADABLE,
  PRE_REVISION_SAVE_KEY, readLocalSave, readSaveRecovery, restartLocalSave, writeLocalSave, type SaveSlots } from '../stores/localSave';

const original = fixture.fullPoolLockedBooks as PlayerState;
const book = 'gf_common_attack';
const backupKey = `${LEGACY_LOCAL_SAVE_KEY}-pre-gongfa-slot`;
const historyBackupKey = `${LOCAL_SAVE_KEY}-pre-bestiary-history-v1`;
const serialize = (player: PlayerState) =>
  JSON.stringify({ schemaVersion: 7, player, pendingMs: 0, devNonce: 1, savedAtMs: 1800000000000 });

beforeEach(() => {
  localStorage.clear();
  allowSaveReset();
});

it.each([LEGACY_LOCAL_SAVE_KEY, PRE_REVISION_SAVE_KEY])('isolates obsolete writer %s after first publication', (sourceKey) => {
  const upgradedSource = sourceKey === PRE_REVISION_SAVE_KEY;
  const source = upgradedSource
    ? upgradeSkill(migrateLegacyGongfa(original, 'a'.repeat(64)), book).nextState
    : original;
  const oldSlot = serialize(source);
  localStorage.setItem(sourceKey, oldSlot);
  const loaded = readLocalSave().save!;
  expect(localStorage.getItem(upgradedSource ? `${PRE_REVISION_SAVE_KEY}-pre-r1` : backupKey)).toBe(oldSlot);
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBeNull();
  const upgraded = upgradeSkill(loaded.player, book);
  expect(upgraded.ok).toBe(true);
  expect(writeLocalSave({ ...loaded, player: upgraded.nextState })).toBeNull();
  localStorage.setItem(sourceKey, serialize(original));
  const reopened = readLocalSave().save!.player;
  expect(reopened.skills.learned[book].level).toBe(upgradedSource ? 3 : 2);
  expect(reopened.migrationStudyQiCredit).toBe(upgradedSource ? 20720 : 20880);
  expect(reopened.spiritQi).toBe(200000);
});

it.each(['backup', 'publication'])('can recover after storage fails during %s', (phase) => {
  const oldSlot = serialize(original);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, oldSlot);
  const set = localStorage.setItem.bind(localStorage);
  const blockedKey = phase === 'backup' ? backupKey : LOCAL_SAVE_KEY;
  const mock = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key === blockedKey) throw new Error('quota');
    set(key, value);
  });
  try {
    const result = readLocalSave();
    if (phase === 'backup') expect(result.error).toBeTruthy();
    else expect(writeLocalSave(result.save!)).toBeTruthy();
    expect(localStorage.getItem(LEGACY_LOCAL_SAVE_KEY)).toBe(oldSlot);
    expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBeNull();
  } finally {
    mock.mockRestore();
  }
  const recovered = readLocalSave().save!;
  expect(recovered.player.migrationStudyQiCredit).toBe(20960);
  expect(writeLocalSave(recovered)).toBeNull();
  expect(readLocalSave().save).toEqual({ ...recovered, sourceValue: undefined, revision: 1 });
});

it('refuses a stale snapshot within the writer lock and accepts a fresh revision', () => {
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, serialize(original));
  const stale = readLocalSave().save!;
  const first = upgradeSkill(stale.player, book);
  expect(writeLocalSave({ ...stale, player: first.nextState })).toBeNull();
  expect(writeLocalSave(stale)).toBe(LOCAL_SAVE_STALE);
  const current = readLocalSave().save!;
  expect(current.revision).toBe(1);
  expect(current.player.migrationStudyQiCredit).toBe(20880);
  expect(writeLocalSave({ ...current, player: upgradeSkill(current.player, book).nextState })).toBeNull();
  expect(readLocalSave().save).toMatchObject({
    revision: 2, player: { migrationStudyQiCredit: 20720, skills: { learned: { [book]: { level: 3 } } } },
  });
});

it.each(['legacy character', 'missing current resource', 'missing revision'])('keeps a published slot with %s byte-for-byte', (defect) => {
  const modern = migrateLegacyGongfa(original, 'a'.repeat(64));
  const envelope = { schemaVersion: 7, player: modern, pendingMs: 0, devNonce: 1, savedAtMs: 1800000000000, revision: 12 };
  localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(envelope));
  const staleWriter = readLocalSave().save!;
  const historyBackup = localStorage.getItem(historyBackupKey);
  expect(historyBackup).toBe(JSON.stringify(envelope));
  if (defect === 'legacy character') envelope.player = original;
  if (defect === 'missing current resource') Reflect.deleteProperty(envelope.player.resources, 'rawOre');
  if (defect === 'missing revision') Reflect.deleteProperty(envelope, 'revision');
  const invalid = JSON.stringify(envelope, null, 2);
  const historical = serialize(original);
  localStorage.setItem(LOCAL_SAVE_KEY, invalid);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, historical);
  localStorage.setItem(backupKey, 'existing backup');
  if (defect !== 'missing revision') expect(writeLocalSave(staleWriter)).toBe(LOCAL_SAVE_UNREADABLE);
  for (let open = 0; open < 2; open++) {
    expect(readLocalSave()).toEqual({
      error: LOCAL_SAVE_UNREADABLE, revision: envelope.revision ?? 0,
      damaged: { key: LOCAL_SAVE_KEY, raw: invalid, storage: 'localStorage' },
    });
    expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(invalid);
    expect(localStorage.getItem(LEGACY_LOCAL_SAVE_KEY)).toBe(historical);
    expect(localStorage.getItem(backupKey)).toBe('existing backup');
    expect(localStorage.getItem(historyBackupKey)).toBe(historyBackup);
    expect(localStorage.length).toBe(4);
  }
});

it('exports the historical input identified by a local migration receipt without a reset ID', () => {
  const historical = serialize(original);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, historical);
  const loaded = readLocalSave().save!;
  expect(writeLocalSave(loaded)).toBeNull();
  const published = JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!);
  delete published.player.resources.rawOre;
  const raw = JSON.stringify(published, null, 2);
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  localStorage.setItem(LOCAL_SAVE_KEY + '-pre-v7', historical + '\n');
  localStorage.setItem('unrelated-token', historical);

  const source = readLocalSave().damaged!;
  const result = readSaveRecovery(source);
  expect(result.ok).toBe(true);
  const recovery = JSON.parse(result.raw!);
  expect(recovery.source).toEqual({ key: LOCAL_SAVE_KEY, raw, storage: 'localStorage' });
  expect(recovery.backups.length).toBe(3);
  expect(recovery.backups).toContainEqual({ key: historyBackupKey, raw: historical, storage: 'localStorage' });
  expect(recovery.backups).toContainEqual({ key: backupKey, raw: historical, storage: 'localStorage' });
  expect(recovery.backups.every((entry: { raw: string }) => entry.raw === historical)).toBe(true);
});

it('recovers a pre-Gongfa schema 8 origin only from a slot that could contain it', () => {
  const time = 1800000000000;
  const player = migrateCultivationRulesV2(migrateCultivationV3(original, time), time);
  const historical = JSON.stringify({ schemaVersion: 8, player, pendingMs: 0, devNonce: 1, savedAtMs: time });
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, historical);
  const loaded = readLocalSave().save!;
  expect(writeLocalSave(loaded)).toBeNull();
  const published = JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!);
  delete published.player.resources.rawOre;
  localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(published));
  const importBackup = LOCAL_SAVE_KEY + '-pre-indexed-db';
  localStorage.setItem(importBackup, historical);

  const source = readLocalSave().damaged!;
  const migrationKey = LEGACY_LOCAL_SAVE_KEY + '-pre-gongfa-' + loaded.player.gongfaMigration!.sourceSnapshotHash.slice(6);
  const result = readSaveRecovery(source);
  expect(result.ok && result.bundle.backups.map(({ key }) => key).sort()).toEqual([backupKey, migrationKey, historyBackupKey].sort());
  localStorage.removeItem(backupKey);
  localStorage.removeItem(migrationKey);
  localStorage.removeItem(historyBackupKey);
  const unproven = readSaveRecovery(source);
  expect(unproven.ok && unproven.bundle.backups).toEqual([]);
  expect(localStorage.getItem(importBackup)).toBe(historical);
});

it.each([false, true])('retains compatible gift history with pending bindings: %s', (hasPending) => {
  const legacy = structuredClone(original);
  legacy.realm.realmId = 'qi';
  if (!hasPending) {
    legacy.skills.learned = { manual_breath: { level: 1 }, cloud_strike: { level: 1 } };
    legacy.skills.activeSkillIds = ['cloud_strike'];
    legacy.daoCodex = [];
  }
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, serialize(legacy));
  const loaded = readLocalSave().save!;
  expect(loaded.player.gongfaMigration?.pendingBySkill).toEqual(hasPending ? { blaze: null, thunder: null } : {});
  const first = joinSect(loaded.player, 'qingyun').nextState;
  const afterLeaving = betraySect(first).nextState;
  const fork = hasPending ? joinSect(afterLeaving, 'yuling').nextState : joinSect(loaded.player, 'badao').nextState;
  const later = joinSect(afterLeaving, 'badao').nextState;
  expect(later.sect.welcomeGiftClaimed).toEqual(['qingyun', 'badao']);
  expect(fork.sect.welcomeGiftClaimed).toEqual(hasPending ? ['qingyun', 'yuling'] : ['badao']);
  expect(fork.gongfaMigration).toEqual(later.gongfaMigration);
  expect(writeLocalSave({ ...loaded, player: later })).toBeNull();

  const before = PRE_REVISION_SAVE_KEY + '-pre-v5';
  const joined = PRE_REVISION_SAVE_KEY + '-pre-v6';
  const other = PRE_REVISION_SAVE_KEY + '-pre-v7';
  localStorage.setItem(before, serialize(loaded.player));
  localStorage.setItem(joined, serialize(first));
  localStorage.setItem(other, serialize(fork));
  const damaged = JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!);
  delete damaged.player.resources.rawOre;
  localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(damaged));
  const result = readSaveRecovery(readLocalSave().damaged!);
  const keys = result.ok && result.bundle.backups.map(({ key }) => key);
  expect(keys).toEqual(expect.arrayContaining([before, joined]));
  expect(keys).not.toContain(other);
  expect(localStorage.getItem(other)).toBe(serialize(fork));
});

it('checks that the agreed source is damaged even when its historical bytes match', () => {
  const raw = serialize(original);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
  const source = { key: LEGACY_LOCAL_SAVE_KEY, raw, storage: 'localStorage' as const };
  const save = readLocalSave(false, localStorage, false).save!;
  const confirmation = JSON.stringify({ format: 'xianxia-local-recovery-v1', source, backups: [] });
  expect(readSaveRecovery(source)).toEqual({ ok: false, error: LOCAL_SAVE_STALE });
  expect(restartLocalSave({ ...save, resetId: 'replacement' }, source, confirmation)).toEqual({
    ok: false, error: LOCAL_SAVE_STALE,
  });
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem(LEGACY_LOCAL_SAVE_KEY)).toBe(raw);
});

it.each(['changed association', 'unknown backend'] as const)('preserves both original and old archive with %s', (reason) => {
  const raw = JSON.stringify({ schemaVersion: 8, player: null, resetId: 'damaged', revision: 42 });
  const relatedKey = PRE_REVISION_SAVE_KEY + '-pre-v7';
  const related = JSON.stringify({ resetId: 'damaged', revision: 10 });
  const candidate = JSON.stringify({
    format: 'xianxia-local-recovery-v1',
    source: { key: LOCAL_SAVE_KEY, raw },
    backups: [{ key: relatedKey, raw: reason === 'changed association' ? related + '\n' : related, storage: 'localStorage' }],
  });
  const archiveKey = LOCAL_SAVE_KEY + '-recovery-1-2-3-4';
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  localStorage.setItem(relatedKey, related);
  const indexedSlots = new Map<string, string>();
  const simulatedIndexedDB: SaveSlots = {
    get length() { return indexedSlots.size; },
    key: (index) => [...indexedSlots.keys()][index] ?? null,
    getItem: (key) => indexedSlots.get(key) ?? null,
    setItem: () => { throw new Error('workspace too small for a second archive'); },
    removeItem: (key) => { indexedSlots.delete(key); },
  };
  const slots = reason === 'unknown backend' ? simulatedIndexedDB : localStorage;
  if (reason === 'unknown backend') indexedSlots.set(archiveKey, candidate);
  else localStorage.setItem(archiveKey, candidate);
  const source = readLocalSave(false, slots, false).damaged!;
  const confirmation = readSaveRecovery(source, slots);
  expect(confirmation.ok).toBe(true);
  const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  try {
    const result = restartLocalSave({
      player: migrateLegacyGongfa(original, 'a'.repeat(64)), resetId: 'replacement', pills: {},
      savedAtMs: 1800000000000, pendingMs: 0, devNonce: 1,
    }, source, confirmation.raw!, slots);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('无法备份') });
    expect(slots.getItem(archiveKey)).toBe(candidate);
    expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
  } finally { setItem.mockRestore(); }
});
