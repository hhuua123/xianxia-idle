import { describe, expect, it } from 'vitest';
import {
  GONGFA, GONGFA_BOOKS, GONGFA_RULES, SKILL_CONFIG, SECT_IDS, SKILL_SYSTEM_VERSION,
  addItem, betraySect, buySectShopItem, computeCombatStats, computeCombatStatsWithBreakdown,
  createInitialPlayerState, getGongfaLevel, getGongfa, evolveGongfa, getLearnedGongfa, getSpiritArrayLevel,
  joinSect, learnSkillFromManual, migrateLegacyGongfa, runBattle, sellGongfaBook, equipOriginSkill,
  upgradeSkill, validLoadoutState, validLegacyGongfaSnapshot, validInventoryState, getGongfaOfferQuote,
  buyTianchuanFairItem, buyCityItem, unitsToMicros, buyWandererTrade, MAP_CONFIG, CYCLE_CONFIG, getGongfaSource,
  canEquipGongfa, getBatchSalePlan, grantGongfa, keyedUniform, type BattleSeed, type CombatRuleHook,
  type CombatUnit, type ManualTier, type PlayerState, type RealmId,
} from '../index';
import source from '../config/gongfa/gongfa_catalog_v1.json';
import legacySaves from './fixtures/gongfa/legacy-saves.json';
import migration from '../config/gongfa/legacy-migration.json';
import { deepFreeze } from './deepFreeze';

const hash = 'a'.repeat(64);
const old = (key: keyof typeof legacySaves = 'initial') => structuredClone(legacySaves[key]) as PlayerState;
const seed = { keyLow: 1, keyHigh: 2 };
function place(realmId: RealmId, sect?: typeof SECT_IDS[number]) {
  const p = createInitialPlayerState();
  p.realm.realmId = realmId;
  return sect ? joinSect(p, sect).nextState : p;
}
function funded(p: PlayerState, amount: number) {
  return { ...p, spiritQi: amount };
}

it('publication has 63 books, 81 forms and 639 exact runtime rows, each at its own layer boundary', () => {
  expect(GONGFA).toHaveLength(63);
  expect(GONGFA_BOOKS).toHaveLength(63);
  const forms = source.skills.flatMap((skill) => skill.forms.map((form) => ({ id: skill.id, form })));
  expect(forms).toHaveLength(81);
  expect(forms.reduce((count, {form}) => count + form.levels.length, 0)).toBe(639);
  for (const { id, form } of forms) {
    const tier = form.tier as ManualTier;
    for (const row of form.levels)
      expect(getGongfaLevel(id, tier, row.level)).toMatchObject({ row });
    expect(getGongfaLevel(id, tier, 0)).toBeUndefined();
    expect(getGongfaLevel(id, tier, form.maxLevel + 1)).toBeUndefined();
  }
});

