import { legacyCultivationAmount } from '../engine/cultivationMoney';
import { expect, it } from 'vitest';
import * as g from '../index';
const seed = { keyLow: 1, keyHigh: 2 };
it('所有境界10倍上限，末层为cap-1时只入账1点，封顶后不再增长且不改变输入', () => {
  for (const cfg of g.REALMS) {
    const p = g.createInitialPlayerState();
    p.realm.realmId = cfg.id;
    p.realm.layer = cfg.layersPerPeriod;
    p.lifespan.base = cfg.baseLifespan;
    const cap = g.getCultivationStorageCap(p);
    expect(cap).toBe(10 * g.expPerLayerMicro(cfg));
    p.realm.cultivationMicro = cap - g.CULTIVATION_MICROS_PER_POINT;
    const r = g.applyTimeTick(p, 86400);
    expect(r.nextState.realm.cultivationMicro).toBe(cap);
    expect(r.summary.cultivationAppliedMicro).toBe(g.CULTIVATION_MICROS_PER_POINT);
    expect(p.realm.cultivationMicro).toBe(cap - g.CULTIVATION_MICROS_PER_POINT);
    expect(g.applyTimeTick(r.nextState, 86400).summary.cultivationAppliedMicro).toBe(0);
  }
});
it('封顶前后的分批结算、自动小层晋升与单次结算一致', () => {
  const p = g.createInitialPlayerState();
  const whole = g.applyTimeTick(p, 86400);
  let split = p,
    applied = 0;
  for (let i = 0; i < 144; i++) {
    const r = g.applyTimeTick(split, 600);
    split = r.nextState;
    applied += legacyCultivationAmount(r.summary.cultivationAppliedMicro);
  }
  expect(split.realm).toEqual(whole.nextState.realm);
  expect(applied).toBe(whole.summary.cultivationAppliedMicro);
});
it('悟道丹、讲道和奇遇都使用10倍上限，满额悟道丹不消耗物品', () => {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'qi';
  p.realm.layer = g.getRealmConfig('qi').layersPerPeriod;
  p = g.joinSect(p, 'qingyun').nextState;
  p.sect.rank = 1;
  const cap = g.getCultivationStorageCap(p);
  p.realm.cultivationMicro = cap - g.CULTIVATION_MICROS_PER_POINT;
  expect(g.doDailyPreach(p).detail?.cultivationGainedMicro).toBe(
    g.CULTIVATION_MICROS_PER_POINT,
  );
  p = g.addItem(p, 'insight_pill', 2).nextState;
  const item = p.inventory.find((i) => i.itemId === 'insight_pill')!;
  const r = g.useCraftedPill(p, item.instanceId);
  expect(r.ok).toBe(true);
  expect(r.nextState.realm.cultivationMicro).toBe(cap);
  expect(g.useCraftedPill(r.nextState, item.instanceId).nextState).toBe(r.nextState);
  for (const e of g.ENCOUNTERS.entries)
    for (let index = 0; index < 2; index++) {
      const q = {
        ...p,
        encounter: {
          ...p.encounter,
          pending: [{ instanceId: 1, encounterId: e.id, triggeredAtElapsedSeconds: 18000 }],
        },
      };
      const chosen = g.resolveEncounterChoice(q, 1, index, seed.keyLow);
      expect(chosen.ok).toBe(true);
      expect(chosen.nextState.realm.cultivationMicro).toBeLessThanOrEqual(cap);
    }
});
it('称号初始值、未解锁/未知拒绝、切换纯函数及严格白名单重放', () => {
  const p = g.createInitialPlayerState();
  expect(p.immortalFate).toBe(0);
  expect(p.reputation).toBe(0);
  expect(p.equippedTitleId).toBe('初入仙途');
  const title = g.TITLES[1].id;
  expect(g.equipTitle(p, title).nextState).toBe(p);
  expect(g.equipTitle(p, 'fake').ok).toBe(false);
  p.unlockedTitleIds.push(title);
  const r = g.replayAction(p, { kind: 'equipTitle', titleId: title }, seed);
  expect(r.ok).toBe(true);
  expect(r.nextState.equippedTitleId).toBe(title);
  expect(p.equippedTitleId).toBe('初入仙途');
  expect(
    g.clientActionSchema.safeParse({ kind: 'equipTitle', titleId: title, state: {} }).success,
  ).toBe(false);
});
it('旧存档补齐仙缘与全局声望，历史论剑见证称号恢复', () => {
  const p = g.createInitialPlayerState();
  p.sect.reputation = 125;
  p.trials.swordArenaClearedSects = ['qingyun'];
  const legacy = JSON.parse(JSON.stringify(p));
  for (const k of ['immortalFate', 'reputation', 'equippedTitleId', 'unlockedTitleIds'])
    delete legacy[k];
  const next = g.clonePlayerState(legacy);
  expect(next.reputation).toBe(125);
  expect(next.unlockedTitleIds).toContain(g.TRIAL_CONFIG.arena.projections[0].legacyTitle);
  expect(g.validIdentityState(next)).toBe(true);
});
