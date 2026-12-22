import { describe, expect, it } from 'vitest';
import * as g from '../index';

const at = (hour: number, day = 20000) => (day * 86400 + (hour - 8) * 3600) * 1000;
const hero = (realmId: g.RealmId = 'qi') => {
  const p = g.testSpiritRoots(g.createInitialPlayerState(), 7, 19).nextState;
  p.realm = { ...p.realm, realmId };
  return p;
};
const spot = g.FISHING.spots[0];
const stones = (p: g.PlayerState) => g.resourceUnits(p.resources.spiritStone);
function cast(p: g.PlayerState, now = at(6), key = 1) {
  const r = g.executeFishing(p, { type: 'cast', spotId: 'lingxi', serial: g.fishingState(p).serial + 1 }, { keyLow: key, keyHigh: 5 }, now);
  if (!r.ok) throw new Error(r.reason);
  return r.nextState;
}
/** 看着拉力收放的玩家，必能上岸。 */
function skilled(s: g.FishingSession) {
  const taps = [s.biteMs + 200];
  let last = 50;
  for (let ms = taps[0] + 40; ; ms += 40) {
    const scene = g.simulateFishing(s, taps, ms);
    if (scene.result) return taps;
    const want = scene.hook + (scene.hook - last) * 6 < scene.fish;
    last = scene.hook;
    if (want !== scene.held) taps.push(ms + 20);
  }
}
const seed = { keyLow: 1, keyHigh: 1 };
function finish(p: g.PlayerState, taps?: number[], late = 60000) {
  const s = p.fishing!.session!;
  const r = g.executeFishing(p, { type: 'finish', runId: s.runId, taps: taps ?? skilled(s) }, seed, s.castAtMs + late);
  if (!r.ok) throw new Error(r.reason);
  return r.nextState;
}

