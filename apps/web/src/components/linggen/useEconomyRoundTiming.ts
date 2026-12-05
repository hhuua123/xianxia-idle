import { getEconomyRoundTiming } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { usePresentationElapsed } from '../../hooks/usePresentationElapsed';

export function useEconomyRoundTiming() {
  const player = useGameStore(s => s.player);
  const elapsed = usePresentationElapsed();
  return getEconomyRoundTiming(player, elapsed);
}
