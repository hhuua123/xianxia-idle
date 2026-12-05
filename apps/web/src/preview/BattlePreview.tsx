import { useMemo } from 'react';
import { runTeamBattle, SKILL_CONFIG, createDummyCombatUnit, type CombatUnit } from '@xianxia/shared';
import { XingluoBattle } from '../components/battle/XingluoBattle';
import { resolveBattleScene, type BattleSceneRef } from '../lib/battleScenes';
import '../index.css';

/** 演出预览：`?battlePreview=1&ally=3&enemy=6&scene=map.qingshilin`。
 * 战报由真实队伍引擎按固定种子生成，只用于校验 1–6 人/侧的布局与演出，不读写存档。 */
const ALLY = ['沈青岚', '叶知微', '陆含章', '松岑真人', '顾云舟', '苍月灵狼'];
const ENEMY = ['玄渊长老', '紫霄使', '寒潭灵蟒', '铁甲傀', '墨衡', '玉衡散人'];
function unit(id: string, name: string, i: number, enemy: boolean): CombatUnit {
  const u = createDummyCombatUnit(SKILL_CONFIG.dummies[Math.min(2, i % 3)]);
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
  const ally = count('ally', 2), enemy = count('enemy', 3);
  const report = useMemo(() => runTeamBattle({
    allies: ALLY.slice(0, ally).map((n, i) => unit(i ? `ally-${i + 1}` : 'player', n, i, false)),
    enemies: ENEMY.slice(0, enemy).map((n, i) => unit(i ? `enemy-${i + 1}` : 'enemy', n, i, true)),
  }, { keyLow: 11, keyHigh: 2026 }), [ally, enemy]);
  const ref: BattleSceneRef = { id: q.get('scene') ?? 'arena', kind: 'battle' };
  return (
    <main style={{ padding: 12, minHeight: '100dvh', background: '#e9e6dd' }}>
      <XingluoBattle report={report} scene={resolveBattleScene(ref)} />
    </main>
  );
}
