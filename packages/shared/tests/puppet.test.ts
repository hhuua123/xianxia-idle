import { it, expect } from 'vitest';
import * as g from '../index';

const seed = { keyLow: 4, keyHigh: 9 },
  m = g.unitsToMicros,
  day = g.TIME.maxOfflineSeconds * 1000;
function awake(duty: g.PuppetDuty = { kind: 'idle' }, grade = 1): g.PuppetUnit {
  return { parts: Array(9).fill(grade * 10), grade, duty };
}
function fixture(awakened = false) {
  const now = 1800000000000;
  let p = g.migrateQiEconomyV2(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
    now,
    true,
  );
  p.realm.realmId = 'foundation';
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(now / 1000)));
  p = g.executePetAction(p, g.createPetAction(p, { type: 'starter', speciesId: 'wolf' }), {}, seed).nextState;
  p.pets!.activePetId = null;
  p.resources.spiritStone = m(10000);
  if (awakened)
    p.estate = {
      ...g.getEstate(p),
      puppet: { ...g.getPuppet(p), drawing: 'learned', units: [awake()] },
    };
  expect(g.validPlayerSaveState(p)).toBe(true);
  return p;
}
function run(p: g.PlayerState, action: g.PuppetAction) {
  return g.replayAction(
    p,
    {
      kind: 'growth',
      command: { type: 'estate', revision: g.getEstate(p).revision, intent: { type: 'puppet', action } },
    },
    seed,
  );
}
function act(p: g.PlayerState, action: g.PuppetAction) {
  const before = JSON.stringify(p),
    r = run(p, action);
  expect(r.ok, r.reason).toBe(true);
  expect(JSON.stringify(p)).toEqual(before);
  expect(g.validPlayerSaveState(JSON.parse(JSON.stringify(r.nextState)))).toBe(true);
  return r.nextState;
}
function assign(p: g.PlayerState, duty: g.PuppetDuty) {
  return act(p, { slot: 1, op: 'assign', duty });
}
function auction(p: g.PlayerState, op: 'buy' | 'open', price = 0) {
  return g.executeEstate(
    p,
    { type: 'auction', day: p.sect.dayIndex, op, index: 7, price },
    g.getEstate(p).revision,
    seed,
  );
}
it('四类五档提纯，余数保留，独立库存不增加格位', () => {
  let p = fixture();
  const bag = p.inventory;
  for (const [resource, r] of g.puppetRules.resources.entries()) {
    const cost = resource < 2 ? 100 : 50;
    p.resources[r.id] = m(cost * 10000 + 3);
    const a = { op: 'refine' as const, resource, tier: 0, quantity: 10000 };
    expect(run(p, { ...a, quantity: 10001 }).nextState).toBe(p);
    for (let tier = 0; tier < 5; tier++) {
      p = act(p, { ...a, tier, quantity: 10000 / 10 ** tier });
      expect(g.getPuppet(p).stock[resource][tier]).toBe(10000 / 10 ** tier);
    }
    expect(g.getPuppet(p).stock[resource]).toEqual([0, 0, 0, 0, 1]);
    expect(p.resources[r.id]).toBe(m(3));
  }
  expect(p.inventory).toEqual(bag);
  expect(
    g.puppetIntent.safeParse({ type: 'puppet', action: { op: 'refine', resource: 3, tier: 5, quantity: 1 } })
      .success,
  ).toBe(false);
});
it('筑基专拍、研习、逐段用料、融灵及金色上限', () => {
  let p = fixture();
  p.realm.realmId = 'qi';
  expect(auction(p, 'open').ok).toBe(false);
  expect(run(p, { slot: 1, op: 'cast' }).ok).toBe(false);
  p.realm.realmId = 'foundation';
  expect(g.moduleUnlocked(p, 'friends')).toBe(true);
  p = auction(p, 'open').nextState;
  expect(auction(p, 'buy', 1).ok).toBe(false);
  p = auction(p, 'buy', 1500).nextState;
  expect(p.resources.spiritStone).toBe(m(8500));
  expect(auction(p, 'buy', 1500).ok).toBe(false);
  expect(run(p, { slot: 1, op: 'cast' }).ok).toBe(false);
  const plan = p.inventory.find((i) => i.itemId === g.puppetRules.drawing.itemId)!;
  expect(plan).toBeDefined();
  expect(g.puppetIntent.safeParse({ type: 'puppet', action: { op: 'learn' } }).success).toBe(false);
  expect(g.learnBlueprint(g.toggleItemLock(p, plan.instanceId).nextState, plan.instanceId).ok).toBe(false);
  p = g.replayAction(
    p,
    { kind: 'growth', command: { type: 'learnBlueprint', instanceId: plan.instanceId } },
    seed,
  ).nextState;
  expect(p.inventory.some((i) => i.instanceId === plan.instanceId)).toBe(false);
  expect(g.getPuppet(p).drawing).toBe('learned');
  expect(run(p, { slot: 1, op: 'cast' }).ok).toBe(false);
  for (const row of g.getPuppet(p).stock) row.fill(10000);
  p = act(p, { slot: 1, op: 'cast' });
  expect(g.getPuppet(p).stock.map((r) => r[0])).toEqual(Array(4).fill(9950));
  expect(g.getPuppet(p).units[0].parts).toEqual(Array(9).fill(0));
  const id = p.pets!.owned[0].petId,
    activate = { slot: 1, op: 'activate', petId: id } as const;
  expect(run(p, activate).ok).toBe(false);
  for (let grade = 0; grade <= 4; grade++) {
    const tier = [0, 0, 0, 1, 2][grade],
      steps = [1, 9, 10, 10, 10][grade],
      old = g.getPuppet(p).stock;
    for (let part = 0; part < 9; part++) {
      expect(run(p, { slot: 1, op: 'upgrade', part, levels: steps + 1 }).ok).toBe(false);
      p = act(p, { slot: 1, op: 'upgrade', part, levels: steps });
      if (!grade && part < 8) expect(run(p, activate).ok).toBe(false);
      if (part < 8) expect(run(p, { slot: 1, op: 'advance' }).ok).toBe(false);
    }
    for (let i = 0; i < 4; i++)
      expect(g.getPuppet(p).stock[i][tier]).toBe(old[i][tier] - 9 * [1, 54, 155, 255, 355][grade] * (i < 2 ? 2 : 1));
    if (!grade) {
      p.pets!.activePetId = id;
      expect(run(p, activate).ok).toBe(false);
      p.pets!.activePetId = null;
      p.pets!.owned[0].locked = true;
      expect(run(p, activate).ok).toBe(false);
      p.pets!.owned[0].locked = false;
      p.pets!.owned[0].bloodStage = 2;
      expect(run(p, activate).ok).toBe(false);
      p.pets!.owned[0].bloodStage = 1;
      p = act(p, activate);
      expect(p.pets!.owned).toHaveLength(0);
    } else if (grade < 4) {
      const bill = g.puppetBreakthroughCost(g.getPuppet(p).units[0]);
      expect(bill).toEqual({tier: grade, cost:[10,10,5,5]});
      const before = g.getPuppet(p).stock.map(row => row[grade]);
      for (let resource=0;resource<4;resource++) {
        const short = g.clonePlayerState(p);
        g.getPuppet(short).stock[resource][grade] = bill!.cost[resource] - 1;
        const fail = run(short,{slot:1,op:'advance'});
        expect(fail).toMatchObject({ok:false,reason:'insufficient_materials'});
        expect(fail.nextState).toBe(short);
      }
      p = act(p, { slot: 1, op: 'advance' });
      expect(g.getPuppet(p).stock.map(row => row[grade])).toEqual(before.map((n,i)=>n-bill!.cost[i]));
      expect(run(p, {slot:1,op:'advance'}).nextState).toBe(p);
    } else break;
    expect(g.getPuppet(p).units[0].grade).toBe(grade + 1);
  }
  expect(run(p, { slot: 1, op: 'advance' }).ok).toBe(false);
  expect(run(p, { slot: 1, op: 'upgrade', part: 2, levels: 1 }).ok).toBe(false);
  g.getPuppet(p).units[0].parts![0] = 29;
  expect(g.validPlayerSaveState(p)).toBe(false);
});
it('出战时与灵兽同时参战，驻守即离阵', () => {
  let p = fixture(true);
  p.pets!.activePetId = p.pets!.owned[0].petId;
  p = assign(p, { kind: 'battle' });
  const foe = g.puppetCombatUnit(2);
  const report = g.runTeamBattle({ allies: g.createPlayerTeam(p), enemies: [{ ...foe, id: 'enemy' }] }, seed);
  expect(report.roster!.filter((u) => u.side === 'ally')).toHaveLength(3);
  expect(report.logs.some((l) => l.actor === 'artisan' && l.kind === 'damage')).toBe(true);
  expect(g.createPlayerTeam(assign(p, { kind: 'idle' }))).toHaveLength(1);
  expect([1, 2, 3, 4].map((n) => g.puppetCombatUnit(n).stats.attack)).toEqual([282.254939, 1659.746887, 19458.028008, 228116.019895]);
});
it('只收溢出，跨结算留零头，离线上限后不再收取', () => {
  let p = fixture(true);
  for (const { id } of g.puppetRules.resources) p.resources[id] = g.caveV2Capacity(p, id);
  p = assign(p, { kind: 'refine' });
  const first = g.applyCultivationTime(p, 10000).nextState;
  expect(g.getPuppet(first).carry[1]).toBe(m(2));
  const { nextState: q, summary } = g.applyCultivationTime(first, 490000);
  expect(summary.puppetGains).toContainEqual({ name: '百年玄木', gain: 1 });
  expect(g.getPuppet(q).stock.map((row) => row[0])).toEqual([5, 1, 2, 2]);
  expect(q.resources).toEqual(p.resources);
  const capped = g.applyCultivationTime(p, day * 2).nextState;
  expect(g.getPuppet(capped)).toEqual(g.getPuppet(g.applyCultivationTime(p, day).nextState));
  expect(g.getPuppet(g.applyCultivationTime(capped, 500000).nextState).stock[1][0]).toBe(
    g.getPuppet(capped).stock[1][0] + 1,
  );
});
it('营造最多四处、每处独立目标，分段和整段一致', () => {
  let p = fixture(true);
  p.resources.wood = 0;
  const targets = [
    { id: 'forest', target: 6 },
    { id: 'farm', target: 3 },
    { id: 'garden', target: 4 },
    { id: 'mine', target: 4 },
  ] as const;
  expect(
    run(p, {
      slot: 1,
      op: 'assign',
      duty: { kind: 'build', targets: [...targets, { id: 'vein', target: 2 }] },
    }).ok,
  ).toBe(false);
  expect(
    run(p, { slot: 1, op: 'assign', duty: { kind: 'build', targets: [targets[0], targets[0]] } }).ok,
  ).toBe(false);
  p = assign(p, { kind: 'build', targets: [...targets] });
  let q = p;
  for (const ms of [4999, 5001, 900123, 19089877]) q = g.applyCultivationTime(q, ms).nextState;
  const { nextState: end, summary } = g.applyCultivationTime(p, 20000000);
  expect(summary.puppetGains).toContainEqual({ name: '林场', gain: 5 });
  expect(q.resources).toEqual(end.resources);
  expect(q.caveFacilityLevels).toEqual({ forest: 6, farm: 3, garden: 4, mine: 4, vein: 1 });
  expect(g.getPuppet(q).units[0].duty.kind).toBe('idle');
  expect(g.validPlayerSaveState(q)).toBe(true);
});
it('驻阵按实际价格升阵，培养只作用于指定灵根且受收益窗口约束', () => {
  let p = fixture(true);
  p.resources.wood = p.resources.iron = p.resources.herb = 0;
  p = assign(p, { kind: 'array' });
  const q = g.applyCultivationTime(p, 480000).nextState;
  expect(q.spiritArrayLevel).toBe(2);
  expect(q.resources.spiritStone).toBe(m(9580));
  q.spiritQi = 0;
  const r = assign(q, { kind: 'root', element: 'metal' });
  const end = g.applyCultivationTime(r, 3600000).nextState;
  expect(end.spiritRoots.stages.metal).toBeGreaterThan(r.spiritRoots.stages.metal);
  expect(end.spiritRoots.stages.fire).toBe(r.spiritRoots.stages.fire);
  const frozen = g.applyCultivationTime(r, 3600000, 0).nextState;
  expect(frozen.spiritRoots).toEqual(r.spiritRoots);
  const pieces = g.applyCultivationTime(g.applyCultivationTime(r, 120123).nextState, 3479877).nextState;
  expect(pieces.spiritRoots).toEqual(end.spiritRoots);
  expect(pieces.spiritQi).toBe(end.spiritQi);
  expect(g.validPlayerSaveState(end)).toBe(true);
});