describe('evolution and stat sources', () => {
  it.each(GONGFA.filter((skill) => skill.evolution).map(({ id }) => [id]))('%s evolves exactly once without losing a combat parameter', (id) => {
    const skill = getGongfa(id)!;
    const sect = skill.sectId as typeof SECT_IDS[number];
    let p = place('jindan', sect);
    p.sect.contribution = 999;
    const bought = buySectShopItem(p, sect, skill.manualItemId);
    expect(bought.ok).toBe(true);
    if (!bought.ok) throw new Error(bought.reason);
    const learned = learnSkillFromManual(bought.nextState, bought.detail.instanceId);
    expect(learned.ok).toBe(true);
    p = learned.nextState;
    expect(p.skills.learned[id]).toEqual({ level: 1, manualTier: 'blue' });
    expect(evolveGongfa(p, id).nextState).toBe(p);
    for (let i = 1; i < 9; i++) {
      const cost = GONGFA_RULES.resource.costs.blue[i-1];
      const r = upgradeSkill(funded(p, cost), id);
      expect(r).toMatchObject({ ok: true, detail: { level: i + 1, qiSpent: cost, creditSpent: 0 } });
      p = r.nextState;
    }
    expect(evolveGongfa(p, id).reason).toBe('skill_realm_required');
    p.realm.realmId = 'yuanying';
    p = funded(p, 59999);
    expect(evolveGongfa(p, id).nextState).toBe(p);
    p.spiritQi++;
    const before = getLearnedGongfa(p, id)!;
    const changed = evolveGongfa(deepFreeze(p), id);
    expect(changed).toMatchObject({
      ok: true, detail: { level: 1, manualTier: 'purple', qiSpent: 60000, contributionSpent: 120 },
    });
    const after = getLearnedGongfa(changed.nextState, id)!;
    expect({ ...before.row, level: 1, upgradeToNextQiCost: 21600 }).toEqual(after.row);
    expect(after.form.spiritCost).toBe(before.form.spiritCost);
    expect(after.form.cooldown).toBe(before.form.cooldown);
    expect(after.form.effect).toEqual(before.form.effect);
    expect(changed.nextState.sect.contribution).toBe(p.sect.contribution - 120);
    expect(evolveGongfa(changed.nextState, id).nextState).toBe(changed.nextState);
    expect(changed.nextState.daoCodex).toContain(id + ':blue');
    expect(validLoadoutState(changed.nextState)).toBe(true);
    const last = structuredClone(changed.nextState);
    last.skills.learned[id].level = last.sect.manuals[id].level = 8;
    last.spiritQi = getSpiritArrayLevel(1).poolCapacity;
    expect(upgradeSkill(last, id).reason).toBe('skill_spirit_pool_required');
    last.spiritArrayLevel = 2;
    last.spiritQi = 363600;
    expect(upgradeSkill(last, id)).toMatchObject({ ok: true, detail: { qiSpent: 363600, level: 9 } });
  });
  it('origin percentage follows fixed sources, learned unaffixed is inert, constant evade enters once', () => {
    const p = place('foundation', 'yingyue');
    const { stats, steps } = computeCombatStatsWithBreakdown(p, 'attack');
    const origin = steps.find((step) => step.operation === 'multiply')!;
    expect(origin.kind).toBe('origin');
    expect(origin.after).toBeCloseTo(origin.before * 1.04, 10);
    expect(origin.after).toBeCloseTo(stats.attack, 10);
    grantGongfa(p, 'gf_yingyue_attack_green');
    expect(computeCombatStats(p)).toEqual(stats);
    const stat = computeCombatStatsWithBreakdown(p, 'evade');
    expect(stat.steps.filter((step) => step.sourceId === 'gf_yingyue_defense_white')).toHaveLength(1);
    expect(stat.stats.evade - stat.steps[0].after).toBe(1);
  });
});

