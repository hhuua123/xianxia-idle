import { describe, it, expect } from 'vitest';
import * as g from '../index';
const now = 1800000000000,
  m = g.unitsToMicros,
  seed = { keyLow: 4, keyHigh: 9 };
function player(fame = 0) {
  const p = g.migrateQiEconomyV2(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
    now,
    true,
  );
  p.realm.realmId = 'foundation';
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.resources.spiritStone = m(10000);
  p.reputation = p.sect.reputation = fame;
  return p;
}
const visit = (p: g.PlayerState, action: g.VisitIntent['action']): g.VisitIntent => ({
  type: 'visit',
  day: p.sect.dayIndex,
  action,
});
const request = (
  p: g.PlayerState,
  op: g.AuctionIntent['op'],
  wish?: g.AuctionIntent['request'],
): g.AuctionIntent => ({ type: 'auction', op, day: p.sect.dayIndex, index: 0, price: 0, request: wish });
function replay(p: g.PlayerState, intent: g.EstateIntent, revision = g.getEstate(p).revision) {
  return g.replayAction(p, { kind: 'growth', command: { type: 'estate', intent, revision } }, seed);
}
function act(p: g.PlayerState, intent: g.EstateIntent) {
  const r = replay(p, intent);
  expect(r.ok, r.reason).toBe(true);
  return r.nextState;
}
function guest(id: g.GuestId) {
  const p = player(300);
  p.estate = { ...g.getEstate(p), visitors: { day: p.sect.dayIndex, grade: 2, entries: [{ id }] } };
  return p;
}

