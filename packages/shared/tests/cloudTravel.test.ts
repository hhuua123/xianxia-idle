import { expect, it } from 'vitest';
import * as g from '../index';
const seed = { keyLow: 13, keyHigh: 22 },
  now = 8640000000;
const input = { type: 'input', cell: 0 } as const;
const start = { type: 'start', zone: 0 } as const;
function player() {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'body';
  p.lifespan.base = g.getRealmConfig('body').baseLifespan;
  p = g.migrateCultivationRulesV2(g.migrateCultivationV3(p, 1), 1);
  return g.applyDailyStaminaReset(p, 100);
}
function active(event: number, game: number | null = null): NonNullable<g.TravelState['active']> {
  return { zone: 0, path: [event], line: '', loot: [], turn: 0, result: '', next: null, game, puzzle: null };
}
const pattern = [1, 2, 3, 4, 5, 2, 3, 4, 5, 6, 3, 4, 5, 6, 1, 4, 6, 4, 1, 2, 3, 2, 3, 6, 5];
function board(game = 0, tier = 0) {
  return { ...g.createPuzzle(game, tier, now, () => 0.1), board: [...pattern] };
}
it('点化，最后一步恢复两点，逐轮落位与方案一致', () => {
  const q = board();
  q.energy = 1;
  const stream = [0.99, 0.99, 0.01, 0.01],
    waves: g.Wave[] = [];
  const r = g.playPuzzle(q, 21, now, () => stream.shift()!, waves);
  expect(r.energy).toBe(2);
  expect(waves.map((w) => w.anchors)).toEqual([[21], [20]]);
  expect(waves[0].board.slice(-5)).toEqual([4, 4, 4, 6, 5]);
  expect(r.board).toEqual([6, 1, 1, 4, 5, 1, 2, 6, 5, 6, 2, 3, 3, 6, 1, 3, 4, 4, 1, 2, 5, 6, 5, 6, 5]);
  expect(q.board).toEqual(pattern);
});
it('开局不预消，连锁有上限保护，达标优先于失败', () => {
  const q = g.createPuzzle(0, 0, now, () => 0);
  expect(q.merges).toBe(0);
  expect(g.playPuzzle(q, 0, now, () => 0).energy).toBe(5);
  const r = board();
  r.energy = 1;
  r.board[0] = 12;
  expect(g.playPuzzle(r, 0, r.deadline - 1, () => 0).status).toBe('won');
  expect(g.playPuzzle(r, 0, r.deadline, () => 0).status).toBe('timeout');
  r.board[0] = 1;
  expect(g.playPuzzle(r, 24, now, () => 0).status).toBe('lost');
});
it('聚灵只合并选中组，孤立点击无效，落定等待点击', () => {
  const q = board(1);
  q.board.splice(20, 5, 2, 2, 3, 3, 1);
  expect(g.playPuzzle(q, 0, now, () => 0)).toBe(q);
  expect(g.playPuzzle(q, 21, now, () => 0).board.slice(-5)).toEqual([4, 3, 3, 3, 1]);
  expect(g.playPuzzle(q, 20, now, () => 0).board.slice(-5)).toEqual([3, 6, 3, 3, 1]);
  const b = board(1);
  b.board[0] = b.board[1] = 6;
  expect(g.playPuzzle(b, 0, now, () => 0).status).toBe('won');
});
it('所有游戏三档有效，记忆和猜珠演出不能跳过，五行逐题出题', () => {
  for (let tier = 0; tier < 3; tier++)
    for (let game = 0; game < 7; game++) {
      let q = g.createPuzzle(game, tier, now, () => 0.45);
      expect(g.puzzleSchema.safeParse(q).success).toBe(true);
      if (game === 3) expect(g.connected(q.board).has(q.board.length - 1)).toBe(false);
      if (game < 2 || game === 3) continue;
      if (g.cueDuration(q)) expect(g.playPuzzle(q, 0, now, () => 0)).toBe(q);
      for (let i = 0; i < 32 && q.status === 'playing'; i++) {
        const click =
          game === 4 ? (q.board[0] + 4) % 5 : game === 6 ? g.pearlAt(q.board, g.goal(q)) : q.board[q.step];
        q = g.playPuzzle(q, click, q.showAt + g.cueDuration(q), () => 0.72);
      }
      expect(q.status).toBe('won');
    }
});
it('出发境界、精力、重放与十类事件', () => {
  const p = player();
  expect(g.executeTravel(p, 0, { ...start, zone: 1 }, seed, now).ok).toBe(false);
  p.stamina.current = 2;
  expect(g.executeTravel(p, 0, start, seed, now).ok).toBe(false);
  p.stamina.reserve = 1;
  const next = g.executeTravel(p, 0, start, seed, now).nextState;
  expect(next.stamina.current + next.stamina.reserve).toBe(0);
  expect(g.executeTravel(next, 0, start, seed, now).ok).toBe(false);
  expect(
    g.clientActionSchema.safeParse({ kind: 'travel', seq: 0, command: { ...start, reward: 10 } }).success,
  ).toBe(false);
  for (let e = 0; e < 10; e++) {
    p.travel = g.travelState(player());
    p.travel.active = active(e, e === 8 ? 0 : null);
    const r = g.executeTravel(
      p,
      0,
      e === 8 ? { type: 'begin', tier: 0 } : { type: 'choose', option: 0 },
      seed,
      now,
    );
    expect(r.ok).toBe(true);
    expect(g.validPlayerSaveState(r.nextState)).toBe(true);
    expect(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(r.nextState))).state.travel).toEqual(
      r.nextState.travel,
    );
  }
});
it('第五段追加不收精力，跨日恢复次数', () => {
  const p = player(),
    t = g.travelState(p);
  p.travel = t;
  t.extra = 4;
  t.active = { ...active(2), result: '完成', next: 3 };
  const next = g.executeTravel(p, 0, { type: 'continue' }, seed, now).nextState;
  expect(next.stamina).toEqual(p.stamina);
  expect(next.travel?.extra).toBe(5);
  next.travel!.active = { ...active(2), result: '完成', next: 3 };
  expect(g.executeTravel(next, 1, { type: 'continue' }, seed, now).ok).toBe(false);
  expect(g.refreshTravel(next, now + 86400000).travel?.extra).toBe(0);
});
it('普通封顶，高难独立，不能重复领或绕过难度', () => {
  let p = player();
  p.travel = g.travelState(p);
  p.travel.active = active(8, 0);
  expect(g.executeTravel(p, 0, { type: 'begin', tier: 1 }, seed, now).ok).toBe(false);
  for (const tier of [0, 0, 0, 0, 0, 1, 2, 2]) {
    const t = p.travel!,
      a = active(8, 0);
    t.active = a;
    if (tier === 2) t.wins[1] = 5;
    const q = board(0, tier);
    q.board[0] = g.goal(q) - 1;
    a.puzzle = q;
    const r = g.executeTravel(p, t.seq, input, seed, now);
    expect(r.ok).toBe(true);
    p = r.nextState;
    expect(g.executeTravel(p, t.seq, input, seed, now).ok).toBe(false);
  }
  expect(p.immortalFate).toBe(60);
  expect(p.travel).toMatchObject({ normal: 20, hard: 40 });
});
it('非法存档拒绝，跨日未超时可续，超时单次结算', () => {
  const p = player(),
    t = g.travelState(p);
  p.travel = t;
  t.active = active(8, 0);
  const q = board();
  t.active.puzzle = q;
  q.energy = 0;
  expect(g.validPlayerSaveState(p)).toBe(false);
  q.energy = 5;
  q.game = 7;
  expect(g.validPlayerSaveState(p)).toBe(false);
  q.game = 0;
  q.tier = 2;
  expect(g.validPlayerSaveState(p)).toBe(false);
  q.tier = 0;
  const midnight = now + 16 * 3600000;
  q.showAt = midnight - 1000;
  q.deadline = q.showAt + g.TRAVEL.durationMs;
  t.normal = 20;
  t.extra = 5;
  const resumed = g.refreshTravel(p, midnight);
  expect(resumed.travel).toMatchObject({ extra: 0, normal: 0, day: 101 });
  expect(resumed.travel?.active?.puzzle).toEqual(q);
  const expired = g.refreshTravel(p, q.deadline);
  expect(expired.travel?.active?.result).toContain('时间已到');
  expect(expired.travel?.active?.settlement).toMatchObject({status:'timeout',loot:['灵石 ×8']});
  expect(g.refreshTravel(expired, q.deadline + 1)).toBe(expired);
});
it('回程后再出发只结算一次，不因精力不足丢失摘要', () => {
  const p = player();
  p.travel = g.travelState(p);
  p.travel.active = { ...active(2), result: '结识道友', loot: ['灵石 ×50'] };
  p.stamina.current = 2;
  expect(g.executeTravel(p, 0, { type: 'again' }, seed, now).nextState).toBe(p);
  p.stamina.current = 3;
  const next = g.executeTravel(p, 0, { type: 'again' }, seed, now).nextState;
  expect(next.travel?.recent[0].result).toBe('结识道友');
  expect(next.stamina.current).toBe(0);
  expect(next.travel?.active?.path).toHaveLength(1);
  expect(g.executeTravel(next, 0, { type: 'again' }, seed, now).ok).toBe(false);
});

