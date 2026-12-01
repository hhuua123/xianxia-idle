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
  const state = addItem(joined.nextState, 'low_herb', 100).nextState;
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

it('V3悟道丹暂停售卖和炼制，非修为商品和丹方继续可用', () => {
  const legacy = withSourceAccess();
  expect(getCommerceOffer(legacy, 'jindan', 'insight_pill')).toMatchObject({ affordable: true, paused: false });
  expect(buyCommerceItem(legacy, 'jindan', 'insight_pill').ok).toBe(true);
  const player = migrateCultivationV3(legacy, cutover);
  expect(getCommerceOffer(player, 'jindan', 'insight_pill')).toMatchObject({ affordable: false, paused: true });
  expect(buyCommerceItem(player, 'jindan', 'insight_pill')).toMatchObject({ reason: CULTIVATION_SOURCE_PAUSED });
  expect(buyCommerceItem(player, 'jindan', 'insight_pill').nextState).toBe(player);
  expect(getPillCraftPlan(player, 'craft_insight_pill', false)).toMatchObject({ available: false, paused: true });
  expect(craftPill(player, 'craft_insight_pill', false, seed)).toMatchObject({ reason: CULTIVATION_SOURCE_PAUSED });
  expect(craftPill(player, 'craft_insight_pill', false, seed).nextState).toBe(player);
  expect(buyCommerceItem(player, 'jindan', 'longevity_jindan').ok).toBe(true);
  expect(craftPill(player, 'craft_healing_pill', false, seed).ok).toBe(true);
});

it('旧纯修为奇遇保留到玩家无奖励关闭，且V3不再生成此类奇遇', () => {
  const legacy = withEncounter(withSourceAccess(), 'star');
  expect(resolveEncounterChoice(legacy, 1, 0, seed.keyLow).ok).toBe(true);
  expect(dismissEncounter(legacy, 1).ok).toBe(false);
  const player = migrateCultivationV3(legacy, cutover);
  expect(player.encounter.pending).toEqual(legacy.encounter.pending);
  for (const choice of [0, 1]) {
    const selected = resolveEncounterChoice(player, 1, choice, seed.keyLow);
    expect(selected.reason).toBe(CULTIVATION_SOURCE_PAUSED);
    expect(selected.nextState).toBe(player);
  }
  const command = clientActionSchema.parse({ kind: 'dismissEncounter', instanceId: 1 });
  const dismissed = replayAction(player, command, seed);
  expect(dismissed).toMatchObject({ ok: true, detail: {
    encounterInstanceId: 1, encounterId: 'star', dismissed: true,
  } });
  expect(dismissed.nextState.encounter.pending).toEqual([]);
  expect(dismissed.nextState.realm).toEqual(player.realm);
  expect(dismissed.nextState.resources).toEqual(player.resources);
  expect(dismissEncounter(dismissed.nextState, 1).ok).toBe(false);

  let next = dismissed.nextState;
  for (let i = 0; i < ENCOUNTERS.entries.length * 2; i++) {
    const { encounter } = advanceEncounters(next, ENCOUNTERS.intervalSeconds);
    expect(encounter.pending).toHaveLength(1);
    expect(encounter.pending[0].encounterId).not.toBe('star');
    next = { ...next, encounter: { ...encounter, pending: [] } };
  }
});

it('V3混合机缘保留资源选项，既不产生也不刷新修为Buff', () => {
  const legacy = withEncounter(withSourceAccess(), 'rain');
  legacy.cultivationBuff = { efficiencyRate: 2, remainingSeconds: 60 };
  const player = migrateCultivationV3(legacy, cutover);
  expect(dismissEncounter(player, 1).ok).toBe(false);
  expect(resolveEncounterChoice(player, 1, 0, seed.keyLow).nextState).toBe(player);
  const resolved = resolveEncounterChoice(player, 1, 1, seed.keyLow);
  expect(resolved).toMatchObject({
    ok: true,
    detail: { cultivationGainedMicro: 0, resourcesGainedMicro: { herb: unitsToMicros(2) } },
  });
  expect(resolved.nextState.resources.herb).toBe(player.resources.herb + unitsToMicros(2));
  expect(resolved.nextState.cultivationBuff).toEqual(player.cultivationBuff);
  expect(resolved.nextState.realm).toEqual(player.realm);
  expect(resolved.nextState.encounter.pending).toEqual([]);
});
