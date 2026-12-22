import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  clonePlayerState,
  createInitialMapProgress,
  createInitialStaminaState,
  applyDailyStaminaReset,
  consumeStamina,
  getMapDayKey,
  MAP_CONFIG,
  SECRET_REALMS,
  MAX_MAP_ACTION_NONCE,
  validateMapFile,
  validMapState,
  exploreSecretRealm,
  travelToNode,
  getRealmNodeStatus,
  getVisibleRealmNodes,
  migrateMapProgress,
  resolveSecretEncounter,
  claimMilestoneChest,
  FORGING, mapSandItems, getSweepBonus, PROGRESSION, countUnlockedItem, autoRunSecretRealm,
  sweepSecretRealm,
  moveMudRoom,
  getDailyWanderer,
  claimWandererGift,
  buyCityItem,
  buyWandererTrade,
  appeaseCitySect,
  addItem,
  unitsToMicros,
  getRealmConfig,
  type MapConfig,
  type PlayerState,
  type RealmId,
  type SecretRealmId,
  getExpeditionPaths,
} from '../index';
import { deepFreeze } from './deepFreeze';
const seed = { keyLow: 1, keyHigh: 2 };
function ready(realmId: RealmId = 'yuanying') {
  const s = createInitialPlayerState();
  s.realm.realmId = realmId;
  s.lifespan.base = getRealmConfig(realmId).baseLifespan;
  if (realmId !== 'mortal') s.mapProgress.currentMapNodeId = 'qingshilin';
  return addItem(applyDailyStaminaReset(s,100),'map_token',6).nextState;
}
/** 测试用种子，可附带路口序号；未附带时普通步默认走第一个路口，段末战不传。 */
type Key = { keyLow: number; keyHigh: number; path?: number };
function explore(state: PlayerState, realm: string, key: Key) {
  const paths = getExpeditionPaths(state, realm as SecretRealmId);
  return exploreSecretRealm(state, realm, key, paths ? (key.path ?? 0) : undefined);
}
function firstEncounter(s: PlayerState) {
  for (let i=0;i<200;i++) {
    s.mapProgress.actionNonce=i;
    if (getExpeditionPaths(s,'qingshilin')!.includes('encounter')) return i;
  }
  throw Error('no encounter');
}
function findSeed(
  state: PlayerState,
  kind: string,
  realm = 'qingshilin',
  accept: (r: ReturnType<typeof explore>) => boolean = () => true,
): Key {
  for (let i = 0; i < 300; i++)
    for (const path of [0, 1, 2]) {
      const key = { keyLow: i, keyHigh: 2, path },
        r = explore(state, realm, key);
      if (r.ok && r.detail.kind === kind && accept(r)) return key;
    }
  throw new Error('kind not found');
}
describe('精力、日历与储蓄壶', () => {
  it('首日只锚定，同日/倒退幂等；逐日结余70%取整，优先扣当日精力再扣储蓄', () => {
    const s = createInitialPlayerState();
    deepFreeze(s);
    let p = applyDailyStaminaReset(s, 100);
    expect(p.stamina.reserve).toBe(0);
    expect(s.stamina.lastResetDayKey).toBe(-1);
    expect(applyDailyStaminaReset(p, 100)).toBe(p);
    expect(applyDailyStaminaReset(p, 99)).toBe(p);
    p = consumeStamina(p, 3).nextState;
    p = applyDailyStaminaReset(p, 101);
    expect(p.stamina).toEqual({
      current: 100,
      dailyMax: 100,
      reserve: 67,
      reserveMax: 300,
      lastResetDayKey: 101,
    });
    const r = consumeStamina(p, 103);
    expect(r.ok).toBe(true);
    expect(r.nextState.stamina.current).toBe(0);
    expect(r.nextState.stamina.reserve).toBe(64);
    expect(consumeStamina(p, 168).nextState).toBe(p);
    expect(consumeStamina(p, -1).nextState).toBe(p);
    expect(consumeStamina(p, 0.5).ok).toBe(false);
  });
  it('跨多日与逐日结算一致，储蓄最多三天份（元婴 480 点），超长间隔不循环', () => {
    const s = ready();
    let split = s;
    for (let i = 101; i <= 110; i++) split = applyDailyStaminaReset(split, i);
    const once = applyDailyStaminaReset(s, 110);
    expect(split.stamina).toEqual(once.stamina);
    expect(once.stamina.reserve).toBe(480);
    expect(applyDailyStaminaReset(s, 0xffffffff).stamina.reserve).toBe(480);
    expect(() => applyDailyStaminaReset(s, NaN)).toThrow();
    expect(getMapDayKey(86400 - 28800 - 1)).toBe(0);
    expect(getMapDayKey(86400 - 28800)).toBe(1);
  });
});
describe('秘境三轨、守关、扫荡与原子收益', () => {
  it('十一关的名称和推荐境界按任务指定顺序递进', () => {
    expect(
      SECRET_REALMS.map(({ name, requiredRealm, requiredPeriod }) => [
        name,
        requiredRealm,
        requiredPeriod,
      ]),
    ).toEqual([
      ['青石林', 'qi', 0],
      ['白羽山', 'qi', 1],
      ['翠微寒潭', 'qi', 2],
      ['紫霄古栈', 'foundation', 0],
      ['幽篁剑冢', 'foundation', 1],
      ['赤焰丹谷', 'foundation', 2],
      ['魔音荒谷', 'jindan', 0],
      ['沉星古泽', 'jindan', 1],
      ['玄冥霜崖', 'jindan', 2],
      ['天阙遗墟', 'yuanying', 0],
      ['界渊古阵', 'yuanying', 1],
    ]);
  });
  it.each(SECRET_REALMS)('$name 双门槛、位置与 Boss 通关均由引擎校验', (cfg) => {
    const state = createInitialPlayerState();
    state.realm.realmId = cfg.requiredRealm;
    state.realm.periodIndex = cfg.requiredPeriod;
    const before = SECRET_REALMS.slice(0, cfg.order - 1);
    for (const previous of before)
      state.mapProgress.realms[previous.id] = {
        exploration: 30,
        bossDefeated: true,
        claimedMilestones: [],
      };
    const predecessor = before.at(-1);
    if (predecessor) {
      state.mapProgress.realms[predecessor.id].bossDefeated = false;
      expect(getRealmNodeStatus(state, cfg.id)).toBe('preview_locked');
      expect(travelToNode(state, cfg.id)).toMatchObject({ ok: false, nextState: state });
      expect(
        SECRET_REALMS[cfg.order] && getRealmNodeStatus(state, SECRET_REALMS[cfg.order].id),
      ).toBe(SECRET_REALMS[cfg.order] ? 'hidden' : undefined);
      state.mapProgress.realms[predecessor.id].bossDefeated = true;
    }
    const under = {
      ...state,
      realm: { ...state.realm, periodIndex: cfg.requiredPeriod - 1 },
    };
    expect(getRealmNodeStatus(under, cfg.id)).toBe('preview_locked');
    expect(travelToNode(under, cfg.id).ok).toBe(false);
    expect(getRealmNodeStatus(state, cfg.id)).toBe('unlocked');
    expect(explore(state, cfg.id, seed).reason).toBe('map_travel_required');
    deepFreeze(state);
    const arrival = travelToNode(state, cfg.id);
    expect(arrival.ok).toBe(true);
    expect(arrival.nextState.mapProgress.currentMapNodeId).toBe(cfg.id);
    expect(arrival.nextState.stamina).toEqual(state.stamina);
    expect(explore(arrival.nextState, cfg.id, seed).ok).toBe(true);
  });
  it('新玩家只显示首关预告，未知或远方节点拒绝前往', () => {
    const player = createInitialPlayerState();
    expect(getVisibleRealmNodes(player).map(({ id, status }) => [id, status])).toEqual([
      ['qingshilin', 'preview_locked'],
    ]);
    expect(getRealmNodeStatus(player, 'jieyuan')).toBe('hidden');
    expect(travelToNode(player, 'invalid').reason).toBe('unknown_map_node');
    expect(travelToNode(player, 'jieyuan').nextState).toBe(player);
  });
  it('迁移冻结旧档，保留已领宝箱和未决奇遇，新增关卡为空', () => {
    const legacy = createInitialPlayerState();
    legacy.mapProgress.realms.qingshilin = {
      exploration: 30,
      bossDefeated: true,
      claimedMilestones: [10, 20, 30],
    };
    legacy.mapProgress.actionNonce = 7;
    legacy.mapProgress.pendingSecretEncounter = {
      instanceId: 7,
      realmId: 'qingshilin',
      encounterId: 'forgotten_cache',
    };
    Reflect.deleteProperty(legacy.mapProgress, 'currentMapNodeId');
    for (const id of [
      'cuiweihantan',
      'youhuangjianzhong',
      'chiyandangu',
      'chenxingguze',
      'xuanmingshuangya',
      'tianqueyixu',
    ])
      Reflect.deleteProperty(legacy.mapProgress.realms, id);
    deepFreeze(legacy);
    const next = migrateMapProgress(legacy);
    expect(validMapState(next)).toBe(true);
    expect(migrateMapProgress(next)).toBe(next);
    expect(next.mapProgress.currentMapNodeId).toBe('tianchuan_city');
    expect(next.mapProgress.pendingSecretEncounter).toEqual(
      legacy.mapProgress.pendingSecretEncounter,
    );
    expect(next.mapProgress.realms.qingshilin.claimedMilestones).toEqual([10, 20, 30]);
    expect(next.mapProgress.realms.cuiweihantan).toEqual({
      exploration: 0,
      claimedMilestones: [],
      bossDefeated: false,
    });
  });
  it('冻结输入，同种子/同nonce结算完全一致；战斗和机缘可到达，合法动作nonce单调递增', () => {
    const s = ready();
    const nonce = firstEncounter(s);
    deepFreeze(s);
    for (const kind of ['battle', 'encounter']) {
      const key = findSeed(s, kind),
        a = explore(s, 'qingshilin', key),
        b = explore(s, 'qingshilin', key);
      expect(a).toEqual(b);
      expect(a.ok).toBe(true);
      expect(a.nextState.mapProgress.actionNonce).toBe(nonce+1);
      expect(s.mapProgress.actionNonce).toBe(nonce);
      expect(a.nextState.stamina.current).toBe(159);
      expect(a.nextState.mapProgress.realms.qingshilin.exploration).toBe(1);
      expect(validMapState(a.nextState)).toBe(true);
    }
  });
  it('秘境奇遇必须二选一且消费后不可重复，待处理时拦截新探索/扫荡', () => {
    const s = ready();
    firstEncounter(s);
    const r = explore(s, 'qingshilin', findSeed(s, 'encounter'));
    expect(r.ok).toBe(true);
    const p = r.nextState;
    deepFreeze(p);
    expect(explore(p, 'qingshilin', seed).reason).toBe(
      'secret_encounter_pending',
    );
    expect(resolveSecretEncounter(p, 2, seed).nextState).toBe(p);
    const a = resolveSecretEncounter(p, 0, seed),
      b = resolveSecretEncounter(p, 1, seed);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.nextState.mapProgress.pendingSecretEncounter).toBeNull();
    expect(a.detail?.reward).not.toEqual(b.detail?.reward);
    expect(resolveSecretEncounter(a.nextState, 0, seed).ok).toBe(false);
    expect(p.mapProgress.pendingSecretEncounter).not.toBeNull();
  });
  it('阶段宝箱门槛/重复领取/非法里程碑，最终宝箱必须击败Boss', () => {
    const s = ready();
    expect(claimMilestoneChest(s, 'qingshilin', 10).ok).toBe(false);
    s.mapProgress.realms.qingshilin.exploration = 20;
    for (const m of [10, 20]) {
      const r = claimMilestoneChest(s, 'qingshilin', m);
      expect(r.ok).toBe(true);
      expect(claimMilestoneChest(r.nextState, 'qingshilin', m).reason).toBe(
        'chest_already_claimed',
      );
      expect(s.mapProgress.realms.qingshilin.claimedMilestones).toEqual([]);
    }
    s.mapProgress.realms.qingshilin.exploration = 30;
    expect(claimMilestoneChest(s, 'qingshilin', 30).reason).toBe('milestone_locked');
    expect(claimMilestoneChest(s, 'qingshilin', 14).ok).toBe(false);
  });
  it('第30步守关；战败退回段首20，胜利后解锁宝箱与扫荡，不重复发守关奖励', () => {
    const s = ready();
    s.mapProgress.realms.qingshilin.exploration = 29;
    const r = explore(s, 'qingshilin', seed);
    expect(r.detail?.kind).toBe('boss');
    expect(r.detail?.domination).toBe(true);
    expect(r.detail?.battles).toEqual([]);
    // 守关首领与随从均带怪物库头像，首领为卷沙婆。
    expect(r.nextState.mapProgress.realms.qingshilin.bossDefeated).toBe(true);
    expect(claimMilestoneChest(r.nextState, 'qingshilin', 30).ok).toBe(true);
    const swept = sweepSecretRealm(r.nextState, 'qingshilin', 5, seed);
    expect(swept.ok).toBe(true);
    expect(r.detail?.reputationGained).toBe(10);
    expect(r.nextState.reputation).toBe(s.reputation+10);
    expect(swept.nextState.reputation).toBe(r.nextState.reputation);
    expect(swept.nextState.stamina.current).toBe(154);
    expect(swept.detail?.reward.spiritStones).toBeGreaterThanOrEqual(5 * SECRET_REALMS[0].drops.spiritStoneMin);
    expect(swept.nextState.mapProgress.actionNonce).toBe(6);
    const poor = ready('qi');
    poor.age = poor.lifespan.base;
    poor.mapProgress.realms.qingshilin.exploration = 29;
    const failed = explore(poor, 'qingshilin', seed);
    expect(failed.ok).toBe(true);
    expect(failed.detail?.setback).toEqual({ toExploration: 20 });
    expect(failed.nextState.mapProgress.realms.qingshilin).toMatchObject({
      exploration: 20,
      bossDefeated: false,
    });
    expect(failed.nextState.resources.spiritStone).toBe(poor.resources.spiritStone);
    expect(getExpeditionPaths(failed.nextState, 'qingshilin')).toHaveLength(3);
    expect(sweepSecretRealm(s, 'qingshilin', 1, seed).reason).toBe('sweep_not_unlocked');
  });
  it.each(SECRET_REALMS)('$name 每十次按副本品阶加发，五十次固定材料覆盖同阶全部单件配方', cfg => {
    const p = addItem(ready(), 'map_token', 44).nextState;
    p.realm.periodIndex = 3;
    p.mapProgress.currentMapNodeId = cfg.id;
    for (const r of Object.values(p.mapProgress.realms)) {
      r.exploration = MAP_CONFIG.explorationMax;
      r.bossDefeated = true;
    }
    const bonus = getSweepBonus(cfg);
    expect(bonus).toHaveLength(2);
    const total = PROGRESSION.mapSweepDailyLimit;
    const batches = total / PROGRESSION.sweepBonusInterval;
    expect(batches).toBe(5);
    const recipes = FORGING.recipes.filter(r => r.realmId === cfg.requiredRealm);
    expect(recipes).toHaveLength(cfg.requiredRealm === 'qi' ? 0 : 6);
    for (const recipe of recipes) {
      const materials = recipe.materials.filter(m => !m.itemId.startsWith('forge_'));
      expect(materials).toHaveLength(2);
      for (const m of materials) {
        const amount = bonus.find(item => item.itemId === m.itemId)!.quantity;
        expect(amount * batches).toBeGreaterThanOrEqual(m.quantity);
      }
    }
    deepFreeze(p);
    const batch = sweepSecretRealm(p, cfg.id, total, seed, true);
    expect(batch.ok, batch.reason).toBe(true);
    expect(countUnlockedItem(batch.nextState, 'map_token')).toBe(0);
    const sand=mapSandItems(cfg.id,cfg.requiredRealm).reduce((n,{itemId})=>n+countUnlockedItem(batch.nextState,itemId),0);
    expect(sand).toBeGreaterThanOrEqual(4*total);
    expect(sand).toBeLessThanOrEqual(8*total);
    for (const m of bonus)
      expect(countUnlockedItem(batch.nextState, m.itemId)).toBeGreaterThanOrEqual(m.quantity * batches);
    let split = p;
    for (const n of [9, 1, 17, 23]) split = sweepSecretRealm(split, cfg.id, n, seed, true).nextState;
    expect(split).toEqual(batch.nextState);
  });

  it('同种子只在整十次额外发放，自动历练与扫荡共用计数，跨日重置', () => {
    const p = ready();
    p.mapProgress.realms.qingshilin = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
    const near = clonePlayerState(p);
    near.mapProgress.dailySweepsByRealm = { qingshilin: 9 };
    const bonus = getSweepBonus(SECRET_REALMS[0]);
    for (const run of [
      (s: PlayerState) => sweepSecretRealm(s, 'qingshilin', 1, seed),
      (s: PlayerState) => autoRunSecretRealm(s, 'qingshilin', seed),
    ]) {
      const normal = run(p), tenth = run(near);
      expect(tenth.ok).toBe(true);
      expect(tenth.detail?.reward.spiritStones).toBe(normal.detail?.reward.spiritStones);
      for (const m of bonus) {
        const before = countUnlockedItem(normal.nextState, m.itemId);
        expect(countUnlockedItem(tenth.nextState, m.itemId)).toBe(before + m.quantity);
        expect(countUnlockedItem(run(applyDailyStaminaReset(near,101)).nextState, m.itemId)).toBe(before);
      }
    }
  });

  it('扫荡聚合与相同种子逐次扫荡状态一致，每轮消耗一点精力，不足或次数异常时整批拒绝', () => {
    const s = ready();
    s.mapProgress.realms.qingshilin = {
      exploration: 30,
      bossDefeated: true,
      claimedMilestones: [],
    };
    s.stamina.current = 2;
    s.stamina.reserve = 4;
    deepFreeze(s);
    const batch = sweepSecretRealm(s, 'qingshilin', 5, seed);
    let split = s;
    for (let i = 0; i < 5; i++)
      split = sweepSecretRealm(split, 'qingshilin', 1, seed).nextState;
    expect(batch.nextState).toEqual(split);
    expect(batch.ok).toBe(true);
    expect(batch.detail?.staminaSpent).toBe(5);
    expect(batch.nextState.stamina.current).toBe(0);
    expect(batch.nextState.stamina.reserve).toBe(1);
    const short = structuredClone(s);
    short.stamina.reserve = 2;
    const denied = sweepSecretRealm(short, 'qingshilin', 5, seed, true);
    expect(denied.reason).toBe('insufficient_stamina');
    expect(denied.nextState).toBe(short);
    expect(short.inventory).toEqual(s.inventory);
    for (const n of [0, -1, 1.5, 7, Infinity])
      expect(sweepSecretRealm(s, 'qingshilin', n, seed).nextState).toBe(s);
  });
  it('背包满/灵石溢出时不消耗精力、进度、nonce、奇遇或宝箱资格', () => {
    const s = addItem(ready(), 'gift_sword', 47).nextState;
    s.mapProgress.realms.qingshilin.exploration = 10;
    expect(claimMilestoneChest(s, 'qingshilin', 10).nextState).toBe(s);
    const probe = ready();
    probe.mapProgress.realms.qingshilin.exploration = 10;
    while (!getExpeditionPaths(probe, 'qingshilin')!.includes('herbSlope')) probe.mapProgress.actionNonce++;
    s.mapProgress.actionNonce = probe.mapProgress.actionNonce;
    const key = findSeed(probe, 'battle', 'qingshilin', (r) => r.detail!.reward.items.length > 0);
    expect(explore(s, 'qingshilin', key).nextState).toBe(s);
    s.resources.spiritStone = Number.MAX_SAFE_INTEGER;
    expect(explore(s, 'qingshilin', key).nextState).toBe(s);
    s.mapProgress.actionNonce = MAX_MAP_ACTION_NONCE;
    expect(explore(s, 'qingshilin', seed).reason).toBe('map_nonce_overflow');
    expect(explore(ready(), 'qingshilin', { keyLow: NaN, keyHigh: 2 }).ok).toBe(
      false,
    );
  });
});
describe('叛门截杀与商盟', () => {
  it('仇恨12%判定由种子确定，胜利额外声望与灵石，无仇恨同随机槽不触发截杀', () => {
    const s = ready();
    s.sect.sectRelations.qingyun = 'hostile';
    const key = findSeed(s, 'ambush'),
      r = explore(s, 'qingshilin', key);
    expect(r.ok).toBe(true);
    expect(r).toEqual(explore(s, 'qingshilin', key));
    expect(r.detail?.battles[0].sectId).toBe('qingyun');
    expect(r.detail?.battles[0].report.roster?.filter((u) => u.side === 'enemy').map((u) => u.portrait))
      .toEqual(['/assets/portraits/battle/enforcer_qingyun.webp', '/assets/portraits/battle/enforcer_qingyun.webp']);
    expect(r.detail?.reputationGained).toBe(5);
    expect(r.detail?.reward.spiritStones).toBeGreaterThanOrEqual(SECRET_REALMS[0].drops.spiritStoneMin + SECRET_REALMS[0].ambushBonus.spiritStones);
    const neutral = clonePlayerState(s);
    neutral.sect.sectRelations.qingyun = 'neutral';
    expect(explore(neutral, 'qingshilin', key).detail?.kind).not.toBe('ambush');
  });
  it.each([0, 22])('截杀战败不扣灵石，退回段首（自 %i 步起）并短暂负伤', (exploration) => {
    const s = ready('qi');
    s.age = s.lifespan.base;
    s.resources.spiritStone = unitsToMicros(100);
    s.sect.sectRelations.qingyun = 'hostile';
    s.mapProgress.realms.qingshilin.exploration = exploration;
    s.mapProgress.realms.qingshilin.condition = { healthBp: 8000, spiritBp: 9000 };
    const key = findSeed(s, 'ambush'),
      r = explore(s, 'qingshilin', key);
    expect(r.detail?.battles[0].report.winner).not.toBe('player');
    expect(r.nextState.resources.spiritStone).toBe(unitsToMicros(100));
    expect(r.nextState.mapProgress.realms.qingshilin.exploration).toBe(exploration < 10 ? 0 : exploration < 20 ? 10 : 20);
    expect(r.nextState.mapProgress.realms.qingshilin.condition).toBeUndefined();
    expect(r.nextState.injury.healAtAge).toBe(s.age + MAP_CONFIG.injuryYears);
    expect(validMapState(r.nextState)).toBe(true);
  });
  it('扫荡不触发截杀（劫修待定）；段末战不会被截杀替换', () => {
    const s = ready();
    s.sect.sectRelations.qingyun = 'hostile';
    const key = findSeed(s, 'ambush'),
      r = explore(s, 'qingshilin', key);
    // 执法弟子不是怪物库生灵，不带怪物头像。
    expect(r.detail!.battles[0].report.roster!.some((u) => u.monsterId)).toBe(false);
    for (const [exploration, kind] of [[9, 'elite'], [19, 'elite'], [29, 'boss']] as const) {
      const at = clonePlayerState(s);
      at.mapProgress.realms.qingshilin.exploration = exploration;
      for (let i = 0; i < 40; i++)
        expect(explore(at, 'qingshilin', { keyLow: i, keyHigh: 2 }).detail?.kind).toBe(kind);
    }
    const cleared = clonePlayerState(s);
    cleared.mapProgress.realms.qingshilin.exploration = 30;
    cleared.mapProgress.realms.qingshilin.bossDefeated = true;
    const swept = sweepSecretRealm(cleared, 'qingshilin', 1, key);
    expect(swept.ok).toBe(true);
    expect(swept.detail?.battles).toEqual([]);
  });
  it('MUD仅相邻房间可移，固定坊市交易与赔罪校验房间及余额', () => {
    let s = ready();
    s.resources.spiritStone = unitsToMicros(10000);
    expect(moveMudRoom(s, 'missing').nextState).toBe(s);
    s = moveMudRoom(s, 'market').nextState;
    expect(moveMudRoom(s, 'ruins').nextState).toBe(s);
    expect(buyCityItem(s, 'plain_helm').ok).toBe(false);
    expect(buyCityItem(s, 'missing').ok).toBe(false);
    s.sect.sectRelations.qingyun = 'hostile';
    expect(appeaseCitySect(s, 'qingyun', 'compensation').reason).toBe('wrong_city_room');
    s = moveMudRoom(s, 'gate').nextState;
    const fixed = appeaseCitySect(s, 'qingyun', 'compensation');
    expect(fixed.ok).toBe(true);
    expect(fixed.nextState.sect.sectRelations.qingyun).toBe('neutral');
  });
  it('每日云游散修礼物防重领并跨日更新，下架特价不扣款或次数', () => {
    const s = ready();
    s.resources.spiritStone = unitsToMicros(1000);
    const w = getDailyWanderer(s)!;
    s.mapProgress.currentRoomId = w.roomId;
    const gift = claimWandererGift(s);
    expect(gift.ok).toBe(true);
    expect(claimWandererGift(gift.nextState).reason).toBe('wanderer_already_claimed');
    const trade = buyWandererTrade(gift.nextState);
    expect(trade).toMatchObject({ok: false, reason: 'unknown_goods'});
    expect(trade.nextState).toBe(gift.nextState);
    const next = applyDailyStaminaReset(trade.nextState, 101);
    expect(getDailyWanderer(next)?.id).not.toBe(w.id);
    next.mapProgress.currentRoomId = getDailyWanderer(next)!.roomId;
    expect(claimWandererGift(next).ok).toBe(true);
    const full = addItem(s, 'gift_sword', 48-s.inventory.length).nextState;
    expect(buyWandererTrade(full).nextState).toBe(full);
  });
});
it('地图配置与状态损坏拒绝，扩展世界字段保留', () => {
  const s = ready();
  expect(validMapState(s)).toBe(true);
  expect(s.worldLayer).toBe('chuanguo');
  expect(s.reincarnationCount).toBe(0);
  for (const patch of [
    { explorationMax: 51 },
    { stamina: { ...MAP_CONFIG.stamina, reserveDays: 0 } },
    { stamina: { ...MAP_CONFIG.stamina, dailyMaxByRealm: { ...MAP_CONFIG.stamina.dailyMaxByRealm, jindan: 110 } } },
    { sweepPresets: [51] },
    { nodes: [] },
  ])
    expect(() => validateMapFile({ ...MAP_CONFIG, ...patch })).toThrow();
  for (const bad of [
    { ...s, stamina: { ...s.stamina, current: -1 } },
    { ...s, mapProgress: { ...s.mapProgress, actionNonce: MAX_MAP_ACTION_NONCE + 1 } },
    {
      ...s,
      mapProgress: {
        ...s.mapProgress,
        pendingSecretEncounter: {
          instanceId: 1,
          realmId: 'qingshilin',
          encounterId: 'fake',
        },
      },
    },
  ])
    expect(validMapState(bad as PlayerState)).toBe(false);
});

