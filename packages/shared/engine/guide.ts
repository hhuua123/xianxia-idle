import type { PlayerState } from '../types/player';
import { realmMeets } from './sect';
import { spiritRootTestBlocker } from './spiritRoot';
import { rejectAction, succeedAction } from './action';
import city from '../config/tianchuan.json';

export const TIANCHUAN = city;
export const GUIDE_MODULES = ['roots','skills','inventory','bag','cave','market','map','sect','beasts','friends'] as const;
export type GuideModule = typeof GUIDE_MODULES[number];
export function hasFirstFriend(p: PlayerState) {
  return p.mapProgress.tianchuanCleared === city.stages.length;
}
export function availableLessons(p: PlayerState) {
  if (!spiritRootTestBlocker(p)) return [];
  return GUIDE_MODULES.filter(id => {
    if (id === 'sect' || id === 'beasts') return realmMeets(p, 'qi');
    if (id === 'friends') return hasFirstFriend(p);
    return true;
  });
}
export function nextLesson(p: PlayerState) {
  return availableLessons(p).find(id => !p.mapProgress.lessons?.includes(id));
}
export function learnModule(p: PlayerState, id: string) {
  const next = nextLesson(p);
  if (!next || id !== next) return rejectAction(p, 'lesson_unavailable');
  return succeedAction({ ...p, mapProgress: { ...p.mapProgress, lessons: [...(p.mapProgress.lessons ?? []), next] } }, { module: next });
}

export function moduleUnlocked(p: PlayerState, id: string) {
  if(id==='friends'&&realmMeets(p,'foundation'))return true;
  const module = GUIDE_MODULES.find(key => key === id);
  return !module || (!!p.mapProgress.lessons?.includes(module) && availableLessons(p).includes(module));
}
