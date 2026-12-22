import { useEffect } from 'react';
import { useAudioSettings } from '../../stores/audioSettings';

// 留声只在摆出忘机琴时响一次。与匣中秋声同阁时，琴音后有数滴泉声。
export function useCabinetEcho(qin: boolean, spring: boolean) {
  const muted = useAudioSettings((s) => s.muted);
  useEffect(() => {
    if (!qin || muted || typeof AudioContext === 'undefined') return;
    const audio = new AudioContext();
    const start = audio.currentTime;
    const tone = (freq: number, delay: number, volume: number, decay: number, rise = 1) => {
      const oscillator = audio.createOscillator(),
        gain = audio.createGain();
      const time = start + delay;
      oscillator.frequency.setValueAtTime(freq, time);
      oscillator.frequency.exponentialRampToValueAtTime(freq * rise, time + 0.1);
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(volume, time + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.00001, time + decay);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(time);
      oscillator.stop(time + decay);
    };
    [196, 293.66, 392, 440].forEach((f, i) => {
      tone(f, i * 0.23, 0.055, 1.95);
      tone(f * 2.007, i * 0.23, 0.015, 0.49);
    });
    if (spring) [630, 870, 765, 940, 650].forEach((f, i) => tone(f, 1.3 + i * 0.32, 0.027, 0.4, 1.9));
    const stop = () => {
      if (audio.state !== 'closed') void audio.close();
    };
    const timer = window.setTimeout(stop, 3450);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [muted, qin, spring]);
}
