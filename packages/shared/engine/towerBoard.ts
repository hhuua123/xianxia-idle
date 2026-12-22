import rules from '../config/secretRealms.json';
import type { BattleSeed } from '../types/combat';
import { keyedHash32, keyedUniform } from './prng';
import type { MineBoard } from './secretRealms';

type Probe = MineBoard & { mines: number[] };

const cells = Array.from({ length: 49 }, (_, i) => i);
const neighbors = cells.map((i) =>
  cells.filter(
    (j) =>
      i !== j && Math.abs((i % 7) - (j % 7)) <= 1 && Math.abs(Math.floor(i / 7) - Math.floor(j / 7)) <= 1,
  ),
);

export function mineNeighbors(cell: number): number[] {
  return neighbors[cell].slice();
}

// 实际翻格和布阵时的试解共用空白展开规则。
export function uncover(board: MineBoard, starts: number[]) {
  const mines = new Set(board.mines);
  const todo = starts.slice();
  while (todo.length) {
    const cell = todo.pop()!;
    if (board.cells[cell] !== -2 || board.flags.includes(cell)) continue;
    if (mines.has(cell)) {
      board.status = 'lost';
      board.flags = [];
      for (const mine of mines) board.cells[mine] = -1;
      return;
    }
    const near = neighbors[cell];
    const count = near.filter((n) => mines.has(n)).length;
    board.cells[cell] = count;
    if (count === 0) todo.push(...near);
  }
  if (board.cells.filter((n) => n >= 0).length === cells.length - mines.size) board.status = 'won';
}

// 试解只凭已开的数字做判断。封印已够就连开，缺的封印数等于未知格数就全标。
function deduce(board: MineBoard) {
  let changed: boolean;
  do {
    changed = false;
    for (const i of cells) {
      const value = board.cells[i];
      if (value <= 0) continue;
      const near = neighbors[i];
      const unknown = near.filter((n) => board.cells[n] === -2 && !board.flags.includes(n));
      if (!unknown.length) continue;
      const missing = value - near.filter((n) => board.flags.includes(n)).length;
      if (missing === 0) uncover(board, unknown);
      else if (missing === unknown.length) board.flags.push(...unknown);
      else continue;
      changed = true;
    }
  } while (changed && board.status === 'playing');
}

function remaining(board: Probe) {
  return board.cells.filter((n) => n === -2).length - board.mines.length;
}

// 若试解卡住，把最能推进推理的安全格提前亮出。每次至少减少一个未开安全格。
// 只在首步执行；额外线索与原始数字相容，之后既不改雷位也不替玩家标雷。
export function openingClues(stalled: Probe): number[] {
  const clues: number[] = [];
  while (remaining(stalled) > 0) {
    let best: Probe | undefined;
    let clue = -1;
    for (const cell of cells) {
      if (stalled.cells[cell] !== -2 || stalled.mines.includes(cell)) continue;
      const probe = { ...stalled, cells: stalled.cells.slice(), flags: stalled.flags.slice() };
      uncover(probe, [cell]);
      deduce(probe);
      if (!best || remaining(probe) < remaining(best)) {
        best = probe;
        clue = cell;
        if (best.status === 'won') break;
      }
    }
    if (!best) throw new Error('妖塔试解缺少安全格');
    clues.push(clue);
    stalled = best;
  }
  return clues;
}

export function startTowerBoard(board: MineBoard, first: number, seed: BattleSeed, serial: number) {
  const count = rules.towerMines[board.floor - 1];
  const [min, max] = rules.towerRemainingTargets[board.floor - 1];
  // 灵目开局已经揭示的雷位固定，首探展开周围所有未标定的安全格。
  const fixed = board.sighted ?? [];
  const pool = cells.filter((i) => i !== first && !neighbors[first].includes(i) && !fixed.includes(i));
  const opening = fixed.length ? [first, ...neighbors[first].filter(i => !fixed.includes(i))] : [first];
  const low = keyedHash32(seed.keyLow, seed.keyHigh, serial);
  let best: Probe | undefined;
  let bestInRange = false;
  for (let attempt = 0; attempt < rules.towerLayoutAttempts; attempt++) {
    // 只抽雷数个位置。不同候选各用独立的随机序号，重放同一次首探得到相同结果。
    const shuffled = pool.slice();
    for (let i = 0; i < count - fixed.length; i++) {
      const j =
        i + Math.floor(keyedUniform(low, seed.keyHigh, attempt * cells.length + i) * (pool.length - i));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const probe: Probe = {
      floor: board.floor,
      status: 'playing',
      cells: cells.map(() => -2),
      flags: fixed.slice(),
      mines: fixed.concat(shuffled.slice(0, count - fixed.length)).sort((a, b) => a - b),
    };
    uncover(probe, opening);
    const left = remaining(probe);
    const inRange = left >= min && left <= max;
    deduce(probe);
    if (
      !best ||
      (inRange && !bestInRange) ||
      (inRange === bestInRange && remaining(probe) < remaining(best))
    ) {
      best = probe;
      bestInRange = inRange;
    }
    if (inRange && probe.status === 'won') break;
  }
  if (!best) throw new Error('妖塔布阵次数必须为正数');
  board.mines = best.mines;
  board.status = 'playing';
  // 首探前的猜测不能遮住开局线索。只移除落在自动亮出区域的标记，其他标记原样保留。
  const initialFlags = board.flags;
  board.flags = [];
  uncover(board, [...opening, ...openingClues(best)]);
  board.flags = initialFlags.filter((cell) => board.cells[cell] === -2);
}
