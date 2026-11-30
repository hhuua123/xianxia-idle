import type { BattleLog } from '@xianxia/shared';

function endsAction(kind: BattleLog['kind']) {
  return kind === 'start' || kind === 'end' || kind === 'companion' || kind === 'control';
}

/** In runBattle each unit acts at most once per round, before the companions act. */
export function activeArenaSlot(
  logs: readonly BattleLog[],
  index: number,
  playerId: string,
): number | null {
  const event = logs[index];
  if (!event || event.actor !== playerId || endsAction(event.kind)) return null;

  for (let cursor = index; cursor >= 0; cursor--) {
    const log = logs[cursor];
    if (log.round !== event.round || log.actor !== playerId || endsAction(log.kind))
      break;
    if (log.kind === 'cast') return log.cast?.slotIndex ?? null;
  }
  return null;
}
