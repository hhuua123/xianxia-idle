import raw from '../config/spiritEyes.json';
import type { PlayerState } from '../types/player';
import { deepFreeze } from './configValidate';

export const SPIRIT_POOL = deepFreeze(raw);
export type EyeId = keyof typeof raw.eyes;
export const eyeIds = Object.keys(raw.eyes) as EyeId[];
export function eyeValue(p: PlayerState, id: EyeId) {
  return SPIRIT_POOL.eyes[id].values[(p.spiritEyes?.levels[id] ?? 0) - 1] ?? 0;
}
export const MARKET_INJURY_MESSAGE = '重伤未愈，暂时无法进入坊市';
export const injuryMs = (p: PlayerState) => p.spiritEyes?.remainingMs ?? 0;
