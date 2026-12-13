import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';
import { adjacent, goal, TRAVEL, type Puzzle, type Wave } from '@xianxia/shared';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
type Motion = {
  puzzle: Puzzle;
  duration: number;
} & (
  | { phase: 'reveal' | 'cover' | 'increment'; cell: number }
  | { phase: 'gather' | 'roll' | 'merge' | 'fall'; wave: Wave }
);

// Only replay the confirmed groups and refills. Never draw new numbers in the renderer.
function numberFrames(p: Puzzle, cell: number, waves: Wave[]): Motion[] {
  if (reducedMotion()) return [];
  const frames: Motion[] = [];
  let current = { ...p, board: [...p.board], merges: 0, shuffle: false };
  if (p.game === 0) {
    current.energy--;
    current.board[cell]++;
    if (!waves.length && (current.energy === 0 || current.board[cell] >= goal(current))) {
      return [{ phase: 'increment', puzzle: current, cell, duration: 360 }];
    }
  }
  for (const wave of waves) {
    frames.push({ puzzle: current, wave, phase: p.game ? 'roll' : 'gather', duration: p.game ? 560 : 480 });
    const board = [...current.board];
    wave.groups.forEach((group, j) => {
      const anchor = wave.anchors[j];
      for (const k of group) if (k !== anchor) board[k] = 0;
      board[anchor]++;
    });
    current = { ...current, energy: wave.energy, merges: current.merges + wave.groups.length, board };
    frames.push({ puzzle: current, wave, phase: 'merge', duration: 200 });
    current = { ...current, board: wave.board };
    frames.push({ puzzle: current, wave, phase: 'fall', duration: 560 });
  }
  return frames;
}

// Keep the last move visible even if settlement has already closed the puzzle.
export function usePuzzleMotion() {
  const [queue, setQueue] = useState<Motion[]>([]);
  const motion = queue.at(0);
  useLayoutEffect(() => {
    if (!motion) return;
    const timer = window.setTimeout(() => setQueue((q) => q.slice(1)), motion.duration);
    return () => clearTimeout(timer);
  }, [motion]);
  const replay = useCallback((p: Puzzle, cell: number, waves: Wave[]) => {
    setQueue(numberFrames(p, cell, waves));
  }, []);
  function reveal(puzzle: Puzzle, cell: number) {
    setQueue([
      { phase: 'reveal', puzzle, cell, duration: TRAVEL.memoryRevealMs },
      { phase: 'cover', puzzle, cell, duration: TRAVEL.memoryCoverMs },
    ]);
  }
  return { motion, replay, reveal, stop: () => setQueue([]) };
}

// Walk outward from the anchor. Reversing each route sends every digit back along
// connected grid edges, including groups that turn a corner.
function routes(group: number[], anchor: number) {
  const paths = new Map<number, number[]>([[anchor, [anchor]]]);
  for (const [i, path] of paths) {
    for (const k of adjacent(i)) {
      if (group.includes(k) && !paths.has(k)) paths.set(k, [k, ...path]);
    }
  }
  paths.delete(anchor);
  return paths;
}

function moveDigits(nodes: HTMLElement[], m: Motion) {
  if (!('wave' in m) || m.phase === 'merge') return;
  const animations: Animation[] = [];
  function play(i: number, frames: Keyframe[], easing = 'ease-in-out') {
    animations.push(nodes[i].animate(frames, { duration: m.duration, easing, fill: 'both' }));
  }
  const { wave } = m;
  if (m.phase === 'fall') {
    const holes = new Set(wave.groups.flat().filter((k) => !wave.anchors.includes(k)));
    for (let col = 0; col < 5; col++) {
      const from = Array.from({ length: 5 }, (_, j) => col + 5 * j).filter((k) => !holes.has(k));
      const added = 5 - from.length;
      for (let j = 0; j < 5; j++) {
        const target = col + 5 * j;
        const dy =
          j < added
            ? -added * (nodes[5].offsetTop - nodes[0].offsetTop)
            : nodes[from[j - added]].offsetTop - nodes[target].offsetTop;
        if (dy < 0)
          play(
            target,
            [
              { transform: `translateY(${dy}px)`, easing: 'cubic-bezier(.35,0,.65,.5)' },
              { transform: 'translateY(3%)', offset: 0.82, easing: 'ease-out' },
              { transform: 'translateY(0)' },
            ],
            'linear',
          );
      }
    }
  } else {
    wave.groups.forEach((group, j) => {
      const anchor = wave.anchors[j];
      for (const [i, path] of routes(group, anchor)) {
        const dx = (k: number) => nodes[k].offsetLeft - nodes[i].offsetLeft;
        const dy = (k: number) => nodes[k].offsetTop - nodes[i].offsetTop;
        const end = `translate(${dx(anchor)}px,${dy(anchor)}px)`;
        const turn = Math.sign(dx(anchor) || dy(anchor)) * 360;
        const frames: Keyframe[] =
          m.phase === 'roll'
            ? [
                { transform: 'translate(0,0) rotate(0deg)' },
                {
                  transform: `translate(${dx(anchor) / 2}px,${dy(anchor) / 2 - nodes[i].offsetHeight * 0.26}px) rotate(${turn / 2}deg)`,
                },
                { transform: end + ` rotate(${turn}deg)` },
              ]
            : path.map((k) => ({ transform: `translate(${dx(k)}px,${dy(k)}px)` }));
        frames[0].opacity = 1;
        frames.at(-1)!.opacity = 0.45;
        play(i, frames);
      }
    });
  }
  return () => animations.forEach((a) => a.cancel());
}

export function useBoardMotion(
  ref: RefObject<HTMLDivElement | null>,
  motion: Motion | undefined,
  p: Puzzle,
  elapsed: number,
) {
  useLayoutEffect(() => {
    if (motion && ref.current) return moveDigits(Array.from(ref.current.querySelectorAll('button')), motion);
  }, [ref, motion]);

  const step = TRAVEL.cupStepMs;
  const swap = Math.floor(elapsed / step);
  const left = p.game === 6 && swap > 0 ? p.board[2 * swap - 1] : undefined;
  const right = p.game === 6 && swap > 0 ? p.board[2 * swap] : undefined;
  useLayoutEffect(() => {
    if (left == null || right == null || !ref.current || reducedMotion()) return;
    const cups = ref.current.querySelectorAll('button');
    const animations = [left, right].map((i, j) => {
      const cup = cups[i];
      const distance = cups[j ? left : right].offsetLeft - cup.offsetLeft;
      const frames = Array.from({ length: 17 }, (_, k) => {
        const t = k / 16,
          arc = Math.sin(Math.PI * t);
        const y = arc * (j ? 72 : -66);
        return {
          transform: `translate(${distance * t}px, ${y}%) scale(${1 - arc * (j ? 0.06 : 0.16)})`,
          zIndex: j ? 3 : 1,
        };
      });
      const animation = cup.animate(frames, { duration: step * 0.88, easing: 'ease-in-out', fill: 'both' });
      animation.currentTime = elapsed % step;
      return animation;
    });
    return () => animations.forEach((a) => a.cancel());
    // Sample the clock on swap boundaries only, including when reopening a running game.
  }, [ref, swap, left, right, p.showAt, step]);
}
export type PuzzleMotion = Motion;
