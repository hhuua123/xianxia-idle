import { expect, it } from 'vitest';
import {
  addItem, createPlayerCombatUnit, computeCombatStats, computeCombatStatsWithBreakdown, equipGear, feedNatalArtifact,
  isArtifactFeedReceipt, unitsToMicros, COMBAT_STAT_IDS, validLoadoutState, unequipGear,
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
        expect(step.after).toBe(step.operation==='add'
          ? step.before + step.raw*step.factor : step.operation === 'multiply' ? step.before*step.factor : step.raw*step.factor);
        last=step.after;
      }
    }
  }
  const { steps } = computeCombatStatsWithBreakdown(neishiFixtures().decayed,'attack');
  expect(steps.some((step)=>step.gear?.component==='enhancement')).toBe(true);
  expect(steps.at(-1)).toMatchObject({operation:'multiply',decayFactor:.25});
});

it('首次激活40经验，重复加40跨阶且保留余量；旧状态、材料与回执一致', () => {
  let player = neishiFixtures().equipped;
  player = addItem(player,'gift_sword',2).nextState;
  player.resources.iron=unitsToMicros(1400);
  const ids = player.inventory.map(({instanceId})=>instanceId);
  const before = structuredClone(player);
  const first = feedNatalArtifact(player,ids.reverse(),10);
  expect(first.detail).toMatchObject({kind:'artifact-feed', instanceIds:[2,3],iron:10,
    beforeExperience:0,afterExperience:40,experience:40,beforeLevel:1,level:1});
  expect(isArtifactFeedReceipt(first.detail)).toBe(true);
  expect(computeCombatStats(first.nextState).health).toBeGreaterThan(computeCombatStats(player).health);
  expect(player).toEqual(before);
  expect(feedNatalArtifact(first.nextState,[],1).nextState.natalArtifact.level).toBe(1);
  expect(computeCombatStats(feedNatalArtifact(first.nextState,[],1).nextState)).toEqual(computeCombatStats(first.nextState));
  const next = feedNatalArtifact(first.nextState,[],40);
  expect(next.nextState.natalArtifact).toMatchObject({experience:80,level:2});
  const max = feedNatalArtifact(next.nextState,[],1220);
  expect(max.nextState.natalArtifact.level).toBe(6);
  expect(feedNatalArtifact(max.nextState,[],1).nextState).toBe(max.nextState);
  expect(isArtifactFeedReceipt({experience:40,level:1})).toBe(false);
  expect(isArtifactFeedReceipt({...first.detail, instanceIds:[2,2]})).toBe(false);
});

it('锁定、已穿戴、消失或重复实例及非法玄铁整次拒绝；满包不能卸下', () => {
  let player = addItem(neishiFixtures().equipped,'gift_sword',2).nextState;
  player.inventory[0].locked=true;
  const cases: [number[],number][] = [[[2],0],[[1],0],[[948],0],[[3,3],0],[[3],1.5],[[3],-1],[[3],NaN],[[3],10**7]];
  for (const [ids,iron] of cases) expect(feedNatalArtifact(player,ids,iron).nextState).toBe(player);
  expect(equipGear(player,2).nextState.equipmentSlots.weapon?.locked).toBe(true);
  player=addItem(player,'gift_sword',498).nextState;
  expect(unequipGear(player,'weapon')).toMatchObject({ok:false,reason:'inventory_full'});
});