it('阵纹记忆先展示并翻面，再播放提示，重试同样不能提前答题', () => {
  const q = g.createPuzzle(2, 0, now, () => 0);
  const { memoryFaceMs, memoryTurnMs, cueStepMs } = g.TRAVEL;
  const end = now + memoryFaceMs + memoryTurnMs + q.board.length * cueStepMs;
  expect(g.playPuzzle(q, 0, end - 1, () => 0)).toBe(q);
  const retry = g.playPuzzle(q, 1, end, () => 0);
  expect(retry.errors).toBe(1);
  const replayEnd = 2 * end - now + g.TRAVEL.memoryRevealMs + 2 * g.TRAVEL.memoryCoverMs;
  expect(g.playPuzzle(retry, 0, replayEnd - 1, () => 0)).toBe(retry);
  expect(g.playPuzzle(retry, 0, replayEnd, () => 0).step).toBe(1);
});

it('普通额度用尽，记录本局闭关令和替代原因，排除上段所得', () => {
  const p = player(), t = g.travelState(p);
  p.travel = t;
  t.normal = 20;
  const puzzle = board();
  puzzle.board[0] = g.goal(puzzle) - 1;
  t.active = { ...active(8, 0), loot: ['灵石 ×100'], puzzle };
  const next = g.executeTravel(p, 0, input, seed, now).nextState;
  const receipt = next.travel?.active?.settlement;
  expect(g.countUnlockedItem(next,'retreat_1h')).toBe(1);
  expect(receipt).toEqual({status:'won', tier:0, loot:['1小时闭关令 ×1'], capped:true, ms:1, record:true});
  expect(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(next))).state.travel?.active?.settlement).toEqual(receipt);
  expect(next.immortalFate).toBe(p.immortalFate);
});

