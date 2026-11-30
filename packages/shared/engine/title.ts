import { deepFreeze } from './configValidate';
import config from '../config/titles.json';
import { TRIAL_CONFIG } from './trialConfig';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction } from './action';
import type { PlayerState } from '../types/player';
export const TITLE_CONFIG = deepFreeze(config);
export const TITLES = deepFreeze([
  ...config.entries,
  ...TRIAL_CONFIG.arena.projections.map((e) => ({
    id: e.title,
    name: e.title,
    description: '川国论剑首胜见证。',
    passiveEffects: [],
    activeEffects: [],
  })),
]);
export function equipTitle(state: PlayerState, titleId: string) {
  if (!TITLES.some((t) => t.id === titleId)) return rejectAction(state, 'unknown_title');
  if (!state.unlockedTitleIds.includes(titleId)) return rejectAction(state, 'title_locked');
  const next = clonePlayerState(state);
  next.equippedTitleId = titleId;
  return succeedAction(next, { titleId });
}
export function validIdentityState(state: PlayerState) {
  return (
    Number.isSafeInteger(state.immortalFate) &&
    state.immortalFate >= 0 &&
    Number.isSafeInteger(state.reputation) &&
    state.reputation >= 0 &&
    Array.isArray(state.unlockedTitleIds) &&
    new Set(state.unlockedTitleIds).size === state.unlockedTitleIds.length &&
    state.unlockedTitleIds.every((id) => TITLES.some((t) => t.id === id)) &&
    state.unlockedTitleIds.includes(state.equippedTitleId)
  );
}
