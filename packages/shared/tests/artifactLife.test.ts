import { describe, expect, it } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
import { getBaseV3RateMicro, getV3RateMicro } from '../engine/cultivationV3';

const seed = { keyLow: 12, keyHigh: 34 };
const now = 8640000000;
const duration = g.ALCHEMY.batchDurationMs;
const recipeId = 'foundation_breakthrough';
function player() {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'jindan';
  p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
  p = g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(p, 0), 1), 2, true);
  p = g.applyDailyStaminaReset(g.joinSect(p, 'qingyun').nextState, 100);
  p.resources.spiritStone = g.unitsToMicros(100000);
  p.spiritQi = 0;
  return p;
}
function wear(p: g.PlayerState, skill: number, passive: number, rune: number, branch = -1) {
  const branches = Array(20).fill(-1);
  branches[skill] = branch;
  const artifact: g.ArtifactInstance = {
    id: 1,
    form: 0,
    prefix: 0,
    middle: 0,
    grade: 0,
    plus: 0,
    warmMs: 0,
    steady: 0,
    skill,
    passive,
    level: 5,
    passiveLevel: 5,
    trigger: 0,
    branch,
    branches,
    runes: [{ id: rune, grade: 0 }],
    candidate: null,
    pity: 0,
    freeReshape: false,
    locked: false,
    paid: [3, 3, 3, 3],
    paidSpirit: [0, 0, 0, 0, 0, 0],
  };
  p.artifacts.list = [artifact];
  if (!p.artifacts.learned.includes(skill)) p.artifacts.learned.push(skill);
  p.artifacts.equipped = 1;
  p.artifacts.nextId = 2;
  return artifact;
}
function alchemist() {
  let p = player();
  p.alchemy = { ...g.freshAlchemy(), learnedRecipes: [recipeId], rank: 1, apprenticed: true };
  p.resources.herb = g.unitsToMicros(5000);
  for (const id of ['lingcao_2', 'jingpo_2', 'yaodan_2', 'yaorou_2']) p = g.addItem(p, id, 200).nextState;
  return p;
}
function brew(p: g.PlayerState, batches = 1, keyLow = 12) {
  const intent = { type: 'craft' as const, recipeId, batches };
  const result = g.executeAlchemy(
    p,
    { intent, quote: g.alchemyQuote(p, intent), actionId: p.alchemy!.actionId + 1 },
    { ...seed, keyLow },
  );
  if (!result.ok) throw Error(result.reason);
  return result.nextState;
}
describe('本命法宝 · 生活活动', () => {
  it('先扣后返，逐炉向上扣、向下返，净消耗不少于原价八成', () => {
    const p = player();
    const a = wear(p, 13, 17, 11, 0);
    expect(g.artifactForging(p, 1000, 100).iron).toEqual({ paid: 860, refund: 60, saved: 200 });
    a.branch = 1;
    expect(g.artifactForging(p, 1000, 101).rent).toEqual({ paid: 101, refund: 10, saved: 10 });
    for (const cost of [0, 1, 2, 7, 13, 31, 1000, 1001]) {
      const { paid, refund } = g.artifactPayment(cost, 2000, 1200);
      expect(paid).toBe(Math.ceil((cost * 85) / 100));
      expect(paid - refund).toBeGreaterThanOrEqual(Math.ceil((cost * 8) / 10));
    }
  });

  it('普通炼器在开炉时锁定返还，出炉后重复推进不返第二次', () => {
    let p = player();
    const recipe = g.FORGING.recipes[0];
    p.forging = { ...g.freshForging(), rank: 1, apprenticed: true };
    p.resources.iron = g.unitsToMicros(10000);
    for (const m of recipe.materials) p = g.addItem(p, m.itemId, m.quantity).nextState;
    wear(p, 13, 17, 11, 1);
    const plan = g.getForgingPlan(p, recipe.id)!;
    const intent = { type: 'craft' as const, recipeId: recipe.id };
    const start = g.executeForging(p, { intent, quote: g.forgingQuote(p, intent), actionId: 1 }, seed);
    expect(start.ok).toBe(true);
    const running = start.nextState;
    expect(running.resources.iron).toBe(p.resources.iron - g.unitsToMicros(plan.price.iron.paid));
    running.artifacts.equipped = null;
    const done = g.advanceForgingTime(running, 5000);
    expect(done.resources.iron).toBe(running.resources.iron + g.unitsToMicros(plan.price.iron.refund));
    expect(done.resources.spiritStone).toBe(
      running.resources.spiritStone + g.unitsToMicros(plan.price.rent.refund),
    );
    expect(g.advanceForgingTime(done, 5000)).toEqual(done);
  });

  it('双成可达14颗，纳戒剩余13个位置不可开炉，随机增量不影响原始产量', () => {
    const p = alchemist();
    wear(p, 12, 16, 10, 0);
    expect(g.getAlchemyPlan(p, recipeId)!.bonus).toMatchObject({
      herb: { paid: 688 },
      max: 14,
      chance: 2500,
      extra: 2,
    });
    let max = 0;
    for (let k = 1; k <= 400 && max < 14; k++) {
      const next = brew(p, 1, k);
      const job = next.alchemy!.job!;
      max = Math.max(max, job.quantities[0]);
      const normal = brew({ ...p, artifacts: g.emptyArtifacts() }, 1, k);
      expect(job.quantities[0] - normal.alchemy!.job!.quantities[0]).toBe(job.reserve!.extra);
      expect(g.validAlchemy(next)).toBe(true);
    }
    expect(max).toBe(14);
    const itemId = g.getAlchemyPlan(p, recipeId)!.recipe.itemId;
    let full = g.addItem(p, itemId, 999986).nextState;
    full = g.addItem(full, 'gift_sword', 38 - full.inventory.length).nextState;
    expect(g.getAlchemyPlan(full, recipeId)!.reason).toBe('inventory_full');
    full.artifacts.equipped = null;
    expect(g.getAlchemyPlan(full, recipeId)!.reason).toBeNull();
  });

  it('稳丹每两炉多一颗，按件计数；更换后按下一炉补差，不足暂停', () => {
    const p = alchemist();
    wear(p, 12, 16, 10, 1);
    p.resources.herb = g.unitsToMicros(688 * 2);
    const collect = (s:g.PlayerState) => {
      const intent={type:'collect'} as const;
      const result=g.executeAlchemy(s,{intent,actionId:s.alchemy!.actionId+1,quote:g.alchemyQuote(s,intent)},{keyLow:1,keyHigh:2});
      expect(result.ok).toBe(true);
      return result.nextState;
    };
    // Simulate two furnaces already reserved before the single-furnace patch.
    const start = brew(deepFreeze(p));
    const job=start.alchemy!.job!;
    job.quantities.push(9);
    job.reserve!.rolls.push(9999);
    job.reserve!.saved*=2;
    start.resources.herb-=g.unitsToMicros(job.reserve!.herb);
    start.resources.spiritStone-=g.unitsToMicros(job.reserve!.rent);
    const first = start.alchemy!.job!.quantities[0];
    const second = start.alchemy!.job!.quantities[1];
    const snap = structuredClone(start);
    expect(g.publicDailyRealmPlayer(start).alchemy!.job!.reserve!.rolls).toEqual([0, 0]);
    expect(start).toEqual(snap);
    expect(start.artifacts.list[0].steady).toBe(1);
    const mid = g.advanceAlchemyTime(start, duration);
    expect(mid.artifacts.list[0].steady).toBe(0);
    expect(mid.alchemy!.job!.quantities[1]).toBe(second + 1);
    expect(g.advanceAlchemyTime(mid, duration)).toEqual(g.advanceAlchemyTime(start, duration * 2));
    const separate = g.advanceAlchemyTime(brew(collect(g.advanceAlchemyTime(brew(p), duration))), duration);
    expect(separate.artifacts.list[0].steady).toBe(0);
    expect(separate.resources).toEqual(g.advanceAlchemyTime(start, duration * 2).resources);
    start.artifacts.equipped = null;
    const paused = g.advanceAlchemyTime(start, duration * 2);
    expect(paused.alchemy!.job!.reserve?.paused).toBe('herb');
    expect(collect(paused).alchemy!.crafted['1']).toBe(first);
    expect(g.advanceAlchemyTime(paused, duration)).toEqual(paused);
    paused.resources.herb = g.unitsToMicros(112);
    const done = collect(collect(g.advanceAlchemyTime(paused, duration)));
    expect(done.alchemy!.crafted['1']).toBe(first + second);
    expect(done.resources.herb).toBe(0);
    expect(done.artifacts.list[0].steady).toBe(1);
  });

  it('闭关令 30/60/120 分钟按单次时长加算封顶，日常闭关仅被动', () => {
    const p = player();
    const a = wear(p, 17, 0, 0, 0);
    const base = getBaseV3RateMicro(
      p,
      g.getCultivationLayer(p.realm, p.cultivationRulesVersion).basePerRoundPoints,
    );
    for (const seconds of [1800, 3600, 7200]) {
      for (const branch of [0, 1]) {
        a.branch = branch;
        const bp = seconds >= 3600 === (branch === 0) ? 11000 : 10700;
        expect(g.getTimedCultivationPlan(p, seconds).gainMicro).toBe(
          String((base * BigInt(seconds) * BigInt(bp)) / 50000n),
        );
      }
      a.passive = 20;
      expect(g.getTimedCultivationPlan(p, seconds).gainMicro).toBe(
        String((base * BigInt(seconds) * 11n) / 50n),
      );
      expect(g.getTimedCultivationPlan(p, seconds, false).gainMicro).toBe(
        String((base * BigInt(seconds) * 105n) / 500n),
      );
      a.passive = 0;
    }
    a.passive = 20;
    expect(getV3RateMicro(p, '1000')).toBe((getBaseV3RateMicro(p, '1000') * 105n) / 100n);
  });

  it('聚气、道心、洞府均保留轮内快照，拆段和整段一致，满仓不补发', () => {
    const p = player();
    p.resources.food = g.unitsToMicros(200);
    const a = wear(p, 14, 20, 12, 0);
    expect(g.artifactQiBp(p)).toBe(1300);
    for (const skill of [14, 15, 16]) {
      a.skill = skill;
      const full = g.applyCultivationTime(p, 30000);
      let next = p;
      for (const ms of [137, 1370, 9999, 548, 17946]) next = g.applyCultivationTime(next, ms).nextState;
      expect(next.resources).toEqual(full.nextState.resources);
      expect(next.spiritQi).toBe(full.nextState.spiritQi);
      expect(next.cultivationV3).toEqual(full.nextState.cultivationV3);
      expect(next.qiV2).toEqual(full.nextState.qiV2);
    }
    a.skill = 15;
    const half = g.applyCultivationTime(p, 5000).nextState;
    half.artifacts.equipped = null;
    const done = g.applyCultivationTime(half, 5000).nextState;
    const plain = g.applyCultivationTime({ ...p, artifacts: g.emptyArtifacts() }, 10000).nextState;
    expect(done.resources.herb - plain.resources.herb).toBe(g.unitsToMicros((2 * 0.15) / 2));
    p.resources.herb = g.caveV2Capacity(p, 'herb');
    p.spiritQi = g.qiV2Array(p.spiritArrayLevel).capacity;
    const full = g.applyCultivationTime(p, 10000).nextState;
    expect(full.qiV2!.artifactWork).toBeUndefined();
    expect(full.resources.herb).toBe(p.resources.herb);
  });

  it('同一日 24 小时线上分段与离线结算等价，满仓时不累积额外产量', () => {
    for (const [skill, passive, rune] of [
      [14, 19, 12],
      [15, 18, 17],
      [16, 20, 12],
    ]) {
      const p = player();
      wear(p, skill, passive, rune, 0);
      const day = g.applyCultivationTime(p, 86400000).nextState;
      let hourly = p;
      for (let hour = 0; hour < 24; hour++) hourly = g.applyCultivationTime(hourly, 3600000).nextState;
      expect(hourly.resources).toEqual(day.resources);
      expect(hourly.spiritQi).toBe(day.spiritQi);
      expect(hourly.cultivationV3).toEqual(day.cultivationV3);
      expect(hourly.qiV2).toEqual(day.qiV2);
      expect(day.artifacts.list[0].warmMs).toBe(86400000);
      expect(day.spiritQi).toBeLessThanOrEqual(g.qiV2Array(p.spiritArrayLevel).capacity);
      expect(day.resources.herb).toBeLessThanOrEqual(g.caveV2Capacity(p, 'herb'));
    }
  });

  it('生活八种被动和器纹上限，功法升级与进阶分离', () => {
    const p = player();
    const a = wear(p, 14, 21, 13, 1);
    expect(g.artifactGongfa(p, 1000).paid).toBe(900);
    expect(g.getGongfaPayment(p, 100000).cost).toBe(
      Math.ceil((g.getGongfaPayment(p, 100000, false).cost * 9) / 10),
    );
    Object.assign(a, { passive: 22, runes: [{ id: 14, grade: 0 }] });
    expect(g.artifactTribulationBonus(p)).toBe(0.05);
    Object.assign(a, { passive: 19, runes: [{ id: 12, grade: 5 }], branch: 0 });
    expect(g.artifactQiBp(p)).toBe(2500);
    Object.assign(a, { skill: 15, passive: 18, runes: [{ id: 17, grade: 0 }], branch: 0 });
    expect(g.artifactCaveBp(p, 'garden')).toBe(2500);
    a.branch = 1;
    expect(g.artifactCaveBp(p, 'garden')).toBe(2000);
    expect(g.artifactCaveBp(p, 'forest')).toBe(2000);
    expect(g.artifactCaveBp(p, 'farm')).toBe(1100);
    a.skill = 16;
    expect(g.artifactCaveBp(p, 'mine')).toBe(1100);
    expect(g.artifactCaveBp(p, 'vein')).toBe(2500);
    a.branch = 0;
    expect(g.artifactCaveBp(p, 'mine')).toBe(2500);
    expect(g.artifactCaveBp(p, 'vein')).toBe(1100);
  });

  it('灵兽免费训练无返还，越境仅跨期加码，丹药仍为十颗', () => {
    let p = player();
    p.spiritArrayLevel = 60;
    p.spiritQi = g.qiV2Array(60).capacity;
    wear(p, 18, 23, 15, 1);
    expect(g.artifactTraining(p, 1000, true)).toMatchObject({ paid: 860, refund: 60 });
    p = g.executePetAction(
      p,
      g.createPetAction(p, { type: 'starter', speciesId: 'wolf' }),
      {},
      seed,
    ).nextState;
    const pet = p.pets!.owned[0];
    pet.v3!.trainingCredits = 1;
    const command = { type: 'v3Train', petId: pet.petId, quantity: 1 } as const;
    const free = g.getPetOffer(p, command);
    expect(free.count).toBe(1);
    expect(free.next.spiritQi).toBe(p.spiritQi);
    pet.v3!.node = 9;
    pet.v3!.trainingCredits = 0;
    p = g.addItem(p, 'alchemy_qi_pet', 10).nextState;
    const paid = g.getPetOffer(p, command);
    expect(paid.cost.items.alchemy_qi_pet).toBe(10);
    expect(paid.cost.qiRefund).toBeGreaterThan(0);
    expect(paid.next.spiritQi).toBe(p.spiritQi - paid.cost.qi + paid.cost.qiRefund!);
  });

  it('仅调整首段两类权重，正常回程只计一趟，放弃不计，上限20', () => {
    const p = player();
    const a = wear(p, 19, 22, 16);
    const base = g.TRAVEL.events.map((e) => e.weight);
    expect(g.artifactTravelWeights(p, base)).toEqual([...base.slice(0, 8), 39, 2.6]);
    a.branch = 1;
    expect(g.artifactTravelWeights(p, base).slice(8)).toEqual([33, 3.2]);
    a.branch = 0;
    expect(g.artifactTravelWeights(p, base).slice(8)).toEqual([43.5, 2.2]);
    p.stamina.current = 9;
    const start = g.executeTravel(p, 0, { type: 'start', zone: 0 }, seed, now).nextState;
    expect(start.travel!.active!.artifactEligible).toBe(true);
    const t = start.travel!;
    t.active = { ...t.active!, path: [2, 2], result: '完成', next: null, game: null };
    expect(g.executeTravel(start, 1, { type: 'abandon' }, seed, now).nextState.artifacts.trips).toBe(0);
    const done = g.executeTravel(start, 1, { type: 'finish' }, seed, now).nextState;
    expect(done.artifacts.trips).toBe(1);
    expect(g.executeTravel(done, 1, { type: 'finish' }, seed, now).ok).toBe(false);
    start.artifacts.trips = 20;
    expect(g.executeTravel(start, 1, { type: 'again' }, seed, now).nextState.artifacts.trips).toBe(20);
  });
  it('四象秘境六层首胜永久领悟，跨日不重复', () => {
    let p = player();
    p.realm.realmId = 'yuanying';
    p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
    for (const slot of g.EQUIPMENT_SLOT_IDS) {
      p = g.addItem(p, 'starter_3_' + slot).nextState;
      p = g.equipGear(p, p.inventory.at(-1)!.instanceId).nextState;
    }
    for (const day of [100, 101]) {
      p = g.applyDailyStaminaReset(p, day);
      for (const [realmId, id] of [
        ['ice', 3],
        ['fire', 2],
        ['dragon', 16],
        ['shadow', 8],
      ] as const) {
        const s = g.dailyRealmState(p);
        s.cleared[realmId] = 5;
        p.dailyRealms = s;
        const r = g.executeDailyRealm(
          p,
          { type: 'challenge', realmId, floor: 6, day, serial: s.serial + 1 },
          seed,
        );
        expect(r.detail?.won).toBe(true);
        p = r.nextState;
        expect(p.artifacts.learned.filter((n) => n === id)).toHaveLength(1);
        expect(r.detail?.learnedSkill).toBe(day === 100 ? id : undefined);
      }
    }
  });
});
