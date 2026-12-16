import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  clonePlayerState,
  GONGFA, getGongfa, getLearnedGongfa, grantGongfa,
  SKILL_CONFIG,
  SKILLS,
  getSkillConfig,
  getGearConfig,
  getRealmBaseAttributes,
  validateSkillsFile,
  COMBAT_STAT_IDS,
  computeCombatStats,
  getSpiritResonance,
  getOriginCultivationMultiplier,
  addItem,
  batchSellByQuality,
  learnSkillFromManual,
  upgradeSkill,
  equipOriginSkill,
  setActiveSkillOrder,
  togglePassiveSkill,
  getSkillCapacity,
  getPassiveCapacityUsed,
  validLoadoutState,
  equipGear,
  unequipGear,
  joinSect,
  betraySect,
  SECTS,
  unitsToMicros,
  runBattle,
  createPlayerCombatUnit,
  createDummyCombatUnit,
  applyTimeTick,
  type PlayerState,
  type CombatUnit,
  type CombatRuleHook,
} from '../index';
import { deepFreeze } from './deepFreeze';
import legacy from './fixtures/gongfa/legacy-saves.json';
const seed = { keyLow: 1, keyHigh: 2 };
function ready() {
  const s = createInitialPlayerState();
  s.realm.realmId = 'qi';
  s.lifespan.base = 200;
  s.spiritQi = 100000;
  return s;
}
function learn(state: PlayerState, id: string) {
  const added = addItem(state, getGongfa(id)!.manualItemId);
  expect(added.ok).toBe(true);
  const r = learnSkillFromManual(added.nextState, added.detail!.instanceIds[0]);
  expect(r.ok).toBe(true);
  return r.nextState;
}
function unit(id: string): CombatUnit {
  const u = createPlayerCombatUnit(structuredClone(legacy.initial) as PlayerState);
  return {
    ...u,
    id,
    name: id,
    stats: {
      health: 65,
      attack: 25,
      spirit: 40,
      qiRecovery: 0,
      physicalResist: 0,
      magicResist: 0,
      crit: 0,
      accuracy: 1000,
      critResist: 0,
      evade: 0,
      speed: 20,
    },
    health: 65,
    spirit: 0,
    skills: [],
    shield: 0,
    buffs: [],
    skillCursor: 0,
  };
}
describe('配置与十一属性', () => {
  it('63本覆盖公共三轨与六派，保留冻结的12项旧敌方主动技', () => {
    expect(GONGFA).toHaveLength(63);
    for (const sect of SECTS) {
      const state = joinSect(ready(), sect.id).nextState;
      expect(getLearnedGongfa(state, sect.exclusiveManualId)?.skill.sectId).toBe(sect.id);
      expect(GONGFA.filter((skill) => skill.sectId === sect.id)).toHaveLength(10);
    }
    expect(SKILLS.filter((s) => s.track === 'active')).toHaveLength(12);
  });
  it('坏配置与悬空引用拒绝加载', () => {
    for (const patch of [
      { maxLevel: 10 },
      { upgradeQiByLevel: [] },
      {
        gear: [{ itemId: 'unknown', slot: 'helm', statBonuses: { health: 1 } }],
      },
      { initialActive: ['unknown'] },
    ])
      expect(() => validateSkillsFile({ ...SKILL_CONFIG, ...patch })).toThrow();
    const changed = JSON.parse(JSON.stringify(SKILL_CONFIG));
    changed.skills.find((s: { id: string }) => s.id === 'manual_qingyun').statBonuses.attack++;
    expect(() => validateSkillsFile(changed)).toThrow();
  });
  it('境界、五行映射、共鸣、六装备、本源与被动只计已装配项，衰朽全部降至25%', () => {
    let s = ready();
    s.realm.realmId = 'foundation';
    s.realm.periodIndex = 1;
    s.realm.layer = 3;
    s = joinSect(s, 'qingyun').nextState;
    s = learn(s, 'gf_qingyun_defense_green');
    for (const g of SKILL_CONFIG.gear.filter((g) =>
      [
        'gift_sword',
        'plain_armor',
        'plain_helm',
        'plain_ring',
        'plain_boots',
        'plain_necklace',
      ].includes(g.itemId),
    )) {
      const a = addItem(s, g.itemId);
      s = equipGear(a.nextState, a.detail!.instanceIds[0]).nextState;
    }
    for (const k of ['metal', 'wood', 'water', 'fire', 'earth'] as const)
      s.spiritRoots.stages[k] = 10;
    const baseline = computeCombatStats(s),
      resonance = 1 + getSpiritResonance(s)!.bonusRate;
    const expected = { ...getRealmBaseAttributes(s.realm) };
    const add = (bonus: Partial<typeof expected>, factor = 1) => {
      for (const id of COMBAT_STAT_IDS) expected[id] += (bonus[id] ?? 0) * factor;
    };
    for (const bonus of Object.values(SKILL_CONFIG.rootPerStage)) add(bonus, 10);
    for (const gear of Object.values(s.equipmentSlots))
      add(getGearConfig(gear!.itemId)!.statBonuses);
    for (const id of [s.skills.originSkillId!, ...s.skills.activeSkillIds, ...s.skills.passiveSkillIds])
      add(getLearnedGongfa(s, id)!.row.flatStats);
    const {stat, pp} = getLearnedGongfa(s, s.skills.originSkillId!)!.row.originPercent!;
    expected[stat] *= 1 + pp/100;
    for (const id of COMBAT_STAT_IDS)
      expect(baseline[id]).toBeCloseTo(expected[id] * resonance, 8);
    const decay = clonePlayerState(s);
    decay.age = decay.lifespan.base;
    const weakened = computeCombatStats(decay);
    for (const id of COMBAT_STAT_IDS) expect(weakened[id]).toBe(baseline[id] * 0.25);
    expect(weakened.decaying).toBe(true);
    expect(weakened.power).toBe(
      Math.round(SKILL_CONFIG.statMeta.reduce((n, m) => n + weakened[m.id] * m.weight, 0)),
    );
    const bare = createInitialPlayerState();
    expect(computeCombatStats(bare).health).toBe((getRealmBaseAttributes(bare.realm).health + 0.5) * 1.01);
  });
});
describe('功法与装备原子操作', () => {
  it('秘籍学习一次消耗一本；重复/锁定/非秘籍拒绝且保持原引用', () => {
    const a = addItem(joinSect(ready(), 'qingyun').nextState, 'book_gf_qingyun_attack_green', 2);
    expect(learnSkillFromManual(a.nextState, a.detail!.instanceIds[0]).reason).toBe('skill_realm_required');
    a.nextState.realm.realmId = 'foundation';
    deepFreeze(a.nextState);
    const learned = learnSkillFromManual(a.nextState, a.detail!.instanceIds[0]);
    expect(learned.ok).toBe(true);
    expect(learned.nextState.inventory[1].quantity).toBe(1);
    expect(a.nextState.inventory[1].quantity).toBe(2);
    expect(learnSkillFromManual(learned.nextState, a.detail!.instanceIds[0]).nextState).toBe(
      learned.nextState,
    );
    const locked = clonePlayerState(a.nextState);
    locked.inventory[1].locked = true;
    expect(learnSkillFromManual(locked, locked.inventory[1].instanceId).reason).toBe(
      'item_locked',
    );
    const gift = addItem(ready(), 'gift_sword');
    expect(learnSkillFromManual(gift.nextState, gift.detail!.instanceIds[0]).ok).toBe(false);
    const foreign = addItem(ready(), 'book_gf_qingyun_origin_green');
    expect(learnSkillFromManual(foreign.nextState, foreign.detail!.instanceIds[0]).reason).toBe(
      'skill_sect_required',
    );
  });
  it('白阶三层，足额灵气培养且不改变修为分批产出', () => {
    let s = ready();
    const start = s.spiritQi;
    for (let level = 2; level <= 3; level++) {
      const r = upgradeSkill(s, 'gf_common_origin');
      expect(r.ok).toBe(true);
      s = r.nextState;
      expect(s.skills.learned.gf_common_origin.level).toBe(level);
    }
    expect(start - s.spiritQi).toBe(240);
    expect(upgradeSkill(s, 'gf_common_origin').nextState).toBe(s);
    const poor = {...ready(), spiritQi: 79};
    expect(upgradeSkill(poor, 'gf_common_origin').nextState).toBe(poor);
    expect(getOriginCultivationMultiplier(s)).toBe(1);
    const once = applyTimeTick(s, 100).nextState;
    let many = s;
    for (let i = 0; i < 100; i++) many = applyTimeTick(many, 1).nextState;
    expect(many.realm).toEqual(once.realm);
  });
  it('按照境界限制攻防槽位，拒绝重复、未知、跨轨、未学与超限', () => {
    let s = joinSect(ready(), 'qingyun').nextState;
    expect(() => grantGongfa(s, 'gf_qingyun_attack_green')).toThrow();
    const ids = ['gf_qingyun_attack_white', 'gf_qingyun_attack_green'];
    expect(getSkillCapacity(s)).toMatchObject({origin: 1, attack: 1, defense: 1});
    expect(setActiveSkillOrder(s, ids).nextState).toBe(s);
    expect(togglePassiveSkill(s, 'gf_qingyun_defense_green').nextState).toBe(s);
    s = {...s, realm: {...s.realm, realmId: 'foundation'}};
    grantGongfa(s, 'gf_qingyun_attack_green');
    grantGongfa(s, 'gf_qingyun_defense_green');
    expect(setActiveSkillOrder(s, ids).ok).toBe(true);
    s = togglePassiveSkill(s, 'gf_qingyun_defense_green').nextState;
    expect(getPassiveCapacityUsed(s)).toBe(2);
    expect(togglePassiveSkill(s, 'gf_common_defense').ok).toBe(false);
    expect(getSkillCapacity({...s, realm: {...s.realm, realmId: 'jindan'}}).attack).toBe(3);
    for (const order of [[ids[0], ids[0]], ['unknown'], ['gf_common_origin']])
      expect(setActiveSkillOrder(s, order).ok).toBe(false);
    expect(equipOriginSkill(s, ids[0]).ok).toBe(false);
    expect(togglePassiveSkill(s, ids[0]).ok).toBe(false);
  });
  it.each(SECTS.map((s) => [s.id, s.exclusiveManualId] as const))(
    '%s 叛门同时清空专属功法重数/装配与旧进度，通用功法保留',
    (id, manual) => {
      let s = joinSect(ready(), id).nextState;
      expect(upgradeSkill(s, manual).reason).toBe('skill_realm_required');
      s.realm.realmId = 'foundation';
      s = upgradeSkill(s, manual).nextState;
      expect(s.sect.manuals[manual].level).toBe(2);
      deepFreeze(s);
      const left = betraySect(s).nextState;
      expect(left.skills.learned[manual]).toBeUndefined();
      expect(left.sect.manuals[manual]).toBeUndefined();
      expect(left.skills.originSkillId).toBe('gf_common_origin');
      expect(left.skills.learned.gf_common_origin.level).toBe(1);
      expect(s.skills.learned[manual].level).toBe(2);
    },
  );
  it('穿戴/换装只移动实例与锁定，已穿戴不能出售；满包卸下拒绝且换装成功', () => {
    let s = addItem(ready(), 'gift_sword').nextState;
    const id = s.inventory[0].instanceId;
    s.inventory[0].locked = true;
    deepFreeze(s);
    const equipped = equipGear(s, id).nextState;
    expect(equipped.inventory).toEqual([]);
    expect(equipped.equipmentSlots.weapon?.locked).toBe(true);
    expect(equipped.equipmentSlots.weapon?.instanceId).toBe(id);
    expect(batchSellByQuality(equipped, 'legendary').ok).toBe(false);
    expect(unequipGear(equipped, 'weapon').nextState.inventory[0].locked).toBe(true);
    const full = addItem(equipped, 'gift_saber', 38).nextState;
    expect(unequipGear(full, 'weapon').nextState).toBe(full);
    const switched = equipGear(full, full.inventory[0].instanceId);
    expect(switched.ok).toBe(true);
    expect(switched.nextState.inventory).toHaveLength(38);
    expect(validLoadoutState(switched.nextState)).toBe(true);
    const duplicate = clonePlayerState(switched.nextState);
    duplicate.inventory[0] = { ...duplicate.equipmentSlots.weapon! };
    expect(validLoadoutState(duplicate)).toBe(false);
  });
});
describe('确定性神识回合与扩展钩子', () => {
  it('相同种子重复100次战报逐字一致，输入冻结不变', () => {
    const p = createPlayerCombatUnit(ready()),
      e = createDummyCombatUnit(SKILL_CONFIG.dummies[1]);
    deepFreeze(p);
    deepFreeze(e);
    const first = runBattle(p, e, seed);
    for (let i = 0; i < 100; i++) expect(runBattle(p, e, seed)).toEqual(first);
    expect(first.totalRounds).toBeLessThanOrEqual(30);
    expect(first.logs.at(-1)?.kind).toBe('end');
    for (const log of first.logs)
      for (const u of [log.player, log.enemy]) {
        expect(u.health).toBeGreaterThanOrEqual(0);
        expect(u.spirit).toBeGreaterThanOrEqual(0);
        expect(u.spirit).toBeLessThanOrEqual(u.maxSpirit);
      }
  });
  it('神识不足按槽位回退普攻；顺序改变实际胜负，回神技仍按下一槽释放', () => {
    const p = unit('player'),
      e = unit('enemy');
    e.health = 80;
    e.stats.health = 80;
    e.stats.attack = 30;
    e.stats.speed = 10;
    p.skills = [
      { skillId: 'focus', level: 1 },
      { skillId: 'blaze', level: 1 },
    ];
    expect(runBattle(p, e, seed).winner).toBe('enemy');
    p.skills.reverse();
    const result = runBattle(p, e, seed);
    expect(result.winner).toBe('player');
    expect(result.logs.find((l) => l.kind === 'cast' && l.actor === 'player')?.text).toContain(
      '神识不足',
    );
    expect(result.logs.some((l) => l.skillName === '凝神归一' && l.kind === 'recover')).toBe(
      true,
    );
  });
  it('护盾吸收、物仙抗、暴击抗暴、命中闪避、控制与Buff到期均进入战报', () => {
    const p = unit('player'),
      e = unit('enemy');
    p.spirit = 40;
    p.stats.spirit = 100;
    p.stats.qiRecovery = 50;
    p.skills = [
      { skillId: 'jade_shield', level: 1 },
      { skillId: 'spirit_bind', level: 1 },
      { skillId: 'armor_break', level: 1 },
      { skillId: 'battle_will', level: 1 },
    ];
    p.stats.health = 500;
    p.health = 500;
    e.health = 1000;
    e.stats.health = 1000;
    e.stats.attack = 15;
    const result = runBattle(p, e, seed);
    expect(result.logs.some((l) => l.kind === 'shield')).toBe(true);
    expect(result.logs.some((l) => l.text.includes('护盾吸收'))).toBe(true);
    expect(result.logs.some((l) => l.kind === 'control')).toBe(true);
    expect(result.logs.some((l) => l.enemy.buffs.some((b) => b.id === 'armorBreak'))).toBe(
      true,
    );
    expect(result.logs.some((l) => l.player.buffs.some((b) => b.id === 'attackUp'))).toBe(true);
    const attack = unit('player'),
      target = unit('enemy');
    attack.stats.crit = 1000;
    target.stats.critResist = 1000;
    target.stats.evade = 1000;
    expect(runBattle(attack, target, seed).logs.some((l) => l.kind === 'miss')).toBe(true);
    target.stats.evade = 0;
    target.stats.critResist = 0;
    expect(runBattle(attack, target, seed).logs.some((l) => l.kind === 'critical')).toBe(true);
    const highRes = unit('enemy');
    highRes.stats.physicalResist = 10000;
    highRes.stats.magicResist = 0;
    const physical = runBattle(unit('player'), highRes, seed).logs.find(
      (l) => l.kind === 'damage' && l.actor === 'player',
    )!;
    const magic = unit('player');
    magic.spirit = 40;
    magic.skills = [{ skillId: 'blaze', level: 1 }];
    const spell = runBattle(magic, highRes, seed).logs.find(
      (l) => l.kind === 'damage' && l.actor === 'player',
    )!;
    expect(spell.enemy.health).toBeLessThan(physical.enemy.health);
  });
  it('Mock大晋规则真实影响战斗，完整触发五生命周期；快照与单位输入隔离', () => {
    const calls: string[] = [],
      p = unit('player'),
      e = unit('enemy');
    deepFreeze(p);
    deepFreeze(e);
    const hook: CombatRuleHook = {
      id: 'dajin-sword-intent',
      onBattleStart(ctx) {
        calls.push('start');
        ctx.player.shield = 7;
      },
      onTurnStart(_ctx, actor) {
        calls.push('turn');
        actor.spirit = actor.stats.spirit;
      },
      onBeforeSkillCast(_ctx, actor, skill) {
        calls.push('cast');
        if (actor.id === 'player') skill.damageCoefficient = 100;
      },
      onAfterDamage(_ctx, actor, target, dmg) {
        calls.push('damage');
        if (actor.id === 'player') expect(dmg).toBeGreaterThan(0);
        target.spirit = 0;
      },
      onTurnEnd() {
        calls.push('end');
      },
    };
    const result = runBattle(p, e, seed, [hook]);
    expect(result.winner).toBe('player');
    expect(result.totalRounds).toBe(1);
    expect(calls).toEqual(['start', 'turn', 'cast', 'damage', 'end']);
    expect(result.logs[0].player.shield).toBe(7);
    expect(result.logs.at(-1)?.enemy.health).toBe(0);
    expect(p.shield).toBe(0);
    expect(getSkillConfig('cloud_strike')!.damageCoefficient).toBe(1.4);
  });
  it('30回合封顶平局，异常单位/种子拒绝，速度决定先手', () => {
    const p = unit('player'),
      e = unit('enemy');
    p.stats.attack = 0;
    e.stats.attack = 0;
    p.stats.health = e.stats.health = 10000;
    p.health = e.health = 10000;
    const result = runBattle(p, e, seed);
    expect(result.totalRounds).toBe(30);
    expect(result.winner).toBeNull();
    e.stats.speed = 30;
    expect(runBattle(p, e, seed).logs.find((l) => l.kind === 'cast')?.actor).toBe('enemy');
    expect(() => runBattle(p, e, { keyLow: NaN, keyHigh: 2 })).toThrow();
    p.stats.attack = Infinity;
    expect(() => runBattle(p, e, seed)).toThrow();
  });
});
