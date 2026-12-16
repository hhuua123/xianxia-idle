import { MIFA } from './mifaRules';
const near = (i: number, n: number) => [
  i < n ? -1 : i - n,
  i % n === n - 1 ? -1 : i + 1,
  i >= n * (n - 1) ? -1 : i + n,
  i % n === 0 ? -1 : i - 1,
];
export const mifaFixed = (v: number) => !(v & (v - 1));
const rotate = (v: number) => ((v << 1) & 15) | (v >> 3);
function flip(cells: number[], i: number, n: number) {
  for (const j of [i, ...near(i, n)]) if (j >= 0) cells[j] ^= 1;
}
export function mifaPuzzle(id: string, tier: number, moves: number[]) {
  const water = id === 'lotus',
    n = tier + 3,
    config = MIFA.puzzles[water ? 1 : 0][tier - 1];
  if (!config || !['pine', 'lotus'].includes(id) || moves.length > config.limit) return null;
  const cells = [...config.start];
  for (const i of moves) {
    if (!Number.isInteger(i) || i < 0 || i >= cells.length || (water && mifaFixed(cells[i]))) return null;
    if (water) cells[i] = rotate(cells[i]);
    else flip(cells, i, n);
  }
  const wet = new Set<number>([0]),
    leaks = new Set<number>();
  if (water) {
    cells.forEach((v, i) =>
      near(i, n).forEach((j, d) => {
        if (v & (1 << d) && (j < 0 || !(cells[j] & (1 << (d + 2) % 4)))) leaks.add(i * 4 + d);
      }),
    );
    for (const i of wet)
      near(i, n).forEach((j, d) => {
        if (cells[i] & (1 << d) && !leaks.has(i * 4 + d)) wet.add(j);
      });
  }
  function hint() {
    let best: number[] = [];
    if (water) {
      const target = (MIFA.puzzles[1][tier - 1] as { target: number[] }).target;
      cells.forEach((v, i) => {
        for (let k = 0; k < 3 && v !== target[i]; k++) {
          best.push(i);
          v = rotate(v);
        }
      });
    } else
      for (let mask = 0; mask < 1 << n; mask++) {
        const copy = [...cells],
          steps: number[] = [];
        for (let i = 0; i < copy.length; i++)
          if (i < n ? (mask >> i) & 1 : !copy[i - n]) {
            flip(copy, i, n);
            steps.push(i);
          }
        if (copy.every(Boolean) && (!best.length || steps.length < best.length)) best = steps;
      }
    return best.length + moves.length > config.limit ? undefined : best[0];
  }
  return {
    cells,
    n,
    water,
    wet,
    leaks,
    hint,
    left: config.limit - moves.length,
    won: water ? wet.size === cells.length && !leaks.size : cells.every(Boolean),
  };
}
