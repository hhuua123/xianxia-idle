import { describe, it, expect } from 'vitest';
import * as g from '../index';

const now = 1800000000000;
const day = g.getMapDayKey(now / 1000);
const seed = { keyLow: 12345, keyHigh: 67890 };
const create = () => g.applyDailyStaminaReset(
  g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now), now, true),
  day,
);
const run = (p: g.PlayerState, command: g.SystemCommand, s = seed) => {
  const r = g.executeSystem(p, command, s);
  if (!r.ok) throw new Error(r.reason);
  expect(g.validSystemState(r.nextState)).toBe(true);
  return r;
};
const open = (p: g.PlayerState, id: string, tier: g.SystemTierId = 'white', level = 1) => {
  p.system = { ...g.getSystemState(p), subsystems: { ...g.getSystemState(p).subsystems, [id]: { tier, level } } };
  return p;
};

describe('系统：建档与每日重置', () => {
  it('每日重置为新存档建档，跨日重开当日记录并保留长期进度', () => {
    const p = create();
    expect(p.system?.daily.day).toBe(day);
    const signed = run(p, { type: 'checkin' }).nextState;
    expect(g.executeSystem(signed, { type: 'checkin' }, seed).reason).toBe('system_checked_in');
    signed.system!.points.gold = 77;
    const tomorrow = g.applyDailyStaminaReset(signed, day + 1);
    expect(tomorrow.system!.daily.day).toBe(day + 1);
    expect(tomorrow.system!.daily.checkin).toBe(false);
    expect(tomorrow.system!.points.gold).toBe(77);
    expect(g.validPlayerSaveState(tomorrow)).toBe(true);
  });

  it('旧存档在当日重置时补建系统，不等次日', () => {
    const p = create();
    delete p.system;
    const again = g.applyDailyStaminaReset(p, day);
    expect(again.system?.daily.day).toBe(day);
  });
});

describe('系统：抽奖', () => {
  it('每日首个十连免费，之后按档位扣金色系统点；相同种子结果一致', () => {
    const p = create();
    const free = run(p, { type: 'draw', pool: 'bronze', count: 10 });
    expect(free.detail.draw).toHaveLength(10);
    expect(free.nextState.system!.daily.freeTenUsed).toBe(1);
    expect(g.executeSystem(free.nextState, { type: 'draw', pool: 'bronze', count: 10 }, seed).reason).toBe('insufficient_system_points');
    const twin = run(p, { type: 'draw', pool: 'bronze', count: 10 });
    expect(twin.detail.draw).toEqual(free.detail.draw);
    free.nextState.system!.points.gold = 25;
    const single = run(free.nextState, { type: 'draw', pool: 'bronze', count: 1 });
    expect(single.nextState.system!.points.gold).toBe(15);
    expect(single.nextState.system!.daily.draws).toBe(11);
  });

  it('碎片集满五个或子系统已开启后不再出现，全部开启后只出系统经验', () => {
    let p = create();
    p.system!.points.gold = 1_000_000;
    // 跨多日累计抽取：每轮清零当日次数，模拟不同日子。
    for (let i = 0; i < 20; i++) {
      p.system!.daily.draws = 0;
      p = run(p, { type: 'draw', pool: 'bronze', count: 10 }, { keyLow: 100 + i, keyHigh: 7 }).nextState;
    }
    p.system!.daily.draws = 0;
    for (const [key, n] of Object.entries(p.system!.fragments)) expect(n, key).toBeLessThanOrEqual(5);
    for (const id of ['cave_farm', 'cave_forest', 'cave_garden', 'cave_mine', 'sect_aid', 'atk', 'hp']) open(p, id);
    const odds = g.getSystemPoolOdds(p, 'bronze');
    expect(odds.map((o) => o.entry.type)).toEqual(['exp']);
    const r = run(p, { type: 'draw', pool: 'bronze', count: 10 }, { keyLow: 999, keyHigh: 3 });
    expect(r.detail.draw!.every((d) => d.type === 'exp')).toBe(true);
  });

  it('赤铁在青铜全部开启并升满前不显示，川国不开放白银', () => {
    const p = create();
    const iron = g.getSystemPool('iron')!, silver = g.getSystemPool('silver')!;
    expect(g.getSystemPoolStatus(p, iron)).toBe('hidden');
    expect(g.executeSystem(p, { type: 'draw', pool: 'iron', count: 1 }, seed).reason).toBe('system_pool_locked');
    for (const id of ['cave_farm', 'cave_forest', 'cave_garden', 'cave_mine', 'sect_aid', 'atk', 'hp']) open(p, id, 'white', 10);
    expect(g.getSystemPoolStatus(p, iron)).toBe('open');
    expect(g.getSystemPoolStatus(p, silver)).toBe('hidden');
    for (const id of ['qi_aid', 'hp', 'sect_aid', 'tribulation']) open(p, id, 'green', 10);
    expect(g.getSystemPoolStatus(p, silver)).toBe('future');
  });

  it('每日抽取上限', () => {
    const p = create();
    p.system!.points.gold = 1_000_000;
    expect(g.SYSTEM_CONFIG.dailyDrawLimit).toBe(40);
    p.system!.daily.draws = g.SYSTEM_CONFIG.dailyDrawLimit - 5;
    expect(g.executeSystem(p, { type: 'draw', pool: 'bronze', count: 10 }, seed).reason).toBe('system_draw_limit');
    expect(run(p, { type: 'draw', pool: 'bronze', count: 1 }).ok).toBe(true);
  });
});

