import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  applyDailyStaminaReset,
  consumeStamina,
  getStaminaLimits,
  getStaminaBonus,
  getRealmConfig,
  validMapState,
  type RealmId,
} from '../index';
import { deepFreeze } from './deepFreeze';

function at(realmId: RealmId) {
  const s = createInitialPlayerState();
  s.realm.realmId = realmId;
  s.lifespan.base = getRealmConfig(realmId).baseLifespan;
  return s;
}

describe('精力随境界提高（D3）', () => {
  it('每日 100 / 120 / 140 / 160，储蓄 3 天份；加成接口目前恒为 0', () => {
    const table: [RealmId, number][] = [['mortal', 100], ['qi', 100], ['foundation', 120], ['jindan', 140], ['yuanying', 160]];
    for (const [realm, daily] of table) {
      expect(getStaminaBonus(at(realm))).toBe(0);
      expect(getStaminaLimits(at(realm))).toEqual({ dailyMax: daily, reserveMax: daily * 3 });
      const p = applyDailyStaminaReset(at(realm), 10);
      expect(p.stamina).toMatchObject({ current: daily, dailyMax: daily, reserve: 0, reserveMax: daily * 3 });
    }
  });

  it('同日突破：只换上限、不补当日精力，幂等；次日按新上限补满，结余按旧上限的 70% 计', () => {
    let p = applyDailyStaminaReset(at('qi'), 10);
    p = consumeStamina(p, 30).nextState;
    p.realm.realmId = 'foundation';
    deepFreeze(p);
    const same = applyDailyStaminaReset(p, 10);
    expect(same.stamina).toEqual({ current: 70, dailyMax: 120, reserve: 0, reserveMax: 360, lastResetDayKey: 10 });
    expect(applyDailyStaminaReset(same, 10)).toBe(same);
    expect(validMapState(same)).toBe(true);
    const next = applyDailyStaminaReset(p, 12);
    // 第 10 天剩 70 → 49；跨过的第 11 天按旧上限 100 → 70
    expect(next.stamina).toEqual({ current: 120, dailyMax: 120, reserve: 119, reserveMax: 360, lastResetDayKey: 12 });
  });
});
