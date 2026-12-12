import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  clonePlayerState,
  applyDailyStaminaReset,
  getRealmConfig,
  getItemConfig,
  exploreSecretRealm,
  resolveSecretEncounter,
  retreatExpedition,
  getExpeditionPaths,
  validMapState,
  unitsToMicros,
  SECRET_REALMS,
  type PlayerState,
} from '../index';
import { deepFreeze } from './deepFreeze';

const seed = { keyLow: 1, keyHigh: 2 };
const qing = SECRET_REALMS[0];
function ready() {
  const s = createInitialPlayerState();
  s.realm.realmId = 'yuanying';
  s.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  s.mapProgress.currentMapNodeId = 'qingshilin';
  s.resources.spiritStone = unitsToMicros(1000);
  return applyDailyStaminaReset(s, 100);
}
/** 选奇遇路口走一步（必要时换 nonce 找到奇遇路口）。 */
function takeEncounter(state: PlayerState) {
  const s = clonePlayerState(state);
  for (let i = 0; i < 200; i++) {
    const index = getExpeditionPaths(s, 'qingshilin')!.indexOf('encounter');
    if (index >= 0) return exploreSecretRealm(s, 'qingshilin', seed, index);
    s.mapProgress.actionNonce++;
  }
  throw new Error('no encounter path');
}
function pending(state: PlayerState, encounterId: string) {
  const s = clonePlayerState(state);
  s.mapProgress.actionNonce = Math.max(1, s.mapProgress.actionNonce);
  s.mapProgress.pendingSecretEncounter = { instanceId: s.mapProgress.actionNonce, realmId: 'qingshilin', encounterId };
  return s;
}

describe('E4 奇遇配置', () => {
  it.each(SECRET_REALMS)('$name：四个普通奇遇、一条三节奇遇链，每节恰有一项接续', (cfg) => {
    expect(cfg.encounters).toHaveLength(4);
    expect(cfg.encounters.some((e) => e.choices.some((c) => c.cost?.healthBp))).toBe(true);
    expect(cfg.encounters.some((e) => e.choices.some((c) => c.cost?.spiritStones))).toBe(true);
    expect(cfg.chain.nodes.map((n) => n.choices.filter((c) => c.advance).length)).toEqual([1, 1, 1]);
    expect(cfg.chain.reward.items.some((i) => getItemConfig(i.itemId)?.category === 'equipment')).toBe(true);
  });
});

describe('E4 奇遇链', () => {
  it('外围段最后一个岔路保底奇遇链，选奇遇即遇第一节', () => {
    const s = ready();
    s.mapProgress.realms.qingshilin.exploration = 8;
    for (let n = 0; n < 200; n++) {
      s.mapProgress.actionNonce = n;
      expect(getExpeditionPaths(s, 'qingshilin')).toContain('encounter');
    }
    const r = takeEncounter(ready());
    expect(r.nextState.mapProgress.pendingSecretEncounter?.encounterId).toBe('chain_1');
  });

  it('三节依次接续：腹地第二节扣气血、深处第三节扣灵石，走完发链奖励', () => {
    let s = ready();
    s = resolveSecretEncounter(takeEncounter(s).nextState, 0, seed).nextState;
    expect(s.mapProgress.realms.qingshilin.chain).toEqual({ step: 1 });
    // 外围内不再出第一节，换成普通奇遇。
    expect(takeEncounter(s).nextState.mapProgress.pendingSecretEncounter?.encounterId).not.toMatch(/^chain_/);

    s.mapProgress.realms.qingshilin.exploration = 11;
    const second = takeEncounter(s);
    expect(second.nextState.mapProgress.pendingSecretEncounter?.encounterId).toBe('chain_2');
    const weak = clonePlayerState(second.nextState);
    weak.mapProgress.realms.qingshilin.condition = { healthBp: 2000, spiritBp: 10000 };
    expect(resolveSecretEncounter(weak, 0, seed)).toMatchObject({ ok: false, reason: 'insufficient_health' });
    const paid = resolveSecretEncounter(second.nextState, 0, seed);
    expect(paid.ok).toBe(true);
    expect(paid.nextState.mapProgress.realms.qingshilin.condition).toEqual({ healthBp: 8000, spiritBp: 10000 });
    expect(paid.detail?.chain).toEqual({ step: 2 });
    s = paid.nextState;

    s.mapProgress.realms.qingshilin.exploration = 22;
    const third = takeEncounter(s);
    expect(third.nextState.mapProgress.pendingSecretEncounter?.encounterId).toBe('chain_3');
    const poor = clonePlayerState(third.nextState);
    poor.resources.spiritStone = unitsToMicros(29);
    expect(resolveSecretEncounter(poor, 0, seed)).toMatchObject({ ok: false, reason: 'insufficient_currency', nextState: poor });
    const before = third.nextState;
    deepFreeze(before);
    const done = resolveSecretEncounter(before, 0, seed);
    expect(done.ok).toBe(true);
    expect(done.detail?.chain).toEqual({ step: 3, completed: true });
    expect(done.detail?.reward).toEqual(qing.chain.reward);
    expect(done.nextState.resources.spiritStone).toBe(
      before.resources.spiritStone - unitsToMicros(30) + unitsToMicros(qing.chain.reward.spiritStones),
    );
    expect(done.nextState.inventory.some((i) => i.itemId === 'starter_1_weapon')).toBe(true);
    expect(done.nextState.mapProgress.realms.qingshilin.chain).toEqual({ step: 3 });
    expect(validMapState(done.nextState)).toBe(true);
    // 走完后不再强塞奇遇，奇遇路口给普通奇遇。
    expect(takeEncounter(done.nextState).nextState.mapProgress.pendingSecretEncounter?.encounterId).not.toMatch(/^chain_/);
  });

  it('选了结项则此链不再出现，回城、战败都不重置链进度', () => {
    const s = ready();
    const closed = resolveSecretEncounter(takeEncounter(s).nextState, 1, seed);
    expect(closed.detail?.chain).toEqual({ step: 0, closed: true });
    expect(closed.detail?.reward).toEqual(qing.chain.nodes[0].choices[1].reward);
    const after = closed.nextState;
    after.mapProgress.realms.qingshilin.exploration = 20;
    expect(takeEncounter(after).nextState.mapProgress.pendingSecretEncounter?.encounterId).not.toMatch(/^chain_/);
    const back = retreatExpedition(after, 'qingshilin');
    expect(back.nextState.mapProgress.realms.qingshilin.chain).toEqual({ step: 0, closed: true });
  });
});