it('最后随机序号触发的待办仍可结算，清除待办后不能重复领取', () => {
  const s = ready();
  s.mapProgress.actionNonce = MAX_MAP_ACTION_NONCE;
  s.mapProgress.realms.qingshilin.exploration = 1;
  s.mapProgress.pendingSecretEncounter = {
    instanceId: MAX_MAP_ACTION_NONCE,
    realmId: 'qingshilin',
    encounterId: SECRET_REALMS[0].encounters[0].id,
  };
  const result = resolveSecretEncounter(s, 0, seed);
  expect(result.ok).toBe(true);
  expect(result.nextState.mapProgress.actionNonce).toBe(MAX_MAP_ACTION_NONCE);
  expect(result.nextState.mapProgress.pendingSecretEncounter).toBeNull();
  expect(resolveSecretEncounter(result.nextState, 0, seed).ok).toBe(false);
});

describe('R1：MUD必须是从初始房间完全可达的五房十字', () => {
  const copy = () => JSON.parse(JSON.stringify(MAP_CONFIG)) as MapConfig;
  it('正常十字四向及外围唯一反向出口均完整，所有房间可从中心往返', () => {
    const c = validateMapFile(copy());
    expect(c.initialRoomId).toBe('gate');
    expect(c.rooms.find((r) => r.id === 'gate')!.links).toEqual({
      north: 'market',
      west: 'appraisal',
      east: 'bounty',
      south: 'ruins',
    });
    for (const room of c.rooms.filter((r) => r.id !== 'gate')) {
      const state = ready();
      const moved = moveMudRoom(state, room.id);
      expect(moved.ok).toBe(true);
      expect(moveMudRoom(moved.nextState, 'gate').ok).toBe(true);
    }
  });
  it.each(['north', 'south', 'east', 'west'] as const)(
    '同时删除中心%s边与外围回边，拒绝双向断路孤岛',
    (direction) => {
      const c = copy(),
        center = c.rooms.find((r) => r.id === c.initialRoomId)!,
        id = center.links[direction]!,
        outer = c.rooms.find((r) => r.id === id)!;
      delete center.links[direction];
      outer.links = {};
      expect(() => validateMapFile(c)).toThrow(/room reachability/);
    },
  );
  it('五个房间全部孤立也必须拒绝', () => {
    const c = copy();
    for (const r of c.rooms) r.links = {};
    expect(() => validateMapFile(c)).toThrow(/room reachability/);
  });
  it('删除外围反向出口，拒绝单向连接', () => {
    const c = copy();
    c.rooms.find((r) => r.id === 'market')!.links = {};
    expect(() => validateMapFile(c)).toThrow(/room links/);
  });
  it('房间虽连通但方向与坐标不符，拒绝错误方向', () => {
    const c = copy(),
      center = c.rooms.find((r) => r.id === 'gate')!,
      north = c.rooms.find((r) => r.id === 'market')!,
      south = c.rooms.find((r) => r.id === 'ruins')!;
    center.links.north = 'ruins';
    center.links.south = 'market';
    north.links = { north: 'gate' };
    south.links = { south: 'gate' };
    expect(() => validateMapFile(c)).toThrow(/room adjacency/);
  });
  it('初始位置必须为十字中心，不能将外围当成中心', () => {
    const c = copy();
    c.initialRoomId = 'market';
    expect(() => validateMapFile(c)).toThrow(/room cross center/);
  });
  it('整体可达的弯折房间链也不能冒充十字结构', () => {
    const c = copy(),
      [gate, market, appraisal, bounty, ruins] = c.rooms;
    gate.col = 0;
    gate.row = 0;
    gate.links = { east: 'market' };
    market.col = 1;
    market.row = 0;
    market.links = { west: 'gate', east: 'appraisal' };
    appraisal.col = 2;
    appraisal.row = 0;
    appraisal.links = { west: 'market', south: 'bounty' };
    bounty.col = 2;
    bounty.row = 1;
    bounty.links = { north: 'appraisal', south: 'ruins' };
    ruins.col = 2;
    ruins.row = 2;
    ruins.links = { north: 'bounty' };
    expect(() => validateMapFile(c)).toThrow(/room cross center/);
  });
});