function promote(p: g.PlayerState, realm: g.PlayerState['realm']['realmId']) {
  p.realm.realmId = realm;
  p.lifespan.base = g.getRealmConfig(realm).baseLifespan;
  return p;
}

it('一张图谱依境界逐具铸造，拒绝跳号、超额、重放和跨具扣费', () => {
  expect(
    ['mortal', 'body', 'qi', 'foundation', 'jindan', 'yuanying', 'huashen'].map(g.puppetCapacity),
  ).toEqual([0, 0, 0, 1, 2, 3, 4]);
  let p = fixture(true);
  for (const row of g.getPuppet(p).stock) row.fill(5000);
  const cast = { op: 'cast', slot: 2 } as const;
  expect(run(p, cast).nextState).toBe(p);
  promote(p, 'jindan');
  const revision = g.getEstate(p).revision;
  expect(run(p, { op: 'cast', slot: 3 }).ok).toBe(false);
  p = act(p, cast);
  expect(run(p, cast).nextState).toBe(p);
  expect(g.executeEstate(p, { type: 'puppet', action: cast }, revision, seed).ok).toBe(false);
  expect(g.getPuppet(p).stock.map((r) => r[0])).toEqual(Array(4).fill(4950));
  expect(run(p, { op: 'cast', slot: 3 }).ok).toBe(false);
  expect(run(p, { op: 'upgrade', slot: 3, part: 0, levels: 1 }).ok).toBe(false);
  expect(run(p, { op: 'assign', slot: 2, duty: { kind: 'battle' } }).ok).toBe(false);
  for (let part = 0; part < 9; part++) p = act(p, { op: 'upgrade', slot: 2, part, levels: 1 });
  const petId = p.pets!.owned[0].petId;
  p = act(p, { op: 'activate', slot: 2, petId });
  expect(p.pets!.owned).toHaveLength(0);
  expect(run(p, { op: 'activate', slot: 2, petId }).ok).toBe(false);
  for (let part = 0; part < 9; part++) p = act(p, { op: 'upgrade', slot: 2, part, levels: 9 });
  p = act(p, { op: 'advance', slot: 2 });
  promote(p, 'yuanying');
  p = act(p, { op: 'cast', slot: 3 });
  expect(g.getPuppet(p).units.map((u) => u.grade)).toEqual([1, 2, 0]);
  expect(g.getPuppet(p).units[0]).toEqual(awake());
  expect(run(p, { op: 'cast', slot: 4 }).ok).toBe(false);
  expect(g.validPlayerSaveState(promote(p, 'jindan'))).toBe(false);
});
it('旧档的一号原样保留，另铸二号不改差遣、库存余量、品阶和部件', () => {
  let p = promote(fixture(true), 'jindan');
  const a = awake({ kind: 'battle' }, 2);
  a.parts[7] = 29;
  const stock = g.getPuppet(p).stock;
  stock.forEach((row) => (row[0] = 70));
  p.estate!.puppet = { drawing: 'learned', stock, carry: [10, 11, 12, 13], ...a };
  expect(g.validPlayerSaveState(p)).toBe(true);
  expect(g.createPlayerTeam(p).map((u) => u.id)).toContain('artisan');
  p = act(p, { op: 'cast', slot: 2 });
  expect(g.getPuppet(p).units[0]).toEqual(a);
  expect(g.getPuppet(p).carry).toEqual([10, 11, 12, 13]);
  expect(g.getPuppet(p).stock.map((r) => r[0])).toEqual([20, 20, 20, 20]);
});
function workers() {
  const p = promote(fixture(true), 'yuanying');
  g.getPuppet(p).units.push(awake(), awake());
  p.resources.wood = p.resources.herb = p.resources.iron = 0;
  p.spiritQi = 0;
  return p;
}
it('多具随行有独立身份和战报，召回一具不会影响其他成员', () => {
  let p = workers();
  p.pets!.activePetId = p.pets!.owned[0].petId;
  for (const slot of [3, 1, 2]) p = act(p, { op: 'assign', slot, duty: { kind: 'battle' } });
  const team = g.createPlayerTeam(p);
  expect(new Set(team.map((u) => u.id)).size).toBe(4);
  expect(new Set(team.map((u) => u.name)).size).toBe(4);
  const report = g.runTeamBattle(
    { allies: team, enemies: [{ ...g.puppetCombatUnit(3), id: 'enemy' }] },
    seed,
  );
  expect(report.roster!.filter((u) => u.side === 'ally')).toHaveLength(5);
  p = act(p, { op: 'assign', slot: 2, duty: { kind: 'refine' } });
  expect(
    g
      .createPlayerTeam(p)
      .slice(1)
      .map((u) => u.id),
  ).toEqual(['artisan', 'artisan-3']);
  expect(run(p, { op: 'assign', slot: 3, duty: { kind: 'refine' } }).nextState).toBe(p);
});
it('营造、精炼、升阵同时进行，分段结算、工作窗口与汇总不重复', () => {
  let p = workers();
  p.resources.food = g.caveV2Capacity(p, 'food');
  p = act(p, { op: 'assign', slot: 1, duty: { kind: 'refine' } });
  const build: g.PuppetDuty = {
    kind: 'build',
    targets: [
      { id: 'forest', target: 4 },
      { id: 'farm', target: 3 },
    ],
  };
  p = act(p, { op: 'assign', slot: 2, duty: build });
  expect(run(p, { op: 'assign', slot: 3, duty: build }).ok).toBe(false);
  p = act(p, { op: 'assign', slot: 3, duty: { kind: 'array' } });
  expect(run(p, { op: 'assign', slot: 1, duty: { kind: 'array' } }).ok).toBe(false);
  const before = JSON.stringify(p);
  const { nextState: q, summary } = g.applyCultivationTime(p, 6000000);
  expect(JSON.stringify(p)).toEqual(before);
  const chunks = [5123, 122100, 551428, 5321349].reduce(
    (a, ms) => g.applyCultivationTime(a, ms).nextState,
    p,
  );
  expect(chunks.caveFacilityLevels).toEqual(q.caveFacilityLevels);
  expect(chunks.spiritArrayLevel).toEqual(q.spiritArrayLevel);
  expect(chunks.resources).toEqual(q.resources);
  expect(g.getPuppet(chunks)).toEqual(g.getPuppet(q));
  expect(g.getPuppet(q).units.map((u) => u.duty.kind)).toEqual(['refine', 'idle', 'array']);
  expect(summary.puppetGains?.map((row) => row.name)).toEqual(
    expect.arrayContaining(['百年灵谷', '聚灵阵', '林场', '灵田']),
  );
  const one = g.applyCultivationTime(p, day).nextState,
    two = g.applyCultivationTime(p, 2 * day).nextState;
  expect(g.getPuppet(two)).toEqual(g.getPuppet(one));
  expect(two.spiritArrayLevel).toBe(one.spiritArrayLevel);
  expect(two.caveFacilityLevels).toEqual(one.caveFacilityLevels);
});
it('两处营造各自完工，两个灵根共用主阵灵气且不能重复指定', () => {
  let p = workers();
  p = act(p, { op: 'assign', slot: 2, duty: { kind: 'build', targets: [{ id: 'forest', target: 3 }] } });
  p = act(p, { op: 'assign', slot: 3, duty: { kind: 'build', targets: [{ id: 'farm', target: 2 }] } });
  const r = g.applyCultivationTime(p, 6000000);
  expect(r.nextState.caveFacilityLevels).toMatchObject({ forest: 3, farm: 2 });
  expect(r.summary.puppetGains?.filter((row) => row.name === '林场')).toEqual([{ name: '林场', gain: 2 }]);
  expect(g.getPuppet(r.nextState).units.every((u) => u.duty.kind === 'idle')).toBe(true);
  p = workers();
  p = act(p, { op: 'assign', slot: 2, duty: { kind: 'root', element: 'metal' } });
  expect(run(p, { op: 'assign', slot: 3, duty: { kind: 'root', element: 'metal' } }).ok).toBe(false);
  p = act(p, { op: 'assign', slot: 3, duty: { kind: 'root', element: 'fire' } });
  const q = g.applyCultivationTime(p, 7200000).nextState;
  for (const key of ['metal', 'fire'] as const)
    expect(q.spiritRoots.stages[key]).toBeGreaterThan(p.spiritRoots.stages[key]);
  expect(q.spiritRoots.stages.water).toBe(p.spiritRoots.stages.water);
  const parts = g.applyCultivationTime(g.applyCultivationTime(p, 120001).nextState, 7079999).nextState;
  expect(q.spiritQi).toBe(parts.spiritQi);
  expect(q.spiritRoots).toEqual(parts.spiritRoots);
});

