import { describe, expect, it } from 'vitest';
import * as g from '../index';
import { runBattle, runTeamBattle } from '../engine/combatEngine';
import { SKILL_SYSTEM_VERSION } from '../engine/gongfaConfig';
import { deepFreeze } from '../engine/configValidate';
import type { CombatUnit, BattleResult } from '../types/combat';
import type { ArtifactBuild } from '../engine/artifactRules';
import catalog from '../config/artifacts.json';

const seed = { keyLow: 1, keyHigh: 2 };
const relic = (params: Partial<ArtifactBuild> = {}): ArtifactBuild => ({
  name: '流云剑',
  skill: 0,
  trigger: 0,
  level: 5,
  branch: -1,
  passive: 0,
  passiveLevel: 5,
  runes: [],
  ...params,
});
function unit(id: string, artifact?: ArtifactBuild): CombatUnit {
  return {
    id,
    name: id,
    stats: {
      health: 100000,
      attack: 100,
      accuracy: 140,
      crit: 0,
      critResist: 0,
      evade: 0,
      speed: 100,
      magicResist: 0,
      physicalResist: 0,
      spirit: 1000,
      qiRecovery: 0,
    },
    health: 100000,
    spirit: 1000,
    shield: 0,
    buffs: [],
    skills: [],
    skillCursor: 0,
    ...(artifact ? { artifact } : {}),
  };
}
const modern = (u: CombatUnit): CombatUnit => ({
  ...u,
  skillSystemVersion: SKILL_SYSTEM_VERSION,
  defenses: [],
});
function withPet(u: CombatUnit): CombatUnit {
  return {
    ...u,
    petSystemVersion: 2,
    activePet: { name: '青狼', petId: 1, speciesId: 'wolf', stats: { ...u.stats, attack: 60 } },
  };
}
const casts = (r: BattleResult) => r.logs.filter((l) => l.kind === 'cast' && l.origin === 'artifact');
const damage = (r: BattleResult) =>
  r.logs.filter((l) => l.origin === 'artifact' && (l.kind === 'damage' || l.kind === 'critical'));
const loss = (text: string) => Number(text.match(/受创 (\d+)/)?.[1]);

