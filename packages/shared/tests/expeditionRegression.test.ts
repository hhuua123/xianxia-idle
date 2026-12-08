import { expect, it } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
const seed = { keyLow: 1, keyHigh: 2 };
function ready() {
  const s = g.createInitialPlayerState();
  s.realm.realmId = 'yuanying';
  s.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  s.mapProgress.currentMapNodeId = 'qingshilin';
  s.resources.spiritStone = g.unitsToMicros(1000);
  return g.applyDailyStaminaReset(s, 100);
}
it('E5 跨日与JSON重载保留磨损、链、待决选择及已领宝箱，日计数单独重置', () => {
  const p = ready();
  p.mapProgress.realms.qingshilin = { exploration: 20, claimedMilestones: [10], bossDefeated: false,
    condition: { healthBp: 4500, spiritBp: 1700 }, chain: { step: 1 }, seenEncounters: ['herbalist'] };
  p.mapProgress.actionNonce = 20;
  p.mapProgress.dailyRunsByRealm.qingshilin = 20;
  p.mapProgress.pendingSecretEncounter = { instanceId: 20, realmId: 'qingshilin', encounterId: 'chain_2' };
  deepFreeze(p);
  const next = g.applyDailyStaminaReset(JSON.parse(JSON.stringify(p)), 101);
  expect(g.validMapState(next)).toBe(true);
  expect(next.mapProgress.realms).toEqual(p.mapProgress.realms);
  expect(next.mapProgress.pendingSecretEncounter).toEqual(p.mapProgress.pendingSecretEncounter);
  expect(next.mapProgress.dailyRunsByRealm).toEqual({});
  const paid = g.resolveSecretEncounter(next, 0, seed);
  expect(paid.ok).toBe(true);
  expect(paid.nextState.mapProgress.realms.qingshilin.condition).toEqual({ healthBp: 2500, spiritBp: 1700 });
  expect(g.resolveSecretEncounter(paid.nextState, 0, seed)).toMatchObject({ ok: false, nextState: paid.nextState });
});
it('E5 满包时链末奖励整笔回滚：不扣代价、不推进链、不清待决；腾位后只领一次', () => {
  let p = ready();
  p.mapProgress.realms.qingshilin.exploration = 21;
  p.mapProgress.realms.qingshilin.chain = { step: 2 };
  const path = g.getExpeditionPaths(p, 'qingshilin')!.indexOf('encounter');
  const encountered = g.exploreSecretRealm(p, 'qingshilin', seed, path);
  expect(encountered.ok).toBe(true);
  p = g.addItem(encountered.nextState, 'gift_sword', 500).nextState;
  expect(p.inventory).toHaveLength(500);
  deepFreeze(p);
  const denied = g.resolveSecretEncounter(p, 0, seed);
  expect(denied).toMatchObject({ ok: false, reason: 'inventory_full', nextState: p });
  expect(denied.nextState).toBe(p);
  const room = g.clonePlayerState(p);
  room.inventory.splice(0, 3);
  const paid = g.resolveSecretEncounter(room, 0, seed);
  expect(paid.ok).toBe(true);
  expect(paid.detail?.chain?.completed).toBe(true);
  expect(g.resolveSecretEncounter(paid.nextState, 0, seed).nextState).toBe(paid.nextState);
});
it('E5 装备或境界变化后仍按磨损比例开始下一战，灵力零值不被自动补满', () => {
  let p = ready();
  p.realm.realmId='qi';p.realm.layer=10;p.lifespan.base=g.getRealmConfig('qi').baseLifespan;
  p.mapProgress.realms.qingshilin.exploration = 6;
  p.mapProgress.realms.qingshilin.condition = { healthBp: 5555, spiritBp: 0 };
  p = g.addItem(p, 'starter_4_armor').nextState;
  p = g.equipGear(p, p.inventory.at(-1)!.instanceId).nextState;
  let path = -1;
  while (path < 0 && p.mapProgress.actionNonce < 100) {
    path = g.getExpeditionPaths(p, 'qingshilin')!.indexOf('beastDen');
    if (path < 0) p.mapProgress.actionNonce++;
  }
  expect(path).toBeGreaterThanOrEqual(0);
  const result = g.exploreSecretRealm(p, 'qingshilin', seed, path);
  expect(result.ok).toBe(true);
  const initial = result.detail!.battles[0].report.logs[0].player;
  expect(initial.health).toBe(Math.floor(initial.maxHealth * 5555 / 10000));
  expect(initial.spirit).toBe(0);
});
