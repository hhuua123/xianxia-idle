import { describe, expect, it } from 'vitest';
import { mineNeighbors, openingClues, startTowerBoard, uncover } from '../engine/towerBoard';
import type { MineBoard } from '../engine/secretRealms';

// 一次只凭公开数字找一步。与生成器的批量试解分开，避免用答案验证答案。
function nextMove({ cells, flags }: Pick<MineBoard, 'cells' | 'flags'>) {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] < 0) continue;
    const near = mineNeighbors(i);
    const free = near.filter((n) => cells[n] === -2 && !flags.includes(n));
    if (!free.length) continue;
    const missing = cells[i] - near.filter((n) => flags.includes(n)).length;
    if (missing === 0) return { type: 'reveal', cell: free[0] };
    if (missing === free.length) return { type: 'flag', cell: free[0] };
  }
}

describe('四层妖塔首探', () => {
  it.each([1, 2, 3, 4])('第 %i 层所有首点都能仅凭数字通关，雷位不随操作改变', (floor) => {
    const count = [5, 8, 11, 14][floor - 1];
    for (let first = 0; first < 49; first++) {
      for (const serial of [2, 100_000_000]) {
        const board: MineBoard = { floor, status: 'ready', cells: Array(49).fill(-2), flags: [] };
        const replay = structuredClone(board);
        const seed = { keyLow: first * 13 + 5, keyHigh: serial + floor };
        startTowerBoard(board, first, seed, serial);
        startTowerBoard(replay, first, seed, serial);
        expect(board).toEqual(replay);
        expect(board.cells[first]).toBe(0);
        expect(board.mines).toHaveLength(count);
        expect(board.status).toBe('playing');
        expect(board.flags).toEqual([]);
        for (let turn = 0; board.status === 'playing' && turn < 49; turn++) {
          const move = nextMove({ cells: board.cells, flags: board.flags });
          if (!move) throw Error(`第${floor}层首点${first}，第${turn}步无确定操作`);
          if (move.type === 'flag') board.flags.push(move.cell);
          else uncover(board, [move.cell]);
        }
        expect(board.status).toBe('won');
        expect(board.mines).toEqual(replay.mines);
      }
    }
  });

  it('首探前标记不遮挡开局线索，仍未探开的格子保留标记', () => {
    const seed = { keyLow: 12, keyHigh: 34 };
    const board: MineBoard = { floor: 4, status: 'ready', cells: Array(49).fill(-2), flags: [] };
    const marked = structuredClone(board);
    startTowerBoard(board, 24, seed, 5);
    const hidden = board.cells.findIndex((v) => v === -2);
    marked.flags = [23, hidden];
    startTowerBoard(marked, 24, seed, 5);
    expect(marked).toEqual({ ...board, flags: [hidden] });
  });

  it('截图残局：第二行第二列是 2，第四行左边两格互换雷位后所有数字仍相同，补线索可消除二选一', () => {
    const rows = ['1?11110', '1?22F10', '13F3110', '??F4110', '24F4F21', 'F33F3F1', '12F2211'];
    const cells = [...rows.join('')].map((value) => (/\d/.test(value) ? Number(value) : -2));
    const flags = [...rows.join('')].flatMap((c, i) => (c === 'F' ? [i] : []));
    for (const mine of [21, 22]) {
      const mines = [...flags, 1, mine];
      const board = {
        floor: 3,
        status: 'playing' as const,
        cells: cells.slice(),
        flags: flags.slice(),
        mines,
      };
      for (const [i, n] of board.cells.entries()) {
        if (n >= 0) expect(mineNeighbors(i).filter((j) => mines.includes(j))).toHaveLength(n);
      }
      uncover(board, [8]);
      expect(board.cells[8]).toBe(2);
      board.flags.push(1);
      expect(nextMove(board)).toBeUndefined();
      const safe = mine === 21 ? 22 : 21;
      expect(openingClues(board)).toEqual([safe]);
      uncover(board, [safe]);
      expect(board.status).toBe('won');
    }
  });
});
