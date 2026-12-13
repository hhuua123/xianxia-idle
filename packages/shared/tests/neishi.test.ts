import { expect, it } from 'vitest';
import {
  addItem, createPlayerCombatUnit, computeCombatStats, computeCombatStatsWithBreakdown, equipGear, executeArtifact,
  activeArtifact, COMBAT_STAT_IDS, validLoadoutState, unequipGear,
} from '../index';
import { neishiFixtures } from './neishiFixtures';

it('V1属性面板、战斗和逐步来源一致，并保留衰朽倍率', () => {
  for (const player of Object.values(neishiFixtures())) {
    expect(validLoadoutState(player)).toBe(true);
    const {power: _power, decaying: _decaying, ...expected} = computeCombatStats(player);
    expect(createPlayerCombatUnit(player).stats).toEqual(expected);
    for (const id of COMBAT_STAT_IDS) {
      const { stats, steps } = computeCombatStatsWithBreakdown(player,id);
      expect(stats).toMatchObject(expected);
      expect(steps.at(-1)?.after).toBe(expected[id]);
      let last = 0;
      for (const step of steps) {
        expect(step.before).toBe(last);
        const raw=step.operation==='add'
          ? step.before + step.raw*step.factor : step.operation === 'multiply' ? step.before*step.factor : step.raw*step.factor;
        expect(step.after).toBe(activeArtifact(player) && step.kind==='multiplier' ? Math.round(raw*1e6)/1e6 : raw);
        last=step.after;
      }
    }
  }
  const { steps } = computeCombatStatsWithBreakdown(neishiFixtures().decayed,'attack');
  expect(steps.some((step)=>step.gear?.component==='enhancement')).toBe(true);
  expect(steps.at(-1)).toMatchObject({operation:'multiply',decayFactor:.25});
});

it('卸下法宝后保留实例与装备，来源与实战属性同时回落', () => {
  const {active}=neishiFixtures();
  const before=structuredClone(active);
  const seed={keyLow:1,keyHigh:2};
  const change={type:'equip',id:1} as const;
  expect(executeArtifact(active,3,change,seed,active.artifacts.nextSwitchAt-1).nextState).toBe(active);
  const result=executeArtifact(active,3,change,seed,active.artifacts.nextSwitchAt);
  expect(result.ok).toBe(true);
  expect(result.nextState.artifacts.list).toEqual(active.artifacts.list);
  expect(result.nextState.equipmentSlots).toEqual(active.equipmentSlots);
  expect(activeArtifact(result.nextState)).toBeUndefined();
  expect(computeCombatStats(active).attack).toBeGreaterThan(computeCombatStats(result.nextState).attack);
  expect(createPlayerCombatUnit(result.nextState).artifact).toBeUndefined();
  expect(active).toEqual(before);
});

it('锁定装备可穿戴，满包不能卸下', () => {
  let player = addItem(neishiFixtures().equipped,'gift_sword',2).nextState;
  player.inventory[0].locked=true;
  expect(equipGear(player,2).nextState.equipmentSlots.weapon?.locked).toBe(true);
  player=addItem(player,'gift_sword',498).nextState;
  expect(unequipGear(player,'weapon')).toMatchObject({ok:false,reason:'inventory_full'});
});
