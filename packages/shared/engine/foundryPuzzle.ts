import { foundry as cfg } from '../config/foundry';

// The client sends gestures only. Replay the same board to verify a claim.
export function elixirBoard(stage: number, moves: readonly number[]) {
  const { board, order } = cfg.elixir[stage],
    heat = cfg.heat,
    limit = cfg.stages[stage].steps;
  const cells = board.join('').split('').map(Number);
  let temp: number = heat.start,
    done = 0,
    log = '按丹方顺序消除同色三连。';
  for (const move of moves) {
    const a = Math.floor(move / 25),
      b = move % 25;
    if (
      !Number.isInteger(move) ||
      a < 0 ||
      a >= 25 ||
      temp >= heat.max ||
      done >= order.length ||
      Math.abs((a % 5) - (b % 5)) + Math.abs(Math.floor(a / 5) - Math.floor(b / 5)) !== 1
    )
      return null;
    [cells[a], cells[b]] = [cells[b], cells[a]];
    temp += heat.swap;
    log = '移位 · 炉温 +' + heat.swap;
    const target = order[done];
    let line: number[] = [];
    for (let i = 0; i < 25 && !line.length; i++)
      for (const d of [1, 5]) {
        if (d === 1 ? i % 5 > 2 : i > 14) continue;
        const ids = [i, i + d, i + 2 * d];
        if (ids.every((j) => cells[j] === target)) {
          line = ids;
          break;
        }
      }
    if (!line.length) continue;
    for (const j of line) cells[j] = -1;
    const before = order[done - 1];
    done++;
    const nourish = [2, 3, 1, 4, 0][before] === target;
    const clash = [1, 4, 3, 0, 2][before] === target;
    temp = Math.max(0, temp - heat.match + (clash ? heat.clash : nourish ? -heat.nourish : 0));
    log = clash ? '五行相克 · 炉温上升' : nourish ? '五行相生 · 连携降温' : '灵气入炉 · 降温';
  }
  const won = done === order.length && temp < heat.max && moves.length <= limit;
  return { cells, temp, order, done, log, won, lost: !won && (temp >= heat.max || moves.length >= limit) };
}
export function smithBoard(stage: number, moves: readonly number[]) {
  const f = cfg.forge,
    g = f.goals[stage],
    limit = cfg.stages[stage].steps;
  let values: number[] = [...f.initial],
    lost = false,
    won = false;
  for (const move of moves) {
    const action = f.actions[move];
    if (
      !Number.isInteger(move) ||
      !action ||
      won ||
      lost ||
      (move === 1 && values[0] < f.hammer) ||
      (move === 2 && values[0] < f.quench)
    )
      return null;
    const crack = move === 2 && values[0] > f.crack;
    values = values.map((n, i) => Math.min(100, Math.max(0, n + action.delta[i])));
    const [t, h, d, s] = values;
    lost = crack || t >= 100 || s <= 0;
    won = !lost && move === 4 && t <= g.heat && h >= g.hard && d <= g.dirt && s >= g.stable;
  }
  return {
    values,
    goal: g,
    won: won && moves.length <= limit,
    lost: lost || (!won && moves.length >= limit),
  };
}
