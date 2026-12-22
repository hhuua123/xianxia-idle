import { describe, it, expect } from 'vitest';
import * as g from '../index';
const seed = { keyLow: 246, keyHigh: 357 };
const now = 100 * 86400000 + 15 * 3600000 + 45 * 60000;
const day = g.getMapDayKey(now / 1000);
function ready() {
  let p = g.enableManualTribulation(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), 1), 1),
  );
  p.realm.realmId = 'jindan';
  p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
  p = g.applyDailyStaminaReset(g.joinSect(p, 'qingyun').nextState, day);
  p.mapProgress.currentMapNodeId = 'qingshilin';
  p.mapProgress.realms.qingshilin = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
  p.resources.spiritStone = g.unitsToMicros(50000);
  p.sect.contribution = 100;
  for (const id of [
    'disciple_recruit_blue',
    'disciple_recruit_purple',
    'disciple_marrow',
    'disciple_jade',
    'lingcao_1',
    'pojing_pill_1',
    'map_token',
  ]) {
    p = g.addItem(p, id, 80).nextState;
  }
  return p;
}
const act = (p: g.PlayerState, command: g.DiscipleCommand) =>
  g.executeDisciples(
    p,
    command,
    p.disciples?.serial ?? 0,
    p.stamina.lastResetDayKey,
    seed,
    p.disciples?.lastMs ?? now,
  );
function must(p: g.PlayerState, c: g.DiscipleCommand) {
  const result = act(p, c);
  expect(result.ok, result.reason).toBe(true);
  expect(g.validPlayerSaveState(result.nextState)).toBe(true);
  return result.nextState;
}
const draw = { type: 'recruit', tier: 'blue', count: 10 } as const;
const first = () => must(ready(), draw);
const settle = (p: g.PlayerState, ms: number) =>
  g.settleDisciples(
    g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(ms / 1000))),
    ms,
    seed,
    p.mapProgress.dailySweepsByRealm,
  );
