import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  applyDailyStaminaReset,
  getRealmConfig,
  getItemConfig,
  getGearConfig,
  SECRET_REALMS,
  MAP_CONFIG,
  sweepSecretRealm,
  validateMapFile,
  type MapConfig,
  type SecretRealmId,
} from '../index';

const GRADE = { qi: 1, foundation: 2, jindan: 3, yuanying: 4 } as const;

function swept(realmId: SecretRealmId, keyLow: number, hostile = false) {
  const s = createInitialPlayerState();
  s.realm.realmId = 'yuanying';
  s.realm.periodIndex = 3;
  s.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  for (const r of SECRET_REALMS)
    s.mapProgress.realms[r.id] = { exploration: 50, bossDefeated: true, claimedMilestones: [] };
  s.mapProgress.currentMapNodeId = realmId;
  if (hostile) s.sect.sectRelations.qingyun = 'hostile';
  const p = applyDailyStaminaReset(s, 100);
  p.stamina.current = MAP_CONFIG.stamina.dailyMax;
  p.stamina.reserve = 50 - MAP_CONFIG.stamina.dailyMax;
  return sweepSecretRealm(p, realmId, 50, { keyLow, keyHigh: 7 });
}

describe('妖兽掉落表（D2）', () => {
  it('每个副本只掉本境界品级的材料，同境界副本的装备池合起来正好 6 个部位', () => {
    for (const [realm, grade] of Object.entries(GRADE)) {
      const rs = SECRET_REALMS.filter((r) => r.requiredRealm === realm);
      for (const r of rs) {
        expect(r.drops.items.map((i) => i.itemId)).toEqual(
          ['lingcao', 'jingpo', 'yaogu', 'yaodan', 'yaorou'].map((k) => `${k}_${grade}`),
        );
        for (const id of [...r.drops.items.map((i) => i.itemId), ...r.drops.equipment.itemIds])
          expect(getItemConfig(id)?.realmGrade).toBe(grade);
        expect(r.bossReward.items.every((i) => r.drops.equipment.itemIds.includes(i.itemId))).toBe(true);
      }
      const slots = rs.flatMap((r) => r.drops.equipment.itemIds.map((id) => getGearConfig(id)!.slot));
      expect(new Set(slots).size).toBe(6);
      expect(slots).toHaveLength(6);
    }
  });

  it('主副本系数为 1，同境界低一级依次打折；灵石均值随副本顺序严格递增', () => {
    for (const realm of Object.keys(GRADE)) {
      const rs = SECRET_REALMS.filter((r) => r.requiredRealm === realm);
      const top = rs[rs.length - 1].drops.items.map((i) => i.chanceBp);
      expect(top).toEqual([5000, 1500, 3000, 900, 6000]);
      for (let i = 1; i < rs.length; i++)
        expect(rs[i].drops.items[0].chanceBp).toBeGreaterThan(rs[i - 1].drops.items[0].chanceBp);
    }
    const means = SECRET_REALMS.map((r) => r.drops.spiritStoneMin + r.drops.spiritStoneMax);
    expect(means).toEqual([...means].sort((a, b) => a - b));
    expect(new Set(means).size).toBe(means.length);
  });

  it('扫荡 50 次不触发伏击，有叛门仇恨也一样；结果由种子确定', () => {
    const a = swept('cuiweihantan', 3, true), b = swept('cuiweihantan', 3, true);
    expect(a.ok).toBe(true);
    expect(a).toEqual(b);
    expect(a.detail!.battles).toEqual([]);
    expect(a.detail!.reputationGained).toBe(0);
    const d = SECRET_REALMS.find((r) => r.id === 'cuiweihantan')!.drops;
    expect(a.detail!.reward.spiritStones).toBeGreaterThanOrEqual(50 * d.spiritStoneMin);
    expect(a.detail!.reward.spiritStones).toBeLessThanOrEqual(50 * d.spiritStoneMax);
  });

  it('大样本下每次期望接近设计值：灵草 0.75、精魄 0.15、妖骨 0.45、妖丹 0.09、妖兽肉 1.2、装备 5%', () => {
    const total: Record<string, number> = {};
    let runs = 0;
    for (let k = 0; k < 60; k++) {
      const r = swept('cuiweihantan', 1000 + k);
      expect(r.ok).toBe(true);
      runs += 50;
      for (const item of r.detail!.reward.items) {
        const key = item.itemId.startsWith('starter_') ? 'gear' : item.itemId;
        total[key] = (total[key] ?? 0) + item.quantity;
      }
    }
    const per = (id: string) => (total[id] ?? 0) / runs;
    expect(per('lingcao_1')).toBeGreaterThan(0.68);
    expect(per('lingcao_1')).toBeLessThan(0.82);
    expect(per('jingpo_1')).toBeGreaterThan(0.12);
    expect(per('jingpo_1')).toBeLessThan(0.18);
    expect(per('yaogu_1')).toBeGreaterThan(0.39);
    expect(per('yaogu_1')).toBeLessThan(0.51);
    expect(per('yaodan_1')).toBeGreaterThan(0.065);
    expect(per('yaodan_1')).toBeLessThan(0.115);
    expect(per('yaorou_1')).toBeGreaterThan(1.1);
    expect(per('yaorou_1')).toBeLessThan(1.3);
    expect(per('gear')).toBeGreaterThan(0.035);
    expect(per('gear')).toBeLessThan(0.065);
  });

  it('校验拒绝非法概率、重复材料与非装备的装备池', () => {
    const base = structuredClone(MAP_CONFIG) as MapConfig;
    const bad = [
      (c: MapConfig) => { c.realms[0].drops.items[0].chanceBp = 10001; },
      (c: MapConfig) => { c.realms[0].drops.items[0].chanceBp = 0; },
      (c: MapConfig) => { c.realms[0].drops.items[1].itemId = c.realms[0].drops.items[0].itemId; },
      (c: MapConfig) => { c.realms[0].drops.equipment.itemIds = ['lingcao_1']; },
      (c: MapConfig) => { c.realms[0].drops.equipment.itemIds = []; },
    ];
    expect(() => validateMapFile(structuredClone(base))).not.toThrow();
    for (const mutate of bad) {
      const copy = structuredClone(base);
      mutate(copy);
      expect(() => validateMapFile(copy)).toThrow();
    }
  });
});
