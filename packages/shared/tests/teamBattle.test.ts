import { describe, expect, it } from 'vitest';
import { createDummyCombatUnit, runBattle, runTeamBattle, SKILL_CONFIG, type CombatUnit } from '../index';

const seed = { keyLow: 7, keyHigh: 2026 };
const unit = (id: string, speed: number, over: Partial<CombatUnit['stats']> = {}): CombatUnit => {
  const u = createDummyCombatUnit(SKILL_CONFIG.dummies[0]);
  u.id = id;
  u.name = id;
  Object.assign(u.stats, { health: 600, attack: 40, speed, accuracy: 100, evade: 0, crit: 0, physicalResist: 0, magicResist: 0, ...over });
  u.health = u.stats.health;
  u.spirit = u.stats.spirit;
  return u;
};
const team = (prefix: string, speeds: number[]) => speeds.map((s, i) => unit(`${prefix}${i + 1}`, s));

describe('队伍战斗引擎', () => {
  it('单挑入口与单人队伍完全一致', () => {
    const [a, e] = [unit('player', 30), unit('enemy', 20)];
    expect(runBattle(a, e, seed)).toEqual(runTeamBattle({ allies: [a], enemies: [e] }, seed));
  });

  it('全场按有效速度锁定出手顺序，同速我方在前、再按阵位', () => {
    const r = runTeamBattle({ allies: team('a', [20, 50, 30]), enemies: team('e', [50, 10]) }, seed);
    expect(r.order![0]).toEqual(['a2', 'e1', 'a3', 'a1', 'e2']);
    expect(r.roster!.map((u) => [u.id, u.side, u.slot])).toEqual([
      ['a1', 'ally', 1], ['a2', 'ally', 2], ['a3', 'ally', 3], ['e1', 'enemy', 1], ['e2', 'enemy', 2],
    ]);
    for (const [index, round] of r.order!.entries()) {
      const casts = r.logs.filter((log) => log.round === index + 1 && log.kind === 'cast').map((log) => log.actor);
      // 实际出手者是锁定顺序的子序列（倒下者跳过）。
      let cursor = 0;
      for (const id of casts) {
        cursor = round.indexOf(id, cursor);
        expect(cursor).toBeGreaterThanOrEqual(0);
        cursor++;
      }
    }
  });

  it('目标由种子随机选出且总是存活的敌方单位；同种子可复现', () => {
    const input = { allies: team('a', [40, 35, 30]), enemies: team('e', [38, 33, 28, 25]) };
    const r = runTeamBattle(input, seed);
    expect(r).toEqual(runTeamBattle(input, seed));
    const side = new Map(r.roster!.map((u) => [u.id, u.side]));
    const targets = new Set<string>();
    let previous = r.logs[0];
    for (const log of r.logs) {
      if (log.kind === 'cast') {
        expect(log.target).toBeDefined();
        expect(side.get(log.target!)).not.toBe(side.get(log.actor));
        const before = previous.units!.find((u) => u.id === log.target)!;
        expect(before.health).toBeGreaterThan(0);
        targets.add(log.target!);
      }
      previous = log;
    }
    expect(targets.size).toBeGreaterThan(3);
    expect(runTeamBattle(input, { keyLow: 8, keyHigh: 2026 }).logs).not.toEqual(r.logs);
  });

  it('每条战报都带全部参战者快照，数值有限且不越界', () => {
    const r = runTeamBattle({ allies: team('a', [40, 39, 38, 37, 36, 35]), enemies: team('e', [34, 33, 32, 31, 30, 29]) }, seed);
    for (const log of r.logs) {
      expect(log.units).toHaveLength(12);
      for (const u of log.units!) {
        expect(Number.isFinite(u.health) && u.health >= 0 && u.health <= u.maxHealth).toBe(true);
        expect(Number.isFinite(u.spirit) && u.spirit >= 0 && u.spirit <= u.maxSpirit).toBe(true);
      }
    }
    expect(r.winnerSide).not.toBeUndefined();
    const last = r.logs.at(-1)!.units!;
    if (r.winnerSide === 'ally') expect(last.filter((u) => u.id.startsWith('e')).every((u) => u.health === 0)).toBe(true);
    if (r.winnerSide === 'enemy') expect(last.filter((u) => u.id.startsWith('a')).every((u) => u.health === 0)).toBe(true);
    expect(r.winner).toBe(r.winnerSide === 'ally' ? 'a1' : r.winnerSide === 'enemy' ? 'e1' : null);
  });

  it('倒下的单位不再出手，也不会被选为目标', () => {
    const allies = [unit('a1', 50, { attack: 2000 }), unit('a2', 40)];
    const r = runTeamBattle({ allies, enemies: team('e', [30, 20, 10]) }, seed);
    const fallen = new Set<string>();
    for (const log of r.logs) {
      if (log.kind === 'cast') {
        expect(fallen.has(log.actor)).toBe(false);
        expect(fallen.has(log.target!)).toBe(false);
      }
      for (const u of log.units!) if (u.health === 0) fallen.add(u.id);
    }
  });

  it('按对方行动计时的护盾，对方阵营每回合只计一次', () => {
    const allies = [unit('a1', 10)];
    const enemies = team('e', [50, 40, 30]).map((e) => Object.assign(e, { stats: { ...e.stats, attack: 1 } }));
    allies[0].skills = [];
    allies[0].buffs = [{ id: 'shield', remainingTurns: 2, appliedTurn: 0 }];
    allies[0].shield = 50;
    const seen: number[] = [];
    runTeamBattle({ allies, enemies }, seed, [{
      id: 'probe',
      onTurnEnd(ctx) { seen.push(ctx.allies[0].buffs.find((b) => b.id === 'shield')?.remainingTurns ?? 0); },
    }]);
    expect(seen.slice(0, 2)).toEqual([1, 0]);
  });

  it('拒绝超员、重复 ID 与外部伪造的灵兽绑定', () => {
    expect(() => runTeamBattle({ allies: team('a', [1, 1, 1, 1, 1, 1, 1]), enemies: team('e', [1]) }, seed)).toThrow();
    expect(() => runTeamBattle({ allies: [unit('x', 1)], enemies: [unit('x', 2)] }, seed)).toThrow();
    expect(() => runTeamBattle({ allies: [], enemies: team('e', [1]) }, seed)).toThrow();
    const forged = unit('a1', 1);
    forged.petBond = { ownerId: 'a2', petId: 1, speciesId: 'wolf' };
    expect(() => runTeamBattle({ allies: [forged], enemies: team('e', [1]) }, seed)).toThrow();
  });
});

