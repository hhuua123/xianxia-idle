import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  clonePlayerState,
  addItem,
  joinSect,
  upgradeSkill,
  unequipGear,
  equipOriginSkill,
  craftPill,
  CRAFTING_CONFIG,
  validateCraftingFile,
  enhanceEquipment,
  equipGearWithInherit,
  feedNatalArtifact,
  refineMaterialTier,
  donateMaterialsToSect,
  hatchOrContractCompanion,
  setActiveCompanions,
  feedPillToCompanion,
  useCraftedPill,
  useLongevityPill,
  getRealmConfig,
  computeCombatStats,
  runBattle,
  createPlayerCombatUnit,
  createDummyCombatUnit,
  SKILL_CONFIG,
  unitsToMicros,
  resourceUnits,
  validLoadoutState,
  betraySect,
  type PlayerState,
} from '../index';
import { deepFreeze } from './deepFreeze';
const seed = { keyLow: 1, keyHigh: 2 };
function ready() {
  let p = createInitialPlayerState();
  p.realm.realmId = 'foundation';
  p.lifespan.base = 220;
  p.spiritQi = 100000;
  for (const id of ['iron', 'herb', 'spiritStone'] as const)
    p.resources[id] = unitsToMicros(10000);
  p = joinSect(p, 'qingyun').nextState;
  p.sect.rank = 2;
  p.inventory = [];
  return p;
}
function item(p: PlayerState, id: string, n = 1) {
  const r = addItem(p, id, n);
  expect(r.ok).toBe(true);
  return r.nextState;
}
function craftReady() {
  return item(ready(), 'low_herb', 100);
}
function craftSeed(p: PlayerState, want: 'pattern' | 'plain' | 'failure') {
  for (let i = 0; i < 1000; i++) {
    const key = { keyLow: i, keyHigh: 2 },
      r = craftPill(p, 'craft_healing_pill', true, key);
    if (
      r.ok &&
      (want === 'pattern'
        ? r.detail.patterned
        : want === 'plain'
          ? r.detail.success && !r.detail.patterned
          : !r.detail.success)
    )
      return key;
  }
  throw new Error('missing craft outcome');
}
describe('炼丹与丹纹统一1.3倍', () => {
  it.each(['pattern', 'plain', 'failure'] as const)(
    '%s结算确定、冻结输入、每炉消耗材料及单调序号',
    (kind) => {
      const p = craftReady(),
        key = craftSeed(p, kind);
      deepFreeze(p);
      const a = craftPill(p, 'craft_healing_pill', true, key);
      expect(a).toEqual(craftPill(p, 'craft_healing_pill', true, key));
      expect(a.ok).toBe(true);
      expect(a.nextState.craftingNonce).toBe(1);
      expect(p.craftingNonce).toBe(0);
      expect(resourceUnits(p.resources.herb - a.nextState.resources.herb)).toBe(8);
      expect(a.nextState.inventory.find((i) => i.itemId === 'low_herb')?.quantity).toBe(99);
      if (kind === 'failure') expect(a.detail?.itemId).toBeNull();
      else
        expect(a.detail?.itemId).toBe(
          kind === 'pattern' ? 'healing_pill:patterned' : 'healing_pill',
        );
    },
  );
  it('地火要求筑基/真传/成员，错误seed、缺料、满包产物不能结算，不扣材料或序号', () => {
    const p = craftReady();
    for (const mutate of [
      (s: PlayerState) => {
        s.sect.rank = 1;
      },
      (s: PlayerState) => {
        s.realm.realmId = 'qi';
      },
      (s: PlayerState) => {
        s.sect.currentSectId = null;
      },
    ]) {
      const bad = clonePlayerState(p);
      mutate(bad);
      expect(craftPill(bad, 'craft_healing_pill', true, seed).nextState).toBe(bad);
    }
    expect(
      craftPill(p, 'craft_healing_pill', true, { keyLow: NaN, keyHigh: 2 }).nextState,
    ).toBe(p);
    const full = item(p, 'gift_sword', 499),
      key = craftSeed(p, 'plain');
    expect(craftPill(full, 'craft_healing_pill', true, key).nextState).toBe(full);
    p.resources.herb = 0;
    expect(craftPill(p, 'craft_healing_pill', false, seed).nextState).toBe(p);
  });
  it('所有延寿丹与破境丹配方齐全，坏倍率/配方/地火配置拒绝', () => {
    expect(
      CRAFTING_CONFIG.recipes.filter((r) => r.outputItemId.startsWith('longevity_')),
    ).toHaveLength(6);
    for (const patch of [
      { patternedNumerator: 15 },
      { sectWorkshop: { ...CRAFTING_CONFIG.sectWorkshop, patternedChance: 0.2 } },
      { recipes: [{ ...CRAFTING_CONFIG.recipes[0], outputItemId: 'missing' }] },
    ])
      expect(() => validateCraftingFile({ ...CRAFTING_CONFIG, ...patch })).toThrow();
  });
  it('丹纹延寿/疗伤/悟道均精确+30%，丹药消耗只认纳戒且受锁定/限次保护', () => {
    const p = ready();
    expect(useLongevityPill(p, 'longevity_foundation', 'patterned').detail?.effectYears).toBe(
      39,
    );
    expect(useLongevityPill(p, 'longevity_foundation').detail?.effectYears).toBe(30);
    let normal = item(p, 'healing_pill'),
      pattern = item(p, 'healing_pill:patterned');
    normal.injury = { active: true, healAtAge: normal.age + 0.1 };
    pattern.injury = { ...normal.injury };
    const n = useCraftedPill(normal, normal.inventory[0].instanceId),
      q = useCraftedPill(pattern, pattern.inventory[0].instanceId);
    expect(n.nextState.injury.healAtAge).toBeCloseTo(p.age + 0.05);
    expect(q.nextState.injury.healAtAge).toBeCloseTo(p.age + 0.035);
    expect(q.nextState.inventory).toHaveLength(0);
    const insight = item(p, 'insight_pill:patterned'),
      use = useCraftedPill(insight, insight.inventory[0].instanceId);
    expect(use.ok).toBe(true);
    expect(use.detail?.multiplier).toBe(1.3);
    const locked = item(p, 'longevity_foundation:patterned');
    locked.inventory[0].locked = true;
    expect(useCraftedPill(locked, locked.inventory[0].instanceId).nextState).toBe(locked);
  });
});
describe('强化继承与本命温养', () => {
  it('六槽强化成本与倍率实际入账，换装无损转移+旧装归零，不能合并廉价强化套利', () => {
    let p = item(ready(), 'gift_sword');
    p = equipGearWithInherit(p, p.inventory[0].instanceId).nextState;
    const before = computeCombatStats(p),
      iron = p.resources.iron,
      coins = p.resources.spiritStone;
    const up = enhanceEquipment(p, 'weapon');
    expect(up.ok).toBe(true);
    p = up.nextState;
    expect(p.equipmentSlots.weapon?.enhanceLevel).toBe(1);
    expect(iron - p.resources.iron).toBe(unitsToMicros(10));
    expect(coins - p.resources.spiritStone).toBe(unitsToMicros(20));
    expect(computeCombatStats(p).attack - before.attack).toBeCloseTo(0.48043424, 8);
    p = item(p, 'gift_saber');
    const id = p.inventory[0].instanceId;
    deepFreeze(p);
    const swapped = equipGearWithInherit(p, id);
    expect(swapped.ok).toBe(true);
    expect(swapped.nextState.equipmentSlots.weapon?.enhanceLevel).toBe(1);
    expect(swapped.nextState.inventory[0].enhanceLevel).toBe(0);
    expect(p.equipmentSlots.weapon?.enhanceLevel).toBe(1);
    const conflict = clonePlayerState(swapped.nextState);
    conflict.inventory[0].enhanceLevel = 1;
    expect(equipGearWithInherit(conflict, conflict.inventory[0].instanceId).reason).toBe(
      'enhancement_inherit_conflict',
    );
  });
  it('筑基解锁吞噬，锁定/重复实例/穿戴中/错误材料原子拒绝；玄铁与废装经验真正升阶加属性', () => {
    let p = item(ready(), 'gift_sword');
    const id = p.inventory[0].instanceId;
    const locked = clonePlayerState(p);
    locked.inventory[0].locked = true;
    expect(feedNatalArtifact(locked, [id], 40).nextState).toBe(locked);
    expect(feedNatalArtifact(p, [id, id], 40).nextState).toBe(p);
    expect(feedNatalArtifact(p, [id], -1).nextState).toBe(p);
    const low = clonePlayerState(p);
    low.realm.realmId = 'qi';
    expect(feedNatalArtifact(low, [id], 40).reason).toBe('artifact_realm_required');
    const base = computeCombatStats(p);
    deepFreeze(p);
    const fed = feedNatalArtifact(p, [id], 40);
    expect(fed.ok).toBe(true);
    expect(fed.nextState.natalArtifact).toMatchObject({
      unlocked: true,
      experience: 55,
      level: 2,
    });
    expect(fed.nextState.inventory).toEqual([]);
    expect(computeCombatStats(fed.nextState).health - base.health).toBe(40);
    expect(p.inventory).toHaveLength(1);
  });
  it('灵气不足/强化满级及材料不足不产生负数', () => {
    let p = item(ready(), 'gift_sword');
    p = equipGearWithInherit(p, p.inventory[0].instanceId).nextState;
    p.resources.iron = 0;
    expect(enhanceEquipment(p, 'weapon').nextState).toBe(p);
    p.resources.iron = unitsToMicros(1000);
    p.resources.spiritStone = 0;
    expect(enhanceEquipment(p, 'weapon').nextState).toBe(p);
    p.equipmentSlots.weapon!.enhanceLevel = 10;
    expect(enhanceEquipment(p, 'weapon').nextState).toBe(p);
  });
});
describe('满重道藏与老物资', () => {
  it('新功法满层只入收藏，叛门只移除本门收藏', () => {
    let p = ready();
    p.skills.learned.gf_common_origin.level = 2;
    p = upgradeSkill(p, 'gf_common_origin').nextState;
    expect(p.daoCodex).toEqual(['gf_common_origin:white']);
    p = equipOriginSkill(p, null).nextState;
    expect(computeCombatStats(p)).toEqual(computeCombatStats({...p, daoCodex: []}));
    p.skills.learned.gf_qingyun_origin_green.level = 8;
    p.sect.manuals.gf_qingyun_origin_green.level = 8;
    p = upgradeSkill(p, 'gf_qingyun_origin_green').nextState;
    expect(p.daoCodex).toEqual(['gf_common_origin:white', 'gf_qingyun_origin_green:green']);
    const left = betraySect(p).nextState;
    expect(left.daoCodex).toEqual(['gf_common_origin:white']);
    expect(left.skills.learned.gf_qingyun_origin_green).toBeUndefined();
    expect(validLoadoutState(left)).toBe(true);
  });
  it('资源与纳戒两条十合一路径保留余量，锁定材料不可消耗；捐献换贡献且无门派不能捐', () => {
    let p = ready();
    const before = p.resources.herb;
    const resource = refineMaterialTier(p, 'herb', 2);
    expect(resource.ok).toBe(true);
    expect(before - resource.nextState.resources.herb).toBe(unitsToMicros(20));
    expect(resource.nextState.inventory[0]).toMatchObject({
      itemId: 'refined_herb',
      quantity: 2,
    });
    p = item(p, 'ore_fragment', 21);
    const refined = refineMaterialTier(p, 'ore_fragment', 2);
    expect(refined.nextState.inventory.find((i) => i.itemId === 'ore_fragment')?.quantity).toBe(
      1,
    );
    const donation = donateMaterialsToSect(refined.nextState, 'refined_iron', 1);
    expect(donation.detail?.contribution).toBe(15);
    expect(donation.nextState.sect.contribution).toBe(15);
    const locked = clonePlayerState(p);
    locked.inventory[0].locked = true;
    expect(refineMaterialTier(locked, 'ore_fragment', 1).nextState).toBe(locked);
    const outsider = createInitialPlayerState();
    expect(donateMaterialsToSect(outsider, 'herb', 1).reason).toBe('not_in_sect');
  });
});
describe('契约、过期喂丹与战斗助战 · 旧规则', () => {
  const legacy = () => {
    const {petSystemVersion: _version, pets: _pets, ...player} = ready();
    return player;
  };
  it('契约严格消费且不重复同种；练气仅一槽、筑基两槽；低阶丹药转经验和亲密度', () => {
    let p = legacy();
    for (const id of ['gift_beast', 'contract_jade_fox', 'contract_stone_puppet']) {
      p = item(p, id);
      p = hatchOrContractCompanion(
        p,
        p.inventory.find((i) => i.itemId === id)!.instanceId,
      ).nextState;
    }
    expect(p.companions.owned).toHaveLength(3);
    p = item(p, 'gift_beast');
    expect(hatchOrContractCompanion(p, p.inventory[0].instanceId).reason).toBe(
      'companion_already_owned',
    );
    expect(setActiveCompanions(p, ['white_beast', 'jade_fox']).ok).toBe(true);
    p.realm.realmId = 'qi';
    expect(setActiveCompanions(p, ['white_beast', 'jade_fox']).reason).toBe(
      'invalid_companion_order',
    );
    p = item(p, 'longevity_mortal', 2);
    const id = p.inventory.find((i) => i.itemId === 'longevity_mortal')!.instanceId;
    const fed = feedPillToCompanion(p, 'white_beast', id);
    expect(fed.ok).toBe(true);
    expect(fed.nextState.companions.owned[0]).toMatchObject({ experience: 10, friendship: 3 });
    expect(fed.nextState.inventory.find((i) => i.instanceId === id)?.quantity).toBe(1);
    p = item(p, 'longevity_qi');
    expect(
      feedPillToCompanion(
        p,
        'white_beast',
        p.inventory.find((i) => i.itemId === 'longevity_qi')!.instanceId,
      ).reason,
    ).toBe('pill_not_outdated');
  });
  it.each(['white_beast', 'jade_fox', 'stone_puppet', 'cloud_crane'])(
    '%s助战按配置2–3回合触发且写实时战报、同种子一致',
    (id) => {
      let p = legacy();
      const cfg = CRAFTING_CONFIG.companions.find((c) => c.id === id)!;
      p = item(p, cfg.contractItemId);
      p = hatchOrContractCompanion(p, p.inventory[0].instanceId).nextState;
      p = setActiveCompanions(p, [id]).nextState;
      const a = createPlayerCombatUnit(p),
        b = createDummyCombatUnit(SKILL_CONFIG.dummies[2]);
      a.stats.attack = 1;
      b.stats.attack = 1;
      a.stats.health = b.stats.health = 100000;
      a.health = b.health = 100000;
      a.skills = [];
      b.skills = [];
      deepFreeze(a);
      deepFreeze(b);
      const r = runBattle(a, b, seed),
        logs = r.logs.filter((l) => l.kind === 'companion');
      expect(logs[0].round).toBe(cfg.assist.intervalRounds);
      expect(logs.every((l) => l.round % cfg.assist.intervalRounds === 0)).toBe(true);
      expect(logs[0].skillName).toContain(cfg.name);
      expect(runBattle(a, b, seed)).toEqual(r);
    },
  );
});

