import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  applyDailyStaminaReset,
  getRealmConfig,
  getItemConfig,
  addItem,
  equipGear,
  SECRET_REALMS,
  MAP_CONFIG,
  exploreSecretRealm,
  retreatExpedition,
  resolveSecretEncounter,
  getExpeditionPaths,
  getExpeditionStep,
  getExpeditionCondition,
  type ExpeditionPathRule,
  type PlayerState,
  type SecretRealmConfig,
} from '../index';

/**
 * E2 数值基线。参考玩家：秘境推荐境界的本期第 10 层，练气和筑基穿齐同品六件入门装备，金丹起换当境商盟六件 +6，其余为初始状态。
 * 这是指定配装夹具的战斗步数测量；不代表刚解锁角色、真实资源路线或所有玩家的下限。
 */
const GRADE = { qi: 1, foundation: 2, jindan: 3, yuanying: 4 } as const;
function reference(cfg: SecretRealmConfig, trained = true) {
  const s = createInitialPlayerState();
  s.realm.realmId = cfg.requiredRealm;
  s.realm.periodIndex = cfg.requiredPeriod;
  s.realm.layer = 10;
  s.lifespan.base = getRealmConfig(cfg.requiredRealm).baseLifespan;
  s.mapProgress.currentMapNodeId = cfg.id;
  for (const r of SECRET_REALMS)
    if (r.order < cfg.order) s.mapProgress.realms[r.id] = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
  let p = applyDailyStaminaReset(s, 100);
  const grade = GRADE[cfg.requiredRealm as keyof typeof GRADE];
  for (const slot of ['weapon', 'armor', 'helm', 'ring', 'boots', 'necklace'] as const) {
    p = addItem(p, trained && grade >= 3 ? `commerce_${cfg.requiredRealm}_${slot}` : `starter_${grade}_${slot}`).nextState;
    p = equipGear(p, p.inventory.at(-1)!.instanceId).nextState;
    if (trained && grade >= 3) p.equipmentSlots[slot]!.enhanceLevel = 6;
  }
  return p;
}
const price = (id: string) => getItemConfig(id)!.sellPrice ?? 0;
/** 按出售价折算的单次掉落期望（灵石当量）。 */
function dropValue(cfg: SecretRealmConfig, rule: Pick<ExpeditionPathRule, 'rolls' | 'stoneBp' | 'gearBp' | 'itemBp'>) {
  const d = cfg.drops;
  let v = (((d.spiritStoneMin + d.spiritStoneMax) / 2) * rule.stoneBp) / 10000;
  for (const e of d.items)
    v += (e.chanceBp / 10000) * ((rule.itemBp[e.itemId.replace(/_\d+$/, '')] ?? 10000) / 10000) *
      ((e.min + e.max) / 2) * price(e.itemId);
  v += (d.equipment.chanceBp / 10000) * (rule.gearBp / 10000) * price(d.equipment.itemIds[0]);
  return v * rule.rolls;
}

describe('E2 路口收益', () => {
  it('金丹到元婴的基础灵石、首领和伏击奖励随地图递增', () => {
    const maps = SECRET_REALMS.filter(r => ['jindan','yuanying'].includes(r.requiredRealm));
    expect(maps.map(r => [r.drops.spiritStoneMin, r.drops.spiritStoneMax,
      r.bossReward.spiritStones, r.ambushBonus.spiritStones])).toEqual([
      [180,300,2100,490], [225,375,2600,600], [270,450,3150,720],
      [315,525,3800,840], [375,625,4600,1000],
    ]);
  });
  const neutral = { rolls: 1, stoneBp: 10000, gearBp: 10000, itemBp: {} };
  it.each(SECRET_REALMS)('$name：妖兽巢≈原战斗掉落，灵草坡约九成（较弱敌人），险地两倍', (cfg) => {
    const base = dropValue(cfg, neutral), P = MAP_CONFIG.expedition.paths;
    expect(dropValue(cfg, P.beastDen) / base).toBeGreaterThan(0.97);
    expect(dropValue(cfg, P.beastDen) / base).toBeLessThan(1.03);
    expect(dropValue(cfg, P.herbSlope) / base).toBeGreaterThan(0.85);
    expect(dropValue(cfg, P.herbSlope) / base).toBeLessThan(0.97);
    expect(dropValue(cfg, P.perilous) / base).toBeCloseTo(2, 1);
  });
});

