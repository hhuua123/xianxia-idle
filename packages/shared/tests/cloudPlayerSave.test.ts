import { expect, it } from 'vitest';
import { prepareCloudPlayerSave, validPlayerSaveState, type PlayerState } from '../index';
import fixtures from './fixtures/gongfa/cloud-history.json';
import { deepFreeze } from './deepFreeze';

it.each(Object.entries(fixtures))('%s from the historical character factory remains migratable', (_commit, snapshot) => {
  const raw = structuredClone(snapshot) as unknown as PlayerState;
  const before = structuredClone(raw);
  const decoded = prepareCloudPlayerSave(deepFreeze(raw));
  expect(validPlayerSaveState(decoded.state)).toBe(true);
  expect(decoded.state.numericVersion).toBe(2);
  expect(decoded.state.realm.cultivationMicro).toBe(0);
  expect(decoded.originalDenomination.realm.cultivationMicro).toBe(0);
  expect(raw).toEqual(before);
});

it.each([
  ['late without numeric stamp', ['numericVersion']],
  ['late with all numeric fields removed', ['numericVersion', 'cultivationRoundProgressSec', 'cultivationRoundWork']],
  ['late without identity', ['immortalFate', 'reputation', 'equippedTitleId', 'unlockedTitleIds']],
  ['partial identity', ['reputation']],
  ['missing mandatory core field', ['caveServants']],
])('rejects %s without normalizing or spending the historical balance', (_case, removed) => {
  const raw = structuredClone(fixtures['73ab868']) as unknown as PlayerState;
  raw.realm.cultivationMicro = 57600;
  for (const key of removed) Reflect.deleteProperty(raw, key);
  const before = structuredClone(raw);
  expect(() => prepareCloudPlayerSave(deepFreeze(raw))).toThrow();
  expect(raw).toEqual(before);
});

it('the same raw balance uses the actual V1 or V2 denomination', () => {
  const genuineV1 = structuredClone(fixtures['9a9e336']) as unknown as PlayerState;
  const genuineV2 = structuredClone(fixtures['73ab868']) as unknown as PlayerState;
  genuineV1.realm.cultivationMicro = genuineV2.realm.cultivationMicro = 57600;
  expect(prepareCloudPlayerSave(genuineV1).state.realm.cultivationMicro).toBe(16588800);
  expect(prepareCloudPlayerSave(genuineV1).originalDenomination.realm.cultivationMicro).toBe(57600);
  expect(prepareCloudPlayerSave(genuineV2).state.realm.cultivationMicro).toBe(57600);
});
