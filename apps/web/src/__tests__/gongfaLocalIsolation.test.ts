import { beforeEach, expect, it, vi } from 'vitest';
import { migrateLegacyGongfa, upgradeSkill, type PlayerState } from '@xianxia/shared';
import fixture from '../../../../packages/shared/tests/fixtures/gongfa/legacy-saves.json';
import { allowSaveReset, LEGACY_LOCAL_SAVE_KEY, LOCAL_SAVE_KEY, readLocalSave, writeLocalSave } from '../stores/localSave';

const original = fixture.fullPoolLockedBooks as PlayerState;
const book = 'gf_common_attack';
const backupKey = `${LEGACY_LOCAL_SAVE_KEY}-pre-gongfa-slot`;
const serialize = (player: PlayerState) =>
  JSON.stringify({ schemaVersion: 7, player, pendingMs: 0, devNonce: 1, savedAtMs: 1800000000000 });

beforeEach(() => {
  localStorage.clear();
  allowSaveReset();
});

it.each([false, true])('isolates an obsolete writer after first publication (first-candidate snapshot: %s)', (firstCandidate) => {
  const source = firstCandidate
    ? upgradeSkill(migrateLegacyGongfa(original, 'a'.repeat(64)), book).nextState
    : original;
  const oldSlot = serialize(source);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, oldSlot);
  const loaded = readLocalSave().save!;
  expect(localStorage.getItem(backupKey)).toBe(oldSlot);
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBeNull();
  const upgraded = upgradeSkill(loaded.player, book);
  expect(upgraded.ok).toBe(true);
  expect(writeLocalSave({ ...loaded, player: upgraded.nextState })).toBeNull();
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, serialize(original));
  const reopened = readLocalSave().save!.player;
  expect(reopened.skills.learned[book].level).toBe(firstCandidate ? 3 : 2);
  expect(reopened.migrationStudyQiCredit).toBe(firstCandidate ? 20720 : 20880);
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
  expect(readLocalSave().save).toEqual(recovered);
});
