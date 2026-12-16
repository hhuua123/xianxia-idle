import { expect, it } from 'vitest';
import * as g from '../index';
const seed = { keyLow: 9, keyHigh: 11 };
function fixture() {
  const now = 1800000000000;
  let p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = 3500;
  p.immortalFate = 2000;
  p.qiV2!.rootTested = true;
  p = g.joinSect(p, 'qingyun').nextState;
  p.sect.rank = 3;
  return p;
}
function learn(p: g.PlayerState, id: 'sun' | 'moon') {
  const q = g.executeMifa(p, { type: 'mifaBuy', id, tier: 1 }, seed).nextState;
  return g.executeMifa(
    q,
    { type: 'mifaLearn', instanceId: q.inventory.find((e) => e.itemId === g.mifaItem(id, 1))!.instanceId },
    seed,
  ).nextState;
}
it('enforces realm, purchase, inventory, and tier progression', () => {
  let p = fixture();
  const buy = { type: 'mifaBuy', id: 'sun', tier: 1 } as const;
  p.realm.realmId = 'qi';
  p.realm.periodIndex = 1;
  expect(g.executeMifa(p, buy, seed).ok).toBe(false);
  p.realm.periodIndex = 2;
  const q = g.executeMifa(p, buy, seed).nextState;
  expect(q.immortalFate).toBe(1600);
  expect(q.mifa).toBeUndefined();
  expect(g.executeMifa(q, buy, seed).ok).toBe(false);
  p = learn(p, 'sun');
  expect(g.executeMifa(p, buy, seed).ok).toBe(false);
  const next = { ...buy, tier: 2 };
  expect(g.executeMifa(p, next, seed).ok).toBe(false);
  p.mifa!.books[0].level = 100;
  expect(g.executeMifa(p, next, seed).ok).toBe(false);
  p.realm.realmId = 'yuanying';
  expect(g.executeMifa(p, next, seed).nextState.immortalFate).toBe(920);
});
it('integrates partial rounds, switches, and stops at the eligible boundary', () => {
  const base = fixture(),
    p = learn(learn(base, 'sun'), 'moon');
  p.mifa!.active = 'sun';
  expect(g.validPlayerSaveState(p)).toBe(true);
  const a = g.applyCultivationTime(p, 5000);
  const b = g.applyCultivationTime(base, 5000);
  expect(BigInt(a.summary.cultivationGainedMicro) - BigInt(b.summary.cultivationGainedMicro)).toBe(
    BigInt(220 * g.CULTIVATION_MICROS_PER_POINT),
  );
  expect(a.summary.qiIncome!.produced - b.summary.qiIncome!.produced).toBe(200);
  const q = g.executeMifa(a.nextState, { type: 'mifaStudy', id: 'moon' }, seed).nextState;
  const r = g.applyCultivationTime(q, 25000, 11999).nextState;
  expect(r.mifa!.books.map((x) => [x.xp, x.ms])).toEqual([
    [0, 5000],
    [1, 1999],
  ]);
  expect(p.mifa!.books[0].ms).toBe(0);
  expect(g.validPlayerSaveState(r)).toBe(true);
  r.mifa!.books[0].level = 101;
  expect(g.validPlayerSaveState(r)).toBe(false);
});
it('is partition invariant across promotion and stops at 100', () => {
  const p = learn(fixture(), 'sun');
  p.mifa!.active = 'sun';
  const v = p.mifa!.books[0];
  v.level = 99;
  v.xp = g.mifaStat(v).cost - 1;
  v.ms = 9300;
  const step = (q: g.PlayerState, n: number) => g.applyCultivationTime(q, n).nextState;
  const a = step(p, 15001),
    b = [235, 465, 3900, 10000, 401].reduce(step, p);
  expect(a.mifa).toEqual(b.mifa);
  expect(a.realm).toEqual(b.realm);
  expect(a.mifa!.active).toBeNull();
  expect(a.mifa!.books[0].level).toBe(100);
  expect(g.validPlayerSaveState(a)).toBe(true);
});
it('requires first win, checks moves on replay, and awards once', () => {
  const p = fixture(),
    solve = { type: 'mifaSolve', id: 'pine', tier: 1, moves: [4, 8, 10, 11, 12, 15] } as const;
  const c = { ...solve, moves: [...solve.moves] };
  expect(g.executeMifa(p, c, seed).ok).toBe(false);
  const q = g.executeMifa(p, { type: 'mifaGuard', id: 'pine', tier: 1 }, seed).nextState;
  expect(q.mifa!.gates).toContain('mifa_pine_1');
  expect(g.executeMifa(q, { ...c, moves: [0] }, seed).ok).toBe(false);
  const r = g.replayAction(q, { kind: 'world', command: c }, seed);
  expect(r.ok).toBe(true);
  expect(g.executeMifa(r.nextState, c, seed).ok).toBe(false);
  expect(g.validPlayerSaveState(r.nextState)).toBe(true);
});
it('solves all boards within bounds and checks the 26 tiers', () => {
  for (const id of ['pine', 'lotus'])
    for (const tier of [1, 2]) {
      const moves: number[] = [];
      for (let i = 0; i < 32; i++) {
        const board = g.mifaPuzzle(id, tier, moves)!;
        if (board.won) break;
        moves.push(board.hint()!);
      }
      expect(g.mifaPuzzle(id, tier, moves)?.won).toBe(true);
      expect(g.mifaPuzzle(id, tier, [-1])).toBeNull();
    }
  for (const b of g.MIFA.books)
    b.ends.forEach((gain, i) =>
      expect(g.mifaStat({ id: b.id, tier: i + 1, level: 100, xp: 0, ms: 0 }).gain).toBe(gain),
    );
});

