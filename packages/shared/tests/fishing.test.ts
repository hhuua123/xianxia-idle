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
    let powered = false;
    for (let key = 0; key < 20; key++) {
      const one = cast(hero(), at(6), key).fishing!.session!, taps = skilled(one);
      let before = g.simulateFishing(one, taps, taps[0]).progress;
      for (let ms = taps[0] + 20; ; ms += 20) {
        const scene = g.simulateFishing(one, taps, ms);
        if (scene.inside) expect(scene.progress).toBeGreaterThan(before);
        powered ||= scene.powerMs > 0;
        before = scene.progress;
        if (scene.result) break;
      }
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
    const fish = Object.fromEntries(spot.fish.filter(f => f.id !== 'jinxuli').map(f => [f.id, { count: 1, best: f.min * 10, firstDay: 1, flawless: 0, kings: 0 }]));
    p.fishing = { ...g.emptyFishing(), pity: { lingxi: g.FISHING.pityLandings }, fish, landed: 9 };
    for (let key = 0; key < 40; key++) expect(cast(p, at(6), key).fishing!.session!.fishId).toBe('jinxuli');
    const noon = finish(cast(p, at(12)));
    expect(noon.fishing!.pity.lingxi).toBe(61);
    const got = finish(cast(noon, at(6)));
    expect(got.fishing!.pity.lingxi).toBe(0);
    expect(got.fishing!.receipt).toMatchObject({ isNew: true, fishId: 'jinxuli' });
    expect(Object.keys(got.fishing!.fish)).toHaveLength(10);
  });

  it('翠微钓台练气后期开放，暗流推钩，灵溪没有暗流', () => {
    const go = (p: g.PlayerState, key = 1) => g.executeFishing(p, { type: 'cast', spotId: 'cuiwei', serial: 1 }, { keyLow: key, keyHigh: 5 }, at(12));
    const late = hero();
    expect(go(late).reason).toBe('fishing_realm');
    late.realm.periodIndex = 2;
    expect(go(hero('foundation')).ok).toBe(true);
    for (const band of g.FISHING.bands) expect(g.fishAt(g.FISHING.spots[1], band.id as g.FishBand).length).toBeGreaterThanOrEqual(6);
    expect(cast(hero()).fishing!.session!.flows).toEqual([]);
    for (let key = 0; key < 100; key++) {
      const r = go(late, key), s = r.nextState.fishing!.session!;
      expect(g.validPlayerSaveState(r.nextState)).toBe(true);
      expect(s.flows.length).toBeGreaterThan(6);
      expect(g.simulateFishing(s, skilled(s), 60000).result).toBe('landed');
      const mid = s.biteMs + 100 + Math.floor((s.flows[0] + s.flows[1]) / 40) * 20;
      const end = s.biteMs + 100 + s.flows[1] - 20;
      const still = { ...s, flows: [] }, taps = [s.biteMs + 100, s.biteMs + 700, s.biteMs + 1300, s.biteMs + 1900, s.biteMs + 2300];
      const a = g.simulateFishing(s, taps, mid), b = g.simulateFishing(still, taps, mid);
      if (a.phase === 'fighting' && b.phase === 'fighting' && end) {
        expect(a.flow).toBe(s.flows[2] ? 1 : -1);
        if (a.hook > 0 && a.hook < 100 && b.hook > 0 && b.hook < 100) expect(Math.sign(a.hook - b.hook)).toBe(a.flow);
      }
    }
  });

  it('鱼王更大更难，久未遇见必出', () => {
    let kings = 0;
    for (let key = 0; key < 1500; key++) {
      const s = cast(hero(), at(6), key).fishing!.session!, max = g.fishConfig(s.fishId)!.max * 10;
      if (s.king) { kings++; expect(s.size).toBeGreaterThan(max); } else expect(s.size).toBeLessThanOrEqual(max);
    }
    expect(kings / 1500).toBeGreaterThan(0.035);
    expect(kings / 1500).toBeLessThan(0.11);
    const p = hero();
    p.fishing = { ...g.emptyFishing(), kingDry: 50, landed: 50, fish: { qingbeiji: { count: 50, best: 60, firstDay: 1, flawless: 0, kings: 0 } },
      dayKey: 20000, used: 5 };
    const got = finish(cast(p));
    const r = got.fishing!.receipt!;
    expect(r).toMatchObject({ king: true, prize: true, marrow: 2, stones: 600 + (r.isNew ? 60 : 0) });
    expect(got.fishing!).toMatchObject({ kingDry: 0 });
    expect(got.fishing!.fish[r.fishId!].kings).toBe(1);
    expect(g.validPlayerSaveState(got)).toBe(true);
    const s = cast(p).fishing!.session!, early = s.biteMs + 100;
    expect(g.simulateFishing(s, [early], early).half).toBeLessThan(g.simulateFishing({ ...s, king: false }, [early], early).half);
  });

  it('鱼王大奖每日两次，跨日重置，脱钩不占次数，背包满时丹药折成灵石', () => {
    const count = (p: g.PlayerState) => p.inventory.filter(i => i.itemId === 'pet_marrow').reduce((n, i) => n + i.quantity, 0);
    const sure = (p: g.PlayerState) => { p.fishing = { ...p.fishing!, kingDry: 50 }; return p; };
    let p = hero();
    p.fishing = { ...g.emptyFishing(), kingDry: 50, landed: 50, dayKey: 20000, used: 5,
      fish: { qingbeiji: { count: 50, best: 60, firstDay: 1, flawless: 0, kings: 0 } } };
    const full = structuredClone(p);
    p = finish(cast(p), []);
    expect(p.fishing!).toMatchObject({ kingPrizes: 0, receipt: { king: false, prize: false, stones: 0, marrow: 0 } });
    for (let i = 0; i < 3; i++) {
      const before = stones(p);
      p = finish(cast(sure(p), at(6) + i));
      const r = p.fishing!.receipt!;
      expect(r).toMatchObject({ king: true, prize: i < 2, marrow: i < 2 ? 2 : 0, stones: (i < 2 ? 600 : 0) + (r.isNew ? 60 : 0) });
      expect(stones(p) - before).toBe(r.stones);
    }
    expect(count(p)).toBe(4);
    expect([g.fishingPrizesLeft(p, at(7)), g.fishingPrizesLeft(p, at(6, 20001))]).toEqual([0, 2]);
    p = finish(cast(sure(p), at(6, 20001)));
    expect(p.fishing!).toMatchObject({ kingPrizes: 1, receipt: { prize: true } });
    expect(g.validPlayerSaveState(p)).toBe(true);

    const room = g.inventoryCapacity(full) - g.occupiedSlots(full);
    for (let i = 0; i < room; i++) full.inventory.push({ instanceId: full.inventoryNextId++, itemId: 'pet_orb', quantity: 1, locked: true, enhanceLevel: 0 });
    const packed = finish(cast(full)), r = packed.fishing!.receipt!;
    expect(r).toMatchObject({ prize: true, marrow: 0, stones: 900 + (r.isNew ? 60 : 0) });
    expect(count(packed)).toBe(0);
    expect(g.validPlayerSaveState(packed)).toBe(true);
  });

  it('集齐一地得称号，可佩戴，只发一次', () => {
    const p = hero();
    p.fishing = { ...g.emptyFishing(), pity: { lingxi: 60 }, landed: 9,
      fish: Object.fromEntries(spot.fish.filter(f => f.id !== 'jinxuli').map(f => [f.id, { count: 1, best: f.min * 10, firstDay: 1, flawless: 0, kings: 0 }])) };
    const done = finish(cast(p));
    expect(done.fishing!.receipt!.titles).toEqual(['灵溪钓客']);
    expect(done.unlockedTitleIds).toContain('灵溪钓客');
    expect(done.unlockedTitleIds).not.toContain('寒潭钓叟');
    expect(g.equipTitle(done, '灵溪钓客').ok).toBe(true);
    expect(g.validPlayerSaveState(done)).toBe(true);
    const again = finish(cast(done));
    expect(again.fishing!.receipt!.titles).toEqual([]);
  });

  it('今日鱼讯按日轮换，当天更易上钩、更易出鱼王', () => {
    for (const s of g.FISHING.spots) {
      const six = Array.from({ length: 6 }, (_, i) => g.fishingNews(s, 20000 + i));
      expect(new Set(six.map(f => f.id)).size).toBe(6);
      expect(six.every(f => f.rarity !== 'common')).toBe(true);
    }
    const target = spot.fish.find(f => f.id === 'jinxuli')!;
    const on = Array.from({ length: 6 }, (_, i) => 20000 + i).find(d => g.fishingNews(spot, d) === target)!;
    const count = (day: number) => {
      let seen = 0, kings = 0;
      for (let key = 0; key < 3000; key++) {
        const s = cast(hero(), at(6, day), key).fishing!.session!;
        if (s.fishId === target.id) { seen++; if (s.king) kings++; }
      }
      return { seen, kings };
    };
    const lucky = count(on), plain = count(on + 1);
    expect(lucky.seen).toBeGreaterThan(plain.seen * 2);
    expect(lucky.kings / lucky.seen).toBeGreaterThan(0.06);
    const catchOn = (day: number) => {
      for (let key = 0; ; key++) {
        const p = cast(hero(), at(6, day), key);
        if (p.fishing!.session!.fishId === target.id) return finish(p).fishing!.receipt!.news;
      }
    };
    expect([catchOn(on), catchOn(on + 1)]).toEqual([true, false]);
  });

  it('鱼王先出缺的种类，集齐鱼王得称号', () => {
    const p = hero();
    p.fishing = { ...g.emptyFishing(), kingDry: 50, landed: 60, fish: Object.fromEntries(spot.fish.map(f =>
      [f.id, { count: 6, best: f.min * 10, firstDay: 1, flawless: 0, kings: f.id === 'jinxuli' ? 0 : 1 }])) };
    p.unlockedTitleIds.push('灵溪钓客');
    for (let key = 0; key < 40; key++) expect(cast(p, at(6), key).fishing!.session!).toMatchObject({ fishId: 'jinxuli', king: true });
    expect(cast(p, at(12)).fishing!.session!.king).toBe(true);
    const done = finish(cast(p));
    expect(done.fishing!.receipt!.titles).toEqual(['金鳞钓主']);
    expect(g.equipTitle(done, '金鳞钓主').ok).toBe(true);
    expect(g.validPlayerSaveState(done)).toBe(true);
  });

  it('坏存档被拒绝', () => {
    const p = finish(cast(hero()));
    expect(g.validPlayerSaveState(p)).toBe(true);
    for (const broken of [{ used: 6 }, { landed: 9 }, { fish: { nope: { count: 1, best: 1, firstDay: 1, flawless: 0, kings: 0 } } }, { pity: { nope: 1 } }])
      expect(g.validFishing({ ...p.fishing, ...broken })).toBe(false);
  });
});