describe('灵溪垂钓', () => {
  it('配置完整：每个时辰都有鱼，鱼与种类不重复，越稀有鱼圈越窄、收得越慢', () => {
    for (const band of g.FISHING.bands) expect(g.fishAt(spot, band.id as g.FishBand).length).toBeGreaterThanOrEqual(6);
    expect(new Set(spot.fish.map(f => f.id)).size).toBe(10);
    expect(spot.fish.every(f => f.min > 0 && f.max > f.min && g.FISHING.rarities[f.rarity] && g.FISHING.styles[f.style])).toBe(true);
    const tiers = (['common', 'fine', 'rare', 'legend'] as const).map(id => g.FISHING.rarities[id]);
    for (let i = 1; i < 4; i++) {
      expect(tiers[i].ring).toBeLessThanOrEqual(tiers[i - 1].ring);
      expect(tiers[i].gain).toBeLessThan(tiers[i - 1].gain);
    }
    expect([4, 5, 9, 10, 16, 17, 20, 21, 23, 0].map(h => g.fishingBand(at(h))))
      .toEqual(['night', 'dawn', 'dawn', 'day', 'day', 'dusk', 'dusk', 'night', 'night', 'night']);
  });

  it('咬钩、假动作与挣扎由种子决定，只抽当前时辰的鱼', () => {
    for (let key = 0; key < 300; key++) for (const hour of [6, 12, 18, 23]) {
      const s = cast(hero(), at(hour), key).fishing!.session!;
      expect(g.fishConfig(s.fishId)!.bands).toContain(g.fishingBand(at(hour)));
      expect(s.feints.every(ms => ms + g.FISHING.feel.feintMs < s.biteMs)).toBe(true);
      expect(g.validFishing({ ...g.emptyFishing(), serial: 1, session: s })).toBe(true);
    }
    expect(cast(hero())).toEqual(cast(hero()));
  });

  it('提早惊鱼、太晚错过，死按或撒手都会脱钩，跟着鱼圈能上岸', () => {
    const s = cast(hero()).fishing!.session!, end = 60000;
    expect(g.simulateFishing(s, [s.biteMs - 20], end).result).toBe('early');
    expect(g.simulateFishing(s, [], end).result).toBe('late');
    expect(g.simulateFishing(s, [s.biteMs + 720], end).result).toBe('late');
    expect(g.simulateFishing({ ...s, calm: true }, [s.biteMs + 720], end).result).not.toBe('late');
    expect(g.simulateFishing(s, [s.biteMs + 100], end).result).toBe('escaped');
    expect(g.simulateFishing(s, [s.biteMs + 100, s.biteMs + 120], end).result).toBe('escaped');
    for (let key = 0; key < 200; key++) {
      const one = cast(hero(), at(6), key).fishing!.session!;
      expect(g.simulateFishing(one, skilled(one), end).result).toBe('landed');
    }
  });

  it('及时提竿起步更快，圈内涨、圈外掉，守住圈心触发灵竿', () => {
    const s = cast(hero()).fishing!.session!, f = g.FISHING.feel;
    const at0 = (late: number) => g.simulateFishing(s, [s.biteMs + late], s.biteMs + late);
    expect(at0(100)).toMatchObject({ sharp: true });
    expect(at0(100).progress).toBeGreaterThan(f.perfectProgress);
    expect(at0(500).progress).toBeLessThan(f.startProgress + 1);
    const taps = skilled(s);
    let powered = false, before = at0(200).progress;
    for (let ms = taps[0] + 20; ; ms += 20) {
      const scene = g.simulateFishing(s, taps, ms);
      if (scene.inside) expect(scene.progress).toBeGreaterThan(before);
      powered ||= scene.powerMs > 0;
      before = scene.progress;
      if (scene.result) break;
    }
    expect(powered).toBe(true);
  });

  it('前五竿有奖，失败有保底，之后只记鱼获；跨日按抛竿那天计次', () => {
    let p = hero();
    const start = stones(p);
    p = finish(cast(p), []);
    expect(p.fishing!.receipt).toMatchObject({ result: 'late', stones: 10, paid: true, fishId: null });
    let expected = 10;
    for (let i = 1; i < 8; i++) {
      p = finish(cast(p, at(6) + i, i * 13));
      const r = p.fishing!.receipt!;
      expect(r.paid).toBe(i < 5);
      expect(r.stones).toBe((i < 5 ? 30 : 0) + (r.isNew ? 60 : 0));
      expected += r.stones;
    }
    expect(stones(p) - start).toBe(expected);
    expect(g.fishingPaidLeft(p, at(7))).toBe(0);
    expect(g.fishingPaidLeft(p, at(0, 20001))).toBe(5);
    expect(p.fishing!).toMatchObject({ landed: 7, streak: 7, topStreak: 7 });
    // 子时前抛、子时后收，仍占前一天的次数。
    p = finish(cast(hero(), at(24) - 1000));
    expect(g.fishingPaidLeft(p, at(24) - 1)).toBe(4);
    expect(g.fishingPaidLeft(p, at(24) + 60000)).toBe(5);
    expect(g.validPlayerSaveState(p)).toBe(true);
  });

  it('奖励随境界提高，练气前不能抛竿', () => {
    expect((['qi', 'foundation', 'jindan', 'yuanying'] as const).map(r => g.fishingReward(hero(r)).landed)).toEqual([30, 60, 150, 150]);
    expect(g.executeFishing(hero('body'), { type: 'cast', spotId: 'lingxi', serial: 1 }, seed, at(6)).reason).toBe('fishing_realm');
  });

  it('不能重抽、重复结算、提前上报或伪造输入；中途离开按失败', () => {
    const p = cast(hero()), s = p.fishing!.session!;
    const done = (taps: number[], now: number, leave?: boolean) =>
      g.executeFishing(p, { type: 'finish', runId: 1, taps, leave }, seed, now);
    expect(g.executeFishing(p, { type: 'cast', spotId: 'lingxi', serial: 2 }, seed, at(6)).reason).toBe('fishing_active');
    expect(done(skilled(s), s.castAtMs + s.biteMs).reason).toBe('fishing_clock');
    for (const bad of [[s.biteMs + 1], [6000, 6000], [6000, 5000], [-20]]) expect(done(bad, s.castAtMs + 60000).reason).toBe('fishing_inputs');
    const left = done(skilled(s), s.castAtMs + 60000, true);
    expect(left.nextState.fishing!.receipt).toMatchObject({ result: 'left', stones: 10 });
    expect(left.nextState.fishing!.landed).toBe(0);
    const after = finish(p);
    expect(g.executeFishing(after, { type: 'finish', runId: 1, taps: [] }, seed, s.castAtMs + 60000).reason).toBe('fishing_stale');
  });

  it('久无新鱼时保底出未收集的种类，当前时辰没有则保留', () => {
    const p = hero();
    const fish = Object.fromEntries(spot.fish.filter(f => f.id !== 'jinxuli').map(f => [f.id, { count: 1, best: f.min * 10, firstDay: 1, flawless: 0 }]));
    p.fishing = { ...g.emptyFishing(), pity: { lingxi: g.FISHING.pityLandings }, fish, landed: 9 };
    for (let key = 0; key < 40; key++) expect(cast(p, at(6), key).fishing!.session!.fishId).toBe('jinxuli');
    const noon = finish(cast(p, at(12)));
    expect(noon.fishing!.pity.lingxi).toBe(61);
    const got = finish(cast(noon, at(6)));
    expect(got.fishing!.pity.lingxi).toBe(0);
    expect(got.fishing!.receipt).toMatchObject({ isNew: true, fishId: 'jinxuli' });
    expect(Object.keys(got.fishing!.fish)).toHaveLength(10);
  });

  it('坏存档被拒绝', () => {
    const p = finish(cast(hero()));
    expect(g.validPlayerSaveState(p)).toBe(true);
    for (const broken of [{ used: 6 }, { landed: 9 }, { fish: { nope: { count: 1, best: 1, firstDay: 1, flawless: 0 } } }, { pity: { nope: 1 } }])
      expect(g.validFishing({ ...p.fishing, ...broken })).toBe(false);
  });
});