describe('秘境每日次数', () => {
  it('扫荡与探索各副本独立计次封顶，已通关不可再探索，跨日清空但保留开路与访问记录', () => {
    const state = ready();
    state.mapProgress.realms.qingshilin = {
      exploration: 30,
      bossDefeated: true,
      claimedMilestones: [10],
    };
    state.mapProgress.dailySweepsByRealm={qingshilin:48};
    state.mapProgress.visitedRealmIds = ['qingshilin'];
    state.stamina.reserve = state.stamina.reserveMax;
    deepFreeze(state);

    const explored = sweepSecretRealm(state, 'qingshilin', 1, seed);
    expect(explored.nextState.mapProgress.dailySweepsByRealm).toEqual({ qingshilin: 49 });
    const before = explored.nextState;
    expect(sweepSecretRealm(before, 'qingshilin', 2, seed)).toMatchObject({
      ok: false,
      reason: 'realm_daily_limit',
      nextState: before,
    });
    const swept = sweepSecretRealm(before, 'qingshilin', 1, seed).nextState;
    expect(swept.mapProgress.dailySweepsByRealm).toEqual({ qingshilin: 50 });
    expect(swept.stamina.current).toBe(158);
    expect(explore(swept, 'qingshilin', seed)).toMatchObject({
      ok: false,
      reason: 'realm_cleared',
      nextState: swept,
    });
    const traveling = travelToNode(swept, 'baiyushan').nextState;
    expect(traveling.mapProgress.visitedRealmIds).toEqual(['qingshilin', 'baiyushan']);
    const other = explore(traveling, 'baiyushan', seed);
    expect(other.ok).toBe(true);
    expect(other.nextState.mapProgress.dailyRunsByRealm).toEqual({
      baiyushan: 1,
    });
    expect(applyDailyStaminaReset(other.nextState, 100)).toBe(other.nextState);
    const tomorrow = applyDailyStaminaReset(other.nextState, 101);
    expect(tomorrow.mapProgress.dailyRunsByRealm).toEqual({});
    expect(tomorrow.mapProgress.realms).toEqual(other.nextState.mapProgress.realms);
    expect(tomorrow.mapProgress.visitedRealmIds).toEqual(
      traveling.mapProgress.visitedRealmIds,
    );
  });

  it('扫荡受令牌约束，奖励写入失败时不计次或扣令', () => {
    const state = ready();
    state.mapProgress.realms.qingshilin = {
      exploration: 30,
      bossDefeated: true,
      claimedMilestones: [],
    };
    state.mapProgress.dailyRunsByRealm.qingshilin = 20;
    state.stamina.current = 1;
    state.inventory=state.inventory.filter(i=>i.itemId!=='map_token');
    expect(sweepSecretRealm(state, 'qingshilin', 2, seed)).toMatchObject({
      ok: false,
      reason: 'sweep_token_missing',
      nextState: state,
    });
    Object.assign(state,addItem(state,'map_token',1).nextState);
    state.resources.spiritStone = Number.MAX_SAFE_INTEGER;
    const before = structuredClone(state);
    expect(sweepSecretRealm(state, 'qingshilin', 1, seed).nextState).toBe(state);
    expect(state).toEqual(before);
  });

  it('已有十一关的存档迁移保留位置和探索，未知副本及非法次数不能通过验证', () => {
    const state = ready();
    state.mapProgress.realms.baiyushan.exploration = 3;
    Reflect.deleteProperty(state.mapProgress, 'dailyRunsByRealm');
    Reflect.deleteProperty(state.mapProgress, 'visitedRealmIds');
    const migrated = migrateMapProgress(state);
    expect(validMapState(migrated)).toBe(true);
    expect(migrated.mapProgress.visitedRealmIds).toEqual(['qingshilin', 'baiyushan']);
    expect(migrated.mapProgress.dailyRunsByRealm).toEqual({});
    expect(migrateMapProgress(migrated)).toBe(migrated);
    const invalidCounts: Record<string, number>[] = [
      { bogus: 1 },
      { qingshilin: 51 },
      { qingshilin: -1 },
      { qingshilin: 1.5 },
    ];
    for (const invalid of invalidCounts) {
      expect(
        validMapState({
          ...migrated,
          mapProgress: {
            ...migrated.mapProgress,
            dailyRunsByRealm: invalid,
          },
        }),
      ).toBe(false);
    }
  });
});
