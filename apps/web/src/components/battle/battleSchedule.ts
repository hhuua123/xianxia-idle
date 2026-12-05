import { BEAT_PHASES, BEAT_TIMING } from './battleClock';
import type { BattleTimeline } from './battleTimeline';

export interface BattleSchedule {
  starts: number[];
  durations: number[];
  total: number;
}

export type BeatPhase = 'idle' | 'windup' | 'approach' | 'impact' | 'return' | 'rest';
export interface PlaybackState {
  /** -1：开场前；beats.length：已结束。 */
  beatIndex: number;
  /** 当前动作进度 0–1；动作间隔与结束时为 1。 */
  progress: number;
  phase: BeatPhase;
  /** 当前应显示到第几条战报（含）。 */
  applied: number;
  /** 最近一次已落地（命中/闪避/结算）的动作。 */
  settled: number;
  done: boolean;
}

export function beatDuration(timeline: BattleTimeline, index: number, reduced: boolean) {
  const beat = timeline.beats[index];
  if (beat.kind === 'assist') return BEAT_TIMING.assist;
  if (beat.strikes) return reduced ? BEAT_TIMING.strikeReduced : BEAT_TIMING.strike;
  return reduced ? BEAT_TIMING.plainReduced : BEAT_TIMING.plain;
}

/** 以 1× 时间排出整场演出；倍速只改变时钟推进速度，不改排期。 */
export function buildSchedule(timeline: BattleTimeline, reduced: boolean): BattleSchedule {
  const starts: number[] = [], durations: number[] = [];
  let cursor: number = BEAT_TIMING.intro;
  for (let i = 0; i < timeline.beats.length; i++) {
    const duration = beatDuration(timeline, i, reduced);
    starts.push(cursor);
    durations.push(duration);
    cursor += duration + BEAT_TIMING.gap;
  }
  return { starts, durations, total: cursor };
}

const phaseOf = (strikes: boolean, p: number): BeatPhase =>
  !strikes ? (p >= 1 ? 'rest' : 'impact')
    : p < BEAT_PHASES.windup ? 'windup'
      : p < BEAT_PHASES.impact ? 'approach'
        : p < BEAT_PHASES.hold ? 'impact'
          : p < 1 ? 'return' : 'rest';

/** 纯函数：给定演出时刻，得到当前动作、阶段和应展示的战报下标。同一时刻总得到同一结果，
 * 所以改速、暂停或拖动不会重复触发命中、也不会跳过一招。 */
export function playbackAt(timeline: BattleTimeline, schedule: BattleSchedule, t: number): PlaybackState {
  const { beats, logs } = timeline;
  const last = Math.max(0, logs.length - 1);
  const opening = beats.length ? beats[0].from - 1 : last;
  if (!beats.length || t >= schedule.total)
    return { beatIndex: beats.length, progress: 1, phase: 'rest', applied: last, settled: beats.length - 1, done: true };
  if (t < schedule.starts[0])
    return { beatIndex: -1, progress: 0, phase: 'idle', applied: Math.max(0, opening), settled: -1, done: false };
  let lo = 0, hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (schedule.starts[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  const beat = beats[lo];
  const progress = Math.min(1, (t - schedule.starts[lo]) / schedule.durations[lo]);
  const castLine = beat.strikes ? BEAT_PHASES.label : 0.2;
  const hitLine = beat.strikes ? BEAT_PHASES.impact : 0.35;
  const applied = progress >= hitLine ? beat.to : progress >= castLine ? beat.castAt : beat.castAt - 1;
  return {
    beatIndex: lo,
    progress,
    phase: phaseOf(beat.strikes, progress),
    applied: Math.max(0, applied),
    settled: progress >= hitLine ? lo : lo - 1,
    done: false,
  };
}