describe('E2 段末关卡与整段开荒', () => {
  function winsAt(cfg: SecretRealmConfig, exploration: number, trained: boolean) {
    const p = reference(cfg, trained);
    let wins = 0;
    for (let k = 0; k < 20; k++) {
      const s = structuredClone(p) as PlayerState;
      s.mapProgress.realms[cfg.id].exploration = exploration;
      const r = exploreSecretRealm(s, cfg.id, { keyLow: k + 1, keyHigh: 9 });
      if (r.detail!.battles[0].report.winner === 'player') wins++;
    }
    return wins;
  }
  it.each(SECRET_REALMS)('$name：参考玩家满状态下精英与守关胜率均不低于九成', (cfg) => {
    for (const exploration of [9, 19, 29]) {
      expect(winsAt(cfg, exploration, true), `${cfg.name} 第 ${exploration + 1} 步`).toBeGreaterThanOrEqual(18);
    }
  });
  it('金丹地图仅穿未强化入门装不能稳定击败所有守关首领', () => {
    const maps = SECRET_REALMS.filter(cfg => cfg.requiredRealm === 'jindan');
    const wins = maps.map(cfg => winsAt(cfg, 29, false));
    expect(wins.length).toBe(3);
    expect(Math.max(...wins)).toBeLessThan(18);
  });

  /** 战斗步数压力夹具（每步补精力/清日限/伤势），不作为真实逐日经济或自然耗时证据。
   * 按可见风险择路，段末战前气血过低就回城。 */
  function clear(cfg: SecretRealmConfig, run: number) {
    let s = reference(cfg), steps = 0;
    s.mapProgress.actionNonce = run * 1000;
    while (getExpeditionStep(s, cfg.id) && steps < 300) {
      s.stamina.current = 100;
      s.mapProgress.dailyRunsByRealm = {};
      s.injury = { active: false, healAtAge: 0 };
      const at = getExpeditionStep(s, cfg.id)!,
        paths = getExpeditionPaths(s, cfg.id),
        hp = getExpeditionCondition(s, cfg.id).healthBp;
      if (at.guardian && hp < 1000) {
        const back = retreatExpedition(s, cfg.id);
        if (back.ok) { s = back.nextState; continue; }
      }
      let index: number | undefined;
      if (paths) {
        // 一次性的歇脚点不能等到残血再选。优先调息、奇遇，其余按敌人强度择路。
        const risk = (path: typeof paths[number]) => path === 'rest' ? (hp < 10000 ? -1 : Infinity)
          : path === 'encounter' ? 0 : MAP_CONFIG.expedition.paths[path].enemyScaleBp;
        index = paths.reduce((best, path, i) => risk(path) < risk(paths[best]) ? i : best, 0);
      }
      const r = exploreSecretRealm(s, cfg.id, { keyLow: run * 7919 + steps + 1, keyHigh: 13 }, index);
      expect(r.ok, String(r.reason)).toBe(true);
      s = r.nextState;
      steps++;
      if (s.mapProgress.pendingSecretEncounter) {
        const resolved = resolveSecretEncounter(s, 1, { keyLow: 1, keyHigh: 1 });
        expect(resolved.ok, String(resolved.reason)).toBe(true);
        s = resolved.nextState;
      }
    }
    return { steps, cleared: !getExpeditionStep(s, cfg.id) };
  }
  it.each(SECRET_REALMS)('$name：参考玩家平均 90 步内开荒完毕', (cfg) => {
    const runs = [0, 1, 2].map((run) => clear(cfg, run));
    expect(runs.every((r) => r.cleared)).toBe(true);
    expect(runs.reduce((n, r) => n + r.steps, 0) / runs.length).toBeLessThanOrEqual(90);
  }, 60000);
});