describe('川国声望', () => {
  it('跨阶自动解锁历史称号，换称号不耗声望，交易按折后单价收取', () => {
    const a = player(99),
      b = player(100);
    const title = g.RENOWN_RANKS[1].title;
    expect(g.equipTitle(a, title).ok).toBe(false);
    expect(g.getCommerceOffer(a, 'gate', 'commerce_qi_weapon')?.price).toBe(1200);
    const c = g.equipTitle(b, title).nextState;
    expect(c.equippedTitleId).toBe(title);
    const d = g.equipTitle(c, b.equippedTitleId).nextState;
    expect(g.validPlayerSaveState(d)).toBe(true);
    expect(g.getCommerceOffer(d, 'gate', 'commerce_qi_weapon')).toMatchObject({
      price: 1176,
      originalPrice: 1200,
    });
    const buy = g.buyCommerceItem(d, 'gate', 'commerce_qi_weapon', 2);
    expect(buy.ok).toBe(true);
    expect(buy.nextState.resources.spiritStone).toBe(m(10000 - 1176 * 2));
    expect(buy.nextState.reputation).toBe(100);
    expect(g.hasTitle(player(10000), title)).toBe(true);
    expect(g.renownRank(9999)).toBe(6);
    expect(g.renownRank(10000)).toBe(7);
  });
  it('悬赏完整交付后结算一次，跨入小有名气即可接待', () => {
    let p = g.joinSect(player(297), 'qingyun').nextState;
    const plan = g.getCurrentSectBounties(p)[0];
    for (const cost of plan.costs) p = g.addItem(p, cost.itemId, cost.quantity).nextState;
    const r = g.completeProgressionBounty(p, plan.id);
    expect(r.ok).toBe(true);
    expect(r.nextState.reputation).toBe(300);
    expect(r.nextState.sect.reputation).toBe(300);
    expect(g.guestLimit(r.nextState)).toBe(1);
    expect(g.completeProgressionBounty(r.nextState, plan.id).ok).toBe(false);
  });
  it('奖励档位按成绩取最高一项', () => {
    for (const scope of ['sect', 'chuanguo'] as const) {
      const amounts = [1, 2, 8, 9, 64].map((r) => g.tournamentRenown(scope, r));
      expect(amounts).toEqual(scope === 'sect' ? [30, 15, 15, 5, 5] : [100, 40, 40, 15, 15]);
    }
  });
});
describe('洞府来客', () => {
  it('拒绝低阶、重复开帖、伪造来客、重复回帖与跨日回帖', () => {
    const low = player(299);
    expect(replay(low, visit(low, { op: 'open' })).ok).toBe(false);
    for (const [points, n] of [
      [300, 1],
      [599, 1],
      [600, 2],
      [1200, 2],
      [2500, 3],
      [5000, 3],
      [10000, 4],
    ]) {
      const p = player(points),
        opening = visit(p, { op: 'open' }),
        book = act(p, opening);
      expect(g.waitingGuests(p)).toBe(n);
      expect(p.estate?.visitors).toBeUndefined();
      const entries = g.todayGuests(book)!.entries;
      expect(new Set(entries.map((e) => e.id)).size).toBe(n);
      expect(g.validPlayerSaveState(book)).toBe(true);
      expect(replay(book, opening).ok).toBe(false);
      const id = (Object.keys(g.VISITORS) as g.GuestId[]).find(
        (id) => !entries.some((e) => e.id === id),
      )!;
      expect(replay(book, visit(book, { op: 'accept', id })).ok).toBe(false);
      const tea = visit(book, { op: 'tea', id: entries[0].id });
      expect(replay(book, tea, 0).ok).toBe(false);
      const result = act(book, tea);
      expect(g.waitingGuests(result)).toBe(n - 1);
      expect(result.reputation).toBe(points + 5);
      expect(result.sect.reputation).toBe(result.reputation);
      expect(replay(result, tea).ok).toBe(false);
      expect(g.validPlayerSaveState(result)).toBe(true);
      book.sect.dayIndex++;
      expect(replay(book, tea).ok).toBe(false);
      expect(g.todayGuests(book)).toBeUndefined();
      const tomorrow = act(book, visit(book, { op: 'open' }));
      expect(g.waitingGuests(tomorrow)).toBe(n);
    }
  });
  it('婉拒无消耗，救济须付灵石，失败可重新选择', () => {
    const p = guest('elder');
    p.resources.spiritStone = m(119);
    const cost = visit(p, { op: 'accept', id: 'elder' });
    expect(replay(p, cost)).toMatchObject({ ok: false, reason: 'insufficient_spirit_stone' });
    const declined = act(p, visit(p, { op: 'decline', id: 'elder' }));
    expect(declined.reputation).toBe(300);
    expect(declined.resources.spiritStone).toBe(m(119));
    expect(replay(declined, cost).ok).toBe(false);
    p.resources.spiritStone = m(120);
    const paid = act(p, cost);
    expect(paid.resources.spiritStone).toBe(0);
    expect(paid.reputation).toBe(330);
  });
  it('锁定材料不可交换，成功后消耗一份，满戒买货不扣费', () => {
    const p = g.addItem(guest('smith'), 'jingpo_2').nextState;
    const offer = visit(p, { op: 'accept', id: 'smith' });
    const stack = p.inventory.find((i) => i.itemId === 'jingpo_2')!;
    stack.locked = true;
    expect(replay(p, offer).reason).toBe('insufficient_materials');
    stack.locked = false;
    const swapped = act(p, offer);
    expect(g.countUnlockedItem(swapped, 'jingpo_2')).toBe(0);
    expect(g.countUnlockedItem(swapped, 'forge_weapon_core')).toBe(1);
    expect(g.todayGuests(swapped)?.entries[0].receipt?.fame).toBe(5);
    const tight = g.addItem(p, 'gift_sword', g.inventoryCapacity(p) - p.inventory.length).nextState;
    expect(g.visitBlock(tight, 'smith', 2)).toBeUndefined();
    expect(g.countUnlockedItem(act(tight, offer), 'forge_weapon_core')).toBe(1);
    const trader = guest('trader');
    const full = g.addItem(
      trader,
      'gift_sword',
      g.inventoryCapacity(trader) - trader.inventory.length,
    ).nextState;
    const r = replay(full, visit(full, { op: 'accept', id: 'trader' }));
    expect(r.ok).toBe(false);
    expect(r.nextState).toBe(full);
    expect(r.nextState.resources.spiritStone).toBe(m(10000));
    expect(g.waitingGuests(r.nextState)).toBe(1);
  });
  it('战报与结果一致，重复回放相同，不允许再战', () => {
    const p = guest('challenger'),
      intent = visit(p, { op: 'accept', id: 'challenger' });
    const r = g.executeEstate(p, intent, p.estate!.revision, seed);
    expect(r.ok).toBe(true);
    expect(r).toEqual(g.executeEstate(p, intent, p.estate!.revision, seed));
    expect(r).toHaveProperty('detail.guestReport.winner');
    const won = g.todayGuests(r.nextState)!.entries[0].receipt!.won;
    expect(r.nextState.reputation).toBe(won ? 315 : 302);
    expect(r.nextState.resources.spiritStone).toBe(m(won ? 10160 : 10000));
    expect(replay(r.nextState, intent).ok).toBe(false);
  });
  it('各境界赠礼均有对应物品、素材和简介', () => {
    for (const id of Object.keys(g.VISITORS) as g.GuestId[]) {
      for (let grade = 1; grade <= 4; grade++) {
        const { gift, cost } = g.visitOffer(id, grade);
        for (const item of [gift, cost])
          if (item) {
            const cfg = g.getItemConfig(item);
            expect(cfg?.description, item).toBeTruthy();
            expect(cfg?.icon, item).toBeTruthy();
          }
      }
    }
  });
});
describe('天川商盟礼遇', () => {
  it('升阶补开贵宾席，不重抽普通拍单，预告与第二天拍品相符', () => {
    let p = player(299);
    p = act(p, request(p, 'open'));
    const ordinary = p.estate!.auction!.lots;
    expect(p.estate!.auction!.preview).toBeUndefined();
    for (const points of [300, 600, 2500]) {
      p.reputation = p.sect.reputation = points;
      expect(g.needsAuction(p)).toBe(true);
      p = act(p, request(p, 'open'));
      const b = p.estate!.auction!;
      expect(b.lots).toEqual(ordinary);
      expect(!!b.vip).toBe(points >= 600);
      expect(!!b.rare).toBe(points >= 2500);
      expect(!!b.preview).toBe(true);
      expect(g.needsAuction(p)).toBe(false);
      expect(replay(p, request(p, 'open')).ok).toBe(false);
      expect(g.validPlayerSaveState(p)).toBe(true);
    }
    const promised = p.estate!.auction!.preview!;
    p.sect.dayIndex++;
    const day2 = act(p, request(p, 'open')).estate!.auction!;
    expect(day2.lots[0]).toMatchObject({ id: promised.id, qty: promised.qty, day: promised.day });
  });
  it('按声望区分品类和指定求购；委托次日生效，可取消', () => {
    let p = player(600);
    p = act(p, request(p, 'open'));
    const any = request(p, 'wish', { kind: '灵材' });
    const exact = request(p, 'wish', { kind: '灵材', id: 'jingpo_2' });
    expect(replay(p, any).ok).toBe(false);
    p.reputation = p.sect.reputation = 1200;
    expect(replay(p, exact).ok).toBe(false);
    p = act(p, any);
    expect(p.estate!.auction!.request).toEqual({ kind: '灵材' });
    p.reputation = p.sect.reputation = 5000;
    expect(replay(p, request(p, 'wish', { kind: '灵材', id: 'jingpo_4' })).ok).toBe(false);
    const before = p.estate!.auction!.vip;
    p = act(p, exact);
    expect(p.estate!.auction!.vip).toEqual(before);
    p.sect.dayIndex++;
    p = act(p, request(p, 'open'));
    const b = p.estate!.auction!;
    expect([...b.lots, b.vip!].filter((l) => l.id === 'jingpo_2')).toHaveLength(1);
    expect(b.request).toEqual(exact.request);
    expect(act(p, request(p, 'wish')).estate!.auction!.request).toBeUndefined();
  });
  it('珍品独立结算，不改变常规拍单及傀儡设计图；验价且只扣款一次', () => {
    let p = player(10000);
    p = act(p, request(p, 'open'));
    const b = p.estate!.auction!;
    expect(b.rare?.kind).toBe('破境丹');
    const price = g.directPrice(b.rare!);
    const buy = { ...request(p, 'buy'), index: 9, price };
    expect(replay(p, { ...buy, price: 1 }).ok).toBe(false);
    const q = act(p, buy);
    expect(q.resources.spiritStone).toBe(m(10000 - price));
    expect(g.countUnlockedItem(q, b.rare!.id)).toBe(g.countUnlockedItem(p, b.rare!.id) + 1);
    expect(q.estate!.auction!.drawing).toEqual(b.drawing);
    expect(q.estate!.auction!.lots).toEqual(b.lots);
    expect(g.validPlayerSaveState(q)).toBe(true);
    expect(replay(q, buy).ok).toBe(false);
  });
});
