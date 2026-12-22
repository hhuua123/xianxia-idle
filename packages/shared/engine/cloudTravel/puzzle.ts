import config from '../../config/cloudTravel.json';
import { deepFreeze } from '../configValidate';
import { z } from 'zod';
export const TRAVEL = deepFreeze(config);
export type Roll = () => number;
export function weighted(weights: readonly number[], roll: Roll) {
  let x = roll() * weights.reduce((a, b) => a + b, 0);
  return weights.findIndex((w) => (x -= w) < 0);
}
const nat = z.number().int().nonnegative();
export const puzzleSchema = z
  .strictObject({
    game: nat.max(6),
    tier: nat.max(2),
    deadline: nat,
    showAt: nat,
    board: z.array(nat.max(32)).max(25),
    energy: nat.max(config.maxEnergy),
    step: nat.max(25),
    round: nat.max(2),
    errors: nat.max(2),
    shuffle: z.boolean(),
    merges: nat,
    status: z.enum(['playing', 'won', 'lost', 'timeout']),
  })
  .refine((p) => {
    const t = config.games[p.game]?.targets[p.tier];
    if (!t) return false;
    const length = [25, 25, t + p.round, t * t, 1, t, 1 + t * 2][p.game];
    return (
      p.board.length === length &&
      p.board.every((x) => x >= [1, 1, 0, 1, 0, 0, 0][p.game] && x <= [32, 32, 8, 15, 4, 2, 2][p.game]) &&
      p.step <= (p.game === 4 ? t : length)
    );
  });
