import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  clonePlayerState,
  applyDailyStaminaReset,
  getRealmConfig,
  exploreSecretRealm,
  retreatExpedition,
  getExpeditionPaths,
  getExpeditionStep,
  getExpeditionGuardian,
  getExpeditionCheckpoint,
  getExpeditionCondition,
  validMapState,
  sweepSecretRealm, addItem,
  clientActionSchema,
  MAP_CONFIG,
  type ExpeditionPath,
  type PlayerState,
  type RealmId,
} from '../index';
import { replayAction } from '../engine/replayAction';
import { deepFreeze } from './deepFreeze';

const seed = { keyLow: 1, keyHigh: 2 };
function ready(realmId: RealmId = 'yuanying') {
  const s = createInitialPlayerState();
  s.realm.realmId = realmId;
  s.lifespan.base = getRealmConfig(realmId).baseLifespan;
  s.mapProgress.currentMapNodeId = 'qingshilin';
  return addItem(applyDailyStaminaReset(s,100),'map_token',6).nextState;
}
/** 找到第一个含指定路口的 nonce，返回该路口序号。 */
function atPath(state: PlayerState, path: ExpeditionPath) {
  const end = state.mapProgress.actionNonce + 200;
  for (let n = state.mapProgress.actionNonce; n < end; n++) {
    state.mapProgress.actionNonce = n;
    const index = getExpeditionPaths(state, 'qingshilin')!.indexOf(path);
    if (index >= 0) return index;
  }
  throw new Error('path not found');
}

describe('三段结构与路口', () => {
  it('段首存档点与段末关卡', () => {
    expect([0, 1, 9, 10, 11, 19, 20, 29, 30].map(getExpeditionCheckpoint)).toEqual([
      0, 0, 0, 10, 10, 10, 20, 20, 20,
    ]);
    const s = ready();
    const at = (e: number) => {
      s.mapProgress.realms.qingshilin.exploration = e;
      return getExpeditionStep(s, 'qingshilin');
    };
    expect(at(0)).toEqual({ step: 1, guardian: null });
    expect(at(9)).toEqual({ step: 10, guardian: 'elite' });
    expect(at(19)).toEqual({ step: 20, guardian: 'elite' });
    expect(at(29)).toEqual({ step: 30, guardian: 'boss' });
    // 停在30 未胜守关：下一步仍是守关。
    expect(at(30)).toEqual({ step: 30, guardian: 'boss' });
    s.mapProgress.realms.qingshilin.bossDefeated = true;
    expect(getExpeditionStep(s, 'qingshilin')).toBeNull();
    expect(getExpeditionPaths(s, 'qingshilin')).toBeNull();
  });

  it('路口只由公开信息决定：三个不重复；段末战没有路口', () => {
    const s = ready();
    for (let n = 0; n < 500; n++) {
      s.mapProgress.actionNonce = n;
      const paths = getExpeditionPaths(s, 'qingshilin')!;
      expect(paths).toHaveLength(3);
      expect(new Set(paths).size).toBe(3);
      expect(paths).not.toContain('rest');
    }
    s.mapProgress.realms.qingshilin.exploration = 9;
    expect(getExpeditionPaths(s, 'qingshilin')).toBeNull();
  });

  it('每段一个固定歇脚点，与气血无关，错过或调息后不能靠回城重刷', () => {
    const p = ready();
    const paths = getExpeditionPaths(p,'qingshilin')!;
    const s = exploreSecretRealm(p,'qingshilin',seed,paths.findIndex(x=>x!=='encounter')).nextState;
    const progress = s.mapProgress.realms.qingshilin;
    const steps = progress.restSteps!;
    expect(steps).toHaveLength(3);
    expect(steps.map(n=>Math.floor(n/10))).toEqual([0,1,2]);
    for (let n=1;n<=30;n++) {
      progress.exploration=n-1;
      delete progress.condition;
      const full = getExpeditionPaths(s,'qingshilin');
      progress.condition={healthBp:1,spiritBp:1};
      expect(getExpeditionPaths(s,'qingshilin')).toEqual(full);
      expect(full?.includes('rest') ?? false).toBe(steps.includes(n));
    }
    progress.exploration=steps[0]-1;
    delete progress.condition;
    const pick = getExpeditionPaths(s,'qingshilin')!.findIndex(x=>x!=='rest'&&x!=='encounter');
    const missed = exploreSecretRealm(s,'qingshilin',seed,pick);
    expect(missed.ok).toBe(true);
    const back = retreatExpedition(missed.nextState,'qingshilin');
    expect(back.ok).toBe(true);
    expect(back.nextState.mapProgress.realms.qingshilin.restSteps).toEqual(steps.slice(1));
  });

  it('普通步必须选路口，段末战不可选路口，越界拒绝且不改状态', () => {
    const s = ready();
    deepFreeze(s);
    for (const path of [undefined, -1, 3, 1.5, NaN])
      expect(exploreSecretRealm(s, 'qingshilin', seed, path)).toMatchObject({
        ok: false,
        reason: 'expedition_path_required',
        nextState: s,
      });
    const gate = clonePlayerState(s);
    gate.mapProgress.realms.qingshilin.exploration = 9;
    expect(exploreSecretRealm(gate, 'qingshilin', seed, 0).reason).toBe('expedition_path_invalid');
    const cleared = clonePlayerState(s);
    cleared.mapProgress.realms.qingshilin = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
    expect(exploreSecretRealm(cleared, 'qingshilin', seed, 0).reason).toBe('realm_cleared');
  });
});

