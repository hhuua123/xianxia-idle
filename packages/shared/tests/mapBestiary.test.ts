import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import mapFile from '../config/map.json';
import rosterFile from '../config/mapBestiary.json';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';

function ready(cfg: g.SecretRealmConfig) {
  const p = g.createInitialPlayerState();
  p.realm.realmId = cfg.requiredRealm;
  p.realm.periodIndex = cfg.requiredPeriod;
  p.lifespan.base = g.getRealmConfig(cfg.requiredRealm).baseLifespan;
  p.mapProgress.currentMapNodeId = cfg.id;
  for (const r of g.SECRET_REALMS) if (r.order < cfg.order)
    p.mapProgress.realms[r.id] = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
  return g.applyDailyStaminaReset(p, 100);
}
const foes = (r: ReturnType<typeof g.exploreSecretRealm>) => {
  expect(r.ok, r.reason).toBe(true);
  const rows = r.detail!.battles[0].report.roster!.filter(u => u.side === 'enemy');
  expect(new Set(rows.map(u => u.monsterId)).size).toBe(rows.length);
  return rows;
};

describe('川国图鉴全覆盖', () => {
  it('117种全部进入实战池、仅预留3种禁忌，主图与缩略图均存在', () => {
    const used = new Set(g.SECRET_REALMS.flatMap(r => [...r.enemies, ...r.bossPool!]).map(e => e.monsterId));
    const reserved = rosterFile.reserved.map(r => r.monsterId);
    expect(used.size).toBe(117);
    expect(reserved).toEqual(['CGM_058', 'CGM_072', 'CGM_119']);
    expect(g.BESTIARY.monsters.filter(m => !used.has(m.id)).map(m => m.id)).toEqual(reserved);
    for (const id of used) for (const size of ['battle', 'thumb'])
      expect(existsSync(new URL(`../../../apps/web/public/assets/monsters/${size}/${id}.webp`, import.meta.url))).toBe(true);
  });

  it('保留旧敌人ID、模板、奖励、门槛；新敌人按同副本模板结算', () => {
    for (const [i, cfg] of g.SECRET_REALMS.entries()) {
      const old = mapFile.realms[i];
      expect(cfg.enemies.slice(0, 2)).toEqual(old.enemies);
      expect(cfg.boss).toEqual(old.boss);
      expect(cfg.drops).toEqual(old.drops);
      expect(cfg.bossReward).toEqual(old.bossReward);
      expect(cfg.chests).toEqual(old.chests);
      expect(cfg.requiredRealm).toBe(old.requiredRealm);
      expect(cfg.enemies.length).toBeGreaterThanOrEqual(10);
      expect(cfg.bossPool!.length).toBeGreaterThanOrEqual(3);
      for (const e of cfg.enemies.slice(2)) {
        const template = old.enemies.find(row => row.id === e.templateEnemyId)!;
        expect(e.stats).toEqual(template.stats);
        expect(e.activeSkillIds).toEqual(template.activeSkillIds);
      }
      for (const e of cfg.bossPool!) {
        expect(e.stats).toEqual(old.boss.stats);
        expect(e.activeSkillIds).toEqual(old.boss.activeSkillIds);
      }
    }
  });

  it('漏接、非法预留、重复和跨境界配置均拒绝', () => {
    const base = g.validateMapFile(mapFile);
    const missing = structuredClone(rosterFile);
    for (const r of missing.realms) r.enemies = r.enemies.filter(id => id !== 'CGM_001');
    expect(() => g.validateMapBestiary(missing, base)).toThrow();
    const reserved = structuredClone(rosterFile);
    reserved.reserved[0].monsterId = 'CGM_001';
    expect(() => g.validateMapBestiary(reserved, g.MAP_CONFIG)).toThrow();
    const crossRealm = structuredClone(rosterFile);
    crossRealm.realms[0].enemies.push('CGM_027');
    expect(() => g.validateMapBestiary(crossRealm, g.MAP_CONFIG)).toThrow();
    const duplicate = structuredClone(rosterFile);
    duplicate.realms[0].bosses.push(duplicate.realms[0].bosses[0]);
    expect(() => g.validateMapBestiary(duplicate, g.MAP_CONFIG)).toThrow();
  });

  it('普通遭遇和守关真实执行，117种均能出现在正式战报名单中', () => {
    const seen = new Set<string>();
    for (const cfg of g.SECRET_REALMS) {
      const p = ready(cfg);
      while (!g.getExpeditionPaths(p, cfg.id)!.includes('perilous')) p.mapProgress.actionNonce++;
      const index = g.getExpeditionPaths(p, cfg.id)!.indexOf('perilous');
      for (let target = 0; target < cfg.enemies.length; target++) {
        let keyLow = 0;
        while (Math.floor(g.keyedUniform(keyLow, 17, (p.mapProgress.actionNonce + 1) * g.MAP_CONFIG.randomStride + 1) * cfg.enemies.length) !== target) keyLow++;
        const rows = foes(g.exploreSecretRealm(p, cfg.id, { keyLow, keyHigh: 17 }, index));
        expect(rows[0].monsterId).toBe(cfg.enemies[target].monsterId);
        rows.forEach(row => seen.add(row.monsterId!));
      }
      const gate = ready(cfg);
      gate.mapProgress.realms[cfg.id].exploration = 29;
      const bosses = new Set<string>();
      for (let nonce = 0; bosses.size < cfg.bossPool!.length && nonce < 1000; nonce++) {
        gate.mapProgress.actionNonce = nonce;
        const leader = g.getExpeditionGuardian(gate, cfg.id)!.leader;
        if (bosses.has(leader.monsterId!)) continue;
        bosses.add(leader.monsterId!);
        const rows = foes(g.exploreSecretRealm(gate, cfg.id, { keyLow: 1, keyHigh: 17 }));
        expect(rows[0].monsterId).toBe(leader.monsterId);
        rows.forEach(row => seen.add(row.monsterId!));
      }
      expect(bosses.size).toBe(cfg.bossPool!.length);
    }
    expect(seen.size).toBe(117);
  });

  it('路口匹配物种类别，守关预告与实战一致，重放与JSON重载确定', () => {
    const cfg = g.SECRET_REALMS[0];
    const herbs = g.getMapEncounterPool(cfg, 'herbSlope');
    expect(herbs.every(e => rosterFile.pathCategories.herbSlope.includes(g.getMonster(e.monsterId!)!.category))).toBe(true);
    expect(g.getMapEncounterPool(cfg, 'perilous')).toEqual(cfg.enemies);
    for (const exploration of [9, 19, 29]) {
      const p = ready(cfg);
      p.mapProgress.realms[cfg.id].exploration = exploration;
      p.mapProgress.actionNonce = 33;
      deepFreeze(p);
      const seed = { keyLow: 23, keyHigh: 55 };
      const before = JSON.stringify(p);
      const result = g.exploreSecretRealm(p, cfg.id, seed);
      const leader = g.getExpeditionGuardian(p, cfg.id)!.leader;
      expect(foes(result)[0].monsterId).toBe(leader.monsterId);
      expect(g.exploreSecretRealm(JSON.parse(before), cfg.id, seed)).toEqual(result);
      expect(g.replayAction(p, { kind: 'map', command: { type: 'explore', realmId: cfg.id } }, seed)).toEqual(result);
      expect(JSON.stringify(p)).toBe(before);
      expect(g.validMapState(result.nextState)).toBe(true);
    }
  });
});
