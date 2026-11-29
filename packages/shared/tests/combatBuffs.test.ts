import { describe, expect, it } from 'vitest';
import {
  createInitialPlayerState,
  createPlayerCombatUnit,
  runBattle,
  type CombatRuleHook,
  type CombatUnit,
} from '../index';
const seed = { keyLow: 1, keyHigh: 2 };
function unit(id: string, speed: number): CombatUnit {
  const u = createPlayerCombatUnit(createInitialPlayerState());
  return {
    ...u,
    id,
    name: id,
    stats: {
      health: 1000000,
      attack: 100,
      spirit: 1000,
      qiRecovery: 1000,
      physicalResist: 0,
      magicResist: 0,
      crit: 0,
      accuracy: 1000,
      critResist: 0,
      evade: 0,
      speed,
    },
    health: 1000000,
    spirit: 1000,
    skills: [],
    buffs: [],
  };
}
/** 本文件专测时序，固定命中且不暴击；随机确定性仍由 skillsCombat 原有100场回归覆盖。 */
const fixedHits: CombatRuleHook = {
  id: 'fixed-hit-for-timing',
  onBattleStart(ctx) {
    ctx.random = () => 0.5;
  },
};
function setup(playerSpeed = 20, enemySpeed = 10) {
  return [unit('p', playerSpeed), unit('e', enemySpeed)] as const;
}
function castOnce(): CombatRuleHook {
  return {
    id: 'cast-once',
    onBeforeSkillCast(_ctx, actor, skill) {
      if (actor.id === 'p' && actor.skillCursor > 1) {
        skill.buff = null;
        skill.shieldCoefficient = 0;
        skill.damageCoefficient = 1;
      }
    },
  };
}
const defenseCases = [1, 2, 3].flatMap((duration) =>
  [true, false].map((first) => ({ duration, first })),
);
describe('R1：完整有效持续时间，独立于先后手', () => {
  it.each(defenseCases)(
    '自身防御 $duration 回合，先手=$first 覆盖准确的对方行动',
    ({ duration, first }) => {
      const [p, e] = setup(first ? 20 : 5);
      p.skills = [{ skillId: 'mountain_guard', level: 1 }];
      const result = runBattle(p, e, seed, [
        fixedHits,
        castOnce(),
        {
          id: 'duration',
          onBeforeSkillCast(_ctx, a, s) {
            if (a.id === 'p') s.duration = duration;
          },
        },
      ]);
      const damage = result.logs
        .filter((l) => l.actor === 'e' && l.kind === 'damage')
        .slice(0, duration + 2);
      const actual = damage.map((l) => Number(l.text.match(/受创 (\d+)/)![1]));
      expect(actual).toEqual(
        first
          ? [...Array(duration).fill(65), 100, 100]
          : [100, ...Array(duration).fill(65), 100],
      );
    },
  );
  it.each(defenseCases)(
    '自身护盾 $duration 回合，先手=$first 到期前不清零且到期后清零',
    ({ duration, first }) => {
      const [p, e] = setup(first ? 20 : 5);
      e.stats.attack = 50;
      p.skills = [{ skillId: 'jade_shield', level: 1 }];
      const result = runBattle(p, e, seed, [
        fixedHits,
        castOnce(),
        {
          id: 'duration',
          onBeforeSkillCast(_ctx, a, s) {
            if (a.id === 'p') s.duration = duration;
          },
        },
      ]);
      const hits = result.logs
        .filter((l) => l.actor === 'e' && l.kind === 'damage')
        .slice(0, duration + 2);
      const offset = first ? 0 : 1;
      for (let i = 0; i < duration; i++) {
        expect(hits[offset + i].text).toContain('受创 0，护盾吸收 50');
        expect(hits[offset + i].player.shield).toBe(200 - 50 * (i + 1));
      }
      expect(hits[offset + duration].text).toContain('受创 50');
      expect(hits[offset + duration].player.shield).toBe(0);
      if (!first) expect(hits[0].text).toContain('受创 50');
    },
  );
  it.each(defenseCases)(
    '控制 $duration 回合，施法先手=$first 恰好跳过受控者行动，不延长一次眩晕',
    ({ duration, first }) => {
      const [p, e] = setup(first ? 20 : 5);
      p.skills = [{ skillId: 'spirit_bind', level: 1 }];
      const result = runBattle(p, e, seed, [
        fixedHits,
        castOnce(),
        {
          id: 'duration',
          onBeforeSkillCast(_ctx, a, s) {
            if (a.id === 'p') s.duration = duration;
          },
        },
      ]);
      const skips = result.logs.filter((l) => l.actor === 'e' && l.kind === 'control');
      const start = first ? 1 : 2;
      expect(skips.map((l) => l.round)).toEqual(
        Array.from({ length: duration }, (_, i) => start + i),
      );
      expect(
        result.logs.some(
          (l) => l.actor === 'e' && l.kind === 'cast' && l.round === start + duration,
        ),
      ).toBe(true);
    },
  );
  it.each([1, 2, 3])('攻击增益持续%d次后续自身行动，施放动作不占用次数', (duration) => {
    const [p, e] = setup();
    p.skills = [{ skillId: 'battle_will', level: 1 }];
    const result = runBattle(p, e, seed, [
      fixedHits,
      castOnce(),
      {
        id: 'duration',
        onBeforeSkillCast(_ctx, a, s) {
          if (a.id === 'p') s.duration = duration;
        },
      },
    ]);
    const hits = result.logs
      .filter((l) => l.actor === 'p' && l.kind === 'damage')
      .slice(0, duration + 1);
    expect(hits.map((l) => Number(l.text.match(/受创 (\d+)/)![1]))).toEqual([
      ...Array(duration).fill(130),
      100,
    ]);
  });
  it.each([1, 2, 3])(
    '加速%d回合：先变先手，再准确恢复后手；护盾仍覆盖完整对方行动',
    (duration) => {
      const [p, e] = setup(10, 12);
      p.skills = [{ skillId: 'jade_shield', level: 1 }];
      e.stats.attack = 50;
      const result = runBattle(p, e, seed, [
        fixedHits,
        castOnce(),
        {
          id: 'speed-and-shield',
          onBeforeSkillCast(_ctx, a, s) {
            if (a.id === 'p' && a.skillCursor === 1) {
              s.buff = 'speedUp';
              s.duration = duration;
            }
          },
        },
      ]);
      const firstActors = Array.from(
        { length: duration + 2 },
        (_, i) => result.logs.find((l) => l.round === i + 1 && l.kind === 'cast')!.actor,
      );
      expect(firstActors).toEqual(['e', ...Array(duration).fill('p'), 'e']);
      const incoming = result.logs
        .filter((l) => l.actor === 'e' && l.kind === 'damage')
        .slice(0, duration + 2);
      expect(incoming.map((l) => Number(l.text.match(/受创 (\d+)/)![1]))).toEqual([
        50,
        ...Array(duration).fill(0),
        50,
      ]);
    },
  );
  it.each([1, 2, 3])(
    '防御/护盾重复刷新%d回合重置时长且不叠加，停止刷新后准确到期',
    (duration) => {
      const [p, e] = setup();
      e.stats.attack = 50;
      p.skills = [{ skillId: 'shell', level: 1 }];
      const result = runBattle(p, e, seed, [
        fixedHits,
        {
          id: 'refresh-twice',
          onBeforeSkillCast(_ctx, a, s) {
            if (a.id !== 'p') return;
            s.duration = duration;
            s.shieldCoefficient = 2;
            if (a.skillCursor > 2) {
              s.buff = null;
              s.shieldCoefficient = 0;
              s.damageCoefficient = 1;
            }
          },
        },
      ]);
      const incoming = result.logs.filter((l) => l.actor === 'e' && l.kind === 'damage');
      // 两次各生成200护盾，固守将50减为33；刷新替换剩余值，不累加。
      expect(incoming[0].player.shield).toBe(167);
      expect(incoming[1].player.shield).toBe(167);
      expect(incoming[duration].text).toContain('受创 0，护盾吸收 33');
      expect(incoming[duration + 1].text).toContain('受创 50');
      expect(incoming[duration + 1].player.shield).toBe(0);
      expect(incoming[1].player.buffs.filter((b) => b.id === 'defense')).toHaveLength(1);
    },
  );
  it('重复刷新一回合控制恰好跳过连续两次行动，停止后即恢复', () => {
    const [p, e] = setup();
    p.skills = [{ skillId: 'spirit_bind', level: 1 }];
    const result = runBattle(p, e, seed, [
      fixedHits,
      {
        id: 'stun-twice',
        onBeforeSkillCast(_ctx, a, s) {
          if (a.id === 'p') {
            s.duration = 1;
            if (a.skillCursor > 2) s.buff = null;
          }
        },
      },
    ]);
    expect(
      result.logs.filter((l) => l.actor === 'e' && l.kind === 'control').map((l) => l.round),
    ).toEqual([1, 2]);
    expect(result.logs.find((l) => l.actor === 'e' && l.kind === 'cast')?.round).toBe(3);
  });
});

