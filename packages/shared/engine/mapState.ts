import { GUIDE_MODULES, TIANCHUAN } from './guide';
import progression from '../config/progression.json';
import type { PlayerState } from '../types/player';
import { SECRET_REALM_IDS, MUD_ROOM_IDS } from '../types/map';
import {
  getMapNodeConfig,
  getSecretRealmConfig,
  getSecretEncounter,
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
function validSeen(seen: unknown, realmId: string) {
  const cfg = getSecretRealmConfig(realmId)!;
  return Array.isArray(seen) && new Set(seen).size === seen.length && seen.length <= cfg.encounters.length &&
    seen.every((id) => cfg.encounters.some((e) => e.id === id));
}
function validChain(c: unknown) {
  if (!c || typeof c !== 'object') return false;
  const { step, closed, ...rest } = c as { step: unknown; closed?: unknown };
  return Object.keys(rest).length === 0 && Number.isSafeInteger(step) && (step as number) >= 0 &&
    (step as number) <= 3 && (closed === undefined || closed === true) && !(closed && step === 3);
}
export function validMapState(state: PlayerState): boolean {
  try {
    const m = state.mapProgress;
    if (
      !validStaminaState(state.stamina) ||
      !m ||
      !m.realms ||
      (m.tianchuanCleared !== undefined && (!Number.isInteger(m.tianchuanCleared) || m.tianchuanCleared < 0 || m.tianchuanCleared > TIANCHUAN.stages.length)) ||
      (m.lessons !== undefined && (!Array.isArray(m.lessons) || new Set(m.lessons).size !== m.lessons.length || m.lessons.some(id => !GUIDE_MODULES.includes(id)))) ||
      (m.expeditionRulesVersion !== undefined && m.expeditionRulesVersion !== 2) ||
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
      (m.dailySweepsByRealm!==undefined&&(!m.dailySweepsByRealm||typeof m.dailySweepsByRealm!=='object'||Array.isArray(m.dailySweepsByRealm)||Object.entries(m.dailySweepsByRealm).some(([id,n])=>!getSecretRealmConfig(id)||!Number.isSafeInteger(n)||n<0||n>progression.mapSweepDailyLimit))) ||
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
        (p.restSteps !== undefined && (!Array.isArray(p.restSteps) ||
          p.restSteps.length > MAP_CONFIG.milestones.length ||
          p.restSteps.some(step => !Number.isSafeInteger(step) || step < 2 || step >= MAP_CONFIG.explorationMax ||
            MAP_CONFIG.milestones.includes(step) || MAP_CONFIG.milestones.includes(step - 1)) ||
          new Set(p.restSteps.map(step => MAP_CONFIG.milestones.findIndex(end => step < end))).size !== p.restSteps.length)) ||
        (p.condition !== undefined && !validCondition(p.condition, p.bossDefeated)) ||
        (p.seenEncounters !== undefined && !validSeen(p.seenEncounters, id)) ||
        (p.chain !== undefined && !validChain(p.chain)) ||
        (p.encountersByStage !== undefined && (!Array.isArray(p.encountersByStage) ||
          p.encountersByStage.length !== 3 || p.encountersByStage.some(n =>
            !Number.isSafeInteger(n) || n < 0 || n > MAP_CONFIG.expedition.encounterLimitPerStage)))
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
        !getSecretEncounter(p.realmId, p.encounterId) ||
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
