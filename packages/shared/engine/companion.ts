import type { PlayerState } from '../types/player';
import { CRAFTING_CONFIG, getCompanionDef, levelFromExperience } from './craftingConfig';
import { validLoadoutState } from './skill';
import { clonePlayerState } from './state';
import { removeItem } from './inventory';
import { REALMS } from './config';
import { rejectAction, succeedAction } from './action';
export function hatchOrContractCompanion(state: PlayerState, itemInstanceId: number) {
  if (state.petSystemVersion === 2) return rejectAction(state, 'legacy_pet_retired');
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_crafting_state');
  const item = state.inventory.find((i) => i.instanceId === itemInstanceId),
    cfg = item && CRAFTING_CONFIG.companions.find((c) => c.contractItemId === item.itemId);
  if (!cfg) return rejectAction(state, 'not_companion_contract');
  if (state.companions.owned.some((c) => c.id === cfg.id))
    return rejectAction(state, 'companion_already_owned');
  const removed = removeItem(state, itemInstanceId, 1);
  if (!removed.ok) return removed;
  removed.nextState.companions.owned.push({
    id: cfg.id,
    level: 1,
    experience: 0,
    friendship: 0,
  });
  return succeedAction(removed.nextState, { companionId: cfg.id });
}
export function setActiveCompanions(state: PlayerState, companionIds: string[]) {
  if (state.petSystemVersion === 2) return rejectAction(state, 'legacy_pet_retired');
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_crafting_state');
  if (
    !Array.isArray(companionIds) ||
    new Set(companionIds).size !== companionIds.length ||
    companionIds.length > CRAFTING_CONFIG.companionCapacity[state.realm.realmId] ||
    companionIds.some((id) => !state.companions.owned.some((c) => c.id === id))
  )
    return rejectAction(state, 'invalid_companion_order');
  const next = clonePlayerState(state);
  next.companions.activeIds = [...companionIds];
  return succeedAction(next, { companionIds: [...companionIds] });
}
export function feedPillToCompanion(
  state: PlayerState,
  companionId: string,
  pillInstanceId: number,
) {
  if (state.petSystemVersion === 2) return rejectAction(state, 'legacy_pet_retired');
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_crafting_state');
  const companion = state.companions.owned.find((c) => c.id === companionId),
    item = state.inventory.find((i) => i.instanceId === pillInstanceId),
    feed = item && CRAFTING_CONFIG.pillFeed.find((p) => p.itemId === item.itemId);
  if (!companion || !getCompanionDef(companionId))
    return rejectAction(state, 'companion_missing');
  if (!feed) return rejectAction(state, 'not_feed_pill');
  if (
    REALMS.findIndex((r) => r.id === state.realm.realmId) <=
    REALMS.findIndex((r) => r.id === feed.expiresAfterRealm)
  )
    return rejectAction(state, 'pill_not_outdated');
  if (
    companion.level >= CRAFTING_CONFIG.companionExperienceThresholds.length &&
    companion.friendship >= CRAFTING_CONFIG.friendshipMax
  )
    return rejectAction(state, 'companion_maxed');
  if (!Number.isSafeInteger(companion.experience + feed.experience))
    return rejectAction(state, 'resource_overflow');
  const removed = removeItem(state, pillInstanceId, 1);
  if (!removed.ok) return removed;
  const next = removed.nextState.companions.owned.find((c) => c.id === companionId)!;
  next.experience += feed.experience;
  next.friendship = Math.min(CRAFTING_CONFIG.friendshipMax, next.friendship + feed.friendship);
  next.level = levelFromExperience(
    next.experience,
    CRAFTING_CONFIG.companionExperienceThresholds,
  );
  return succeedAction(removed.nextState, {
    companionId,
    experience: feed.experience,
    friendship: next.friendship,
    level: next.level,
  });
}
