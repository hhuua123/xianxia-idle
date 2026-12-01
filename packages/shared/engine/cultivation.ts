import { legacyCultivationAmount } from './cultivationMoney';
import { wholeCultivationMicro } from './numeric';
import { getLegacyRealmConfig } from './config';
import { expPerLayerMicro } from './precision';
import { clonePlayerState } from './state';
import rules from '../config/titles.json';
import type { PlayerState } from '../types/player';
/** The manual realm breakthrough threshold is one expPerLayer at the final layer. */
export function getCultivationStorageCap(state: Pick<PlayerState, 'realm'>): number {
  return (
    expPerLayerMicro(getLegacyRealmConfig(state.realm.realmId)) * rules.cultivationStorageMultiplier
  );
}
/** Shared pure reward exit. Advance small layers before applying the storage cap. */
export function grantCultivation(state: PlayerState, gain: number) {
  if (state.numericVersion === 3) throw new Error('Legacy cultivation reward unavailable');
  if (!Number.isSafeInteger(gain) || gain < 0)
    throw new Error('Invalid cultivation reward');
  gain = wholeCultivationMicro(gain);
  const next = clonePlayerState(state),
    cfg = getLegacyRealmConfig(state.realm.realmId),
    perLayer = expPerLayerMicro(cfg),
    cap = getCultivationStorageCap(state);
  let balance = Math.min(legacyCultivationAmount(next.realm.cultivationMicro), cap);
  const admitted = Math.min(gain, (cfg.layersPerPeriod - next.realm.layer) * perLayer + cap - balance);
  balance += admitted;
  let layersAdvanced = 0;
  while (next.realm.layer < cfg.layersPerPeriod && balance >= perLayer) {
    balance -= perLayer;
    next.realm.layer++;
    layersAdvanced++;
  }
  next.realm.cultivationMicro = balance;
  return { nextState: next, cultivationGainedMicro: admitted, layersAdvanced };
}
