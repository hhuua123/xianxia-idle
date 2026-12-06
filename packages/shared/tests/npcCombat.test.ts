import { describe, expect, it } from 'vitest';
import combatFile from '../config/npcCombat.json';
import {
  GONGFA,
  GONGFA_RULES,
  NPC_COMBAT_CONFIG,
  NPC_ROSTER_CONFIG,
  NPC_ROSTER_REALMS,
  SECT_IDS,
  computeNpcCombatProfile,
  createRosterNpcCombatUnit,
  getRosterNpcCombatProfile,
  getSectRoster,
  meetsGongfaRealm,
  runBattle,
  validateNpcCombatFile,
  type SectId,
} from '../index';

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
const powers = (sectId: SectId, realmId: string) =>
  getSectRoster(sectId).filter((npc) => npc.realm.realmId === realmId).map((npc) => getRosterNpcCombatProfile(npc.id)!.power);

describe('宗门弟子战斗属性', () => {
  it('同一弟子永远算出同一组属性，且与缓存一致', () => {
    for (const sectId of SECT_IDS) {
      const npc = getSectRoster(sectId)[7];
      expect(computeNpcCombatProfile(npc)).toEqual(computeNpcCombatProfile(npc));
      expect(getRosterNpcCombatProfile(npc.id)).toEqual(computeNpcCombatProfile(npc));
    }
    expect(getRosterNpcCombatProfile('qingyun:999')).toBeUndefined();
    expect(createRosterNpcCombatUnit('nowhere:001')).toBeUndefined();
  });

  it('属性合法：天资在浮动范围内，概率属性不超过 100，功法守槽位与境界门槛', () => {
    const spread = NPC_COMBAT_CONFIG.talentSpreadBp;
    for (const sectId of SECT_IDS)
      for (const npc of getSectRoster(sectId)) {
        const p = getRosterNpcCombatProfile(npc.id)!;
        expect(p.talentBp).toBeGreaterThanOrEqual(10000 - spread);
        expect(p.talentBp).toBeLessThanOrEqual(10000 + spread);
        for (const value of Object.values(p.stats)) expect(Number.isFinite(value) && value >= 0).toBe(true);
        for (const id of ['crit', 'accuracy', 'critResist', 'evade'] as const) expect(p.stats[id]).toBeLessThanOrEqual(100);
        const cap = GONGFA_RULES.capacities[npc.realm.realmId];
        for (const category of ['origin', 'attack', 'defense'] as const)
          expect(p.gongfa.filter((g) => g.category === category)).toHaveLength(cap[category]);
        for (const slot of p.gongfa) {
          const skill = GONGFA.find((s) => s.id === slot.skillId)!;
          expect(['common', npc.sectId]).toContain(skill.sectId);
          const form = skill.forms.find((f) => f.tier === slot.manualTier)!;
          expect(meetsGongfaRealm(npc.realm.realmId, form.realmGate)).toBe(true);
          expect(slot.level).toBeGreaterThanOrEqual(1);
          expect(slot.level).toBeLessThanOrEqual(form.maxLevel);
        }
      }
  });

  it('境界越高战力越高；强宗各境界中位战力高于弱宗', () => {
    for (const sectId of SECT_IDS) {
      const present = NPC_ROSTER_REALMS.filter((realmId) => powers(sectId, realmId).length > 0);
      const medians = present.map((realmId) => median(powers(sectId, realmId)));
      medians.forEach((value, i) => i > 0 && expect(value).toBeLessThan(medians[i - 1]));
    }
    const tierOf = (id: SectId) => NPC_ROSTER_CONFIG.sects[id].tier;
    const strong = SECT_IDS.filter((id) => tierOf(id) === 'strong');
    const weak = SECT_IDS.filter((id) => tierOf(id) === 'weak');
    for (const realmId of ['qi', 'foundation', 'jindan'] as const)
      for (const s of strong) for (const w of weak)
        expect(median(powers(s, realmId))).toBeGreaterThan(median(powers(w, realmId)));
  });

  it('战斗单位直接接入现有引擎；高境界弟子稳胜低境界弟子', () => {
    for (const sectId of SECT_IDS) {
      const roster = getSectRoster(sectId);
      const jindan = roster.find((npc) => npc.realm.realmId === 'jindan')!;
      const qi = roster.filter((npc) => npc.realm.realmId === 'qi').at(-1)!;
      for (let k = 1; k <= 5; k++) {
        const result = runBattle(
          createRosterNpcCombatUnit(jindan.id, 'player')!,
          createRosterNpcCombatUnit(qi.id, 'enemy-0')!,
          { keyLow: k, keyHigh: 77 },
        );
        expect(result.winner).toBe('player');
      }
      // 同境界对局能正常结束，结果只取决于种子。
      const [a, b] = roster.filter((npc) => npc.realm.realmId === 'foundation');
      const fight = () => runBattle(createRosterNpcCombatUnit(a.id, 'player')!, createRosterNpcCombatUnit(b.id, 'enemy-0')!, { keyLow: 9, keyHigh: 9 });
      expect(fight()).toEqual(fight());
    }
  });

  it('出招风格只倾斜配置里列出的属性', () => {
    const npc = getSectRoster('qingyun').find((n) => n.style.id === 'swift')!;
    const raw = structuredClone(combatFile);
    raw.styleTilts.qingyun.swift = { speed: 10000, crit: 10000, health: 10000 };
    const flat = computeNpcCombatProfile(npc, { config: validateNpcCombatFile(raw) }).stats;
    const tilted = getRosterNpcCombatProfile(npc.id)!.stats;
    expect(tilted.speed).toBeGreaterThan(flat.speed);
    expect(tilted.crit).toBeGreaterThan(flat.crit);
    expect(tilted.health).toBeLessThan(flat.health);
    expect(tilted.attack).toBe(flat.attack);
  });

  it('配置校验拦住风格缺漏、倾斜过大与期数不符', () => {
    const missing = structuredClone(combatFile) as { styleTilts: Record<string, Record<string, unknown>> };
    delete missing.styleTilts.badao.twin;
    expect(() => validateNpcCombatFile(missing)).toThrow(/一一对应/);
    const extreme = structuredClone(combatFile);
    extreme.styleTilts.yuling.tamer.spirit = 15000;
    expect(() => validateNpcCombatFile(extreme)).toThrow(/8000–12000/);
    const periods = structuredClone(combatFile);
    periods.gongfaLevelBpByPeriod.jindan = [5000, 10000];
    expect(() => validateNpcCombatFile(periods)).toThrow(/每期一项/);
  });
});
