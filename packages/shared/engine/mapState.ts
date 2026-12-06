import type { PlayerState } from '../types/player';
import { SECRET_REALM_IDS, MUD_ROOM_IDS } from '../types/map';
import {
  getMapNodeConfig,
  getSecretRealmConfig,
  MAP_CONFIG,
  MAX_MAP_ACTION_NONCE,
} from './mapConfig';
import { validStaminaState } from './stamina';
const bp = (n: unknown, min: number) =>
  Number.isSafeInteger(n) && (n as number) >= min && (n as number) <= 10000;
function validCondition(c: unknown, cleared: boolean) {
  if (cleared || !c || typeof c !== 'object' || Object.keys(c).sort().join('/') !== 'healthBp/spiritBp')
    return false;
  const { healthBp, spiritBp } = c as { healthBp: unknown; spiritBp: unknown };
  return bp(healthBp, 1) && bp(spiritBp, 0) && !(healthBp === 10000 && spiritBp === 10000);
}
export function validMapState(state: PlayerState): boolean {
  try {
    const m = state.mapProgress;
    if (
      !validStaminaState(state.stamina) ||
      !m ||
      !m.realms ||
      Object.keys(m.realms).sort().join('/') !== [...SECRET_REALM_IDS].sort().join('/') ||
      !getMapNodeConfig(m.currentMapNodeId) ||
      !m.dailyRunsByRealm ||
      typeof m.dailyRunsByRealm !== 'object' ||
      Array.isArray(m.dailyRunsByRealm) ||
      Object.entries(m.dailyRunsByRealm).some(
        ([id, times]) =>
          !getSecretRealmConfig(id) ||
          !Number.isSafeInteger(times) ||
          times < 0 ||
          times > MAP_CONFIG.dailyRunLimit,
      ) ||
      !Array.isArray(m.visitedRealmIds) ||
      new Set(m.visitedRealmIds).size !== m.visitedRealmIds.length ||
      m.visitedRealmIds.some((id) => !getSecretRealmConfig(id)) ||
      !MUD_ROOM_IDS.includes(m.currentRoomId) ||
      !Number.isSafeInteger(m.actionNonce) ||
      m.actionNonce < 0 ||
      m.actionNonce > MAX_MAP_ACTION_NONCE
    )
      return false;
    for (const id of SECRET_REALM_IDS) {
      const p = m.realms[id];
      if (
        !p ||
        !Number.isSafeInteger(p.exploration) ||
        p.exploration < 0 ||
        p.exploration > MAP_CONFIG.explorationMax ||
        typeof p.bossDefeated !== 'boolean' ||
        (p.bossDefeated && p.exploration !== MAP_CONFIG.explorationMax) ||
        !Array.isArray(p.claimedMilestones) ||
        new Set(p.claimedMilestones).size !== p.claimedMilestones.length ||
        p.claimedMilestones.some(
          (n) =>
            !MAP_CONFIG.milestones.includes(n) ||
            n > p.exploration ||
            (n === MAP_CONFIG.explorationMax && !p.bossDefeated),
        ) ||
        (p.condition !== undefined && !validCondition(p.condition, p.bossDefeated))
      )
        return false;
    }
    const p = m.pendingSecretEncounter;
    if (
      p !== null &&
      (!p ||
        !Number.isSafeInteger(p.instanceId) ||
        p.instanceId < 1 ||
        p.instanceId > m.actionNonce ||
        !getSecretRealmConfig(p.realmId)?.encounters.some((e) => e.id === p.encounterId) ||
        m.realms[p.realmId].exploration < 1)
    )
      return false;
    return [m.wandererGiftDay, m.wandererTradeDay].every(
      (n) => Number.isSafeInteger(n) && n >= -1 && n <= state.stamina.lastResetDayKey,
    );
  } catch {
    return false;
  }
}