describe('系统：合成、升级与效果', () => {
  it('五个碎片开启白阶，升级消耗系统经验，满级后才能用绿阶碎片晋阶', () => {
    const p = create();
    p.system!.fragments = { 'hp:white': 5, 'hp:green': 5 };
    p.system!.exp = 100_000;
    const opened = run(p, { type: 'synthesize', system: 'hp' }).nextState;
    expect(opened.system!.subsystems.hp).toEqual({ tier: 'white', level: 1 });
    expect(g.executeSystem(opened, { type: 'synthesize', system: 'hp' }, seed).reason).toBe('subsystem_level_required');
    const maxed = run(opened, { type: 'levelUp', system: 'hp', times: 10 }).nextState;
    expect(maxed.system!.subsystems.hp.level).toBe(10);
    expect(maxed.system!.exp).toBe(100_000 - 4500);
    const green = run(maxed, { type: 'synthesize', system: 'hp' }).nextState;
    expect(green.system!.subsystems.hp).toEqual({ tier: 'green', level: 1 });
  });

  it('攻击、生命计入面板；渡劫堪破提高成功率', () => {
    const p = create();
    const before = g.computeCombatStats(p);
    open(p, 'atk', 'white', 10);
    open(p, 'hp', 'green', 10);
    const after = g.computeCombatStats(p);
    expect(after.attack).toBeGreaterThanOrEqual(before.attack + 10);
    expect(after.health).toBeGreaterThanOrEqual(before.health + 240);
    open(p, 'tribulation', 'green', 10);
    expect(g.systemTribulationBonus(p)).toBeCloseTo(0.0325, 6);
  });

  it('洞府辅助提高对应设施每轮产出', () => {
    const p = create();
    expect(g.systemCaveOutputPct(p, 'forest')).toBe(0);
    open(p, 'cave_forest', 'white', 10);
    expect(g.systemCaveOutputPct(p, 'forest')).toBe(20);
    expect(g.systemCaveOutputPct(p, 'mine')).toBe(0);
  });
});

describe('系统：每日领取与溢出', () => {
  it('洞府领取可超出仓容，最多到两倍仓容；次数卡每日至多两张', () => {
    const p = open(create(), 'cave_forest', 'white', 10);
    const cap = g.caveV2Capacity(p, 'wood');
    p.resources.wood = cap;
    p.system!.items.claimCard = 5;
    const r = run(p, { type: 'claim', system: 'cave_forest' });
    expect(r.nextState.resources.wood).toBeGreaterThan(cap);
    expect(g.validQiV2(r.nextState)).toBe(true);
    expect(g.executeSystem(r.nextState, { type: 'claim', system: 'cave_forest' }, seed).reason).toBe('system_claimed');
    let q = run(r.nextState, { type: 'claim', system: 'cave_forest', card: true }).nextState;
    q = run(q, { type: 'claim', system: 'cave_forest', card: true }).nextState;
    expect(g.executeSystem(q, { type: 'claim', system: 'cave_forest', card: true }, seed).reason).toBe('claim_card_unavailable');
    expect(q.system!.items.claimCard).toBe(3);
    q.resources.wood = cap * 2;
    q.system!.daily.claims = {};
    expect(g.executeSystem(q, { type: 'claim', system: 'cave_forest' }, seed).reason).toBe('system_overflow_full');
  });

  it('溢出后洞府结算不吞掉已有存量', () => {
    const p = open(create(), 'cave_forest', 'white', 1);
    const cap = g.caveV2Capacity(p, 'wood');
    p.resources.wood = cap + g.unitsToMicros(50);
    const next = g.applyCultivationTime(p, 60_000).nextState;
    expect(next.resources.wood).toBe(p.resources.wood);
  });

  it('灵气援助可超出灵气池上限', () => {
    const p = open(create(), 'qi_aid', 'green', 1);
    const cap = g.qiV2Array(p.spiritArrayLevel).capacity;
    p.spiritQi = cap;
    const r = run(p, { type: 'claim', system: 'qi_aid' });
    expect(r.nextState.spiritQi).toBe(cap + Math.floor(cap * 0.2));
    expect(g.validQiV2(r.nextState)).toBe(true);
  });

  it('宗门援助需已拜入宗门；择一领取的子系统校验选项', () => {
    const p = open(create(), 'sect_aid', 'white', 1);
    expect(g.executeSystem(p, { type: 'claim', system: 'sect_aid' }, seed).reason).toBe('subsystem_locked');
    p.sect.currentSectId = 'qingyun';
    p.sect.rank = 0;
    const r = run(p, { type: 'claim', system: 'sect_aid' });
    expect(r.nextState.sect.contribution).toBe(p.sect.contribution + 10);
    open(p, 'pet_blood', 'green', 1);
    expect(g.executeSystem(p, { type: 'claim', system: 'pet_blood', pick: 'healing_pill' }, seed).reason).toBe('invalid_system_pick');
    const blood = run(p, { type: 'claim', system: 'pet_blood', pick: 'pet_blood_wolf_wisp' });
    expect(g.countUnlockedItem(blood.nextState, 'pet_blood_wolf_wisp')).toBe(5);
  });
});