describe('灵兽辅助精确结算与生命周期', () => {
  function units(id: string) {
    const a = createDummyCombatUnit(SKILL_CONFIG.dummies[0]),
      b = createDummyCombatUnit(SKILL_CONFIG.dummies[0]);
    a.id = 'player';
    b.id = 'enemy';
    for (const u of [a, b]) {
      u.skills = [];
      u.stats = {
        health: 1000,
        attack: 100,
        spirit: 100,
        qiRecovery: 0,
        physicalResist: 0,
        magicResist: 0,
        crit: 0,
        accuracy: 100,
        critResist: 0,
        evade: 0,
        speed: 10,
      };
      u.health = 1000;
      u.spirit = 0;
    }
    a.companions = [{ id, level: 1, experience: 0, friendship: 0 }];
    return { a, b };
  }
  it('补刀按物抗与护盾计算真实伤害，损血钩子生效，快照是结算后值', () => {
    const { a, b } = units('white_beast');
    b.stats.physicalResist = 100;
    const r = runBattle(a, b, seed, [
      {
        id: 'exact-assist',
        onBeforeSkillCast(_c, _a, s) {
          s.damageCoefficient = 0;
          s.buff = null;
        },
        onTurnStart(c, u) {
          if (c.turn === 2 && u.id === 'enemy') {
            u.shield = 10;
            u.buffs = [{ id: 'shield', remainingTurns: 4, appliedTurn: 2 }];
          }
        },
        onAfterDamage(_c, _a, t, dmg) {
          if (dmg > 0) t.spirit++;
        },
      },
    ]);
    const log = r.logs.find((l) => l.kind === 'companion')!;
    expect(log.round).toBe(2);
    expect(log.enemy.health).toBe(992);
    expect(log.enemy.shield).toBe(0);
    expect(log.enemy.spirit).toBe(1);
    expect(log.text).toContain('受创 8，护盾吸收 10');
    expect(b.health).toBe(1000);
  });
  it('回血三回合触发，精确封顶、不复活已阵亡者', () => {
    const { a, b } = units('jade_fox');
    const r = runBattle(a, b, seed, [
      {
        id: 'heal-cap',
        onBeforeSkillCast(_c, _a, s) {
          s.damageCoefficient = 0;
          s.buff = null;
        },
        onTurnStart(c, u) {
          if (c.turn === 3 && u.id === 'player') u.health = 950;
        },
      },
    ]);
    const l = r.logs.find((l) => l.kind === 'companion')!;
    expect(l.round).toBe(3);
    expect(l.player.health).toBe(1000);
    expect(l.text).toContain('生命恢复 50');
    a.health = 0;
    expect(runBattle(a, b, seed).logs.some((l) => l.kind === 'companion')).toBe(false);
  });
  it.each([5, 20])('护盾保护两次敌方行动，随后到期，不受先后手影响 speed=%s', (speed) => {
    const { a, b } = units('stone_puppet');
    a.stats.speed = speed;
    b.stats.attack = 20;
    const r = runBattle(a, b, seed, [
      {
        id: 'shield-expiry',
        onBeforeSkillCast(_c, u, s) {
          s.damageCoefficient = u.id === 'enemy' ? 1 : 0;
          s.buff = null;
        },
        onTurnEnd(c) {
          if (c.turn === 2) c.player.companions = [];
        },
      },
    ]);
    const assist = r.logs.find((l) => l.kind === 'companion')!;
    expect(assist.player.shield).toBe(50);
    const hits = r.logs.filter((l) => l.actor === 'enemy' && l.kind === 'damage');
    expect(
      hits.slice(2, 5).map((l) => ({ hp: l.player.health, shield: l.player.shield })),
    ).toEqual([
      { hp: 960, shield: 30 },
      { hp: 960, shield: 10 },
      { hp: 940, shield: 0 },
    ]);
  });
  it('同一灵兽升级与亲密度加成使用配置倍率，不消耗玩家招式与神识', () => {
    const { a, b } = units('cloud_crane');
    a.companions![0] = { id: 'cloud_crane', level: 2, experience: 20, friendship: 10 };
    const r = runBattle(a, b, seed, [
      {
        id: 'assist-growth',
        onBeforeSkillCast(_c, _a, s) {
          s.damageCoefficient = 0;
          s.buff = null;
        },
      },
    ]);
    const l = r.logs.find((l) => l.kind === 'companion')!;
    expect(l.round).toBe(3);
    expect(l.enemy.health).toBe(933);
    expect(l.player.spirit).toBe(0);
    expect(l.skillName).toContain('云鹤');
  });
});

