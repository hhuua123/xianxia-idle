import { useSyncExternalStore } from 'react';
import { SKILL_CONFIG } from '@xianxia/shared';

/** 本机观战偏好：只存在浏览器本地，不进云存档、不上传同步动作。 */
export const BATTLE_RATES: readonly number[] = SKILL_CONFIG.battle.speeds;
export const BATTLE_RATE_KEY = 'xianxia.battle.playbackRate';
export const BATTLE_MOTION_KEY = 'xianxia.battle.motion';
export type BattleMotionPref = 'system' | 'full' | 'reduced';
const MOTIONS: readonly BattleMotionPref[] = ['system', 'full', 'reduced'];

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const memory: { rate?: number; motion?: BattleMotionPref } = {};

function read(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* 偏好存取失败时仅本次会话生效 */ }
}

/** 无有效偏好或旧值损坏时回退 1×。 */
export function readBattleRate(): number {
  if (memory.rate !== undefined) return memory.rate;
  const saved = Number(read(BATTLE_RATE_KEY));
  return BATTLE_RATES.includes(saved) ? saved : 1;
}
export function setBattleRate(rate: number) {
  if (!BATTLE_RATES.includes(rate)) return;
  memory.rate = rate;
  write(BATTLE_RATE_KEY, String(rate));
  emit();
}
export function readBattleMotion(): BattleMotionPref {
  if (memory.motion) return memory.motion;
  const saved = read(BATTLE_MOTION_KEY) as BattleMotionPref | null;
  return saved && MOTIONS.includes(saved) ? saved : 'system';
}
export function setBattleMotion(motion: BattleMotionPref) {
  if (!MOTIONS.includes(motion)) return;
  memory.motion = motion;
  write(BATTLE_MOTION_KEY, motion);
  emit();
}
const systemReduced = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 实际是否减少位移动效：设置优先，否则跟随系统。 */
export function battleMotionReduced(pref = readBattleMotion()) {
  return pref === 'reduced' || (pref === 'system' && systemReduced());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  media?.addEventListener?.('change', fn);
  return () => {
    listeners.delete(fn);
    media?.removeEventListener?.('change', fn);
  };
}
export function useBattleRate() {
  return useSyncExternalStore(subscribe, readBattleRate, () => 1);
}
export function useBattleMotion() {
  const pref = useSyncExternalStore(subscribe, readBattleMotion, () => 'system' as const);
  const reduced = useSyncExternalStore(subscribe, () => battleMotionReduced(pref), () => false);
  return { pref, reduced };
}