describe('本命法宝 · 独立事件与固定战斗种子', () => {
  it('从炼制佩戴到问鼎塔、论剑台、心魔战，结算存档可读且保留法宝回放', () => {
    let p = g.enableManualTribulation(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), 1), 1),
    );
    p.realm = { realmId: 'jindan', periodIndex: 4, layer: 10, cultivationMicro: '0' };
    p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
    const step = g.getCultivationLayer(p.realm, 2);
    p.realm.cultivationMicro = (
      BigInt(step.nextCostPoints!) *
      BigInt(g.CULTIVATION_MICROS_PER_POINT) *
      2n
    ).toString();
    p.cultivationV3!.ledger.openingMicro = p.realm.cultivationMicro;
    p.resources.spiritStone = g.unitsToMicros(10000);
    for (const id of g.ART.raw) p = g.addItem(p, id, 55).nextState;
    const crafted = g.executeArtifact(p, 1, { type: 'craft', form: 0, prefix: 0, middle: 0 }, seed, 1);
    expect(crafted.ok).toBe(true);
    const unawakened = g.executeArtifact(crafted.nextState, 2, { type: 'equip', id: 1 }, seed, 1).nextState;
    expect(g.computeCombatStats(unawakened).attack).toBeGreaterThan(g.computeCombatStats(p).attack);
    const initialBattle = g.challengeWendingTower(unawakened, 1, seed);
    expect(initialBattle.ok).toBe(true);
    expect(casts(initialBattle.detail!.report!)).toHaveLength(0);
    expect(g.validPlayerSaveState(initialBattle.nextState)).toBe(true);
    let trained = crafted.nextState;
    for (let i = 1; i <= 8; i++)
      trained = g.executeArtifact(
        trained,
        i + 1,
        { type: 'strength', id: 1, raw: g.artifactStrengthMaterials(trained.artifacts.list[0]) },
        seed,
        1,
      ).nextState;
    const awake = g.executeArtifact(
      trained,
      10,
      { type: 'awaken', id: 1, slot: 'skill', choice: 0 },
      seed,
      1,
    );
    expect(awake.ok).toBe(true);
    const worn = g.executeArtifact(awake.nextState, 11, { type: 'equip', id: 1 }, seed, 1);
    expect(worn.ok).toBe(true);
    const start = worn.nextState;
    expect(g.validPlayerSaveState(start)).toBe(true);
    for (const result of [
      g.challengeWendingTower(start, 1, seed),
      g.challengeSwordArena(start, 'qingyun', seed, 'qi'),
    ]) {
      expect(result.ok).toBe(true);
      expect(casts(result.detail!.report!).map((e) => e.actor)).toEqual(['player']);
      expect(g.validPlayerSaveState(result.nextState)).toBe(true);
    }
    const breakthrough = g.attemptRealmBreakthrough(start, { authoritativeRoll: 0, battleSeed: seed });
    expect(breakthrough.ok).toBe(true);
    expect(casts(breakthrough.nextState.tribulation!.demonBattle!).map((e) => e.actor)).toEqual([
      'player',
      'inner_demon',
    ]);
    expect(g.validPlayerSaveState(breakthrough.nextState)).toBe(true);
  });
  it.each([false, true])('文档三段伤害、共享裁剪上限与独立施法时点（新功法 %s）', (modernRules) => {
    function sample(trigger: number, hp: number) {
      let p = unit('player', relic({ trigger }));
      if (modernRules) p = modern(p);
      p.stats.attack = 2322.8;
      const e = unit('target');
      e.stats.health = e.health = hp;
      e.stats.physicalResist = 30;
      return runBattle(p, e, seed);
    }
    expect(damage(sample(0, 20000)).map((x) => loss(x.text))).toEqual([1556, 1556, 1556]);
    expect(damage(sample(0, 8000)).map((x) => loss(x.text))).toEqual([1556, 1556, 488]);
    expect(
      damage(sample(1, 20000))
        .slice(0, 3)
        .map((x) => loss(x.text)),
    ).toEqual([1197, 1197, 1197]);
    expect(
      casts(sample(1, 200000))
        .slice(0, 3)
        .map((f) => f.round),
    ).toEqual([4, 8, 12]);
  });
  it('临界一击先留命，绝处逢生只生效一次，180% 护盾受限于 35%H', () => {
    const p = unit('player', relic({ skill: 6, trigger: 4, runes: [{ id: 19, grade: 2 }] }));
    p.health = p.stats.health = 10000;
    const e = unit('foe');
    e.stats.attack = 12000;
    const r = runBattle(p, e, seed);
    expect(r.logs.filter((f) => f.skillName === '涅槃').map((f) => f.player.health)).toEqual([1000]);
    expect(casts(r)).toHaveLength(1);
    expect(r.logs.find((f) => f.skillName === '法宝护盾')?.player.shield).toBe(3500);
    p.reviveBlocked = true;
    expect(casts(runBattle(p, e, seed))).toHaveLength(0);
  });
  it('控制不妨碍周天，先发同速沿用阵位，禁用与无装备的基准一致', () => {
    const p = unit('player', relic({ trigger: 1 })),
      e = unit('foe');
    p.buffs = [{ id: 'stun', remainingTurns: 4, appliedTurn: 0 }];
    expect(casts(runBattle(p, e, seed))[0].round).toBe(4);
    expect(runBattle(p, e, seed, [], { artifactMode: 'disabled' })).toEqual(
      runBattle({ ...p, artifact: undefined }, e, seed),
    );
    const a = unit('player', relic()),
      b = unit('rival', relic());
    expect(casts(runBattle(a, b, seed)).map((f) => f.actor)).toEqual(['player', 'rival']);
    expect(damage(runBattle(a, b, seed))[0].text).toContain('受创 61');
    expect(damage(runBattle(a, { ...b, id: 'inner_demon' }, seed))[0].text).toContain('受创 87');
    b.stats.health = b.health = 100;
    expect(damage(runBattle(a, b, seed, [], { artifactMode: 'pvp' }))[0].text).toContain('受创 25');
  });
  it('不挪用主随机流，无可用灵兽时跳过首发', () => {
    const base = modern(unit('player')),
      e = unit('target');
    const bare = runBattle(base, e, seed);
    const passive = runBattle({ ...base, artifact: relic({ skill: 12, trigger: -1 }) }, e, seed);
    const equipped = runBattle({ ...base, artifact: relic({ skill: 0 }) }, e, seed);
    expect(equipped.rngDraws).toBe(bare.rngDraws);
    expect(passive.rngDraws).toBe(bare.rngDraws);
    expect(casts(passive)).toHaveLength(0);
    expect(casts(runBattle({ ...base, artifact: relic({ skill: 10 }) }, e, seed))).toHaveLength(0);
    expect(casts(runBattle({ ...base, artifact: relic({ trigger: 6 }) }, e, seed))).toHaveLength(0);
  });
  it('无副目标时九霄神雷不补打，天火最多六人且每目标独立，灼烧仅持续 2 轮', () => {
    const p = unit('player', relic({ skill: 1, branch: 1 }));
    const foes = Array.from({ length: 6 }, (_, i) => unit('foe' + i));
    expect(damage(runBattle(p, foes[0], seed))).toHaveLength(1);
    p.artifact = relic({ skill: 2 });
    const r = runTeamBattle(deepFreeze({ allies: [p], enemies: foes }), seed);
    expect(
      r.logs.filter((l) => l.skillName === '天火焚城' && l.kind === 'damage').map((l) => l.target),
    ).toEqual(foes.map((u) => u.id));
    expect(damage(r).filter((l) => l.skillName.includes('灼烧'))).toHaveLength(12);
    expect(casts(r)).toHaveLength(1);
  });
  it('全覆盖神通 × 触发 × 等级及满级分支，战斗输入只读，复演一致', () => {
    for (let skill = 0; skill < 12; skill++)
      for (let trigger = 0; trigger < 8; trigger++) {
        const variants = [1, 2, 3, 4, 5]
          .map((level) => ({ level, branch: -1 }))
          .concat(catalog.skills[skill].branches.map((_, branch) => ({ level: 5, branch })));
        for (const variant of variants) {
          const p = withPet(unit('player', relic({ skill, trigger, ...variant })));
          const enemy = unit('foe');
          p.skills = [{ skillId: 'cloud_strike', level: 1 }];
          p.stats.crit = trigger === 7 ? 100 : 0;
          if (trigger === 4) {
            p.health = 40100;
            enemy.stats.attack = 1000;
          }
          const foes = trigger === 5 ? [enemy, unit('other')] : [enemy];
          if (trigger === 5) for (const f of foes) f.health = f.stats.health = 90;
          const input = deepFreeze({ allies: [p], enemies: foes });
          const r = runTeamBattle(input, seed);
          expect(casts(r).length, JSON.stringify({ skill, trigger, variant })).toBeGreaterThan(0);
          expect(casts(r).every((c) => c.skillName === catalog.skills[skill].name)).toBe(true);
          if (variant.level === 5 && variant.branch === -1) {
            expect(JSON.stringify(runTeamBattle(input, seed))).toBe(JSON.stringify(r));
          }
        }
      }
  }, 20000);
  it('护盾、吸血、镜花不计过量或派生伤害，次数与有效期均生效', () => {
    const u = unit('player', relic({ skill: 11, branch: 1, passive: 6, runes: [{ id: 7, grade: 5 }] }));
    u.health = 60000;
    const e = unit('foe');
    e.shield = 10000;
    e.stats.speed = 110;
    const r = runBattle(u, e, seed);
    expect(r.logs.filter((l) => l.text.includes('抵消 30'))).toHaveLength(2);
    expect(r.logs.some((l) => l.skillName === '饮血')).toBe(false);
    e.shield = 0;
    expect(runBattle(u, e, seed).logs.find((l) => l.skillName === '饮血')?.text).toContain('恢复生命 10');
    u.artifact = relic({ skill: 11, branch: 0 });
    const mirror = runBattle(u, e, seed);
    expect(damage(mirror).map((f) => loss(f.text))).toEqual([43]);
  });
  it('减抗、忽抗和暴击被动独立计算，叠攻只作用后续主动攻击', () => {
    const u = unit('player', relic({ skill: 4, level: 1, runes: [{ id: 9, grade: 5 }] }));
    const e = unit('foe');
    e.stats.physicalResist = 50;
    const r = runBattle(u, e, seed);
    expect(
      r.logs.find((l) => l.actor === u.id && l.skillName === '基础普攻' && l.kind === 'damage')?.text,
    ).toContain('受创 74');
    u.artifact = relic({ skill: 12, passive: 8 });
    e.stats.physicalResist = 0;
    expect(
      runBattle(u, e, seed)
        .logs.filter((f) => f.actor === u.id && f.kind === 'damage')
        .slice(0, 7)
        .map((f) => loss(f.text)),
    ).toEqual([100, 102, 104, 106, 108, 110, 110]);
    u.stats.crit = 100;
    u.artifact = relic({ skill: 12, passive: 5, runes: [{ id: 6, grade: 5 }] });
    expect(runBattle(u, e, seed).logs.find((l) => l.kind === 'critical')?.text).toContain('受创 186');
  });
});

