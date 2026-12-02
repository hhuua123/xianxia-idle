import { MAP_START_NODE_ID, SECRET_REALM_IDS } from '../types/map';
import type { PlayerState } from '../types/player';

const legacyIds = ['qingshilin', 'baiyushan', 'zixiaodi', 'moyingu', 'jieyuan'];
export const hasLegacyRealmSet = (realms: object) =>
  Object.keys(realms).length === legacyIds.length && legacyIds.every((id) => Object.hasOwn(realms, id));

/** Keep existing progress and encounters. Saves made before daily tracking start with no counted runs. */
export function migrateMapProgress(state: PlayerState): PlayerState {
  const map = state.mapProgress;
  if (!map?.realms) return state;
  if (map.currentMapNodeId !== undefined) {
    if (map.dailyRunsByRealm !== undefined && map.visitedRealmIds !== undefined)
      return state;
    return {
      ...state,
      mapProgress: {
        ...map,
        dailyRunsByRealm: map.dailyRunsByRealm === undefined ? {} : map.dailyRunsByRealm,
        visitedRealmIds:
          map.visitedRealmIds === undefined
            ? SECRET_REALM_IDS.filter(
                (id) =>
                  map.currentMapNodeId === id || (map.realms[id]?.exploration ?? 0) > 0,
              )
            : map.visitedRealmIds,
      },
    };
  }
  if (!hasLegacyRealmSet(map.realms))
    return state;
  const realms = { ...map.realms };
  for (const id of SECRET_REALM_IDS)
    realms[id] ??= { exploration: 0, claimedMilestones: [], bossDefeated: false };
  return {
    ...state,
    mapProgress: {
      ...map,
      realms,
      currentMapNodeId: MAP_START_NODE_ID,
      dailyRunsByRealm: map.dailyRunsByRealm === undefined ? {} : map.dailyRunsByRealm,
      visitedRealmIds:
        map.visitedRealmIds === undefined
          ? SECRET_REALM_IDS.filter((id) => realms[id].exploration > 0)
          : map.visitedRealmIds,
    },
  };
}
