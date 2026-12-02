import legacy from './legacy-saves.json';
import type { PlayerState } from '../../../types/player';

export function legacyDenominationCases() {
  const v2 = structuredClone(legacy.fullPoolLockedBooks) as PlayerState;
  v2.realm.cultivationMicro = 57_600;
  const withoutVersion = structuredClone(v2);
  Reflect.deleteProperty(withoutVersion, 'numericVersion');
  const withoutIdentity = structuredClone(v2);
  for (const key of ['immortalFate', 'reputation', 'equippedTitleId', 'unlockedTitleIds'])
    Reflect.deleteProperty(withoutIdentity, key);
  return { v2, withoutVersion, withoutIdentity };
}