it('四个席位均可作为独立战斗单位，与灵兽和主人同场', () => {
  const p = workers();
  p.pets!.activePetId = p.pets!.owned[0].petId;
  // Exercise the full roster independently of the current player progression cap.
  g.getPuppet(p).units = g.puppetRules.seats.map((_, i) => awake({ kind: 'battle' }, i + 1));
  const team = g.createPlayerTeam(p);
  const report = g.runTeamBattle(
    { allies: team, enemies: [{ ...g.puppetCombatUnit(4), id: 'enemy' }] },
    seed,
  );
  expect(report.roster!.filter((u) => u.side === 'ally')).toHaveLength(6);
  const late = (['foundation','jindan','yuanying'] as const).map(realmId =>
    g.getRealmBaseAttributes({realmId,periodIndex:2,layer:10}).attack);
  expect(team.slice(1).map(u => u.stats.attack)).toEqual([...late,Math.round(late[2]*1.1e6)/1e6]);
  expect(g.puppetSchema.safeParse(g.getPuppet(p)).success).toBe(true);
  expect(
    g.puppetSchema.safeParse({ ...g.getPuppet(p), units: [...g.getPuppet(p).units, awake()] }).success,
  ).toBe(false);
  expect(g.puppetIntent.safeParse({ type: 'puppet', action: { op: 'cast', slot: 5 } }).success).toBe(false);
});