it.each(SKILL_CONFIG.equipmentSlots)(
  '$name槽强化实际生效、穿戴中不可吞噬且卸下保留等级',
  (slot) => {
    const cfg = SKILL_CONFIG.gear.find((g) => g.slot === slot.id)!;
    let p = item(ready(), cfg.itemId);
    const id = p.inventory[0].instanceId;
    p = equipGearWithInherit(p, id).nextState;
    p = enhanceEquipment(p, slot.id).nextState;
    expect(p.equipmentSlots[slot.id]?.enhanceLevel).toBe(1);
    expect(feedNatalArtifact(p, [id], 0).nextState).toBe(p);
    const out = unequipGear(p, slot.id);
    expect(out.ok).toBe(true);
    expect(out.nextState.inventory[0].enhanceLevel).toBe(1);
    expect(out.nextState.equipmentSlots[slot.id]).toBeNull();
  },
);
it('锁定契约/旧丹与重复助战均原子拒绝；最高器灵阶不再吞物', () => {
  let p = item(ready(), 'gift_beast');
  p.inventory[0].locked = true;
  expect(hatchOrContractCompanion(p, p.inventory[0].instanceId).nextState).toBe(p);
  p.inventory[0].locked = false;
  p = hatchOrContractCompanion(p, p.inventory[0].instanceId).nextState;
  p = item(p, 'longevity_mortal');
  p.inventory[0].locked = true;
  expect(feedPillToCompanion(p, 'white_beast', p.inventory[0].instanceId).nextState).toBe(p);
  expect(setActiveCompanions(p, ['white_beast', 'white_beast']).nextState).toBe(p);
  p.natalArtifact = {
    ...p.natalArtifact,
    unlocked: true,
    level: CRAFTING_CONFIG.artifact.experienceThresholds.length,
    experience: CRAFTING_CONFIG.artifact.experienceThresholds.at(-1)!,
  };
  expect(feedNatalArtifact(p, [], 1).nextState).toBe(p);
});
