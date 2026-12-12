import {describe, expect, it} from 'vitest';
import * as g from '../index';
import {deepFreeze} from './deepFreeze';

const seed = {keyLow: 12, keyHigh: 34};
function ready(realm: g.RealmId, period: number, id: g.SecretRealmId) {
  let p = g.createInitialPlayerState();
  p.realm.realmId = realm;
  p.realm.periodIndex = period;
  p.lifespan.base = g.getRealmConfig(realm).baseLifespan;
  p = g.migrateCultivationRulesV2(g.migrateCultivationV3(p, 1), 1);
  p = g.applyDailyStaminaReset(p, 100);
  p.resources.spiritStone = g.unitsToMicros(10000);
  const cfg = g.getSecretRealmConfig(id)!;
  for (const previous of g.SECRET_REALMS.filter(r => r.order < cfg.order))
    p.mapProgress.realms[previous.id] = {exploration: 30, bossDefeated: true, claimedMilestones: []};
  p.mapProgress.currentMapNodeId = id;
  return p;
}

describe('真实地图的境界碾压边界', () => {
  const cases = [
    ['foundation', 0, 'qingshilin', true],
    ['foundation', 0, 'baiyushan', false],
    ['foundation', 0, 'cuiweihantan', false],
    ['foundation', 2, 'cuiweihantan', true],
    ['foundation', 2, 'zixiaodi', false],
    ['foundation', 2, 'youhuangjianzhong', false],
    ['foundation', 2, 'chiyandangu', false],
    ['qi', 2, 'qingshilin', false],
    ['jindan', 0, 'zixiaodi', true],
    ['jindan', 0, 'youhuangjianzhong', false],
    ['jindan', 0, 'cuiweihantan', true],
  ] as const;
  it.each(cases)('%s 分期%s → %s，碾压=%s（含实际精英/Boss结算与权威重放）', (realm, period, id, dominate) => {
    for (const exploration of [9, 19, 29]) {
      const p = ready(realm, period, id), cfg = g.getSecretRealmConfig(id)!;
      p.mapProgress.realms[id].exploration = exploration;
      deepFreeze(p);
      expect(g.canDominateExpedition(p, cfg)).toBe(dominate);
      const result = g.exploreSecretRealm(p, id, seed);
      expect(result.ok).toBe(true);
      expect(!!result.detail?.domination).toBe(dominate);
      expect(result.detail!.battles).toHaveLength(dominate ? 0 : 1);
      expect(g.replayAction(p, {kind: 'map', command: {type: 'explore', realmId: id}}, seed)).toEqual(result);
    }
  });
  it('筑基后打筑基初的普通路口也必须生成真实战报', () => {
    const p = ready('foundation', 2, 'zixiaodi');
    let path = -1;
    while (path < 0 && p.mapProgress.actionNonce < 100) {
      path = g.getExpeditionPaths(p, 'zixiaodi')!.indexOf('beastDen');
      if (path < 0) p.mapProgress.actionNonce++;
    }
    expect(path).toBeGreaterThanOrEqual(0);
    const r = g.exploreSecretRealm(p, 'zixiaodi', seed, path);
    expect(r.ok).toBe(true);
    expect(r.detail?.domination).toBeUndefined();
    expect(r.detail?.battles).toHaveLength(1);
  });
});

