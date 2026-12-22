import { describe, expect, it } from 'vitest';
import { renderLoop } from '../music/score';

describe('川国三调', () => {
  it.each([
    ['quiet', 80],
    ['travel', 60],
    ['battle', 48],
  ] as const)(
    '%s 双声道一整轮，首尾衔接并保留混音余量',
    (track, seconds) => {
      const { left, right, sr } = renderLoop(track);
      for (const samples of [left, right]) {
        expect(samples.length).toBe(seconds * sr);
        let power = 0,
          peak = 0;
        for (let i = 0; i < samples.length; i++) {
          power += samples[i] ** 2;
          peak = Math.max(peak, Math.abs(samples[i]));
        }
        expect(peak).toBeLessThan(0.9);
        expect(Math.sqrt(power / samples.length)).toBeGreaterThan(0.06);
        expect(Math.abs(samples[0] - samples[samples.length - 1])).toBeLessThan(0.04);
      }
    },
    15000,
  );
});