describe('器纹与战场边界', () => {
  it('斗转星移每轮仅首次判定，命中反击不触发百战，神魂稳固仅判定首次硬控', () => {
    const p = unit('player', relic({ trigger: 3, runes: [{ id: 18, grade: 5 }] }));
    const e = unit('foe', relic({ trigger: 3 }));
    const r = runTeamBattle({ allies: [p], enemies: [e, unit('other')] }, { keyLow: 5, keyHigh: 2 });
    const counter = r.logs.filter((l) => l.skillName === '斗转星移');
    expect(counter[0].round).toBe(1);
    expect(new Set(counter.map((f) => f.round)).size).toBe(counter.length);
    expect(casts(r).find((f) => f.actor === e.id)!.round).toBeGreaterThanOrEqual(4);
    p.artifact = relic({ skill: 13, runes: [{ id: 22, grade: 5 }] });
    e.skills = [{ skillId: 'spirit_bind', level: 1 }];
    const control = runBattle(p, e, seed);
    expect(control.logs.filter((f) => f.skillName === '神魂稳固')).toHaveLength(1);
    expect(control.logs.some((f) => f.skillName === '缚灵')).toBe(true);
  });
  it('免控目标承受迟缓，普通目标下次行动跳过并在其后恢复', () => {
    const p = unit('player', relic({ skill: 3, branch: 0 }));
    const e = unit('foe');
    const s = { keyLow: 2, keyHigh: 2 };
    expect(
      runBattle(p, e, s)
        .logs.filter((f) => f.skillName === '缚灵')
        .map((f) => f.round),
    ).toEqual([1]);
    e.controlImmune = true;
    e.stats.speed = 110;
    const slow = runBattle(p, e, s);
    expect(slow.logs.some((f) => f.skillName === '缚灵')).toBe(false);
    expect(slow.order!.slice(0, 3).map((order) => order[0])).toEqual(['player', 'player', 'foe']);
  });
  it('剑心通明只增功法，万兽归宗只增自主攻击，破釜低血加伤和减疗均有上限', () => {
    const p = withPet(unit('player', relic({ skill: 12, passive: 14, runes: [{ id: 20, grade: 5 }] })));
    const e = unit('foe');
    function primary(u: CombatUnit, actor: string) {
      return loss(runBattle(u, e, seed).logs.find((f) => f.actor === actor && f.kind === 'damage')!.text);
    }
    expect(primary(p, 'player')).toBe(100);
    p.skills = [{ skillId: 'cloud_strike', level: 1 }];
    expect(primary(p, 'player')).toBe(Math.round(primary({ ...p, artifact: undefined }, 'player') * 1.26));
    p.artifact = relic({ skill: 12, runes: [{ id: 21, grade: 5 }] });
    expect(primary(p, 'player~pet')).toBe(
      Math.round(primary({ ...p, artifact: undefined }, 'player~pet') * 1.21),
    );
    p.skills = [];
    p.artifact = relic({ skill: 12, passive: 9, runes: [{ id: 23, grade: 5 }] });
    p.health = 20000;
    expect(primary(p, 'player')).toBe(130);
    p.artifact.passive = 11;
    expect(runBattle(p, e, seed).logs.find((f) => f.skillName === '生生不息')?.text).toContain(
      '恢复生命 1600',
    );
  });
  it('原战斗钩子优先于涅槃，后续致死仍可触发一次', () => {
    const p = unit('player', relic({ skill: 12, runes: [{ id: 19, grade: 5 }] }));
    const e = unit('foe');
    e.stats.attack = 200000;
    const r = runBattle(p, e, seed, [
      {
        id: 'test-save',
        onAfterDamage(c, _, t) {
          if (t === c.player && t.health === 0 && c.turn === 1) t.health = 1;
        },
      },
    ]);
    expect(r.logs.filter((f) => f.skillName === '涅槃').map((f) => [f.round, f.player.health])).toEqual([
      [2, 16000],
    ]);
  });
});
