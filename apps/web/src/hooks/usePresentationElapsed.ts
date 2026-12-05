import { useEffect, useState } from 'react';
import { useGameStore } from '../stores/gameStore';
import { syncClient } from '../services/syncClient';

/** Display-only interpolation. Never settles resources or sends requests. */
export function usePresentationElapsed() {
  const clock = useGameStore(s => s.clockAtMs);
  const scale = useGameStore(s => s.debugTimeScale);
  const [now, setNow] = useState(() => syncClient.now());
  useEffect(() => {
    let frame = 0;
    const sample = () => {
      setNow(syncClient.now());
      frame = requestAnimationFrame(sample);
    };
    const resume = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) sample();
    };
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', resume);
    };
  }, []);
  return clock > 0 ? Math.max(0, now - clock) *
    (import.meta.env.DEV && !syncClient.isOnline() ? scale : 1) : 0;
}