describe('门下道徒', () => {
  it('保底按品质独立计，满六席只得物资，不重复扣卷', () => {
    let p = ready();
    for (let i = 0; i < 6; i++) p = must(p, draw);
    expect(p.disciples!.units).toHaveLength(6);
    expect(g.countUnlockedItem(p, 'disciple_recruit_blue')).toBe(20);
    const before = structuredClone(p);
    const next = must(p, draw);
    expect(p).toEqual(before);
    expect(next.disciples!.units).toEqual(p.disciples!.units);
    expect(next.disciples!.notice).not.toContain('入门');
    expect(g.executeDisciples(next, draw, p.disciples!.serial, day, seed, now).ok).toBe(false);
    p = must(next, { ...draw, tier: 'purple' });
    expect(p.disciples!.units[6].tier).toBe('purple');
    expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(p).state)).toBe(true);
    p.disciples!.units[0].apt = 101;
    expect(g.validPlayerSaveState(p)).toBe(false);
  });
  it('资质灵根分别保底，未提高不降档，满值和敏感道号均拒绝', () => {
    let p = first();
    Object.assign(p.disciples!.units[0], { apt: 69, root: 3 });
    const old = g.discipleStats(p.disciples!.units[0]);
    for (const field of ['apt', 'root'] as const) {
      const c = { type: 'wash', id: 1, field } as const;
      for (let i = 0; i < 5 && p.disciples!.units[0][field] < (field === 'apt' ? 70 : 4); i++) p = must(p, c);
      expect(act(p, c).ok).toBe(false);
    }
    const u = p.disciples!.units[0],
      stats = g.discipleStats(u);
    expect(u).toMatchObject({ apt: 70, root: 4 });
    expect(stats.speed).toBeGreaterThan(old.speed);
    expect(stats.power).toBeGreaterThan(old.power);
    expect(act(p, { type: 'rename', id: 1, name: '清尘', title: '管理员' }).ok).toBe(false);
    p = must(p, { type: 'rename', id: 1, name: '清尘', title: '松月' });
    expect(p.disciples!.units[0].title).toBe('松月');
  });
  it('每日赏赐三次，跨日清零，自动修行受本体大境界约束', () => {
    let p = first();
    for (const itemId of ['lingcao_1', 'pojing_pill_1', 'lingcao_1'])
      p = must(p, { type: 'gift', id: 1, itemId });
    expect(g.countUnlockedItem(p, 'lingcao_1')).toBe(60);
    expect(act(p, { type: 'gift', id: 1, itemId: 'lingcao_1' }).ok).toBe(false);
    const done = settle(p, now + 365 * 86400000);
    expect(done.disciples!.units[0]).toMatchObject({ level: 109, gifts: 0 });
    expect(g.validPlayerSaveState(done)).toBe(true);
    expect(g.discipleStats(done.disciples!.units[0]).stage.id).toBe('jindan');
    expect(g.DISCIPLE_GIFTS.every((gift) => !!g.getItemConfig(gift.itemId))).toBe(true);
  });
  it('十分钟一轮，跨日拆账，无精力无令，先占额度后手动入账', () => {
    const p = must(first(), { type: 'station', id: 1, realmId: 'qingshilin' });
    p.mapProgress.dailySweepsByRealm = { qingshilin: 49 };
    const a = settle(p, now + 10 * 60000);
    expect(a.disciples!.units[0].pending).toBe(1);
    for (const m of g.getSweepBonus(g.SECRET_REALMS[0])) {
      const items = a.disciples!.units[0].depot.items;
      expect(items.find(i => i.itemId === m.itemId)?.quantity).toBeGreaterThanOrEqual(m.quantity);
    }
    expect(a.stamina).toEqual(p.stamina);
    expect(a.resources).toEqual(p.resources);
    expect(a.inventory).toEqual(p.inventory);
    expect(g.sweepSecretRealm(a, 'qingshilin', 1, seed).reason).toBe('realm_daily_limit');
    expect(g.autoRunSecretRealm(a, 'qingshilin', seed).reason).toBe('realm_daily_limit');
    const b = settle(p, now + 35 * 60000);
    expect(settle(a, now + 35 * 60000).disciples).toEqual(b.disciples);
    expect(b.disciples!.units[0].depot.spiritStones).toBeGreaterThan(0);
    expect(b.disciples!.units[0].pending).toBe(3);
    expect(g.getRemainingRealmSweeps(b, 'qingshilin')).toBe(48);
    expect(act(b, { type: 'station', id: 1, realmId: '' }).ok).toBe(false);
    const claimed = must(b, { type: 'claim', id: 1 });
    expect(claimed.resources.spiritStone).toBeGreaterThan(p.resources.spiritStone);
    expect(g.countUnlockedItem(claimed, 'map_token')).toBe(80);
    expect(act(claimed, { type: 'claim', id: 1 }).ok).toBe(false);
    expect(must(claimed, { type: 'station', id: 1, realmId: '' }).disciples!.units[0].station).toBe('');
    expect(settle(b, now + 30 * 86400000).disciples!.units[0].pending).toBe(50);
  });
  it('来访只交一份，逐出与炼化分开，账本可重读', () => {
    const a = first(),
      p = must(a, { type: 'visit', id: 1 });
    expect(act(p, { type: 'visit', id: 1 }).ok).toBe(false);
    expect(p.resources.spiritStone - a.resources.spiritStone).toBe(g.unitsToMicros(80));
    const left = must(p, { type: 'end', id: 1, furnace: false });
    expect(left.realm).toEqual(p.realm);
    const r = must(p, { type: 'end', id: 1, furnace: true });
    expect(r.disciples!.units.length).toBe(p.disciples!.units.length - 1);
    expect(BigInt(r.realm.cultivationMicro)).toBeGreaterThan(BigInt(p.realm.cultivationMicro));
    expect(act(r, { type: 'end', id: 1, furnace: true }).ok).toBe(false);
  });
  it('炼气筑基各三人，同组同签，门内前八进川国，不影响本人赛事', () => {
    let p = ready();
    for (let i = 0; i < 6; i++) p = must(p, draw);
    p.disciples!.units.forEach((u) => Object.assign(u, { level: 59, apt: 70, root: 4 }));
    const mine = p.sect.tournaments;
    for (const track of ['qi', 'foundation'] as const) {
      const ids = track === 'qi' ? [1, 2, 3] : [4, 5, 6],
        c = { type: 'compete', track, ids, scope: 'sect' } as const;
      expect(act(p, { ...c, ids: [1, 1] }).ok).toBe(false);
      expect(act(p, { ...c, ids: [1, 2, 3, 4] }).ok).toBe(false);
      expect(act(p, { ...c, scope: 'chuanguo' }).ok).toBe(false);
      p = must(p, c);
      expect(act(p, c).ok).toBe(false);
      const r = p.disciples!.teams.at(-1)!.results;
      expect(new Set(r.map((row) => row.rank)).size).toBe(3);
      const eligible = r.filter((row) => row.rank <= 8).map((row) => row.id);
      expect(g.discipleCandidates(p, track, 'chuanguo').map((u) => u.id)).toEqual(eligible);
      if (eligible.length) p = must(p, { ...c, scope: 'chuanguo', ids: eligible });
    }
    expect(p.disciples!.teams.length).toBeGreaterThan(2);
    expect(p.sect.tournaments).toEqual(mine);
    expect(p.reputation).toBeGreaterThan(0);
    expect(settle(p, now + 86400000).disciples!.teams).toHaveLength(0);
  });
  it('宗门和坊市分开结算，隔日刷新，禁止跨货架买其他物品', () => {
    const p = ready(),
      a = g.buyProgressionSupply(p, 'map_token', 50).nextState;
    expect(a.sect.contribution).toBe(50);
    expect(g.buyProgressionSupply(a, 'map_token', 1).ok).toBe(false);
    const b = g.buyProgressionSupply(a, 'map_token', 100, true).nextState;
    expect(p.resources.spiritStone - b.resources.spiritStone).toBe(g.unitsToMicros(1000));
    expect(g.buyProgressionSupply(b, 'tower_token', 1, true).ok).toBe(false);
    expect(g.buyProgressionSupply(b, 'map_token', 1, true).ok).toBe(false);
    expect(g.streetTokenOffer(g.applyDailyStaminaReset(b, day + 1)).remaining).toBe(100);
    expect(g.validPlayerSaveState(b)).toBe(true);
    const prior = structuredClone(p);
    prior.dailySupplies = { dayKey: day, counts: { map_token: 120 } };
    const restored = g.prepareCloudPlayerSave(prior).state;
    expect(g.buyProgressionSupply(restored, 'map_token', 1).reason).toBe('supply_daily_limit');
    expect(g.countUnlockedItem(restored, 'map_token')).toBe(g.countUnlockedItem(prior, 'map_token'));
  });
});