describe('磨损、歇脚、回城与战败', () => {
  it('普通战斗后余量写回存档，下一战以残余气血开打', () => {
    const s = ready('qi');
    const index = atPath(s, 'beastDen');
    let hurt: ReturnType<typeof exploreSecretRealm> | undefined;
    for (let i = 0; i < 200 && !hurt; i++) {
      const r = exploreSecretRealm(s, 'qingshilin', { keyLow: i, keyHigh: 3 }, index);
      if (r.ok && r.detail.battles[0]?.report.winner === 'player' && r.nextState.mapProgress.realms.qingshilin.condition)
        hurt = r;
    }
    expect(hurt).toBeDefined();
    const worn = hurt!.nextState.mapProgress.realms.qingshilin.condition!;
    expect(worn.healthBp).toBeGreaterThanOrEqual(1);
    expect(worn.healthBp <= 10000 && worn.spiritBp <= 10000).toBe(true);
    expect(validMapState(hurt!.nextState)).toBe(true);
    // 下一场战斗开场时玩家气血按比例折算。
    const next = clonePlayerState(hurt!.nextState),
      nextIndex = atPath(next, 'beastDen');
    const r = exploreSecretRealm(next, 'qingshilin', { keyLow: 7, keyHigh: 3 }, nextIndex);
    const first = r.detail!.battles[0].report.logs[0].player;
    expect(first.health).toBe(Math.max(1, Math.floor((first.maxHealth * worn.healthBp) / 10000)));
  });

  it('歇脚不推进轮数，回复 50% 气血与灵力，封顶 100% 后清除磨损记录', () => {
    expect(MAP_CONFIG.expedition.restRecoverBp).toBe(5000);
    const s = ready();
    s.mapProgress.realms.qingshilin.exploration = 5;
    s.mapProgress.realms.qingshilin.chain = { step: 0, closed: true };
    s.mapProgress.realms.qingshilin.condition = { healthBp: 3000, spiritBp: 7000 };
    s.mapProgress.realms.qingshilin.restSteps = [6,15,23];
    const index = getExpeditionPaths(s,'qingshilin')!.indexOf('rest');
    const r = exploreSecretRealm(s, 'qingshilin', seed, index);
    expect(r.ok).toBe(true);
    expect(r.detail).toMatchObject({ kind: 'rest', path: 'rest', staminaSpent: 1 });
    expect(r.nextState.mapProgress.realms.qingshilin).toMatchObject({
      exploration: 5,
      condition: { healthBp: 8000, spiritBp: 10000 },
    });
    expect(getExpeditionPaths(r.nextState,'qingshilin')).not.toContain('rest');
    const top = clonePlayerState(s);
    top.mapProgress.realms.qingshilin.condition = { healthBp: 7000, spiritBp: 9000 };
    const again = exploreSecretRealm(top, 'qingshilin', seed, index);
    expect(again.detail?.kind).toBe('rest');
    expect(again.nextState.mapProgress.realms.qingshilin.condition).toBeUndefined();
  });

  it('回城调息退回段首、状态回满、不耗精力；段首、已通关、奇遇待决时拒绝', () => {
    const s = ready();
    s.mapProgress.realms.qingshilin.exploration = 14;
    s.mapProgress.realms.qingshilin.claimedMilestones = [10];
    s.mapProgress.realms.qingshilin.condition = { healthBp: 2000, spiritBp: 500 };
    deepFreeze(s);
    const r = retreatExpedition(s, 'qingshilin');
    expect(r.ok).toBe(true);
    expect(r.detail).toMatchObject({ kind: 'retreat', setback: { toExploration: 10 } });
    expect(r.nextState.mapProgress.realms.qingshilin).toEqual({
      exploration: 10,
      claimedMilestones: [10],
      bossDefeated: false,
      encountersByStage: [0, 0, 0],
    });
    expect(r.nextState.stamina).toEqual(s.stamina);
    expect(r.nextState.mapProgress.actionNonce).toBe(s.mapProgress.actionNonce);
    expect(retreatExpedition(r.nextState, 'qingshilin').reason).toBe('expedition_at_checkpoint');
    const cleared = clonePlayerState(s);
    cleared.mapProgress.realms.qingshilin = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
    expect(retreatExpedition(cleared, 'qingshilin').reason).toBe('realm_cleared');
    const pending = clonePlayerState(s);
    pending.mapProgress.pendingSecretEncounter = { instanceId: 0, realmId: 'qingshilin', encounterId: 'herbalist' };
    pending.mapProgress.actionNonce = 1;
    pending.mapProgress.pendingSecretEncounter.instanceId = 1;
    expect(retreatExpedition(pending, 'qingshilin').reason).toBe('secret_encounter_pending');
    const away = clonePlayerState(s);
    away.mapProgress.currentMapNodeId = 'tianchuan_city';
    expect(retreatExpedition(away, 'qingshilin').reason).toBe('map_travel_required');
  });

  it('段末精英：小怪加强带一名随从，胜利进入新段并回满；战败退回段首', () => {
    const s = ready('qi');
    s.realm.layer=10;
    s.mapProgress.realms.qingshilin.exploration = 9;
    s.mapProgress.realms.qingshilin.condition = { healthBp: 9000, spiritBp: 9000 };
    const r = exploreSecretRealm(s, 'qingshilin', seed);
    expect(r.detail?.kind).toBe('elite');
    expect(r.detail?.path).toBeUndefined();
    const foes = r.detail!.battles[0].report.roster!.filter((u) => u.side === 'enemy');
    expect(foes).toHaveLength(2);
    expect(foes[0].name).toBe(`${getExpeditionGuardian(s, 'qingshilin')!.leader.name}·精英`);
    expect(r.detail!.battles[0].report.winner).toBe('player');
    expect(r.nextState.mapProgress.realms.qingshilin.exploration).toBe(10);
    expect(r.nextState.mapProgress.realms.qingshilin.condition).toBeUndefined();
    // 第 30 步精英由第二只小怪领头。
    const second = clonePlayerState(s);
    second.mapProgress.realms.qingshilin.exploration = 19;
    const r2 = exploreSecretRealm(second, 'qingshilin', seed);
    expect(r2.detail!.battles[0].report.roster!.find((u) => u.side === 'enemy')!.name).toBe(`${getExpeditionGuardian(second, 'qingshilin')!.leader.name}·精英`);

    const weak = ready('qi');
    weak.age = weak.lifespan.base;
    weak.mapProgress.realms.qingshilin.exploration = 19;
    weak.mapProgress.realms.qingshilin.claimedMilestones = [10];
    const lost = exploreSecretRealm(weak, 'qingshilin', seed);
    expect(lost.detail!.battles[0].report.winner).not.toBe('player');
    expect(lost.detail?.setback).toEqual({ toExploration: 10 });
    expect(lost.nextState.mapProgress.realms.qingshilin.exploration).toBe(10);
    expect(lost.nextState.injury.active).toBe(true);
    expect(lost.nextState.resources.spiritStone).toBe(weak.resources.spiritStone);
    expect(validMapState(lost.nextState)).toBe(true);
  });

  it('停在30未胜守关：战败退回20', () => {
    const weak = ready('qi');
    weak.age = weak.lifespan.base;
    weak.mapProgress.realms.qingshilin.exploration = 30;
    const r = exploreSecretRealm(weak, 'qingshilin', seed);
    expect(r.detail?.kind).toBe('boss');
    expect(r.nextState.mapProgress.realms.qingshilin.exploration).toBe(20);
    expect(retreatExpedition(weak, 'qingshilin').nextState.mapProgress.realms.qingshilin.exploration).toBe(20);
  });
});

