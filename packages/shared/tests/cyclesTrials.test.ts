import { legacyCultivationAmount } from '../engine/cultivationMoney';
import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  clonePlayerState,
  getWorldCycleStatus,
  getNextFairYears,
  CYCLE_CONFIG,
  TRIAL_CONFIG,
  validateCycleFile,
  validateTrialsFile,
  applyTimeTick,
  getPillCraftPlan,
  craftPill,
  useCraftedPill,
  addItem,
  joinSect,
  betraySect,
  unitsToMicros,
  challengeSectForbidden,
  challengeWendingTower,
  challengeSwordArena,
  claimWendingDailyReward,
  prepareDajinPortal,
  buyTianchuanFairItem,
  getGongfaOfferQuote, getGongfaSource,
  validEventState,
  REALMS,
  type PlayerState,
} from '../index';
import { deepFreeze } from './deepFreeze';
import legacy from './fixtures/gongfa/legacy-saves.json';
const seed = { keyLow: 1, keyHigh: 2 };
function ready() {
  let p = createInitialPlayerState();
  p.realm.realmId = 'yuanying';
  p.lifespan.base = 1200;
  p.resources.spiritStone = unitsToMicros(50000);
  p.resources.herb = unitsToMicros(5000);
  p = joinSect(p, 'qingyun').nextState;
  p.sect.rank = 4;
  p.stamina.lastResetDayKey = 0;
  return p;
}
function withItem(p: PlayerState, id: string, n = 1) {
  const r = addItem(p, id, n);
  expect(r.ok).toBe(true);
  return r.nextState;
}
describe('12年轮换，9年囤货与3年绽放', () => {
  it.each([
    [0, 'calm', 0],
    [8.999, 'calm', 0],
    [9, 'alchemy_day', 0],
    [11.999, 'alchemy_day', 0],
    [12, 'calm', 1],
    [21, 'spirit_tide', 1],
    [24, 'calm', 2],
    [33, 'tianchuan_fair', 2],
    [36, 'calm', 3],
    [45, 'alchemy_day', 3],
  ] as const)('年份 %s → %s 轮次%s', (age, type, id) => {
    const s = getWorldCycleStatus(age);
    expect(s.type).toBe(type);
    expect(s.cycleId).toBe(id);
    expect(s.remainingYears).toBeGreaterThan(0);
    expect(s.remainingYears).toBeLessThanOrEqual(CYCLE_CONFIG.calmYears);
    expect(getWorldCycleStatus(age)).toEqual(s);
  });
  it('非法年份拒绝、下期预告与易宝倒计时正确、配置拒绝缺项与错误门派投影', () => {
    for (const age of [-1, NaN, Infinity]) expect(() => getWorldCycleStatus(age)).toThrow();
    expect(getWorldCycleStatus(10).nextEvent.id).toBe('spirit_tide');
    expect(getWorldCycleStatus(0).nextEvent.id).toBe('alchemy_day');
    expect(getWorldCycleStatus(12).nextEvent.id).toBe('spirit_tide');
    expect(getNextFairYears(33)).toBe(0);
    expect(getNextFairYears(34)).toBe(0);
    expect(getNextFairYears(36)).toBe(33);
    expect(() => validateCycleFile({ ...CYCLE_CONFIG, order: [] })).toThrow();
    expect(() =>
      validateTrialsFile({
        ...TRIAL_CONFIG,
        arena: { ...TRIAL_CONFIG.arena, projections: TRIAL_CONFIG.arena.projections.slice(1) },
      }),
    ).toThrow();
  });
  it('丹火为+15个百分点，潮汐只翻倍悟道丹与修为，不翻倍疗伤或灵气', () => {
    let p = withItem(ready(), 'lingcao_1', 20);
    p.age = 8;
    const before = getPillCraftPlan(p, 'craft_healing_pill', true)!;
    p.age = 9;
    expect(
      getPillCraftPlan(p, 'craft_healing_pill', true)!.patternedChance - before.patternedChance,
    ).toBeCloseTo(0.15);
    let found = false;
    for (let i = 0; i < 1000; i++) {
      const r = craftPill(p, 'craft_healing_pill', true, { keyLow: i, keyHigh: 2 });
      if (r.ok && r.detail.patterned) {
        found = true;
        deepFreeze(p);
        expect(craftPill(p, 'craft_healing_pill', true, { keyLow: i, keyHigh: 2 })).toEqual(r);
        break;
      }
    }
    expect(found).toBe(true);
    const plain = withItem(ready(), 'insight_pill:patterned');
    plain.age = 20;
    const tide = clonePlayerState(plain);
    tide.age = 21;
    const n = useCraftedPill(plain, plain.inventory.at(-1)!.instanceId),
      t = useCraftedPill(tide, tide.inventory.at(-1)!.instanceId);
    expect(t.nextState.realm.cultivationMicro).toBe(legacyCultivationAmount(n.nextState.realm.cultivationMicro) * 2);
    const a = applyTimeTick(plain, 60),
      b = applyTimeTick(tide, 60);
    expect(b.summary.cultivationGainedMicro).toBe(legacyCultivationAmount(a.summary.cultivationGainedMicro) * 2);
    expect(b.summary.qiGained).toBe(a.summary.qiGained);
  });
  it.each([20, 21, 23, 24])('跨潮汐边界整段与逐秒/不等长分批逐微一致，起点%s年', (age) => {
    const p = ready();
    p.age = age + 7199 / 7200;
    p.realm.realmId = 'body';
    p.cultivationBuff = { efficiencyRate: 1.25, remainingSeconds: 4000 };
    p.injury = { active: true, healAtAge: p.age + 1800 / 7200 };
    p.lifespan.base = p.age + 3600 / 7200;
    const whole = applyTimeTick(p, 7201);
    let split = p,
      gain = 0;
    for (const n of [1, 3, 1196, 1800, 3000, 1201]) {
      const t = applyTimeTick(split, n);
      split = t.nextState;
      gain += legacyCultivationAmount(t.summary.cultivationGainedMicro);
    }
    expect(gain).toBe(whole.summary.cultivationGainedMicro);
    expect(split.realm).toEqual(whole.nextState.realm);
    expect(split.spiritQi).toBe(whole.nextState.spiritQi);
    let seconds = p,
      total = 0;
    for (let i = 0; i < 7201; i++) {
      const t = applyTimeTick(seconds, 1);
      seconds = t.nextState;
      total += legacyCultivationAmount(t.summary.cultivationGainedMicro);
    }
    expect(total).toBe(whole.summary.cultivationGainedMicro);
    expect(seconds.realm).toEqual(whole.nextState.realm);
  });
  it('易宝限购跨期恢复，非当期/余款不足/满包原子拒绝，输入冻结与领取记录持久', () => {
    let p = ready();
    const g = CYCLE_CONFIG.fairItems[0];
    const quote = getGongfaOfferQuote(p, g.itemId)!;
    const buy = (state: PlayerState) => buyTianchuanFairItem(state, quote.itemId, quote);
    expect(buy(p).reason).toBe('fair_not_open');
    p.age = 33;
    deepFreeze(p);
    const r = buy(p);
    expect(r.ok).toBe(true);
    expect(r.nextState.resources.spiritStone).toBe(
      p.resources.spiritStone - unitsToMicros(g.price),
    );
    expect(r.nextState.fairPurchases.counts[getGongfaSource(g.itemId)!.legacyItemId]).toBe(1);
    expect(buy(r.nextState).reason).toBe('fair_limit_reached');
    const next = clonePlayerState(r.nextState);
    next.age = 69;
    expect(buy(next).ok).toBe(true);
    const poor = clonePlayerState(p);
    poor.resources.spiritStone = unitsToMicros(g.price) - 1;
    expect(buy(poor).nextState).toBe(poor);
    const full = withItem(p, 'gift_sword', 37);
    expect(full.inventory).toHaveLength(38);
    expect(buy(full).nextState).toBe(full);
  });
});
describe('禁地、问鼎与论剑首通', () => {
  it('禁地逐层与金丹执事门槛，六层首通发唯一荐书且叛门不重置', () => {
    const p = ready(),
      low = clonePlayerState(p);
    low.realm.realmId = 'foundation';
    expect(challengeSectForbidden(low, 1, seed).reason).toBe('forbidden_locked');
    low.realm.realmId = 'jindan';
    low.sect.rank = 2;
    expect(challengeSectForbidden(low, 1, seed).ok).toBe(false);
    expect(challengeSectForbidden(p, 2, seed).reason).toBe('trial_floor_order');
    let next = p;
    deepFreeze(p);
    for (let i = 1; i <= 6; i++) {
      const r = challengeSectForbidden(next, i, seed, i === 5 ? getGongfaOfferQuote(next, TRIAL_CONFIG.forbidden.floors[4].reward.items[2].itemId) : undefined);
      expect(r.ok).toBe(true);
      expect(r.detail?.won).toBe(true);
      // 头像只作展示：守关者按层取图，左右护法与玩家固定
      expect(r.detail?.report?.roster?.map((u) => u.portrait)).toEqual([
        '/assets/portraits/battle/player_wuming.webp',
        `/assets/portraits/battle/forbidden_${i}.webp`,
        '/assets/portraits/battle/guardian_left.webp',
        '/assets/portraits/battle/guardian_right.webp',
      ]);
      next = r.nextState;
      expect(r.detail?.reputation).toBe([30,40,50,60,80,100][i-1]);
      expect(next.trials.sectForbiddenFloor).toBe(i);
    }
    expect(next.inventory.filter((i) => i.itemId === 'dajin_token')).toHaveLength(1);
    expect(challengeSectForbidden(next, 6, seed).nextState).toBe(next);
    expect(betraySect(next).nextState.trials.sectForbiddenFloor).toBe(6);
    expect(p.trials.sectForbiddenFloor).toBe(0);
  });
  it('问鼎前20层里程碑只发一次，每日俸禄随最高层计算，跨日/假日与溢出拦截', () => {
    let p = ready();
    expect(challengeWendingTower(p, 2, seed).ok).toBe(false);
    for (let i = 1; i <= 20; i++) {
      const r = challengeWendingTower(p, i, seed);
      expect(r.ok && r.detail?.won).toBe(true);
      expect(r.detail?.reputation).toBe(i===10?20:i===20?30:0);
      expect(r.nextState.reputation).toBe(p.reputation+(i===10?20:i===20?30:0));
      expect(r.detail?.reward.spiritStones).toBe(25+i*2+(i % 5 === 0 ? i * 25 : 0));
      p = r.nextState;
    }
    expect(claimWendingDailyReward(p,p.stamina.lastResetDayKey)).toMatchObject({ok:false,reason:'tower_salary_retired',nextState:p});
  });
  it.each(TRIAL_CONFIG.arena.projections)(
    '$sectId投影真实战斗、首胜奖励与声望与确定性，重复不发奖',
    (e) => {
      const p = ready();
      deepFreeze(p);
      const r = challengeSwordArena(p, e.sectId, seed, 'qi');
      expect(r).toEqual(challengeSwordArena(p, e.sectId, seed, 'qi'));
      expect(r.ok && r.detail?.won).toBe(true);
      expect(r.nextState.sect.reputation - p.sect.reputation).toBe(TRIAL_CONFIG.arena.stages[0].reputation);
      expect(r.detail?.title).toBeUndefined();
      expect(r.nextState.unlockedTitleIds).toEqual(p.unlockedTitleIds);
      expect(challengeSwordArena(r.nextState, e.sectId, seed, 'qi').nextState).toBe(r.nextState);
    },
  );
  it('战败/平局不推进、不发奖；胜出但满包时连奖励和进度一起回滚', () => {
    const p = createInitialPlayerState();
    p.realm.realmId = TRIAL_CONFIG.tower.requiredRealm;
    p.age = 1300;
    const lost = challengeWendingTower(
      { ...p, trials: { ...p.trials, wendingMaxFloor: 19, wendingDayKey:p.stamina.lastResetDayKey,wendingDailyFloor:19 } },
      20,
      seed,
    );
    expect(lost.ok).toBe(true);
    expect(lost.detail?.won).toBe(false);
    expect(lost.nextState.trials.wendingMaxFloor).toBe(19);
    expect(lost.nextState.resources).toEqual(p.resources);
    const full = withItem(ready(), 'gift_sword', 37);
    expect(challengeSectForbidden(full, 1, seed).nextState).toBe(full);
    expect(challengeSectForbidden(ready(), 1, { keyLow: NaN, keyHigh: 2 }).ok).toBe(false);
  });
  it('传送阵五项缺一不可、扣费精确且只能准备一次，信物保留、不切世界层', () => {
    let p = withItem(ready(), 'dajin_token');
    p.trials.wendingMaxFloor = 10;
    p.realm.periodIndex = 1;
    p.realm.layer = 10;
    for (const progress of Object.values(p.mapProgress.realms)) {
      progress.exploration = 30;
      progress.bossDefeated = true;
    }
    for (const mutate of [
      (q: PlayerState) => { q.realm.periodIndex = 0; },
      (q: PlayerState) => { q.realm.layer = 9; },
      (q: PlayerState) => { q.mapProgress.realms.jieyuan.bossDefeated = false; },
      (q: PlayerState) => {
        q.realm.realmId = 'jindan';
      },
      (q: PlayerState) => {
        q.inventory = q.inventory.filter((i) => i.itemId !== 'dajin_token');
      },
      (q: PlayerState) => {
        q.trials.wendingMaxFloor = 9;
      },
      (q: PlayerState) => {
        q.resources.spiritStone = unitsToMicros(TRIAL_CONFIG.portal.spiritStoneCost) - 1;
      },
    ]) {
      const q = clonePlayerState(p);
      mutate(q);
      expect(prepareDajinPortal(q).nextState).toBe(q);
    }
    p.resources.spiritStone = unitsToMicros(TRIAL_CONFIG.portal.spiritStoneCost);
    deepFreeze(p);
    const r = prepareDajinPortal(p);
    expect(r.ok).toBe(true);
    expect(r.nextState.resources.spiritStone).toBe(0);
    expect(r.nextState.trials.dajinPortalReady).toBe(true);
    expect(r.nextState.worldLayer).toBe('chuanguo');
    expect(r.nextState.inventory.some((i) => i.itemId === 'dajin_token')).toBe(true);
    expect(validEventState(r.nextState)).toBe(true);
    expect(prepareDajinPortal(r.nextState).nextState).toBe(r.nextState);
  });
});

