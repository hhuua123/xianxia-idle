import { useMemo } from 'react';
import { runTeamBattle, SKILL_CONFIG, createDummyCombatUnit, battlePortraitPath, isPortraitKey, getMonster, getPetBattleInput, monsterUnitKind, PET_SPECIES, type CombatUnit, type PetInstance } from '@xianxia/shared';
import { XingluoBattle } from '../components/battle/XingluoBattle';
import { resolveBattleScene, type BattleSceneRef } from '../lib/battleScenes';
import '../index.css';

/** 演出预览：`?battlePreview=1&ally=3&enemy=6&scene=map.qingshilin`；
 * 加 `&monsters=CGM_001,CGM_091` 时敌方改用怪物库条目（名称、类别与头像）；
 * `&pet=tiger:3` 给我方首位带出战灵兽（物种:血脉 1–4）；`&golem=wood` 让敌方首位换成商盟傀儡头像；
 * `&allyArt=player_wuming&enemyArt=forbidden_1,guardian_left` 按顺序给双方套用头像库（assets/portraits）素材键。
 * 战报由真实队伍引擎按固定种子生成，只用于校验 1–6 人/侧的布局与演出，不读写存档。 */
const ALLY = ['沈青岚', '叶知微', '陆含章', '松岑真人', '顾云舟', '苍月灵狼'];
const ENEMY = ['玄渊长老', '紫霄使', '寒潭灵蟒', '铁甲傀', '墨衡', '玉衡散人'];
function unit(id: string, name: string, i: number, enemy: boolean): CombatUnit {
  // 示例单位只借木人数值，不带木人头像（未指定时显示名字印章）
  const { portrait: _portrait, ...u } = createDummyCombatUnit(SKILL_CONFIG.dummies[Math.min(2, i % 3)]);
  return {
    ...u, id, name, kind: enemy ? (i === 3 ? 'puppet' : i === 2 ? 'monster' : 'cultivator') : 'cultivator',
    stats: { ...u.stats, speed: 140 - i * 9 - (enemy ? 4 : 0), accuracy: 95 },
  };
}
export default function BattlePreview() {
  const q = new URLSearchParams(location.search);
  const count = (key: string, fallback: number) => {
    const n = Number(q.get(key));
    return Number.isInteger(n) && n >= 1 && n <= 6 ? n : fallback;
  };
  const ally = count('ally', 2);
  const picked = (q.get('monsters') ?? '').split(',').map((id) => getMonster(id.trim())).filter((m) => !!m).slice(0, 6);
  const enemy = picked.length || count('enemy', 3);
  const monsterKey = picked.map((m) => m.id).join(',');
  const [petSpecies, petStage] = (q.get('pet') ?? '').split(':');
  const stage = Number(petStage) as PetInstance['bloodStage'];
  const pet = (PET_SPECIES as readonly string[]).includes(petSpecies) && [1, 2, 3, 4].includes(stage)
    ? getPetBattleInput({ speciesId: petSpecies as PetInstance['speciesId'], petId: 1, nickname: '', periodIndex: 0, bloodStage: stage,
        progress: 0, blood: 0, paidEssence: 0, aptitudes: { attack: 0, health: 0, accuracy: 0, crit: 0, physicalResist: 0, magicResist: 0 },
        king: false, emperor: false, locked: false })
    : undefined;
  const art = (key: string) => (q.get(key) ?? '').split(',').map((k) => k.trim()).filter(isPortraitKey).slice(0, 6);
  const allyArt = art('allyArt'), enemyArt = art('enemyArt'), artKey = `${allyArt.join(',')}|${enemyArt.join(',')}`;
  const withArt = (u: CombatUnit, key?: string): CombatUnit => (key ? { ...u, portrait: battlePortraitPath(key) } : u);
  const golem = ['wood', 'iron', 'copper', 'silver'].includes(q.get('golem') ?? '') ? q.get('golem') : null;
  const report = useMemo(() => runTeamBattle({
    allies: ALLY.slice(0, ally).map((n, i) => {
      const u = withArt(unit(i ? `ally-${i + 1}` : 'player', n, i, false), allyArt[i]);
      return i === 0 && pet ? { ...u, petSystemVersion: 2 as const, companions: [], activePet: pet } : u;
    }),
    enemies: Array.from({ length: enemy }, (_, i) => {
      const base = withArt(unit(i ? `enemy-${i + 1}` : 'enemy', ENEMY[i], i, true), enemyArt[i]);
      const m = picked[i];
      if (i === 0 && golem) return { ...base, name: ({ wood: '木甲人', iron: '铁甲人', copper: '铜甲人', silver: '银甲人' } as Record<string, string>)[golem], kind: 'puppet' as const, portrait: `/assets/npc/golem_${golem}.webp` };
      return m ? { ...base, name: m.name, kind: monsterUnitKind(m), monsterId: m.id,
        ...(q.get('signatures')==='1'?{monsterSkillVersion:1 as const,monsterTier:'normal' as const}:{}) } : base;
    }),
  }, { keyLow: 11, keyHigh: 2026 }), [ally, enemy, monsterKey, pet?.speciesId, pet?.bloodStage, golem, artKey]);
  const ref: BattleSceneRef = { id: q.get('scene') ?? 'arena', kind: 'battle' };
  return (
    <main style={{ padding: 12, minHeight: '100dvh', background: '#e9e6dd' }}>
      <XingluoBattle report={report} scene={resolveBattleScene(ref)} />
    </main>
  );
}
