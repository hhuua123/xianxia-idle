import { it, expect } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
const key = { keyLow: 12, keyHigh: 34 };
function fixture() {
  const now = 1800000000000;
  let p = g.migrateQiEconomyV2(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
    now,
    true,
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = 3500;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(now / 1000));
  p.forging = { ...g.freshForging(), apprenticed: true };
  p.estate = { ...g.getEstate(p), puppet: g.getPuppet(p) };
  for (const row of p.estate.puppet!.stock) row.fill(2000);
  p.caveFacilityLevels.mine = p.caveFacilityLevels.garden = p.caveFacilityLevels.forest = 100;
  for (const id of ['iron', 'herb', 'wood', 'spiritStone'] as const)
    p.resources[id] = g.unitsToMicros(100000);
  p = g.buyWorkshopTool(p, 'alchemy', 'qingyang_furnace').nextState;
  p = g.buyWorkshopTool(p, 'forging', 'xuanhuo_cauldron').nextState;
  for (let i = 1; i <= 12; i++) {
    const r = g.challengeXuanlu(p, i, i, key);
    expect(r.detail?.won, r.reason).toBe(true);
    p = r.nextState;
  }
  expect(g.countUnlockedItem(p, g.foundry.heart)).toBeGreaterThanOrEqual(8);
  expect(g.validPlayerSaveState(p)).toBe(true);
  return g.addItem(p, g.foundry.heart, 30).nextState;
}
function run(
  p: g.PlayerState,
  kind: g.Workshop,
  stage: 0 | 1,
  op: 'guard' | 'solve' | 'start' | 'claim' | 'gift',
  moves?: number[],
) {
  return g.replayAction(
    deepFreeze(p),
    {
      kind: 'world',
      command: {
        type: 'foundry',
        serial: g.foundryState(p).serial + 1,
        kind,
        stage,
        op,
        ...(moves && { moves }),
      },
    },
    key,
  );
}
function moves(stage: 0 | 1, kind: g.Workshop) {
  if (kind === 'forging') return (stage ? '0011123324' : '001124').split('').map(Number);
  return g.foundry.elixir[stage].order.flatMap((v) => {
    const a = [0, 10, 5, 15, 20][v];
    return [25 * a + a + 1, 25 * (a + 4) + a + 3];
  });
}
it('双传承首通、纳戒研习、两轮重铸、离线推进和手动取回', () => {
  let p = fixture();
  expect(run(p, 'alchemy', 0, 'gift').ok).toBe(false);
  for (const stage of [0, 1] as const)
    for (const kind of ['alchemy', 'forging'] as const) {
      const solve = moves(stage, kind);
      expect(run(p, kind, stage, 'solve', solve).ok).toBe(false);
      const guard = run(p, kind, stage, 'guard');
      expect(guard.ok, guard.reason).toBe(true);
      p = guard.nextState;
      expect(run(p, kind, stage, 'solve', [0]).ok).toBe(false);
      const grant = run(p, kind, stage, 'solve', solve);
      expect(grant.ok, kind + stage + grant.reason).toBe(true);
      p = grant.nextState;
      expect(run(p, kind, stage, 'solve', solve).ok).toBe(false);
      expect(run(p, kind, stage, 'start').ok).toBe(false);
      const i = p.inventory.find((x) => x.itemId === g.vesselPlan(kind, stage))!;
      expect(g.learnBlueprint(g.toggleItemLock(p, i.instanceId).nextState, i.instanceId).ok).toBe(false);
      p = g.learnBlueprint(p, i.instanceId).nextState;
      const old = g.countUnlockedItem(p, g.foundry.heart),
        stone = p.resources.spiritStone;
      const noStock = g.clonePlayerState(p);
      noStock.estate!.puppet!.stock[1][0] = 0;
      expect(run(noStock, kind, stage, 'start').nextState).toBe(noStock);
      const r = run(p, kind, stage, 'start');
      expect(r.ok, r.reason).toBe(true);
      p = r.nextState;
      const row = g.foundry.stages[stage];
      expect(g.countUnlockedItem(p, g.foundry.heart)).toBe(old - row.hearts);
      expect(stone - p.resources.spiritStone).toBe(g.unitsToMicros(row[kind].spiritStone));
      expect(g.validPlayerSaveState(p)).toBe(true);
      expect(run(p, kind, stage, 'start').ok).toBe(false);
      expect(run(p, kind, stage, 'claim').ok).toBe(false);
      p = g.applyCultivationTime(p, row.minutes * 60000).nextState;
      expect(p.foundry?.job?.remainingMs).toBe(0);
      const claim = run(p, kind, stage, 'claim');
      expect(claim.ok, claim.reason).toBe(true);
      p = claim.nextState;
      expect(g.vesselTier(p, kind)).toBe(stage + 3);
      expect(g.vesselBlock(p, kind, row.realm)).toBeNull();
      if (kind === 'forging') {
        const loan = g.clonePlayerState(p);
        loan.forging!.furnace = 'public';
        expect(g.vesselBlock(loan, kind, row.realm)).toContain('自有');
      }
      expect(g.buyWorkshopTool(p, kind, g.vessels[kind][1]).ok).toBe(false);
      expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(p))).state)).toBe(
        true,
      );
    }
});
it('二阶公用、唯一认主、旧进度补领及高阶门槛', () => {
  const p = fixture();
  expect(g.occupiedSlots(p)).toBe(p.inventory.length - 2);
  const id = p.inventory.find((i) => i.itemId === 'qingyang_furnace')!.instanceId;
  expect(g.removeItem(p, id).ok).toBe(false);
  expect(g.addItem(p, 'qingyang_furnace').ok).toBe(false);
  p.forging!.rank = 3;
  p.alchemy = {
    ...g.freshAlchemy(),
    rank: 3,
    apprenticed: true,
    learnedRecipes: ['jindan_health', 'yuanying_health'],
  };
  for (const realm of ['jindan', 'yuanying']) {
    const recipe = 'craft_longevity_' + realm;
    expect(g.getPillCraftPlan(p, recipe, false)?.toolRequired).toContain('自有');
    expect(g.craftPill(p, recipe, false, key).reason).toContain('自有');
    expect(g.getAlchemyPlan(p, realm + '_health')?.reason).toContain('自有');
    expect(g.getForgingPlan(p, realm + '_weapon')?.reason).toContain('自有');
  }
  p.foundry = undefined;
  const full = g.clonePlayerState(p);
  full.inventory = full.inventory.filter((i) => i.itemId !== g.foundry.heart);
  const filled = g.addItem(full, 'starter_3_weapon', g.inventoryCapacity(full) - g.occupiedSlots(full));
  expect(filled.ok).toBe(true);
  const denied = run(filled.nextState, 'alchemy', 0, 'gift');
  expect(denied.ok).toBe(false);
  expect(denied.nextState).toBe(filled.nextState);
  const q = run(p, 'alchemy', 0, 'gift').nextState;
  expect(g.countUnlockedItem(q, g.foundry.heart)).toBe(g.countUnlockedItem(p, g.foundry.heart) + 3);
  expect(run(q, 'forging', 0, 'gift').ok).toBe(false);
});

it('通关楼层和旧守关记录均不能绕过金丹、元婴门槛', () => {
  for (const stage of [0, 1] as const) {
    const p = fixture();
    p.realm.realmId = stage ? 'jindan' : 'foundation';
    p.realm.periodIndex = 2;
    expect(run(g.clonePlayerState(p), 'alchemy', stage, 'guard').reason).toBe(
      stage ? '需元婴期' : '需金丹期',
    );
    p.foundry!.gates.push(g.vesselPlan('alchemy', stage));
    expect(run(g.clonePlayerState(p), 'alchemy', stage, 'solve', moves(stage, 'alchemy')).ok).toBe(false);
    p.realm.realmId = stage ? 'yuanying' : 'jindan';
    p.realm.periodIndex = 0;
    expect(g.foundryAccess(p, stage)).toBe('');
  }
});