it('加速让后手变先手后施加一回合眩晕，顺序恢复也不会多控一次', () => {
  const [p, e] = setup(10, 12);
  p.skills = [
    { skillId: 'swift_step', level: 1 },
    { skillId: 'spirit_bind', level: 1 },
    { skillId: 'cloud_strike', level: 1 },
  ];
  const result = runBattle(p, e, seed, [
    fixedHits,
    {
      id: 'single-speed-and-stun',
      onBeforeSkillCast(_ctx, a, s) {
        if (a.id === 'p') {
          s.duration = 1;
          if (a.skillCursor > 3) s.buff = null;
        }
      },
    },
  ]);
  expect(
    result.logs.filter((l) => l.actor === 'e' && l.kind === 'control').map((l) => l.round),
  ).toEqual([2]);
  expect(
    [1, 2, 3, 4].map(
      (round) => result.logs.find((l) => l.round === round && l.kind === 'cast')!.actor,
    ),
  ).toEqual(['e', 'p', 'e', 'e']);
  expect(result.logs.some((l) => l.actor === 'e' && l.kind === 'cast' && l.round === 3)).toBe(
    true,
  );
});
it.each([1, 2, 3])('重复刷新加速%d回合重新计算后续先手比较，不叠加或提前到期', (duration) => {
  const [p, e] = setup(10, 12);
  p.skills = [{ skillId: 'swift_step', level: 1 }];
  const result = runBattle(p, e, seed, [
    fixedHits,
    {
      id: 'refresh-speed-twice',
      onBeforeSkillCast(_ctx, a, s) {
        if (a.id === 'p') {
          s.duration = duration;
          if (a.skillCursor > 2) s.buff = null;
        }
      },
    },
  ]);
  expect(
    Array.from(
      { length: duration + 3 },
      (_, i) => result.logs.find((l) => l.round === i + 1 && l.kind === 'cast')!.actor,
    ),
  ).toEqual(['e', ...Array(duration + 1).fill('p'), 'e']);
});