it('设计图成交需要纳戒空间，旧档已拍未学的图纸只补一份', () => {
  const p = auction(fixture(), 'open').nextState;
  const full = g.addItem(p, 'gift_sword', g.inventoryCapacity(p) - p.inventory.length).nextState;
  const result = auction(full, 'buy', 1500);
  expect(result).toMatchObject({ ok: false, reason: 'inventory_full' });
  expect(result.nextState).toBe(full);
  const old = auction(p, 'buy', 1500).nextState;
  const itemId = g.puppetRules.drawing.itemId;
  old.inventory = old.inventory.filter((i) => i.itemId !== itemId);
  const restored = g.prepareCloudPlayerSave(g.prepareCloudPlayerSave(old).state).state;
  expect(g.countUnlockedItem(restored, itemId)).toBe(1);
  expect(g.getPuppet(restored).drawing).toBe('owned');
});

it('九件最低等级控制战力，面板和实际出战同步，突破后重回新境初期', () => {
  const p = promote(fixture(true),'yuanying');
  const unit = g.getPuppet(p).units[0];
  unit.duty = {kind:'battle'};
  for (const [i, realmId] of (['foundation','jindan','yuanying'] as const).entries()) {
    unit.grade = i + 1;
    for (const [offset,periodIndex,layer] of [[i===0?1:0,0,1],[5,1,1],[9,2,1],[10,2,10]]) {
      const level = i*10+offset;
      unit.parts.fill((i+1)*10);
      unit.parts[8] = level;
      expect(g.validPlayerSaveState(p)).toBe(true);
      const stats = g.getRealmBaseAttributes({realmId,periodIndex,layer});
      expect(g.createPlayerTeam(p)[1].stats).toEqual(stats);
      expect(g.puppetCombatUnit(unit.grade,1,'yuanying',unit.parts).stats).toEqual(stats);
      expect(g.puppetStage(unit.grade,unit.parts).periodIndex).toBe(periodIndex);
    }
  }
  for(let grade=1;grade<=4;grade++) {
    let attack = 0;
    for(let level=Math.max(1, (grade-1)*10);level<=grade*10;level++) {
      const stats=g.puppetCombatUnit(grade,1,undefined,Array(9).fill(level)).stats;
      expect(stats.attack).toBeGreaterThan(attack);
      attack=stats.attack;
    }
  }
});