describe('路口收益倾向', () => {
  function tally(path: ExpeditionPath, runs = 400) {
    const s = ready('qi');
    s.realm.layer=10;
    const index = atPath(s, path);
    deepFreeze(s);
    const sum = { stones: 0, herb: 0, beast: 0, gear: 0, battles: 0 };
    for (let i = 0; i < runs; i++) {
      const r = exploreSecretRealm(s, 'qingshilin', { keyLow: i, keyHigh: 11 }, index);
      expect(r.ok).toBe(true);
      sum.stones += r.detail!.reward.spiritStones;
      if (r.detail!.battles.length) sum.battles++;
      for (const { itemId, quantity } of r.detail!.reward.items) {
        if (/^(lingcao|jingpo)_/.test(itemId)) sum.herb += quantity;
        else if (/^(yaogu|yaodan|yaorou)_/.test(itemId)) sum.beast += quantity;
        else if (itemId.startsWith('starter_')) sum.gear += quantity;
      }
    }
    return sum;
  }
  it('妖兽巢与灵草坡均必战，胜后分别偏妖材和灵草；险地灵石约翻倍', () => {
    const den = tally('beastDen'), herb = tally('herbSlope'), peril = tally('perilous');
    expect(den.battles).toBe(400);
    expect(peril.battles).toBe(400);
    expect(herb.battles).toBe(400);
    expect(den.beast).toBeGreaterThan(herb.beast);
    expect(herb.herb).toBeGreaterThan(den.herb);
    expect(peril.stones).toBeGreaterThan(den.stones * 1.7);
    expect(peril.gear).toBeGreaterThan(den.gear);
  });
  it('扫荡仍按原掉落表，不受路口规则影响', () => {
    const s = ready();
    s.mapProgress.realms.qingshilin = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
    const r = sweepSecretRealm(s, 'qingshilin', 1, seed);
    const cfg = MAP_CONFIG.realms[0].drops;
    expect(r.detail!.reward.spiritStones).toBeGreaterThanOrEqual(cfg.spiritStoneMin);
    expect(r.detail!.reward.spiritStones).toBeLessThanOrEqual(cfg.spiritStoneMax);
  });
});

