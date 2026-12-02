import { expect, it } from 'vitest';
import {
  createDummyCombatUnit,
  createInitialPlayerState,
  createPlayerCombatUnit,
  runBattle,
  SKILL_CONFIG,
} from '@xianxia/shared';
import { activeArenaSlot } from '../components/gongfa/arenaHighlight';

it('真实战报只高亮当前玩家行动，受控前回神和后续轮次不会继承槽位', () => {
  const player = createPlayerCombatUnit(createInitialPlayerState());
  player.health = player.stats.health = 10000;
  player.stats.speed = 1000;
  player.skills.push({ skillId: 'gf_qingyun_attack_white', level: 1, manualTier: 'white' });
  const enemy = createDummyCombatUnit(SKILL_CONFIG.dummies[0]);
  enemy.health = enemy.stats.health = 10000;
  const { logs } = runBattle(
    player,
    enemy,
    SKILL_CONFIG.battle.trainingSeed,
    [
      {
        id: 'stun-on-second-round',
        onTurnStart(ctx, actor) {
          if (ctx.turn === 2 && actor.id === player.id)
            actor.buffs.push({ id: 'stun', remainingTurns: 1, appliedTurn: 1 });
        },
      },
    ],
    { recordCastDetails: true },
  );

  const slotAt = (round: number, actor: string, kind: (typeof logs)[number]['kind']) => {
    const index = logs.findIndex(
      (log) => log.round === round && log.actor === actor && log.kind === kind,
    );
    expect(index, `${round} ${actor} ${kind}`).toBeGreaterThanOrEqual(0);
    return activeArenaSlot(logs, index, player.id);
  };
  expect(slotAt(1, player.id, 'cast')).toBe(0);
  const strikeEffect = logs.findIndex(
    (log) =>
      log.round === 1 &&
      log.actor === player.id &&
      (log.kind === 'damage' || log.kind === 'critical' || log.kind === 'miss'),
  );
  expect(strikeEffect).toBeGreaterThan(0);
  expect(activeArenaSlot(logs, strikeEffect, player.id)).toBe(0);
  expect(slotAt(1, enemy.id, 'cast')).toBeNull();
  expect(slotAt(2, player.id, 'recover')).toBeNull();
  expect(slotAt(2, player.id, 'control')).toBeNull();
  expect(slotAt(2, enemy.id, 'shield')).toBeNull();
  expect(slotAt(3, player.id, 'cast')).toBe(1);
  expect(activeArenaSlot(logs, logs.length - 1, player.id)).toBeNull();
});
