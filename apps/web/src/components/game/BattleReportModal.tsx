import { PhonePanel } from '../phone/PhonePanel';
import { useCallback, useMemo, useState } from 'react';
import { useGameStore } from '../../stores/gameStore';
import { getItemConfig, moduleUnlocked, dailyRealmsUnlocked, getPetYard, getEquipmentEnhancePlan, EQUIPMENT_SLOT_IDS, SKILL_CONFIG, type MapReward, type BattleResult } from '@xianxia/shared';
import { ItemName } from './RealmGrade';
import { formatGameNumber } from '../../utils/formatNumber';
import { ScrollModal } from './ScrollModal';
import { XingluoBattle } from '../battle/XingluoBattle';
import { resolveBattleScene, type BattleSceneRef } from '../../lib/battleScenes';
function DefeatAdvice() {
  const player = useGameStore(s => s.player);
  const enhance = dailyRealmsUnlocked(player) && EQUIPMENT_SLOT_IDS.some(slot => getEquipmentEnhancePlan(player, slot));
  const pet = moduleUnlocked(player,'beasts') && getPetYard(player).owned.length > 0;
  return <p className="battle-advice">别气馁，整备一番再来！可先升级灵根与出战功法，再积累修为突破境界。
    {enhance ? '收集秘境材料，强化身上的装备。' : '去内视看看有没有更合适的装备。'}
    {pet && '也别忘了培养出战灵兽。'}
  </p>;
}
function BattlePlayback({
  report,
  settlementNote,
  reward,
  scene,
  continueInBackground,
  onPlaybackComplete,
}: {
  report: BattleResult;
  settlementNote?: string;
  reward?: MapReward | null;
  scene?: BattleSceneRef;
  onPlaybackComplete?: () => void;
  continueInBackground?: boolean;
}) {
  const [done, setDone] = useState(false);
  const view = useMemo(() => resolveBattleScene(scene), [scene]);
  const onDone = useCallback(() => { setDone(true); onPlaybackComplete?.(); }, [onPlaybackComplete]);
  if (!report.logs.length) return <p>本次战斗暂无战报。</p>;
  const self = report.roster?.find(unit => unit.id === 'player');
  const side = self?.side ?? 'ally';
  const leader = self?.id ?? report.roster?.find(unit => unit.side === side)?.id ?? report.logs[0].player.id;
  const won = report.winnerSide ? report.winnerSide === side : report.winner === leader;
  const lost = report.winnerSide ? report.winnerSide !== side : report.winner !== null && !won;
  return (
    <div className="battle-report">
      <XingluoBattle dockLog continueInBackground={continueInBackground} report={report} scene={view} onDone={onDone} logFooter={done && (
        <div className="battle-settlement" role="status">
          <h3>{scene?.id==='cloud_beast'?'吞天噬界 · 重伤':won ? '胜出 · 收势' : lost ? '惜败 · 再整招式' : '平局 · 收势'}</h3>
          {lost && scene?.id !== 'cloud_beast' && scene?.id !== 'heart_barrier' && (self || leader === 'player') && <DefeatAdvice />}
          <p className="battle-round-note">
            共 {report.totalRounds} 回合 · 上限 {SKILL_CONFIG.battle.maxRounds} 回合{settlementNote ? ` · ${settlementNote}` : ''}
          </p>
          {reward && <PhonePanel title="本次掉落" trigger={`掉落 · ${reward.items.length} 件 · 灵石 +${formatGameNumber(reward.spiritStones)}`} className="phone-drops">
            <section className="battle-drops" aria-label="本次掉落">
            <h4>本次掉落 <small>已结算</small></h4>
            {reward.spiritStones > 0 && <p>灵石 <b>+{formatGameNumber(reward.spiritStones)}</b></p>}
            <ul>{reward.items.map((item, i) => <li key={`${item.itemId}-${i}`}><img src={getItemConfig(item.itemId)?.icon} alt=""/><ItemName itemId={item.itemId} /><b>×{formatGameNumber(item.quantity)}</b></li>)}</ul>
            {!reward.spiritStones && !reward.items.length && <p>本场无掉落</p>}
          </section></PhonePanel>}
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
  continueInBackground,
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
  continueInBackground?: boolean;
  closeLabel?: string;
}) {
  // 连战可能有完全相同的回合数和日志长度。换战报时一并重置播放时钟和结算状态。
  const [playback, setPlayback] = useState({ report, sequence: 0 });
  if (playback.report !== report) setPlayback({ report, sequence: playback.sequence + 1 });
  const view = resolveBattleScene(scene);
  return (
    <ScrollModal scene closeLabel={closeLabel} closePosition="top-right" titleContent={`${view.name} · ${view.subtitle}`} open={report !== null} title={title} onClose={onClose} className="battle-modal">
      {report && <BattlePlayback key={playback.sequence} report={report} settlementNote={settlementNote} reward={reward} scene={scene} continueInBackground={continueInBackground} onPlaybackComplete={onPlaybackComplete} />}
    </ScrollModal>
  );
}