describe('每十轮机缘最多两次', () => {
  it('全程优先选机缘，每段普通奇遇与三节奇遇链共用上限，下一段获得独立额度', () => {
    let p = ready('foundation', 2, 'qingshilin');
    const counts = [0, 0, 0];
    for (let step = 1; step <= 30; step++) {
      const paths = g.getExpeditionPaths(p, 'qingshilin');
      const path = paths ? (paths.includes('encounter') ? paths.indexOf('encounter') : paths.findIndex(x=>x!=='rest')) : undefined;
      const r = g.exploreSecretRealm(p, 'qingshilin', seed, path);
      expect(r.ok).toBe(true);
      p = r.nextState;
      if (r.detail?.kind === 'encounter') {
        counts[g.getExpeditionStage(step)]++;
        const choice = g.resolveSecretEncounter(p, 0, seed);
        expect(choice.ok).toBe(true);
        p = choice.nextState;
      }
      expect(counts.every(n => n <= 2)).toBe(true);
      expect(g.validPlayerSaveState(p)).toBe(true);
    }
    expect(p.mapProgress.realms.qingshilin.chain?.step).toBe(3);
    expect(p.mapProgress.realms.qingshilin.encountersByStage).toEqual(counts);
    expect(p.mapProgress.realms.qingshilin.bossDefeated).toBe(true);
  });

  it('次数用尽后不再出机缘，回城、JSON重载与跨日均不刷新', () => {
    let p = ready('foundation', 2, 'qingshilin');
    p.mapProgress.realms.qingshilin.exploration = 5;
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 0, 0];
    expect(g.isExpeditionChainDue(p, 'qingshilin', 6)).toBe(false);
    for (let nonce = 0; nonce < 100; nonce++) {
      p.mapProgress.actionNonce = nonce;
      expect(g.getExpeditionPaths(p, 'qingshilin')).not.toContain('encounter');
    }
    p = g.retreatExpedition(p, 'qingshilin').nextState;
    p = g.applyDailyStaminaReset(JSON.parse(JSON.stringify(p)), 101);
    expect(g.getExpeditionEncounterCount(p, 'qingshilin', 1)).toBe(2);
    expect(g.getExpeditionPaths(p, 'qingshilin')).not.toContain('encounter');
    expect(g.getExpeditionEncounterCount(p, 'qingshilin', 11)).toBe(0);
  });

  it('战败回段首也保留用量', () => {
    const p = ready('qi', 0, 'qingshilin');
    p.age = p.lifespan.base;
    p.mapProgress.realms.qingshilin.exploration = 9;
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 0, 0];
    const r = g.exploreSecretRealm(p, 'qingshilin', seed);
    expect(r.detail?.setback).toEqual({toExploration: 0});
    expect(r.nextState.mapProgress.realms.qingshilin.encountersByStage).toEqual([2, 0, 0]);
  });

  it('旧档的普通奇遇、已了结链和链待办补计，不阻断已有待办或重复加次数', () => {
    const p = ready('foundation', 2, 'qingshilin');
    p.mapProgress.realms.qingshilin.exploration = 3;
    p.mapProgress.realms.qingshilin.seenEncounters = ['herbalist'];
    p.mapProgress.realms.qingshilin.chain = {step: 0, closed: true};
    expect(g.getExpeditionEncounterCount(p, 'qingshilin', 4)).toBe(2);
    expect(g.getExpeditionPaths(p, 'qingshilin')).not.toContain('encounter');
    delete p.mapProgress.realms.qingshilin.chain;
    p.mapProgress.actionNonce = 3;
    p.mapProgress.pendingSecretEncounter = {instanceId: 3, realmId: 'qingshilin', encounterId: 'chain_1'};
    deepFreeze(p);
    const r = g.resolveSecretEncounter(p, 0, seed);
    expect(r.ok).toBe(true);
    expect(r.nextState.mapProgress.realms.qingshilin.encountersByStage).toEqual([2, 0, 0]);
    expect(r.nextState.mapProgress.pendingSecretEncounter).toBeNull();
    expect(g.resolveSecretEncounter(r.nextState, 0, seed).ok).toBe(false);
    expect(g.getExpeditionPaths(r.nextState, 'qingshilin')).not.toContain('encounter');
  });

  it.each([
    [16, 'chain_2', 1], [31, 'chain_3', 2],
    [16, 'herbalist', 1], [31, 'herbalist', 2],
  ] as const)('旧50轮第%s步待办%s迁移后计入新段%s，不额外多送一次', (exploration, encounterId, stage) => {
    const p = ready('foundation', 2, 'qingshilin');
    delete p.mapProgress.expeditionRulesVersion;
    p.mapProgress.realms.qingshilin.exploration = exploration;
    p.mapProgress.realms.qingshilin.chain = {step: stage};
    if (encounterId === 'herbalist') p.mapProgress.realms.qingshilin.seenEncounters = [encounterId];
    p.mapProgress.actionNonce = exploration;
    p.mapProgress.pendingSecretEncounter = {instanceId: exploration, realmId: 'qingshilin', encounterId};
    const migrated = g.prepareCloudPlayerSave(p).state;
    expect(migrated.mapProgress.realms.qingshilin.exploration).toBe(stage * 10);
    const resolved = g.resolveSecretEncounter(migrated, 0, seed);
    expect(resolved.ok).toBe(true);
    expect(resolved.nextState.mapProgress.realms.qingshilin.encountersByStage?.[stage]).toBe(1);
    expect(g.getExpeditionEncounterCount(resolved.nextState, 'qingshilin', stage * 10 + 1)).toBe(1);
    expect(g.validPlayerSaveState(resolved.nextState)).toBe(true);
  });

  it.each([[3, 0, 0], [-1, 0, 0], [0, 1.5, 0], [0, 0], [0, 0, 0, 0], null].map(counts => ({counts})))('拒绝非法计数 $counts', ({counts}) => {
    const p = ready('foundation', 0, 'qingshilin');
    const raw: unknown = {...p.mapProgress.realms.qingshilin, encountersByStage: counts};
    p.mapProgress.realms.qingshilin = raw as g.SecretRealmProgress;
    expect(g.validMapState(p)).toBe(false);
    expect(g.exploreSecretRealm(p, 'qingshilin', seed, 0).nextState).toBe(p);
  });
});