describe('legacy migration and acquisition', () => {
  it.each([null, ...SECT_IDS])('checks original eligibility first and migrates each original investment once (%s)', (sect) => {
    const p = old('fullPoolLockedBooks');
    p.realm.realmId = 'qi';
    p.skills.activeSkillIds = ['blaze','heavy_cut','cloud_strike'];
    p.skills.passiveSkillIds = [];
    p.skills.learned = {};
    p.daoCodex = [];
    if (sect) {
      p.sect.currentSectId = sect;
      p.sect.rank = 0;
      p.sect.sectRelations[sect] = 'friendly';
      p.sect.welcomeGiftClaimed = [sect];
    }
    for (const row of migration.rows.filter((row) => !row.legacySectId || row.legacySectId === sect)) {
      p.skills.learned[row.legacySkillId] = { level: 9 };
      p.daoCodex.push(row.legacySkillId);
      if (row.legacySectId)
        p.sect.manuals[row.legacySkillId] = { sectId: row.legacySectId as typeof SECT_IDS[number], level: 9, cultivationMicro: 17 };
    }
    deepFreeze(p);
    expect(validLegacyGongfaSnapshot(p)).toBe(true);
    const next = migrateLegacyGongfa(p, hash);
    expect(next.spiritQi).toBe(p.spiritQi);
    expect(next.inventory).toEqual(p.inventory);
    expect(next.migrationStudyQiCredit).toBe(Object.keys(p.skills.learned).length * 20400);
    expect(Object.keys(next.legacyCodexGrants!).sort()).toEqual([...p.daoCodex].sort());
    expect(Object.values(next.skills.learned).every((progress) => progress.level === 1)).toBe(true);
    expect(next.daoCodex).toEqual([]);
    expect(migrateLegacyGongfa(next, hash)).toBe(next);
    const q = upgradeSkill(next, 'gf_common_origin');
    expect(q).toMatchObject({ ok: true, detail: { qiSpent: 0, creditSpent: 80 } });
    expect(q.nextState.spiritQi).toBe(p.spiritQi);
    expect(q.nextState.migrationStudyQiCredit).toBe(next.migrationStudyQiCredit! - 80);
    const member = sect ? next : joinSect(next, 'qingyun').nextState;
    const owner = sect ?? 'qingyun';
    const blue = `gf_${owner}_attack_blue_a`;
    expect(Object.keys(member.skills.learned).filter((id) => id === blue)).toHaveLength(1);
    expect(member.skills.learned[blue]).toMatchObject({ level: 1, legacyLocked: true });
    expect(canEquipGongfa(member, blue, 'attack')).toBe(false);
    expect(upgradeSkill(member, blue).nextState).toBe(member);
    const left = betraySect(member).nextState;
    expect(left.migrationStudyQiCredit).toBe(next.migrationStudyQiCredit);
    expect(left.legacyCodexGrants?.blaze).toBeDefined();
    expect(left.legacyCodexGrants?.[`manual_${owner}`]).toBeUndefined();
    const rejoined = joinSect(left, owner === 'badao' ? 'qingyun' : 'badao').nextState;
    expect(rejoined.skills.learned[`gf_${rejoined.sect.currentSectId}_attack_blue_a`]).toBeUndefined();
  });
  it('rejects fabricated ownership before mapping and rejects retired production after migration', () => {
    const p = old();
    p.skills.learned.manual_qingyun = { level: 9 };
    p.daoCodex.push('manual_qingyun');
    expect(() => migrateLegacyGongfa(p, hash)).toThrow();
    const current = createInitialPlayerState();
    expect(addItem(current, 'book_clear_mind').nextState).toBe(current);
    expect(addItem(current, 'sect_formula').ok).toBe(true);
  });
  it('preserves locked old stacks and explicitly sells new manuals at their configured price', () => {
    let p = old();
    p.realm.realmId = 'qi';
    p = addItem(p, 'book_armor_break', 3).nextState;
    p.inventory[0].locked = true;
    const migrated = migrateLegacyGongfa(p, hash);
    const joined = joinSect(migrated, 'qingyun').nextState;
    const id = p.inventory[0].instanceId;
    expect(learnSkillFromManual(joined, id).reason).toBe('item_locked');
    expect(sellGongfaBook(joined, id, 1).reason).toBe('item_locked');
    joined.inventory[0].locked = false;
    const learned = learnSkillFromManual(joined, id);
    expect(learned).toMatchObject({ ok: true, detail: { skillId: 'gf_qingyun_attack_green' } });
    expect(learned.nextState.legacyBookAllowance?.[id].quantity).toBe(2);
    expect(learnSkillFromManual(learned.nextState, id).nextState).toBe(learned.nextState);
    const book = addItem(learned.nextState, 'book_gf_qingyun_attack_blue_a');
    expect(book.ok).toBe(true);
    if (!book.ok) throw new Error(book.reason);
    const newId = book.detail.instanceIds[0];
    expect(getBatchSalePlan(book.nextState, 'legendary')?.instanceIds).not.toContain(newId);
    const sale = sellGongfaBook(book.nextState, newId, 1);
    expect(sale).toMatchObject({ ok: true, detail: { proceeds: unitsToMicros(8) } });
    expect(validInventoryState(sale.nextState)).toBe(true);
  });
  it('binds public purchase quote to current sect and preserves the fair legacy claim key', () => {
    const p = place('jindan','qingyun');
    p.resources.spiritStone = unitsToMicros(1000);
    p.age = 33;
    const id = CYCLE_CONFIG.fairItems[0].itemId;
    const offer = getGongfaOfferQuote(p, id)!;
    const stale = getGongfaOfferQuote(place('jindan','badao'), id)!;
    expect(buyTianchuanFairItem(p, stale.itemId, stale).nextState).toBe(p);
    const bought = buyTianchuanFairItem(p, offer.itemId, offer);
    expect(bought).toMatchObject({ ok: true, detail: { ...offer, skillSystemVersion: SKILL_SYSTEM_VERSION } });
    expect(bought.nextState.fairPurchases.counts[getGongfaSource(id)!.legacyItemId]).toBe(1);
    expect(buyTianchuanFairItem(bought.nextState, offer.itemId, offer).reason).toBe('fair_limit_reached');
    p.mapProgress.currentRoomId = 'market';
    const city = getGongfaOfferQuote(p, MAP_CONFIG.cityShop[3].itemId)!;
    expect(buyCityItem(p, city.itemId, city)).toMatchObject({ ok: true, detail: city });
    for (const day of [0, 2]) {
      p.stamina.lastResetDayKey = day;
      const visitor = MAP_CONFIG.wanderers[day];
      p.mapProgress.currentRoomId = visitor.roomId;
      const quote = getGongfaOfferQuote(p, visitor.trade.itemId)!;
      const trade = buyWandererTrade(p, quote);
      expect(trade).toMatchObject({ ok: true, detail: quote });
      expect(buyWandererTrade(trade.nextState, quote).reason).toBe('wanderer_trade_exhausted');
    }
  });
});