it('炼神术逐层购学，永久常驻且不能切入修炼位', () => {
  let p = learn(fixture(), 'sun');
  p.immortalFate = 4400;
  p.mifa!.active = 'sun';
  const realms = ['yuanying','huashen','heti','heti','dacheng'] as const;
  for (const [i, price] of [680,780,880,980,1080].entries()) {
    const buy = {type:'mifaBuy', id:'lianshen', tier:i+1} as const;
    if (i !== 3 && i) expect(g.executeMifa(p,buy,seed).ok).toBe(false);
    p.realm.realmId = realms[i] as typeof p.realm.realmId;
    const q = g.executeMifa(p,buy,seed).nextState;
    expect(q.immortalFate).toBe(p.immortalFate-price);
    expect(g.executeMifa(q,buy,seed).ok).toBe(false);
    const item = q.inventory.find(e=>e.itemId===g.mifaItem(buy.id,buy.tier))!;
    expect(g.getItemConfig(item.itemId)?.icon).toBe(g.mifaCover(buy.id,buy.tier));
    p = g.executeMifa(q,{type:'mifaLearn',instanceId:item.instanceId},seed).nextState;
    expect(p.mifa?.lianshenTier).toBe(i+1);
    expect(g.validMifa(p)).toBe(true);
    expect(g.mifaRoundXp(p)).toBe([11,31,51,76,101][i]);
    expect(g.executeMifa(p,{type:'mifaStudy',id:'lianshen'},seed).ok).toBe(false);
    expect(p.mifa?.active).toBe('sun');
  }
  expect(p.immortalFate).toBe(0);
  p.mifa!.lianshenTier=6;
  expect(g.validMifa(p)).toBe(false);
});

it('炼神术每轮发放，升级余量保留，离线截断与分段一致',()=>{
  const p=learn(fixture(),'moon');
  p.mifa!.lianshenTier=1;
  p.mifa!.active='moon';
  const b=p.mifa!.books[0];
  b.xp=g.mifaStat(b).cost-2;
  const q=g.applyCultivationTime(p,9999).nextState;
  expect(q.mifa!.books[0].xp).toBe(b.xp);
  const r=g.applyCultivationTime(q,1).nextState;
  expect(r.mifa!.books[0]).toMatchObject({level:2,xp:9,ms:0});
  const s=g.applyCultivationTime(p,50000,20000).nextState;
  expect(s.mifa).toEqual(g.applyCultivationTime(r,10000).nextState.mifa);
  expect(g.validPlayerSaveState(s)).toBe(true);
});
