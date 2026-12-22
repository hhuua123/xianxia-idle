import { RENOWN_RANKS } from '../config/renown';
import { hasTitle } from './renown';
import { deepFreeze } from './configValidate';
import config from '../config/titles.json';
import fishing from '../config/fishing.json';
import { TRIAL_CONFIG } from './trialConfig';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction } from './action';
import type { PlayerState } from '../types/player';
export const TITLE_CONFIG = deepFreeze(config);
export const TITLES = deepFreeze([
  ...config.entries,
  ...TRIAL_CONFIG.arena.projections.map((e) => ({
    id: e.legacyTitle,
    name: e.legacyTitle,
    description: '川国论剑首胜见证。',
    passiveEffects: [],
    activeEffects: [],
  })),
  ...TRIAL_CONFIG.arena.stages.map(stage => ({
    id: stage.title,
    name: stage.title,
    description: `在对应境界取得六派论剑全胜。佩戴后每轮修为 +${stage.perRound}。`,
    passiveEffects: [],
    activeEffects: [{ kind: 'cultivationPerRound', amount: stage.perRound }],
  })),
  ...fishing.spots.flatMap(s => [[s.title, `集齐${s.name}鱼谱。`], [s.kingTitle, `集齐${s.name}十种鱼王。`]])
    .map(([title, description]) => ({ id: title, name: title, description, passiveEffects: [], activeEffects: [] })),
  ...RENOWN_RANKS.slice(1).map(r=>({id:r.title,name:r.title,description:'川国声望 '+r.at+' · '+r.benefit,passiveEffects:[],activeEffects:[]})),
]);
export function equipTitle(state: PlayerState, titleId: string) {
  if (!TITLES.some((t) => t.id === titleId)) return rejectAction(state, 'unknown_title');
  if (!hasTitle(state,titleId)) return rejectAction(state, 'title_locked');
  const next = clonePlayerState(state);
  if (!next.unlockedTitleIds.includes(titleId)) next.unlockedTitleIds.push(titleId);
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
    state.unlockedTitleIds.every((id) => TITLES.some((t) => t.id === id) && hasTitle(state,id)) &&
    state.unlockedTitleIds.includes(state.equippedTitleId)
  );
}
