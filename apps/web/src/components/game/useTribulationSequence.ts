import { useEffect, useState } from 'react';
import {
  tribulationBeatTimes, TRIBULATION_ROUND_MS,
  TRIBULATION_REVEAL_DELAY_MS, TRIBULATION_RECEIPT_WAIT_MS,
} from './tribulationRitual';

export type TribulationPhase = 'gathering' | 'echo' | 'waiting';
const INITIAL = { beat: 0, verseIndex: 0, phase: 'gathering' as TribulationPhase,
  sequenceComplete: false, delayed: false };

/** One presentation clock for the real ceremony and the isolated preview. */
export function useTribulationSequence(enabled: boolean, count: number, run = 0) {
  const key = `${enabled}:${count}:${run}`;
  const [frame, setFrame] = useState({ ...INITIAL, key });
  // A new run cannot render even one frame of the preceding result or bolt.
  const current = frame.key === key ? frame : { ...INITIAL, key };
  useEffect(() => {
    setFrame({ ...INITIAL, key });
    if (!enabled) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    tribulationBeatTimes(count).forEach((ms, index) => {
      if (index > 0) timers.push(setTimeout(() => setFrame(value => value.key === key
        ? { ...value, verseIndex: index, phase: 'gathering' } : value), index * TRIBULATION_ROUND_MS));
      timers.push(setTimeout(() => setFrame(value => value.key === key
        ? { ...value, beat: index + 1, verseIndex: index, phase: 'echo' } : value), ms));
    });
    return () => timers.forEach(clearTimeout);
  }, [enabled, count, key]);

  useEffect(() => {
    if (!enabled || current.beat !== count) return;
    const timer = setTimeout(() => setFrame(value => value.key === key
      ? { ...value, sequenceComplete: true, phase: 'waiting' } : value), TRIBULATION_REVEAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [enabled, current.beat, count, key]);

  useEffect(() => {
    if (!enabled || !current.sequenceComplete) return;
    const timer = setTimeout(() => setFrame(value => value.key === key
      ? { ...value, delayed: true } : value), TRIBULATION_RECEIPT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [enabled, current.sequenceComplete, key]);
  return current;
}
