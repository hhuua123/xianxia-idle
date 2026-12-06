import { describe, expect, it } from 'vitest';
import identity from './fixtures/npcRosterIdentity.json';
import {
  NPC_ROSTER_CONFIG,
  NPC_ROSTER_REALMS,
  generateSectRoster,
  getRosterNpc,
  getSectRoster,
  getSectRosterSummary,
  getSectStrengthOrder,
  getSectTrackPool,
  validateNpcRosterFiles,
  type NpcRosterConfig,
  type RosterNpc,
} from '../engine/npcRoster';
import { SECTS } from '../engine/sectConfig';
import { SECT_IDS } from '../types/player';
import rosterFile from '../config/npcRoster.json';
import namesFile from '../config/npcNames.json';

const identityLine = (npc: RosterNpc) =>
  `${npc.id}|${npc.name}|${npc.gender}|${npc.realm.realmId}.${npc.realm.periodIndex}.${npc.realm.layer}`;
const rank = (npc: RosterNpc) =>
  NPC_ROSTER_REALMS.length - NPC_ROSTER_REALMS.indexOf(npc.realm.realmId) +
  npc.realm.periodIndex / 10 + npc.realm.layer / 1000;

function checkRoster(cfg: NpcRosterConfig, roster: readonly RosterNpc[], sectId: (typeof SECT_IDS)[number]) {
  const tier = cfg.tiers[cfg.sects[sectId].tier];
  const count = (realmId: string) => roster.filter((npc) => npc.realm.realmId === realmId).length;
  expect(roster.length).toBeGreaterThanOrEqual(tier.total[0]);
  expect(roster.length).toBeLessThanOrEqual(tier.total[1]);
  for (const realmId of ['yuanying', 'jindan', 'foundation'] as const) {
    expect(count(realmId)).toBeGreaterThanOrEqual(tier[realmId][0]);
    expect(count(realmId)).toBeLessThanOrEqual(tier[realmId][1]);
  }
  // 两场内部大比都要凑满 64 人。
  expect(count('qi')).toBeGreaterThanOrEqual(cfg.minimumPerTrack.qi);
  expect(count('foundation')).toBeGreaterThanOrEqual(cfg.minimumPerTrack.foundation);
}