describe('系统：回收、任务与商店', () => {
  it('灵石按境界汇率兑换金色系统点，余额不足拒绝', () => {
    const p = create();
    const rate = g.getSystemRecycleRate(p, 'spiritStone');
    p.resources.spiritStone = g.unitsToMicros(rate * 10);
    const r = run(p, { type: 'recycle', source: 'spiritStone', points: 10 });
    expect(r.nextState.system!.points.gold).toBe(10);
    expect(r.nextState.resources.spiritStone).toBe(0);
    expect(g.executeSystem(r.nextState, { type: 'recycle', source: 'spiritStone', points: 1 }, seed).reason).toBe('insufficient_currency');
  });

  it('修为按境界汇率兑换，只扣修为余额', () => {
    const p = create();
    const rate = g.getSystemRecycleRate(p, 'cultivation');
    p.realm.cultivationMicro = (BigInt(rate * 3) * BigInt(g.CULTIVATION_MICROS_PER_POINT)).toString();
    expect(g.getSystemRecycleMax(p, 'cultivation')).toBe(3);
    const r = run(p, { type: 'recycle', source: 'cultivation', points: 3 });
    expect(r.nextState.realm.cultivationMicro).toBe('0');
    expect(r.nextState.system!.points.gold).toBe(3);
  });

  it('活跃度累计领宝箱，宝箱给灵石与任务点，任务点兑换仙缘', () => {
    let p = create();
    p = run(p, { type: 'checkin' }).nextState;
    p = run(p, { type: 'draw', pool: 'bronze', count: 10 }).nextState;
    p.resources.spiritStone = g.unitsToMicros(100);
    p = run(p, { type: 'recycle', source: 'spiritStone', points: 1 }).nextState;
    expect(g.getSystemActivity(p)).toBe(30);
    expect(g.executeSystem(p, { type: 'activityChest', index: 1 }, seed).reason).toBe('system_activity_short');
    const chest = run(p, { type: 'activityChest', index: 0 }).nextState;
    expect(chest.system!.taskPoints).toBe(10);
    expect(g.executeSystem(chest, { type: 'activityChest', index: 0 }, seed).reason).toBe('system_chest_claimed');
    const fate = run(chest, { type: 'shop', item: 'immortalFate', quantity: 10 }).nextState;
    expect(fate.immortalFate).toBe(p.immortalFate + 10);
    expect(fate.system!.taskPoints).toBe(0);
  });

  it('任务随境界出现，宗门类任务未入门时待开放；计数型任务按当日快照计算', () => {
    const p = create();
    expect(g.getSystemTasks(p).some((t) => t.task.id === 'alchemy')).toBe(false);
    p.realm = { ...p.realm, realmId: 'foundation', periodIndex: 0, layer: 1 };
    const tasks = g.getSystemTasks(p);
    expect(tasks.find((t) => t.task.id === 'sectSalary')?.lock).toBe('拜入宗门后开放');
    const roots = tasks.find((t) => t.task.id === 'roots')!;
    expect(roots.progress).toBe(0);
    p.spiritArrayLevel++;
    expect(g.getSystemTasks(p).find((t) => t.task.id === 'roots')!.done).toBe(true);
    const total = g.getSystemTasks(p).reduce((n, t) => n + t.points, 0);
    expect(total).toBeGreaterThan(g.SYSTEM_CONFIG.activity.max);
  });

  it('协议拒绝客户端自带结果与多余字段', () => {
    expect(g.clientActionSchema.safeParse({ kind: 'system', command: { type: 'draw', pool: 'bronze', count: 10 } }).success).toBe(true);
    expect(g.clientActionSchema.safeParse({ kind: 'system', command: { type: 'draw', pool: 'bronze', count: 5 } }).success).toBe(false);
    expect(g.clientActionSchema.safeParse({ kind: 'system', command: { type: 'draw', pool: 'bronze', count: 10, results: [] } }).success).toBe(false);
    expect(g.clientActionSchema.safeParse({ kind: 'system', command: { type: 'claim', system: 'cave_farm', amount: 999 } }).success).toBe(false);
  });
});

it('天机固定加成随境界递增，升级不依赖解锁时的境界', () => {
  const p = create();
  open(p, 'atk', 'white', 10);
  open(p, 'hp', 'green', 10);
  for (const [index,realm] of g.REALMS.entries()) {
    p.realm.realmId=realm.id;
    expect(g.systemStatBonuses(p)).toMatchObject({
      attack:[10,17,29,53,101,240][index], health:[240,420,720,1320,2520,6000][index],
    });
  }
});