describe('E4 普通奇遇', () => {
  it('同段至多两个普通奇遇且不重复；回城清空去重记录但保留已用次数', () => {
    let s = ready();
    s.mapProgress.realms.qingshilin.chain = { step: 0, closed: true };
    s.mapProgress.realms.qingshilin.exploration = 12;
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const r = takeEncounter(s);
      ids.push(r.nextState.mapProgress.pendingSecretEncounter!.encounterId);
      s = resolveSecretEncounter(r.nextState, 1, seed).nextState;
    }
    expect(new Set(ids).size).toBe(2);
    expect(s.mapProgress.realms.qingshilin.seenEncounters).toHaveLength(2);
    expect(getExpeditionPaths(s, 'qingshilin')).not.toContain('encounter');
    const back = retreatExpedition(s, 'qingshilin');
    expect(back.nextState.mapProgress.realms.qingshilin.seenEncounters).toBeUndefined();
    expect(back.nextState.mapProgress.realms.qingshilin.encountersByStage).toEqual([0, 2, 0]);
    expect(getExpeditionPaths(back.nextState, 'qingshilin')).not.toContain('encounter');
  });

  it('代价型奇遇：破阵扣 15% 气血，入阵扣灵石；付不起时拒绝且不改状态', () => {
    const s = ready();
    s.mapProgress.realms.qingshilin.exploration = 3;
    const trap = resolveSecretEncounter(pending(s, 'trapped_beast'), 0, seed);
    expect(trap.nextState.mapProgress.realms.qingshilin.condition).toEqual({ healthBp: 8500, spiritBp: 10000 });
    expect(trap.detail?.reward.items).toEqual([{ itemId: 'jingpo_1', quantity: 2 }]);
    const toll = resolveSecretEncounter(pending(s, 'array_toll'), 0, seed);
    expect(toll.nextState.resources.spiritStone).toBe(s.resources.spiritStone - unitsToMicros(20));
    const broke = pending(s, 'array_toll');
    broke.resources.spiritStone = unitsToMicros(19);
    deepFreeze(broke);
    expect(resolveSecretEncounter(broke, 0, seed)).toMatchObject({ ok: false, reason: 'insufficient_currency', nextState: broke });
    expect(resolveSecretEncounter(broke, 1, seed).ok).toBe(true);
  });

  it('存档校验：未知奇遇记录、非法链进度一律拒绝', () => {
    const s = ready();
    const check = (patch: (p: PlayerState) => void) => {
      const p = clonePlayerState(s);
      patch(p);
      return validMapState(p);
    };
    expect(check((p) => { p.mapProgress.realms.qingshilin.seenEncounters = ['herbalist']; })).toBe(true);
    expect(check((p) => { p.mapProgress.realms.qingshilin.seenEncounters = ['chain_1']; })).toBe(false);
    expect(check((p) => { p.mapProgress.realms.qingshilin.seenEncounters = ['herbalist', 'herbalist']; })).toBe(false);
    expect(check((p) => { p.mapProgress.realms.qingshilin.chain = { step: 2 }; })).toBe(true);
    for (const chain of [{ step: 4 }, { step: -1 }, { step: 3, closed: true }, { step: 1, closed: false }, { step: 1, extra: 1 }])
      expect(check((p) => { (p.mapProgress.realms.qingshilin as { chain?: unknown }).chain = chain; })).toBe(false);
    expect(check((p) => { p.mapProgress.actionNonce = 1; p.mapProgress.pendingSecretEncounter = { instanceId: 1, realmId: 'qingshilin', encounterId: 'chain_2' }; p.mapProgress.realms.qingshilin.exploration = 1; })).toBe(true);
  });
});
