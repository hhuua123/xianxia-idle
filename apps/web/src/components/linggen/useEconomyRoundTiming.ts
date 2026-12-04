import { useEffect, useState } from 'react';
import { getEconomyRoundTiming } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';

export function useEconomyRoundTiming() {
  const player = useGameStore(s => s.player);
  const clock = useGameStore(s => s.clockAtMs);
  const [now,setNow] = useState(() => syncClient.now());
  useEffect(() => {
    const sample = () => setNow(syncClient.now());
    sample();
    const timer = window.setInterval(sample,250);
    return () => window.clearInterval(timer);
  },[]);
  return getEconomyRoundTiming(player,now-clock);
}