it('216组境界×本源×衰朽×重伤×天象边界分批逐微一致', () => {
  let count = 0;
  for (const realm of REALMS)
    for (const level of [1, 4, 9])
      for (const decay of [false, true])
        for (const injury of [false, true])
          for (const age of [20.75, 23.75, 32.75]) {
            const p = structuredClone(legacy.initial) as PlayerState;
            p.realm.realmId = realm.id;
            p.age = age;
            p.lifespan.base = decay ? age + 0.2 : 5000;
            p.skills.learned.manual_breath.level = level;
            if (level === 9) p.daoCodex = ['manual_breath'];
            p.skills.originSkillId = 'manual_breath';
            p.cultivationBuff = { remainingSeconds: 1000, efficiencyRate: 1.25 };
            p.injury = { active: injury, healAtAge: age + 0.1 };
            const whole = applyTimeTick(p, 3600);
            let split = p,
              sum = 0;
            for (const n of [1, 17, 582, 400, 800, 1800]) {
              const r = applyTimeTick(split, n);
              split = r.nextState;
              sum += legacyCultivationAmount(r.summary.cultivationGainedMicro);
            }
            expect(sum).toBe(whole.summary.cultivationGainedMicro);
            expect(split.realm).toEqual(whole.nextState.realm);
            expect(split.spiritQi).toBe(whole.nextState.spiritQi);
            expect(split.age).toBe(whole.nextState.age);
            count++;
          }
  expect(count).toBe(216);
});
it('高龄跨潮汐边界整天与86400次逐秒结算同额、年龄不积累浮点偏移，72h仍封顶', () => {
  const p = ready();
  p.age = 981 - 1 / 7200;
  const whole = applyTimeTick(p, 86400);
  let split = p,
    sum = 0;
  for (let i = 0; i < 86400; i++) {
    const r = applyTimeTick(split, 1);
    split = r.nextState;
    sum += legacyCultivationAmount(r.summary.cultivationGainedMicro);
  }
  expect(sum).toBe(whole.summary.cultivationGainedMicro);
  expect(split.age).toBe(whole.nextState.age);
  expect(split.realm).toEqual(whole.nextState.realm);
  expect(applyTimeTick(p, 259200).nextState).toEqual(whole.nextState);
});
