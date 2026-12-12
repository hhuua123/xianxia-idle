import { expect, it } from 'vitest';
import * as g from '..';

for (const id of ['body', 'qi', 'foundation', 'jindan', 'yuanying'] as const) {
  it(`旧档 ${id} 在结算前更新寿限，保留年龄、延寿丹和服用记录`, () => {
    const p = g.createInitialPlayerState();
    p.realm.realmId = id;
    p.lifespan.base = g.getLegacyRealmConfig(id).baseLifespan;
    p.lifespan.bonusYears = 12;
    p.pillsUsedByRealm[id] = 1;
    p.age = p.lifespan.base + 12;
    const old = structuredClone(p);
    const { state, originalDenomination } = g.prepareCloudPlayerSave(p);
    const base = g.getRealmConfig(id).baseLifespan;
    expect(state.lifespan).toEqual({ ...old.lifespan, base });
    expect(originalDenomination.lifespan).toEqual(state.lifespan);
    expect(state.pillsUsedByRealm).toEqual(old.pillsUsedByRealm);
    expect(state.age).toBe(old.age);
    expect(p).toEqual(old);
    expect(g.prepareCloudPlayerSave(state).state).toEqual(state);
    const tick = g.applyTimeTick(state, 7200);
    expect(tick.summary.lifespanRemainingYears).toBe(base + 12 - p.age - 1);
  });
}