function fighter(id: string, modern = false): CombatUnit {
  return {
    id, name: id, health: 30000, spirit: 150, shield: 0, buffs: [], skills: [],
    stats: { health: 30000, attack: 100, spirit: 150, qiRecovery: 50, physicalResist: 0, magicResist: 0,
      crit: 0, accuracy: 99, critResist: 0, evade: 0, speed: id === 'player' ? 20 : 10 },
    skillCursor: 0,
    ...(modern ? { skillSystemVersion: SKILL_SYSTEM_VERSION, defenses: [] } : {}),
  };
}
const cast = (id: string, tier: ManualTier, level = 1) => ({ skillId: id, manualTier: tier, level });
const play = (a: CombatUnit, b: CombatUnit, rng: BattleSeed = seed, hooks: CombatRuleHook[] = []) =>
  runBattle(a, b, rng, hooks, { recordCastDetails: true });
describe('production battle scheduling, effects and companions', () => {
  it('casts CD4 on opportunities 1 and 5 while a stunned opportunity advances the same clock', () => {
    const p = fighter('player', true);
    p.skills = [cast('gf_qingyun_attack_blue_a','blue')];
    const r = play(p, fighter('enemy'), seed, [{
      id: 'controlled',
      onTurnStart(ctx, actor) {
        if (ctx.turn === 3 && actor.id === p.id)
          actor.buffs.push({ id: 'stun', appliedTurn: 2, remainingTurns: 1 });
      },
    }]);
    const chosen = r.logs.filter((log) => log.actor === p.id && log.cast?.spiritSpent === 36);
    expect(chosen.slice(0, 2).map((log) => [log.player.gongfa?.opportunity, log.player.gongfa?.cooldowns[p.skills[0].skillId]])).toEqual([[1,5], [5,9]]);
    expect(r.logs.find((log) => log.kind === 'control')?.player.gongfa?.opportunity).toBe(3);
    expect(r.logs.find((log) => log.round === 2 && log.actor === p.id && log.kind === 'cast')?.cast).toMatchObject({
      spiritSpent: 0, fallback: true, skipped: [{ slotIndex: 0, reason: 'cooldown', availableAt: 5 }],
    });
  });
  it('scans past unaffordable slots, charges a miss and leaves fallback cursor unchanged', () => {
    const p = fighter('player', true), e = fighter('enemy');
    p.skills = [cast('gf_qingyun_attack_blue_a','blue'), cast('gf_common_attack','white')];
    p.spirit = 10;
    p.stats.qiRecovery = 0;
    p.stats.accuracy = 0;
    const r = play(p, e);
    const calls = r.logs.filter((phase) => phase.actor === p.id && phase.kind === 'cast');
    expect(calls[0].cast).toMatchObject({ slotIndex: 1, spiritSpent: 10, skipped: [{slotIndex: 0, reason:'spirit'}] });
    expect(r.logs.some((log) => log.actor === p.id && log.round === 1 && log.kind === 'miss')).toBe(true);
    expect(calls[1].cast?.skipped?.map((entry) => entry.slotIndex)).toEqual([0,1]);
    expect(calls[2].cast?.skipped?.map((entry) => entry.slotIndex)).toEqual([0,1]);
  });
  it('uses one hit and crit, channel mitigation and a single total rounding', () => {
    const p = fighter('player', true), e = fighter('enemy');
    p.skills = [cast('gf_qingyun_attack_blue_a','blue')];
    e.stats.physicalResist = 20; e.stats.magicResist = 100;
    e.health = 1;
    const r = play(p, e);
    expect(r.rngDraws).toBe(2);
    const report = play(p, { ...e, health: 300 }, seed);
    const hit = report.logs.find((log) => log.kind === 'damage' && log.actor === p.id);
    expect(hit?.enemy.health).toBe(300 - Math.round(100 * 1.85 * (0.8 / 1.2 + 0.2 / 2)));
  });
  it('defensive ordering preserves the full result, logs and draw count', () => {
    const p = fighter('player', true), e = fighter('enemy');
    p.defenses = [cast('gf_yingyue_defense_green','green'), cast('gf_yingyue_defense_blue','purple', 9)];
    e.skills = [{ skillId: 'armor_break', level: 1 }, { skillId: 'spirit_bind', level: 1 }];
    for (const keyLow of [1, 42, 137]) {
      const replay = { keyLow, keyHigh: 2 };
      expect(play(p,e,replay)).toEqual(play({...p, defenses:[...p.defenses].reverse()}, e,replay));
    }
  });
  it('zero reflection emits nothing and a dead defender cannot reflect', () => {
    const p = fighter('player', true), e = fighter('enemy');
    p.defenses = [cast('gf_zhenyue_defense_blue','blue')];
    p.stats.attack = 0.01;
    expect(play(p,e).logs.some((log) => log.origin === 'reflection')).toBe(false);
    p.stats.attack = 100;
    p.health = 1;
    p.stats.speed = 1;
    const r = play(p,e);
    expect(r.winner).toBe('enemy');
    expect(r.logs.some((log) => log.origin === 'reflection')).toBe(false);
  });
  it('without candidate no cleanse roll, and a failed attempt spends the cooldown', () => {
    const p = fighter('player', true), e = fighter('enemy');
    p.defenses = [cast('gf_qingyun_defense_blue','blue')];
    expect(play(p,e).rngDraws).toBe(play({...p, defenses: []},e).rngDraws);
    let keyLow = 1;
    while (keyedUniform(keyLow,2,0) < 0.4) keyLow++;
    p.buffs.push({ id: 'armorBreak', appliedTurn: 0, remainingTurns: 10 });
    const r = play(p,e,{ keyLow, keyHigh:2 });
    expect(r.logs.some((log) => log.round === 1 && log.text.includes('净化未成功'))).toBe(true);
    expect(r.logs.filter((log) => log.skillName === '太清无垢剑域').slice(0,2).map((log) => log.round)).toEqual([1,5]);
  });
  it('御灵灵契无宠时仍生效，白灵兽在主人落空后不消耗灵契', () => {
    const p = fighter('player', true), e = fighter('enemy');
    p.skills = [cast('gf_yuling_attack_blue_b', 'blue')];
    const lowAccuracy: CombatRuleHook = {
      id: 'one-low-accuracy-opportunity',
      onTurnStart(context, actor) {
        if (actor.id === p.id) actor.stats.accuracy = context.turn === 2 ? 0 : 99;
      },
    };
    const solo = play(p, e, seed, [lowAccuracy]);
    expect(solo.logs.find((log) => log.text.includes('灵契印触发'))?.round).toBe(3);
    p.companions = [{id:'white_beast', level:1, experience:0, friendship:0}];
    const pet = play(p, e, seed, [lowAccuracy]);
    const assist = pet.logs.find((log) => log.origin === 'companion')!;
    expect(assist.round).toBe(2);
    expect(assist.enemy.gongfa?.statuses.some((status) => status.kind === 'spirit_mark')).toBe(true);
    expect(pet.logs.find((log) => log.text.includes('灵契印触发'))?.round).toBe(3);
  });
  it('旧傀儡可以产生大于20%生命的护盾，青玉狐恢复量独立计账', () => {
    const p = fighter('player', true), e = fighter('enemy');
    p.stats.health = p.health = 1000;
    p.stats.attack = 1000;
    e.stats.attack = 100;
    p.defenses = [cast('gf_yuling_defense_blue','purple',9), cast('gf_yuling_defense_white','white',3)];
    p.companions = [
      { id:'jade_fox', level: 1, experience: 0, friendship: 0 },
      { id:'stone_puppet', level: 1, experience: 0, friendship: 0 },
    ];
    // Leave room after the puppet's shield so the existing fox interval can be tested separately.
    const fromPet = play(p,e);
    expect(fromPet.logs.find((log) => log.kind === 'companion' && log.text.includes('傀儡'))?.player.shield).toBe(500);
    const fox = play({...p, companions: [p.companions[0]]},e);
    const heal = fox.logs.findIndex((log) => log.origin === 'companion');
    expect(fox.logs[heal].round).toBe(3);
    expect(fox.logs[heal].player.health - fox.logs[heal-1].player.health).toBe(120);
  });
});