it('傀儡改名检查敏感词、同名和余额，名称带入出战',()=>{
  const p=fixture(true);
  const rename=(name:string)=>({op:'rename',slot:1,name} as const);
  for(const name of ['官 方','管理员','ＡＤＭＩＮ','一号']) expect(run(p,rename(name)).ok).toBe(false);
  const q=act(p,rename('天枢'));
  expect(q.resources.spiritStone).toBe(m(8000));
  expect(run(q,rename('天枢')).ok).toBe(false);
  expect(g.createPlayerTeam(assign(q,{kind:'battle'})).at(-1)?.name).toBe('天枢');
  q.resources.spiritStone=m(1999);
  expect(run(q,rename('青岚')).ok).toBe(false);
});
it('全灵根按低阶优先，分段和整段推进相同，派遣与单灵根互斥',()=>{
  const p=assign(workers(),{kind:'root',element:'all'});
  expect(run(p,{op:'assign',slot:2,duty:{kind:'root',element:'water'}}).ok).toBe(false);
  const q=g.applyCultivationTime(p,14400000).nextState;
  const r=g.applyCultivationTime(g.applyCultivationTime(p,7200000).nextState,7200000).nextState;
  expect(q.spiritRoots).toEqual(r.spiritRoots);
  expect(q.spiritQi).toBe(r.spiritQi);
  for(const {id} of g.SPIRIT_ELEMENTS)expect(q.spiritRoots.stages[id]).toBeGreaterThan(p.spiritRoots.stages[id]);
});

it('大比沿用报名时的灵兽与出战傀儡，擂台折算不修改本体，驻守者不出战',()=>{
  const p=fixture(true);
  p.pets!.activePetId=p.pets!.owned[0].petId;
  const ready=assign(p,{kind:'battle'});
  const original=g.createPlayerTeam(ready)[1];
  const entered=g.enterSectTournament(ready,'sect','foundation',seed);
  expect(entered.ok).toBe(true);
  expect(g.validPlayerSaveState(entered.nextState)).toBe(true);
  const record=entered.nextState.sect.tournaments!.sect!;
  expect(record.playerUnit.activePet).toBeDefined();
  expect(record.playerPuppets![0].health).toBe(Math.round(original.health*g.TOURNAMENT_PUPPET_BP/10000));
  expect(g.createPlayerTeam(entered.nextState)[1]).toEqual(original);
  const stationed=assign(ready,{kind:'refine'});
  expect(g.enterSectTournament(stationed,'sect','foundation',seed).nextState.sect.tournaments!.sect!.playerPuppets).toBeUndefined();
});
