import { expect, it } from 'vitest';
import {
  createDummyCombatUnit,
  type PlayerState,
  createPlayerCombatUnit,
  runBattle,
  SKILL_CONFIG,
} from '../index';
import legacy from './fixtures/gongfa/legacy-saves.json';

it('记录实际消耗与原计划槽位，保留普通战报输出结构', () => {
  const player = createPlayerCombatUnit(structuredClone(legacy.initial) as PlayerState);
  player.skills = [
    { skillId: 'cloud_strike', level: 1 },
    { skillId: 'blaze', level: 1 },
  ];
  player.health = player.stats.health = 10000;
  player.stats.qiRecovery = 0;
  player.spirit = 10;
  const enemy = createDummyCombatUnit(SKILL_CONFIG.dummies[2]);
  const seed = SKILL_CONFIG.battle.trainingSeed;
  const recorded = runBattle(player, enemy, seed, [], { recordCastDetails: true });
  const casts = recorded.logs.filter(
    (log) => log.actor === player.id && log.kind === 'cast',
  );
  expect(casts.slice(0, 3).map((log) => log.cast)).toEqual([
    { slotIndex: 0, spiritSpent: 8, fallback: false },
    { slotIndex: 1, spiritSpent: 0, fallback: true },
    { slotIndex: 0, spiritSpent: 0, fallback: true },
  ]);
  const ordinary = runBattle(player, enemy, seed);
  expect({
    ...recorded,
    logs: recorded.logs.map(({ cast: _cast, ...log }) => log),
  }).toEqual(ordinary);
  player.skills = [];
  const basic = runBattle(player, enemy, seed, [], { recordCastDetails: true });
  expect(
    basic.logs.find((log) => log.actor === player.id && log.kind === 'cast')?.cast,
  ).toEqual({
    slotIndex: null,
    spiritSpent: 0,
    fallback: false,
  });
});
