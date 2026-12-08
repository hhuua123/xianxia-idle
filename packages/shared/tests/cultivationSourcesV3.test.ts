import { expect, it } from 'vitest';
import {
  COMMERCE_CONFIG,
  CULTIVATION_SOURCE_PAUSED,
  ENCOUNTERS,
  SECT_CONFIG,
  addItem,
  advanceEncounters,
  buyCommerceItem,
  claimSectSalary,
  clientActionSchema,
  computeCombatStats,
  craftPill,
  createInitialPlayerState,
  dismissEncounter,
  doDailyPreach,
  getCommerceOffer,
  getPillCraftPlan,
  joinSect,
  migrateCultivationV3,
  replayAction,
  resolveEncounterChoice,
  unitsToMicros,
  upgradeSkill,
  useCraftedPill,
  type PlayerState,
} from '../index';

const seed = { keyLow: 1, keyHigh: 2 };
const cutover = Date.UTC(2030, 0, 1);

function withSourceAccess() {
  const player = createInitialPlayerState();
  player.realm.realmId = 'foundation';
  player.lifespan.base = 220;
  player.resources.herb = unitsToMicros(10000);
  player.resources.spiritStone = unitsToMicros(10000);
  player.spiritQi = 10000;
  const joined = joinSect(player, 'qingyun');
  expect(joined.ok).toBe(true);
  const state = addItem(joined.nextState, 'lingcao_1', 100).nextState;
  state.sect.rank = SECT_CONFIG.preachMinRank;
  state.commerce = {
    unlockedFloor: 2,
    bribedGate: false,
    defeatedGolems: COMMERCE_CONFIG.floors.slice(0, 2).map((floor) => floor.guard.id),
  };
  return state;
}

const withEncounter = (player: PlayerState, encounterId: string): PlayerState => ({
  ...player,
  encounter: {
    ...player.encounter,
    elapsedCaveSeconds: ENCOUNTERS.intervalSeconds,
    triggerCount: 1,
    pending: [
      { encounterId, instanceId: 1, triggeredAtElapsedSeconds: ENCOUNTERS.intervalSeconds },
    ],
  },
});

it('仅V3暂停讲道，留住次数、俸禄与主修心法战斗成长', () => {
  const legacy = withSourceAccess();
  expect(doDailyPreach(legacy).ok).toBe(true);
  const player = migrateCultivationV3(legacy, cutover);
  expect(replayAction(player, { kind: 'sect', command: { type: 'preach' } }, seed)).toMatchObject({
    ok: false,
    reason: CULTIVATION_SOURCE_PAUSED,
    nextState: player,
  });
  expect(doDailyPreach(player).nextState).toBe(player);
  expect(player.sect.preachDay).toBe(legacy.sect.preachDay);
  const salary = claimSectSalary(player);
  expect(salary.ok).toBe(true);
  expect(salary.nextState.resources.spiritStone).toBeGreaterThan(player.resources.spiritStone);
  const origin = player.skills.originSkillId!;
  expect(origin).toBeTruthy();
  const upgraded = upgradeSkill(player, origin);
  expect(upgraded.ok).toBe(true);
  expect(computeCombatStats(upgraded.nextState).power).toBeGreaterThan(computeCombatStats(player).power);
  expect(upgraded.nextState.realm.cultivationMicro).toBe(player.realm.cultivationMicro);
});

it.each(['insight_pill', 'insight_pill:patterned'])('V3不可服用%s，保留丹药与其他丹药效果', (id) => {
  let candidate = withSourceAccess();
  candidate = addItem(candidate, id, 2).nextState;
  candidate = addItem(candidate, 'healing_pill').nextState;
  const pill = candidate.inventory.find((entry) => entry.itemId === id)!;
  const healing = candidate.inventory.find((entry) => entry.itemId === 'healing_pill')!;
  expect(useCraftedPill(candidate, pill.instanceId).ok).toBe(true);
  const player = migrateCultivationV3(candidate, cutover);
  expect(useCraftedPill(player, pill.instanceId)).toMatchObject({
    ok: false, reason: CULTIVATION_SOURCE_PAUSED,
  });
  expect(useCraftedPill(player, pill.instanceId).nextState).toBe(player);
  expect(player.inventory.find((entry) => entry.itemId === id)?.quantity).toBe(2);
  player.injury = { active: true, healAtAge: player.age + 0.01 };
  expect(useCraftedPill(player, healing.instanceId).nextState.injury.active).toBe(false);
});

it('悟道丹与旧延寿丹下架，V3旧炼丹限制保留，装备交易继续可用', () => {
  const legacy = withSourceAccess();
  expect(getCommerceOffer(legacy, 'jindan', 'insight_pill')).toBeUndefined();
  expect(buyCommerceItem(legacy, 'jindan', 'insight_pill').nextState).toBe(legacy);
  const player = migrateCultivationV3(legacy, cutover);
  expect(getCommerceOffer(player, 'jindan', 'insight_pill')).toBeUndefined();
  expect(buyCommerceItem(player, 'jindan', 'insight_pill')).toMatchObject({ reason: 'unknown_goods' });
  expect(buyCommerceItem(player, 'jindan', 'insight_pill').nextState).toBe(player);
  expect(getPillCraftPlan(player, 'craft_insight_pill', false)).toMatchObject({ available: false, paused: true });
  expect(craftPill(player, 'craft_insight_pill', false, seed)).toMatchObject({ reason: CULTIVATION_SOURCE_PAUSED });
  expect(craftPill(player, 'craft_insight_pill', false, seed).nextState).toBe(player);
  expect(buyCommerceItem(player, 'jindan', 'longevity_jindan').nextState).toBe(player);
  expect(buyCommerceItem(player, 'gate', 'commerce_qi_weapon').ok).toBe(true);
  expect(craftPill(player, 'craft_healing_pill', false, seed).ok).toBe(true);
});

it('V3机缘恢复修为，每次按当前突破需求1%结算且不刷新旧Buff', () => {
  const player = migrateCultivationV3(withEncounter(withSourceAccess(), 'rain'), cutover);
  for (const choice of [0,1]) {
    const result = resolveEncounterChoice(player,1,choice,seed.keyLow);
    expect(result.ok).toBe(true);
    expect(result.detail!.cultivationGainedMicro).toBeGreaterThan(0);
    expect(result.nextState.cultivationBuff).toEqual(player.cultivationBuff);
    expect(result.nextState.encounter.pending).toEqual([]);
    expect(resolveEncounterChoice(result.nextState,1,choice,seed.keyLow).ok).toBe(false);
  }
  expect(dismissEncounter(player,1).ok).toBe(false);
});