describe('存档校验与同步协议', () => {
  it('磨损记录只能出现在未通关秘境，取值必须合法', () => {
    const s = ready();
    expect(getExpeditionCondition(s, 'qingshilin')).toEqual({ healthBp: 10000, spiritBp: 10000 });
    const bad = (condition: unknown, cleared = false) => {
      const p = clonePlayerState(s);
      p.mapProgress.realms.qingshilin = cleared
        ? { exploration: 30, bossDefeated: true, claimedMilestones: [] }
        : { ...p.mapProgress.realms.qingshilin, exploration: 3 };
      (p.mapProgress.realms.qingshilin as { condition?: unknown }).condition = condition;
      return validMapState(p);
    };
    expect(bad({ healthBp: 5000, spiritBp: 0 })).toBe(true);
    for (const c of [
      { healthBp: 0, spiritBp: 10 },
      { healthBp: 10001, spiritBp: 10 },
      { healthBp: 10000, spiritBp: 10000 },
      { healthBp: 5000 },
      { healthBp: 5000, spiritBp: 1.5 },
      { healthBp: 5000, spiritBp: 5, extra: 1 },
      null,
    ])
      expect(bad(c)).toBe(false);
    expect(bad({ healthBp: 5000, spiritBp: 5000 }, true)).toBe(false);
  });

  it('同步协议：探索带路口序号 0–2，回城只带秘境；重放与本地结算一致', () => {
    const parse = (command: unknown) => clientActionSchema.safeParse({ kind: 'map', command }).success;
    expect(parse({ type: 'explore', realmId: 'qingshilin' })).toBe(true);
    expect(parse({ type: 'explore', realmId: 'qingshilin', path: 2 })).toBe(true);
    expect(parse({ type: 'explore', realmId: 'qingshilin', path: 3 })).toBe(false);
    expect(parse({ type: 'explore', realmId: 'qingshilin', path: -1 })).toBe(false);
    expect(parse({ type: 'retreat', realmId: 'qingshilin' })).toBe(true);
    expect(parse({ type: 'retreat', realmId: 'qingshilin', exploration: 0 })).toBe(false);
    const s = ready();
    const replayed = replayAction(s, { kind: 'map', command: { type: 'explore', realmId: 'qingshilin', path: 1 } }, seed);
    expect(replayed).toEqual(exploreSecretRealm(s, 'qingshilin', seed, 1));
    s.mapProgress.realms.qingshilin.exploration = 4;
    const back = replayAction(s, { kind: 'map', command: { type: 'retreat', realmId: 'qingshilin' } }, seed);
    expect(back.ok).toBe(true);
    expect(back.nextState.mapProgress.realms.qingshilin.exploration).toBe(0);
  });
});