describe('R1剩余项：破甲按后续进攻机会计时', () => {
  const cases = [1, 2, 3].flatMap((duration) =>
    [true, false].map((first) => ({ duration, first })),
  );
  it.each(cases)('破甲$duration回合，先手=$first：后续恰有足额增伤', ({ duration, first }) => {
    const [p, e] = setup(first ? 20 : 5);
    e.stats.physicalResist = 100;
    p.skills = [{ skillId: 'armor_break', level: 1 }];
    const result = runBattle(p, e, seed, [
      fixedHits,
      castOnce(),
      {
        id: 'armor-duration',
        onBeforeSkillCast(_ctx, a, s) {
          if (a.id === 'p') s.duration = duration;
        },
      },
    ]);
    const damage = result.logs.filter((l) => l.actor === 'p' && l.kind === 'damage');
    expect(damage[0].text).toContain('受创 30'); // 本次伤害结算后才施加破甲。
    expect(
      damage.slice(1, duration + 2).map((l) => Number(l.text.match(/受创 (\d+)/)![1])),
    ).toEqual([...Array(duration).fill(67), 50]);
  });
  it.each(cases)(
    '刷新$duration回合破甲，先手=$first：刷新攻击利用旧实例，新实例保留完整时长',
    ({ duration, first }) => {
      const [p, e] = setup(first ? 20 : 5);
      e.stats.physicalResist = 100;
      p.skills = [{ skillId: 'armor_break', level: 1 }];
      const result = runBattle(p, e, seed, [
        fixedHits,
        {
          id: 'refresh-armor-twice',
          onBeforeSkillCast(_ctx, a, s) {
            if (a.id === 'p') {
              s.duration = duration;
              s.damageCoefficient = 1;
              if (a.skillCursor > 2) s.buff = null;
            }
          },
        },
      ]);
      const hits = result.logs.filter((l) => l.actor === 'p' && l.kind === 'damage');
      expect(
        hits.slice(0, duration + 3).map((l) => Number(l.text.match(/受创 (\d+)/)![1])),
      ).toEqual([50, 67, ...Array(duration).fill(67), 50]);
      const refresh = result.logs.filter((l) => l.actor === 'p' && l.kind === 'buff')[1];
      expect(refresh.enemy.buffs.filter((b) => b.id === 'armorBreak')).toEqual([
        { id: 'armorBreak', remainingTurns: duration, appliedTurn: 2 },
      ]);
    },
  );
  it.each(cases)(
    '加速换序再恢复，原先手=$first，破甲$duration回合仍完整增伤',
    ({ duration, first }) => {
      const [p, e] = setup(first ? 18 : 10, first ? 15 : 12);
      e.stats.physicalResist = 100;
      p.skills = [{ skillId: 'armor_break', level: 1 }];
      const result = runBattle(p, e, seed, [
        fixedHits,
        castOnce(),
        {
          id: 'armor-with-initiative-switch',
          onTurnStart(ctx, a) {
            if (ctx.turn === 1 && a.id === (first ? 'e' : 'p'))
              a.buffs.push({ id: 'speedUp', remainingTurns: 1, appliedTurn: ctx.turn });
          },
          onBeforeSkillCast(_ctx, a, s) {
            if (a.id === 'p') s.duration = duration;
          },
        },
      ]);
      const firstActors = [1, 2, 3].map(
        (round) => result.logs.find((l) => l.round === round && l.kind === 'cast')!.actor,
      );
      expect(firstActors).toEqual(first ? ['p', 'e', 'p'] : ['e', 'p', 'e']);
      const hits = result.logs
        .filter((l) => l.actor === 'p' && l.kind === 'damage')
        .slice(1, duration + 2);
      expect(hits.map((l) => Number(l.text.match(/受创 (\d+)/)![1]))).toEqual([
        ...Array(duration).fill(67),
        50,
      ]);
    },
  );
  it('回神与被控不能利用减抗，均不消耗一回合破甲；攻击落空仍消耗一次进攻机会', () => {
    const [p, e] = setup();
    e.stats.physicalResist = 100;
    p.skills = [
      { skillId: 'armor_break', level: 1 },
      { skillId: 'focus', level: 1 },
      { skillId: 'cloud_strike', level: 1 },
    ];
    const result = runBattle(p, e, seed, [
      fixedHits,
      {
        id: 'armor-wait-for-attack',
        onTurnStart(ctx, a) {
          if (ctx.turn === 3 && a.id === 'p')
            a.buffs.push({ id: 'stun', remainingTurns: 1, appliedTurn: ctx.turn });
        },
        onBeforeSkillCast(ctx, a, s) {
          if (a.id === 'p') {
            s.duration = 1;
            if (a.skillCursor > 1) {
              s.buff = null;
              if (s.damageCoefficient > 0) s.damageCoefficient = 1;
            }
            if (ctx.turn === 4) ctx.random = () => 0.999;
            else ctx.random = () => 0.5;
          }
        },
      },
    ]);
    expect(
      result.logs.some((l) => l.actor === 'p' && l.kind === 'control' && l.round === 3),
    ).toBe(true);
    const miss = result.logs.find(
      (l) => l.actor === 'p' && l.kind === 'miss' && l.round === 4,
    )!;
    expect(miss.enemy.buffs.find((b) => b.id === 'armorBreak')?.remainingTurns).toBe(1);
    const nextHit = result.logs.find(
      (l) => l.actor === 'p' && l.kind === 'damage' && l.round > 4,
    )!;
    expect(nextHit.text).toContain('受创 50');
    expect(nextHit.enemy.buffs.some((b) => b.id === 'armorBreak')).toBe(false);
  });
});
