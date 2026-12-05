import { describe, expect, it } from 'vitest';
import {
  BESTIARY, MAP_CONFIG, createDummyCombatUnit, createEnemyUnit, getMonster, isMonsterId, monsterUnitKind,
  runBattle, runTeamBattle, SKILL_CONFIG, TRIAL_CONFIG, isPortraitKey, battlePortraitPath,
} from '../index';

const seed = { keyLow: 3, keyHigh: 2026 };

describe('川国异闻录怪物库', () => {
  it('收录 120 条，编号、素材键与分布与交付包一致', () => {
    const list = BESTIARY.monsters;
    expect(list).toHaveLength(120);
    expect(list.map((m) => m.no)).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
    expect(list.every((m) => m.id === `CGM_${String(m.no).padStart(3, '0')}`)).toBe(true);
    const count = (key: 'category' | 'realm') => Object.fromEntries(
      Object.keys(BESTIARY.labels[key]).map((k) => [k, list.filter((m) => m[key] === k).length]));
    expect(count('category')).toEqual({ beast: 32, plant: 12, elemental: 16, ghost: 12, corpse: 8, puppet: 12, cultivator: 20, demon: 8 });
    expect(count('realm')).toEqual({ qi: 36, foundation: 32, jindan: 28, yuanying: 24 });
    expect(getMonster('CGM_001')).toMatchObject({ name: '苔眉麂', category: 'beast', realm: 'qi', rank: 'common', role: 'skirmisher' });
    expect(getMonster('CGM_091')?.name).toBe('周天列宿仪');
  });

  it('掉落一律留空，不导入交付包的拟掉落', () => {
    expect(BESTIARY.monsters.every((m) => Array.isArray(m.drops) && m.drops.length === 0)).toBe(true);
    expect(JSON.stringify(BESTIARY)).not.toContain('苔眉绒');
  });

  it('配置深冻结，展示类别按来历映射', () => {
    expect(Object.isFrozen(BESTIARY.monsters[0])).toBe(true);
    expect(monsterUnitKind(getMonster('CGM_093')!)).toBe('cultivator');
    expect(BESTIARY.monsters.filter((m) => m.category === 'puppet').every((m) => monsterUnitKind(m) === 'puppet')).toBe(true);
    expect(monsterUnitKind(getMonster('CGM_001')!)).toBe('monster');
    expect(isMonsterId('CGM_121')).toBe(false);
  });

  it('monsterId 只用于展示：写入战报名单，不改变结算', () => {
    const player = createDummyCombatUnit(SKILL_CONFIG.dummies[1]);
    player.id = 'player';
    const source = { name: '苔眉麂', stats: createDummyCombatUnit(SKILL_CONFIG.dummies[0]).stats, activeSkillIds: [] };
    const plain = createEnemyUnit(source, 0);
    const tagged = createEnemyUnit(source, 0, { monsterId: 'CGM_001' });
    const a = runTeamBattle({ allies: [player], enemies: [plain] }, seed);
    const b = runTeamBattle({ allies: [player], enemies: [tagged] }, seed);
    expect(b.logs).toEqual(a.logs);
    expect(b.roster?.find((r) => r.id === 'enemy')?.monsterId).toBe('CGM_001');
    expect(() => runBattle(player, { ...tagged, monsterId: 'CGM_999' }, seed)).toThrow();
  });

  it('秘境 33 个敌人位均接入怪物库：名称一致、编号不重复、境界对齐（霜崖首领为已确认的例外）', () => {
    const slots = MAP_CONFIG.realms.flatMap((r) => [...r.enemies, r.boss].map((e) => ({ realm: r, e })));
    expect(slots).toHaveLength(33);
    expect(new Set(slots.map((x) => x.e.monsterId)).size).toBe(33);
    const crossRealm = slots.filter(({ realm, e }) => {
      const m = getMonster(e.monsterId!)!;
      expect(m.name).toBe(e.name);
      return m.realm !== realm.requiredRealm;
    }).map(({ realm, e }) => `${realm.id}/${e.id}`);
    expect(crossRealm).toEqual(['xuanmingshuangya/boss']);
    expect(MAP_CONFIG.realms.every((r) => r.enforcer.monsterId === undefined)).toBe(true);
    // 散修位使用修士条目，星罗阵显示为修士。
    expect(createEnemyUnit(MAP_CONFIG.realms[0].enemies[1], 1)).toMatchObject({ name: '听砂散人', kind: 'cultivator', monsterId: 'CGM_095' });
    expect(createEnemyUnit(MAP_CONFIG.realms[0].enemies[0], 0)).toMatchObject({ name: '石花壁虎', kind: 'monster', monsterId: 'CGM_006' });
  });
});

describe('战斗头像素材键', () => {
  it('问鼎碑按每 5 层一段取图，论剑台按宗门取图，木人按境界取图', () => {
    expect(TRIAL_CONFIG.tower.floors.map((f) => f.enemy.portrait)).toEqual(
      Array.from({ length: 20 }, (_, i) => `tower_${Math.floor(i / 5) + 1}`));
    expect(TRIAL_CONFIG.arena.projections.every((p) => p.enemy.portrait === `arena_${p.sectId}`)).toBe(true);
    expect(SKILL_CONFIG.dummies.map((d) => createDummyCombatUnit(d).portrait)).toEqual(
      ['body', 'qi', 'foundation'].map((id) => `/assets/portraits/battle/dummy_${id}.webp`));
  });

  it('素材键格式受校验，路径固定在头像库目录', () => {
    expect(isPortraitKey('forbidden_1')).toBe(true);
    for (const bad of ['', '../x', 'A_b', 'a/b', 'a.webp', 'x'.repeat(41)]) expect(isPortraitKey(bad)).toBe(false);
    expect(battlePortraitPath('tower_4')).toBe('/assets/portraits/battle/tower_4.webp');
  });
});
