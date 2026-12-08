import { MAP_START_NODE_ID, SECRET_REALM_IDS } from '../types/map';
import type { PlayerState } from '../types/player';

const legacyIds = ['qingshilin', 'baiyushan', 'zixiaodi', 'moyingu', 'jieyuan'];
export const hasLegacyRealmSet = (realms: object) =>
  Object.keys(realms).length === legacyIds.length && legacyIds.every((id) => Object.hasOwn(realms, id));

/** Keep existing progress and encounters. Saves made before daily tracking start with no counted runs. */
function migrateAtlasProgress(state: PlayerState): PlayerState {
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

/** One-time 50 → 30 conversion. Claimed chests remain claimed; never grants new rewards. */
export function migrateExpeditionProgress(prepared: PlayerState): PlayerState {
  const map = prepared.mapProgress;
  if (!map?.realms || map.expeditionRulesVersion === 2) return prepared;
  const convert = (n: number) => n <= 15 ? Math.floor(n * 10 / 15)
    : n <= 30 ? 10 + Math.floor((n - 15) * 10 / 15) : 20 + Math.floor((n - 30) / 2);
  const realms = {...map.realms};
  for (const id of Object.keys(realms) as (keyof typeof realms)[]) {
    const p = realms[id];
    if (!p || !Number.isSafeInteger(p.exploration) || p.exploration < 0 || p.exploration > 50 ||
      !Array.isArray(p.claimedMilestones) || p.claimedMilestones.some(m => ![15,30,50].includes(m))) return prepared;
    realms[id] = {...p, exploration: p.exploration > 0 ? Math.max(1,convert(p.exploration)) : 0,
      claimedMilestones: p.claimedMilestones.map(m => ({15:10,30:20,50:30})[m as 15|30|50])};
  }
  return {...prepared,mapProgress:{...map,expeditionRulesVersion:2,realms}};
}

export function migrateMapProgress(state: PlayerState): PlayerState {
  return migrateExpeditionProgress(migrateAtlasProgress(state));
}
