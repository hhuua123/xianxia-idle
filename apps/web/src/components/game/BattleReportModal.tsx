import { useCallback, useMemo, useState } from 'react';
import { SKILL_CONFIG, type MapReward, type BattleResult } from '@xianxia/shared';
import { ItemName } from './RealmGrade';
import { formatGameNumber } from '../../utils/formatNumber';
import { ScrollModal } from './ScrollModal';
import { XingluoBattle } from '../battle/XingluoBattle';
import { resolveBattleScene, type BattleSceneRef } from '../../lib/battleScenes';
function BattlePlayback({
  report,
  settlementNote,
  reward,
  scene,
  onPlaybackComplete,
}: {
  report: BattleResult;
  settlementNote?: string;
  reward?: MapReward | null;
  scene?: BattleSceneRef;
  onPlaybackComplete?: () => void;
}) {
  const [done, setDone] = useState(false);
  const view = useMemo(() => resolveBattleScene(scene), [scene]);
  const onDone = useCallback(() => { setDone(true); onPlaybackComplete?.(); }, [onPlaybackComplete]);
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
          {reward && <section className="battle-drops" aria-label="本次掉落">
            <h4>本次掉落 <small>已结算</small></h4>
            {reward.spiritStones > 0 && <p>灵石 <b>+{formatGameNumber(reward.spiritStones)}</b></p>}
            <ul>{reward.items.map((item, i) => <li key={`${item.itemId}-${i}`}><ItemName itemId={item.itemId} /><b>×{formatGameNumber(item.quantity)}</b></li>)}</ul>
            {!reward.spiritStones && !reward.items.length && <p>本场无掉落</p>}
          </section>}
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
  reward,
  scene,
  onPlaybackComplete,
  closeLabel,
}: {
  report: BattleResult | null;
  onClose: () => void;
  title?: string;
  settlementNote?: string;
  reward?: MapReward | null;
  /** 战斗场景：决定战场名、阵营称谓与背景。 */
  scene?: BattleSceneRef;
  /** 演出完成（含跳过）通知；不触发任何结算。 */
  onPlaybackComplete?: () => void;
  closeLabel?: string;
}) {
  const view = resolveBattleScene(scene);
  return (
    <ScrollModal closeLabel={closeLabel} closePosition="top-right" titleContent={`${view.name} · ${view.subtitle}`} open={report !== null} title={title} onClose={onClose} className="battle-modal">
      {report && <BattlePlayback key={report.logs.length + ':' + report.totalRounds} report={report} settlementNote={settlementNote} reward={reward} scene={scene} onPlaybackComplete={onPlaybackComplete} />}
    </ScrollModal>
  );
}