describe('多敌人编组配置', () => {
  it('人数权重抽取覆盖 1–3 人，编组总量约等于单体', async () => {
    const { pickGroupSize, groupScaleBp, BATTLE_FORMATIONS: f } = await import('../index');
    expect([0, 0.49, 0.5, 0.79, 0.8, 0.999].map((r) => pickGroupSize(f.map.battleSizeWeights, r))).toEqual([1, 1, 2, 2, 3, 3]);
    for (const size of [1, 2, 3]) {
      const total = size * groupScaleBp(size);
      expect(total).toBeGreaterThanOrEqual(10000);
      expect(total).toBeLessThanOrEqual(10300);
    }
    expect(f.map.boss.leaderScaleBp + f.map.boss.escorts * f.map.boss.escortScaleBp).toBe(10000);
    expect(f.trial.leaderScaleBp + f.trial.escortNames.length * f.trial.escortScaleBp).toBe(10000);
    expect(f.commerce.leaderScaleBp + f.commerce.escortScaleBp).toBe(10000);
  });
  it('首位敌人保留旧 ID，随从按阵位编号并缩放气血与攻击', async () => {
    const { createEnemyUnit } = await import('../index');
    const src = { name: '青矶石兽', stats: { ...SKILL_CONFIG.dummies[0].stats, health: 131, attack: 16 }, activeSkillIds: [] };
    const lead = createEnemyUnit(src, 0);
    const second = createEnemyUnit(src, 1, { scaleBp: 5000, name: '随从' });
    expect([lead.id, lead.stats.health, lead.stats.attack]).toEqual(['enemy', 138, 16.8]);
    expect([second.id, second.name, second.stats.health, second.stats.attack, second.health]).toEqual(['enemy-2', '随从', 69, 8.4, 69]);
  });
});
