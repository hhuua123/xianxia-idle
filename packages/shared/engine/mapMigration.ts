import { MAP_START_NODE_ID, SECRET_REALM_IDS } from '../types/map';
import type { PlayerState } from '../types/player';

const legacyIds = ['qingshilin', 'baiyushan', 'zixiaodi', 'moyingu', 'jieyuan'];

/** Preserve existing completion, chests, encounters and nonces for the five original IDs. */
export function migrateMapProgress(state: PlayerState): PlayerState {
  const map = state.mapProgress;
  if (!map || map.currentMapNodeId !== undefined || !map.realms) return state;
  const ids = Object.keys(map.realms);
  if (ids.length !== legacyIds.length || !legacyIds.every((id) => ids.includes(id)))
    return state;
  const realms = { ...map.realms };
  for (const id of SECRET_REALM_IDS)
    realms[id] ??= { exploration: 0, claimedMilestones: [], bossDefeated: false };
  return {
    ...state,
    mapProgress: { ...map, realms, currentMapNodeId: MAP_START_NODE_ID },
  };
}
