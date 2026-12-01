import type { PlayerState } from '../types/player';
import { CRAFTING_CONFIG } from './craftingConfig';

export const CULTIVATION_SOURCE_PAUSED = 'cultivation_source_paused';

export function isInsightPillPaused(state: Pick<PlayerState, 'numericVersion'>, itemId: string) {
  return state.numericVersion === 3 &&
    (itemId === 'insight_pill' || itemId === `insight_pill${CRAFTING_CONFIG.patternedSuffix}`);
}