export type Puzzle = z.infer<typeof puzzleSchema>;
export const goal = (p: Pick<Puzzle, 'game' | 'tier'>) => TRAVEL.games[p.game].targets[p.tier];
const perGame = config.games.length;
/** 小游戏纪录：best 为各玩法各档最快通关毫秒数（0 为未通关），peak 为两种数字玩法的历史最高数字。 */
export const puzzleRecordsSchema = z.strictObject({
  best: z.array(nat.max(config.durationMs)).length(perGame * 3),
  streak: z.array(nat).length(perGame),
  topStreak: z.array(nat).length(perGame),
  peak: z.array(nat.max(32)).length(2),
}).refine((r) => r.streak.every((n, i) => n <= r.topStreak[i]));
export type PuzzleRecords = z.infer<typeof puzzleRecordsSchema>;
export const emptyPuzzleRecords = (): PuzzleRecords => ({
  best: Array(perGame * 3).fill(0), streak: Array(perGame).fill(0),
  topStreak: Array(perGame).fill(0), peak: [0, 0],
});
/** 正式局与练习共用。用时从开局算到最后一步，含展示提示的固定时间；放弃的局不计入。 */
export function recordPuzzle(old: PuzzleRecords | undefined, q: Puzzle, now: number) {
  const records = structuredClone(old ?? emptyPuzzleRecords());
  const { game } = q, slot = game * 3 + q.tier, won = q.status === 'won';
  const ms = Math.min(config.durationMs, Math.max(1, now - (q.deadline - config.durationMs)));
  if (game < 2) records.peak[game] = Math.max(records.peak[game], ...q.board);
  records.streak[game] = won ? records.streak[game] + 1 : 0;
  records.topStreak[game] = Math.max(records.topStreak[game], records.streak[game]);
  const fastest = won && (!records.best[slot] || ms < records.best[slot]);
  if (fastest) records.best[slot] = ms;
  return { records, ms, fastest };
}
export const elements = ['水', '火', '金', '木', '土'];
export function adjacent(i: number, n = 5) {
  return [i - n, i % n ? i - 1 : -1, i % n < n - 1 ? i + 1 : -1, i + n].filter((k) => k >= 0 && k < n * n);
}
function group(b: number[], i: number, seen = new Set<number>()) {
  const cells = [i];
  seen.add(i);
  for (const j of cells)
    for (const k of adjacent(j))
      if (!seen.has(k) && b[k] === b[i]) {
        seen.add(k);
        cells.push(k);
      }
  return cells;
}
function ensureMove(p: Puzzle, roll: Roll) {
  const b = p.board;
  const movable = () => b.some((v, i) => adjacent(i).some((k) => b[k] === v));
  for (let a = 0; !movable(); a++) {
    p.shuffle = true;
    if (a >= 32) {
      const i = b.findIndex((v, j) => b.indexOf(v) !== j),
        k = adjacent(b.indexOf(b[i]))[0];
      [b[i], b[k]] = [b[k], b[i]];
      break;
    }
    for (let j = 24; j > 0; j--) {
      const k = Math.floor(roll() * (j + 1));
      [b[j], b[k]] = [b[k], b[j]];
    }
  }
}
function fill(p: Puzzle, roll: Roll, safe: boolean) {
  for (let c = 0; c < 5; c++) {
    let dst = c + 20;
    for (let j = dst; j >= 0; j -= 5)
      if (p.board[j]) {
        p.board[dst] = p.board[j];
        dst -= 5;
      }
    for (; dst >= 0; dst -= 5) {
      let digit = weighted(TRAVEL.numbers[p.game], roll) + 1;
      // Pathological repeated draws: keep settling all merges, but break runs of identical refills.
      if (safe)
        while (adjacent(dst).some((i) => p.board[i] === digit))
          digit = (digit % TRAVEL.numbers[p.game].length) + 1;
      p.board[dst] = digit;
    }
  }
}
export type Wave = { groups: number[][]; anchors: number[]; board: number[]; energy: number };
function numbers(p: Puzzle, i: number, roll: Roll, waves: Wave[]) {
  const b = p.board,
    chain = p.game === 0;
  if (chain) {
    p.energy--;
    b[i]++;
  } else if (group(b, i).length < 2) return false;
  // Snapshot each wave before mutating any group.
  do {
    const groups: number[][] = [],
      seen = new Set<number>();
    if (chain) {
      for (let j = 0; j < 25; j++)
        if (!seen.has(j)) {
          const g = group(b, j, seen);
          if (g.length >= 3) groups.push(g);
        }
    } else groups.push(group(b, i));
    if (!groups.length) break;
    const anchors = groups.map((g) =>
      !waves.length && g.includes(i)
        ? i
        : g.reduce((a, v) =>
            Math.floor(v / 5) > Math.floor(a / 5) || (Math.floor(v / 5) === Math.floor(a / 5) && v < a)
              ? v
              : a,
          ),
    );
    groups.forEach((g, j) => {
      const value = b[g[0]];
      for (const k of g) b[k] = 0;
      b[anchors[j]] = value + 1;
    });
    p.merges += groups.length;
    if (chain) p.energy = Math.min(TRAVEL.maxEnergy, p.energy + groups.length);
    fill(p, roll, waves.length >= 64);
    waves.push({ groups, anchors, board: [...b], energy: p.energy });
  } while (chain);
  if (Math.max(...b) >= goal(p)) p.status = 'won';
  else if (chain && !p.energy) p.status = 'lost';
  else if (!chain) ensureMove(p, roll);
  return true;
}
// Connections use N,E,S,W bits. Generate a spanning tree, then rotate pieces.
const rotate = (x: number) => ((x << 1) & 15) | (x >> 3);
function edge(i: number, j: number) {
  return j === i + 1 ? 2 : j === i - 1 ? 8 : j > i ? 4 : 1;
}
export function connected(b: number[]) {
  const reached = new Set([0]);
  for (const i of reached)
    for (const j of adjacent(i, Math.sqrt(b.length)))
      if (b[i] & edge(i, j) && b[j] & edge(j, i)) reached.add(j);
  return reached;
}
function pipes(n: number, roll: Roll) {
  const b = Array<number>(n * n).fill(0),
    stack = [0];
  while (stack.length) {
    const i = stack[stack.length - 1],
      options = adjacent(i, n).filter((k) => !b[k]);
    if (!options.length) {
      stack.pop();
      continue;
    }
    const j = options[Math.floor(roll() * options.length)];
    b[i] |= edge(i, j);
    b[j] |= edge(j, i);
    stack.push(j);
  }
  for (let j = 0; j < b.length; j++) for (let k = Math.floor(roll() * 4); k > 0; k--) b[j] = rotate(b[j]);
  if (connected(b).has(b.length - 1)) b[0] = b[0] === 1 ? 8 : 1;
  return b;
}
function sequence(n: number, size: number, roll: Roll) {
  return Array.from({ length: n }, () => Math.floor(roll() * size));
}
export function createPuzzle(game: number, tier: number, now: number, roll: Roll): Puzzle {
  const p: Puzzle = {
    game,
    tier,
    showAt: now,
    deadline: now + TRAVEL.durationMs,
    board: [],
    energy: game === 0 ? TRAVEL.maxEnergy : 0,
    step: 0,
    round: 0,
    errors: 0,
    merges: 0,
    shuffle: false,
    status: 'playing',
  };
  const n = goal(p);
  if (game < 2) {
    p.board = Array.from({ length: 25 }, () => 1 + weighted(TRAVEL.numbers[game], roll));
    if (game === 1) ensureMove(p, roll);
  } else if (game === 3) p.board = pipes(n, roll);
  else if (game === 6) {
    p.board = sequence(1, 3, roll);
    for (let j = 0; j < n; j++) {
      const a = Math.floor(roll() * 3);
      p.board.push(a, (a + 1 + Math.floor(roll() * 2)) % 3);
    }
  } else p.board = sequence(game === 4 ? 1 : n, game === 2 ? 9 : game === 4 ? 5 : 3, roll);
  return p;
}
export function pearlAt(b: number[], moves: number) {
  let pos = b[0];
  for (let j = 1; j <= moves * 2; j += 2) pos = pos === b[j] ? b[j + 1] : pos === b[j + 1] ? b[j] : pos;
  return pos;
}
// On a new round or retry, allow the previous answer to turn over and the new faces to open.
export function memoryPreviewStart(p: Puzzle) {
  return p.game === 2 && (p.round || p.errors) ? TRAVEL.memoryRevealMs + 2 * TRAVEL.memoryCoverMs : 0;
}
export function cueDuration(p: Puzzle) {
  if (p.game === 6) return (goal(p) + 1) * TRAVEL.cupStepMs;
  if (p.game === 2)
    return (
      memoryPreviewStart(p) + TRAVEL.memoryFaceMs + TRAVEL.memoryTurnMs + p.board.length * TRAVEL.cueStepMs
    );
  return p.game === 5 ? p.board.length * TRAVEL.cueStepMs : 0;
}
export function playPuzzle(current: Puzzle, i: number, now: number, roll: Roll, waves: Wave[] = []): Puzzle {
  if (current.status !== 'playing') return current;
  if (now >= current.deadline) return { ...current, status: 'timeout' };
  if (now < current.showAt + cueDuration(current)) return current;
  const p = { ...current, board: [...current.board], merges: 0, shuffle: false },
    g = p.game;
  if (!Number.isInteger(i) || i < 0 || i >= [25, 25, 9, p.board.length, 5, 3, 3][g]) return current;
  if (g < 2) return numbers(p, i, roll, waves) ? p : current;
  if (g === 3) {
    p.board[i] = rotate(p.board[i]);
    if (connected(p.board).has(p.board.length - 1)) p.status = 'won';
  } else if (g === 6) p.status = i === pearlAt(p.board, goal(p)) ? 'won' : 'lost';
  else {
    const expected = g === 4 ? (p.board[0] + 4) % 5 : p.board[p.step];
    if (i !== expected) {
      if (++p.errors > 1 || g === 5) p.status = 'lost';
      else if (g === 2) {
        p.step = 0;
        p.showAt = now;
      }
    } else if (++p.step === (g === 4 ? goal(p) : p.board.length)) {
      if (g === 2 && p.round < 2) {
        p.step = 0;
        p.round++;
        p.showAt = now;
        p.board = sequence(goal(p) + p.round, 9, roll);
      } else p.status = 'won';
    } else if (g === 4) p.board = sequence(1, 5, roll);
  }
  return p;
}
