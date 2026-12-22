import { useEffect, useRef } from 'react';
import { useAudioSettings } from '../../stores/audioSettings';

export type FishingSound = 'cast' | 'nibble' | 'bite' | 'king' | 'dash' | 'power' | 'land' | 'perfect' | 'lose';
/** 每个音：起始频率、结束频率、延迟秒、时长秒、音量。 */
const NOTES: Record<FishingSound, number[][]> = {
  cast: [[900, 320, 0, 0.18, 0.03], [420, 160, 0.72, 0.16, 0.06]],
  nibble: [[620, 760, 0, 0.07, 0.03]],
  bite: [[520, 130, 0, 0.26, 0.11], [260, 90, 0.05, 0.3, 0.07]],
  king: [[520, 90, 0, 0.4, 0.12], [98, 98, 0.05, 1.1, 0.12], [147, 147, 0.3, 1.1, 0.08]],
  dash: [[240, 560, 0, 0.16, 0.05]],
  power: [[392, 392, 0, 0.5, 0.05], [587, 587, 0.09, 0.6, 0.05]],
  land: [[392, 392, 0, 0.6, 0.05], [494, 494, 0.12, 0.6, 0.05], [587, 587, 0.24, 0.9, 0.05]],
  perfect: [[392, 392, 0, 0.6, 0.05], [587, 587, 0.12, 0.6, 0.05], [784, 784, 0.24, 1.1, 0.055], [1175, 1175, 0.4, 1.1, 0.025]],
  lose: [[330, 196, 0, 0.45, 0.05]],
};

/** 垂钓的短音效，跟随全局静音。 */
export function useFishingSound() {
  const muted = useAudioSettings(s => s.muted), audio = useRef<AudioContext | null>(null);
  useEffect(() => () => { void audio.current?.close(); audio.current = null; }, []);
  return (name: FishingSound) => {
    if (muted || typeof AudioContext === 'undefined') return;
    const ctx = audio.current ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    for (const [from, to, delay, length, volume] of NOTES[name]) {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), at = ctx.currentTime + delay;
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(to, at + length);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + length);
    }
  };
}
