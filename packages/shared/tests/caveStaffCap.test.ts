import { it, expect } from 'vitest';
import * as g from '../index';

const fresh = () => {
  const p = g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), 1), 1), 1, true);
  p.qiV2!.recruited = 40;
  return p;
};

it('facility staff caps follow base plus per-level growth, independent of servant count', () => {
  const p = fresh();
  expect(g.CAVE_V2_IDS.map(id => g.caveV2StaffCap(p, id))).toEqual([8, 4, 2, 2, 2]);
  p.caveFacilityLevels = { farm: 3, forest: 3, garden: 3, mine: 3, vein: 3 };
  expect(g.CAVE_V2_IDS.map(id => g.caveV2StaffCap(p, id))).toEqual([14, 8, 4, 4, 4]);
  expect(g.getCaveV2Forecast(p, 'farm').staffCap).toBe(14);
  expect(g.getCaveV2Upgrade(p, 'forest')).toMatchObject({ staffCap: 8, nextStaffCap: 10 });
});

it('assignment beyond the facility cap is rejected locally and in replay', () => {
  const p = fresh();
  expect(g.assignServants(p, 'farm', 8).ok).toBe(true);
  expect(g.assignServants(p, 'farm', 9)).toMatchObject({ ok: false, reason: 'facility_overflow' });
  expect(g.assignServants(p, 'garden', 3).reason).toBe('facility_overflow');
  expect(g.replayAction(p, { kind: 'assign', facility: 'vein', amount: 3 }, { keyLow: 1, keyHigh: 2 }).ok).toBe(false);
  p.caveFacilityLevels.garden = 2;
  expect(g.assignServants(p, 'garden', 3).ok).toBe(true);
});

it('auto balance keeps the farm within its cap and saves over the cap are invalid', () => {
  const p = fresh();
  p.caveServants = { farm: 0, forest: 4, garden: 2, mine: 2, vein: 2 };
  const balanced = g.autoBalanceFood(p).nextState;
  expect(balanced.caveServants.farm).toBeLessThanOrEqual(8);
  expect(g.getCavePayroll(balanced).gross).toBeGreaterThanOrEqual(g.getCavePayroll(balanced).wages);
  expect(g.validPlayerSaveState(p)).toBe(true);
  expect(g.validPlayerSaveState({ ...p, caveServants: { ...p.caveServants, mine: 3 } })).toBe(false);
});