describe('全服宗门名册', () => {
  it('同一种子永远生成同一批弟子；换种子则不同', () => {
    for (const sectId of SECT_IDS) {
      expect(generateSectRoster(sectId)).toEqual(generateSectRoster(sectId));
      expect(getSectRoster(sectId)).toEqual(generateSectRoster(sectId));
    }
    const other = generateSectRoster('qingyun', { worldSeed: [1, 2] });
    expect(other.map((npc) => npc.name)).not.toEqual(getSectRoster('qingyun').map((npc) => npc.name));
  });

  it('身份快照：名字池或规则改动不得悄悄改变已有弟子', () => {
    const lines = SECT_IDS.flatMap((sectId) => getSectRoster(sectId).map(identityLine));
    expect(lines).toEqual(identity.lines);
    expect(NPC_ROSTER_CONFIG.version).toBe(identity.rosterVersion);
    expect(NPC_ROSTER_CONFIG.names.version).toBe(identity.namesVersion);
  });

  it('人数落在强弱档区间内，且任何种子下练气、筑基都不少于 64 人', () => {
    for (const sectId of SECT_IDS) checkRoster(NPC_ROSTER_CONFIG, getSectRoster(sectId), sectId);
    for (let k = 0; k < 40; k++)
      for (const sectId of SECT_IDS)
        checkRoster(
          NPC_ROSTER_CONFIG,
          generateSectRoster(sectId, { worldSeed: [k * 7919 + 13, k * 104729 + 7] }),
          sectId,
        );
  });

  it('强宗人数与高层弟子多于弱宗，排序强档在前', () => {
    const order = getSectStrengthOrder();
    const tierOf = (id: (typeof SECT_IDS)[number]) => NPC_ROSTER_CONFIG.sects[id].tier;
    expect(order.slice(0, 2).every((id) => tierOf(id) === 'strong')).toBe(true);
    expect(order.slice(-2).every((id) => tierOf(id) === 'weak')).toBe(true);
    const strong = getSectRosterSummary(order[0]);
    const weak = getSectRosterSummary(order[5]);
    expect(strong.total).toBeGreaterThan(weak.total);
    expect(strong.counts.jindan).toBeGreaterThan(weak.counts.jindan);
    expect(strong.heritageBp).toBeGreaterThan(weak.heritageBp);
    expect(strong.fortune).toBeGreaterThan(weak.fortune);
  });

  it('编号连续、境界从高到低、元婴只有初期', () => {
    for (const sectId of SECT_IDS) {
      const roster = getSectRoster(sectId);
      roster.forEach((npc, i) => {
        expect(npc.ordinal).toBe(i);
        expect(npc.id).toBe(`${sectId}:${String(i).padStart(3, '0')}`);
        expect(getRosterNpc(npc.id)).toBe(npc);
        if (i > 0) expect(rank(roster[i - 1])).toBeGreaterThanOrEqual(rank(npc));
        expect(npc.realm.layer).toBeGreaterThanOrEqual(1);
        expect(npc.realm.layer).toBeLessThanOrEqual(10);
        if (npc.realm.realmId === 'yuanying') expect(npc.realm.periodIndex).toBe(0);
      });
      expect(getSectTrackPool(sectId, 'foundation').every((npc) => npc.realm.realmId === 'foundation')).toBe(true);
    }
    expect(getRosterNpc('qingyun:999')).toBeUndefined();
    expect(getRosterNpc('nowhere:001')).toBeUndefined();
  });

  it('同宗不重名，不撞核心人物，不含屏蔽名与屏蔽字', () => {
    const core = new Set(
      SECTS.flatMap((sect) => [
        ...sect.keyFigures.map((p) => p.name),
        ...Object.values(sect.buildingNpcs).flat().map((p) => p.name),
      ]),
    );
    const blockedNames = new Set(NPC_ROSTER_CONFIG.names.blockedNames);
    const blockedChars = NPC_ROSTER_CONFIG.names.blockedChars;
    for (const sectId of SECT_IDS) {
      const names = getSectRoster(sectId).map((npc) => npc.name);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) {
        expect(core.has(name)).toBe(false);
        expect(blockedNames.has(name)).toBe(false);
        expect([...name].some((c) => blockedChars.includes(c))).toBe(false);
        expect([...name].length).toBeGreaterThanOrEqual(2);
        expect([...name].length).toBeLessThanOrEqual(4);
      }
    }
  });

  it('设定字段合法：头像在池内、性格不取同一对、简介按模板拼接', () => {
    for (const sectId of SECT_IDS) {
      const styles = NPC_ROSTER_CONFIG.sects[sectId].styles.map((s) => s.id);
      for (const npc of getSectRoster(sectId)) {
        const match = /^\/assets\/npc\/npc_(youth|mid|elder)_([mf])(\d+)\.webp$/.exec(npc.avatar)!;
        expect(match[1]).toBe(npc.ageBand);
        expect(match[2]).toBe(npc.gender === 'male' ? 'm' : 'f');
        expect(Number(match[3])).toBeLessThanOrEqual(NPC_ROSTER_CONFIG.avatars[npc.ageBand][npc.gender]);
        const pairOf = (t: string) => NPC_ROSTER_CONFIG.traitPairs.findIndex((p) => p.includes(t));
        expect(pairOf(npc.traits[0])).not.toBe(pairOf(npc.traits[1]));
        expect(styles).toContain(npc.style.id);
        expect(npc.bio).toBe(`${npc.origin.text}，${npc.traits[0]}而${npc.traits[1]}，${npc.style.text}。`);
      }
    }
  });

  it('overrides 只替换指定弟子的名字，其余不变', () => {
    const raw = structuredClone(rosterFile) as typeof rosterFile & { overrides: Record<string, { name: string }> };
    raw.overrides = { 'yuling:005': { name: '替换名' } };
    const cfg = validateNpcRosterFiles(raw, namesFile);
    const patched = generateSectRoster('yuling', { config: cfg });
    const base = getSectRoster('yuling');
    expect(patched[5].name).toBe('替换名');
    patched.forEach((npc, i) => {
      if (i !== 5) expect(npc.name).toBe(base[i].name);
    });
  });

  it('配置校验拦住不可能凑满大比的档位', () => {
    const raw = structuredClone(rosterFile);
    raw.tiers.weak.total = [140, 150];
    expect(() => validateNpcRosterFiles(raw, namesFile)).toThrow(/练气人数可能低于大比底线/);
  });

  it('名册是深冻结的', () => {
    const npc = getSectRoster('badao')[0];
    expect(Object.isFrozen(npc)).toBe(true);
    expect(Object.isFrozen(getSectRoster('badao'))).toBe(true);
  });
});