it('小游戏通关仙缘和闭关令只发其中一项',()=>{
 const prizes=new Set<string>();
 for(let keyLow=0;keyLow<40;keyLow++){
   const p=player(), t=g.travelState(p), puzzle=board();
   puzzle.board[0]=g.goal(puzzle)-1;
   t.active={...active(8,0),puzzle};p.travel=t;
   const s=g.executeTravel(p,0,input,{...seed,keyLow},now).nextState;
   const token=g.countUnlockedItem(s,'retreat_1h')-g.countUnlockedItem(p,'retreat_1h');
   expect([token,s.immortalFate-p.immortalFate]).toEqual(token?[1,0]:[0,5]);
   expect(s.travel?.active?.settlement?.loot).toHaveLength(1);
   prizes.add(s.travel!.active!.settlement!.loot[0]);
 }
 expect(prizes.size).toBe(2);
});

it('记录最快用时、连胜与最高数字，超时断连胜，旧档没有纪录也能读', () => {
  let p = player();
  const play = (tier: number, ms: number, win = true) => {
    const t = (p.travel = p.travel ?? g.travelState(p));
    if (tier) t.wins[tier - 1] = 5;
    const q = board(0, tier);
    q.board[0] = win ? g.goal(q) - 1 : 9;
    if (!win) { q.board[24] = 1; q.energy = 1; }
    t.active = { ...active(8, 0), puzzle: q };
    const r = g.executeTravel(p, t.seq, win ? input : { ...input, cell: 24 }, seed, now + ms);
    expect(r.ok).toBe(true);
    p = r.nextState;
    expect(g.validPlayerSaveState(p)).toBe(true);
    return p.travel!.active!.settlement!;
  };
  expect(play(0, 60000)).toMatchObject({ ms: 60000, record: true });
  expect(play(0, 80000)).not.toHaveProperty('record');
  expect(play(0, 45000)).toMatchObject({ ms: 45000, record: true });
  expect(play(1, 90000)).toMatchObject({ ms: 90000, record: true });
  const peak = p.travel!.records!.peak[0];
  expect(peak).toBe(g.TRAVEL.games[0].targets[1]);
  expect(p.travel!.records).toMatchObject({ streak: [4, 0, 0, 0, 0, 0, 0], topStreak: [4, 0, 0, 0, 0, 0, 0] });
  expect(p.travel!.records!.best.slice(0, 3)).toEqual([45000, 90000, 0]);
  const lost = play(0, 5000, false);
  expect(lost.status).toBe('lost');
  expect(lost).not.toHaveProperty('ms');
  expect(p.travel!.records).toMatchObject({ streak: [0, 0, 0, 0, 0, 0, 0], topStreak: [4, 0, 0, 0, 0, 0, 0] });
  expect(p.travel!.records!.best[0]).toBe(45000);
  expect(p.travel!.records!.peak[0]).toBe(peak);
  expect(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(p))).state.travel?.records).toEqual(p.travel!.records);
  // 超时同样断连胜，不留用时
  p.travel!.records!.streak[0] = 2;
  p.travel!.active = { ...active(8, 0), puzzle: board() };
  const late = g.refreshTravel(p, now + g.TRAVEL.durationMs);
  expect(late.travel!.records!.streak[0]).toBe(0);
  expect(late.travel!.active!.settlement).not.toHaveProperty('ms');
  delete p.travel!.records;
  p.travel!.active = null;
  expect(g.validPlayerSaveState(p)).toBe(true);
});

it('约六成行程能遇到小游戏', () => {
  let hits = 0;
  for (let i = 0; i < 1500; i++) {
    const p = player();
    const s = g.executeTravel(p, 0, start, { keyLow: i, keyHigh: 7 }, now).nextState;
    if ([4, 5, 8].includes(s.travel!.active!.path[0])) hits++;
  }
  // 首段直接遇到宝箱、藏珠或洞府，不含后续奇遇
  expect(hits / 1500).toBeGreaterThan(0.49);
  expect(hits / 1500).toBeLessThan(0.58);
});