describe('九路线轮换与博弈权威结算', () => {
  it('普通路口九种均可出现，允许三条高险且无重复；同状态不刷新牌', () => {
    const s = ready();
    s.mapProgress.realms.qingshilin.exploration = 5;
    s.mapProgress.realms.qingshilin.chain = { step: 0, closed: true };
    const seen = new Set<string>();
    let high = 0, battles = 0;
    for (let n = 0; n < 500; n++) {
      s.mapProgress.actionNonce = n;
      const paths = getExpeditionPaths(s, 'qingshilin')!;
      expect(paths).toEqual(getExpeditionPaths(structuredClone(s), 'qingshilin'));
      expect(new Set(paths).size).toBe(3);
      if (paths.every(path=>['perilous','beastKing','swordArray'].includes(path))) high++;
      if (!paths.includes('encounter')) battles++;
      paths.forEach(p => seen.add(p));
    }
    expect(high).toBeGreaterThan(0);
    expect(battles).toBeGreaterThan(400);
    for (const id of Object.keys(MAP_CONFIG.expedition.paths)) expect(seen.has(id)).toBe(true);
  });
  it.each(['lostCache', 'mistMarsh', 'sealedShrine'] as const)('%s：每次均战斗，丰收只改变胜后奖励；同种子确定、只扣一次精力', path => {
    const s = ready();
    s.mapProgress.realms.qingshilin.exploration = 5;
    s.mapProgress.realms.qingshilin.chain = { step: 0, closed: true };
    const index = atPath(s, path), outcomes = new Set<string>();
    for (let k = 1; k <= 120; k++) {
      const seed = { keyLow: k, keyHigh: 73 };
      const r = exploreSecretRealm(s, 'qingshilin', seed, index);
      expect(r.ok).toBe(true);
      expect(r).toEqual(exploreSecretRealm(s, 'qingshilin', seed, index));
      expect(r.nextState.stamina.current).toBe(s.stamina.current - 1);
      expect(r.nextState.mapProgress.actionNonce).toBe(s.mapProgress.actionNonce + 1);
      expect(r.detail!.kind).toBe('battle');
      outcomes.add(r.detail!.reward.spiritStones > 60 ? 'jackpot' : 'small');
      expect(Number.isSafeInteger(r.detail!.reward.spiritStones)).toBe(true);
    }
    expect([...outcomes].sort()).toEqual(['jackpot', 'small']);
  });
});