describe('机缘之外必须战斗才能前进', () => {
  it.each(Object.keys(g.MAP_CONFIG.expedition.paths) as g.ExpeditionRewardPath[])('%s 路线跨随机种子均真实战斗，失败不能拿采集或丰收奖励', path => {
    const p = ready('qi', 0, 'qingshilin');
    p.realm.layer = 10;
    p.mapProgress.realms.qingshilin.exploration = 5;
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 0, 0];
    let index = -1;
    while (index < 0 && p.mapProgress.actionNonce < 200) {
      index = g.getExpeditionPaths(p, 'qingshilin')!.indexOf(path);
      if (index < 0) p.mapProgress.actionNonce++;
    }
    expect(index).toBeGreaterThanOrEqual(0);
    expect(g.MAP_CONFIG.expedition.paths[path].battleBp).toBe(10000);
    deepFreeze(p);
    for (let k = 1; k <= 32; k++) {
      const key = {keyLow: k, keyHigh: 73};
      const r = g.exploreSecretRealm(p, 'qingshilin', key, index);
      expect(r.ok).toBe(true);
      expect(r.detail?.kind).toBe('battle');
      expect(r.detail?.domination).toBeUndefined();
      expect(r.detail?.battles).toHaveLength(1);
      expect(g.replayAction(p, {kind: 'map', command: {type: 'explore', realmId: 'qingshilin', path: index}}, key)).toEqual(r);
      if (r.detail!.battles[0].report.winner === 'player') {
        expect(r.nextState.mapProgress.realms.qingshilin.exploration).toBe(6);
      } else {
        expect(r.detail?.reward).toEqual({spiritStones: 0, items: []});
        expect(r.nextState.mapProgress.realms.qingshilin.exploration).toBe(0);
      }
      expect(g.validPlayerSaveState(r.nextState)).toBe(true);
    }
  });

  it('调息只恢复状态，既不跨轮，也不刷新机缘限额或发放奖励', () => {
    const p = ready('qi', 0, 'qingshilin');
    p.mapProgress.realms.qingshilin.exploration = 8;
    p.mapProgress.realms.qingshilin.condition = {healthBp: 2000, spiritBp: 3000};
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 0, 0];
    p.mapProgress.realms.qingshilin.restSteps = [9,13,24];
    deepFreeze(p);
    const path = g.getExpeditionPaths(p,'qingshilin')!.indexOf('rest');
    const r = g.exploreSecretRealm(p, 'qingshilin', seed, path);
    expect(r.ok).toBe(true);
    expect(r.detail?.kind).toBe('rest');
    expect(r.detail?.reward).toEqual({spiritStones: 0, items: []});
    expect(r.nextState.mapProgress.realms.qingshilin).toMatchObject({
      exploration: 8, condition: {healthBp: 7000, spiritBp: 8000}, encountersByStage: [2, 0, 0],
    });
    expect(g.getExpeditionStep(r.nextState, 'qingshilin')?.step).toBe(9);
    expect(g.replayAction(p, {kind: 'map', command: {type: 'explore', realmId: 'qingshilin', path}}, seed)).toEqual(r);
  });
});
