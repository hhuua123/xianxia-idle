import { wholeCultivationMicro } from './numeric';
import { getRealmConfig } from './config';
import { expPerLayerMicro } from './precision';
import { clonePlayerState } from './state';
import rules from '../config/titles.json';
import type { PlayerState } from '../types/player';
/** The manual realm breakthrough threshold is one expPerLayer at the final layer. */
export function getCultivationStorageCap(state: Pick<PlayerState, 'realm'>): number {
  return (
    expPerLayerMicro(getRealmConfig(state.realm.realmId)) * rules.cultivationStorageMultiplier
  );
}
/** Shared pure reward exit. Advance small layers before applying the storage cap. */
export function grantCultivation(state: PlayerState, gain: number) {
  if (!Number.isSafeInteger(gain) || gain < 0)
    throw new Error('Invalid cultivation reward');
  gain = wholeCultivationMicro(gain);
  const next = clonePlayerState(state),
    cfg = getRealmConfig(state.realm.realmId),
    perLayer = expPerLayerMicro(cfg),
    cap = getCultivationStorageCap(state);
  next.realm.cultivationMicro = Math.min(next.realm.cultivationMicro, cap);
  const admitted = Math.min(
    gain,
    (cfg.layersPerPeriod - next.realm.layer) * perLayer + cap - next.realm.cultivationMicro,
  );
  next.realm.cultivationMicro += admitted;
  let layersAdvanced = 0;
  while (next.realm.layer < cfg.layersPerPeriod && next.realm.cultivationMicro >= perLayer) {
    next.realm.cultivationMicro -= perLayer;
    next.realm.layer++;
    layersAdvanced++;
  }
  return { nextState: next, cultivationGainedMicro: admitted, layersAdvanced };
}
