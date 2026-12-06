import { useCallback, useMemo, useState } from 'react';
import { SKILL_CONFIG, type BattleResult } from '@xianxia/shared';
import { ScrollModal } from './ScrollModal';
import { XingluoBattle } from '../battle/XingluoBattle';
import { resolveBattleScene, type BattleSceneRef } from '../../lib/battleScenes';
function BattlePlayback({
  report,
  settlementNote,
  scene,
}: {
  report: BattleResult;
  settlementNote?: string;
  scene?: BattleSceneRef;
}) {
  const [done, setDone] = useState(false);
  const view = useMemo(() => resolveBattleScene(scene), [scene]);
  const onDone = useCallback(() => setDone(true), []);
  if (!report.logs.length) return <p>本次战斗暂无战报。</p>;
  const ally = report.roster?.find((u) => u.side === 'ally')?.id ?? report.logs[0].player.id;
  const won = report.winnerSide ? report.winnerSide === 'ally' : report.winner === ally;
  const lost = report.winnerSide ? report.winnerSide === 'enemy' : report.winner !== null && report.winner !== ally;
  return (
    <div className="battle-report">
      <XingluoBattle dockLog report={report} scene={view} onDone={onDone} logFooter={done && (
        <div className="battle-settlement" role="status">
          <h3>{won ? '胜出 · 收势' : lost ? '惜败 · 再整招式' : '平局 · 收势'}</h3>
          <p>
            共 {report.totalRounds} 回合 · 上限 {SKILL_CONFIG.battle.maxRounds} 回合{settlementNote ? ` · ${settlementNote}` : ''}
          </p>
        </div>
      )} />
    </div>
  );
}
/** 无战斗结算副作用，只消费引擎不可变战报；演出、重看与跳过都只读同一份结果，关闭卸载时清理播放时钟。 */
export function BattleReportModal({
  report,
  onClose,
  title = '战斗纪要',
  settlementNote,
  scene,
}: {
  report: BattleResult | null;
  onClose: () => void;
  title?: string;
  settlementNote?: string;
  /** 战斗场景：决定战场名、阵营称谓与背景。 */
  scene?: BattleSceneRef;
}) {
  const view = resolveBattleScene(scene);
  return (
    <ScrollModal closePosition="top-right" titleContent={`${view.name} · ${view.subtitle}`} open={report !== null} title={title} onClose={onClose} className="battle-modal">
      {report && <BattlePlayback key={report.logs.length + ':' + report.totalRounds} report={report} settlementNote={settlementNote} scene={scene} />}
    </ScrollModal>
  );
}
