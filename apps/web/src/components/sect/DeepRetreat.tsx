import { useState } from 'react';
import { CULTIVATION_MICROS_PER_POINT, getDeepRetreatPlan, type PlayerState } from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { chineseNumeral } from '../../lib/lobbyPresentation';
import { GameButton, ScrollModal, SealButton } from '../game';
import { BattleReportModal } from '../game/BattleReportModal';

const amount = (micro: string) => (BigInt(micro) / BigInt(CULTIVATION_MICROS_PER_POINT)).toLocaleString('zh-CN');
const layer = (n: number) => '第' + chineseNumeral(n) + '层';

export function DeepRetreat({player, pending, close}: {player: PlayerState; pending: boolean; close: () => void}) {
  const {stages, reduction, day, last, cleared, failed, floor, stage, reason, gainMicro} = getDeepRetreatPlan(player);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [replay, setReplay] = useState(false);
  const total = last?.gains.reduce((sum, gain) => sum + BigInt(gain), 0n) ?? 0n;
  const summary = failed
    ? (last?.report.winner === null ? '平局，未能破障' : '未能破障') + ' · 今日已结束'
    : stage ? (cleared ? '已破' + layer(cleared) : '今日尚未挑战') : '三层皆破 · 闭关圆满';

  async function challenge() {
    if (busy || pending || reason || !stage) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await settledLocalAction(useGameStore.getState().sectAction({type: 'deepRetreat', day, floor}));
      if (result.pending) await syncClient.syncNow();
      const receipt = useGameStore.getState().player.sect.deepRetreat;
      if (receipt?.day === day && receipt.floor === floor) setReplay(true);
      else setMessage(result.pending ? '正在同步心障战果，请稍候。' : result.message);
    } catch {
      setMessage('请等待云端同步，战果以今日记录为准。');
    } finally {
      setBusy(false);
    }
  }

  const showReport = replay && last;
  return <>
    <ScrollModal open={!showReport} scrollBody closePosition="top-right" title="深度闭关"
      className="deep-retreat" onClose={close} footer={
        <div className="deep-retreat-actions">
          {last && <GameButton skin="link" onClick={() => setReplay(true)}>回看战报</GameButton>}
          {stage ? <SealButton onClick={challenge} disabled={busy || pending || !!reason}>
            {busy ? '破障中…' : '挑战' + layer(floor)}
          </SealButton> : <SealButton onClick={close}>出关</SealButton>}
        </div>
      }>
      <div className="deep-retreat-body">
        <header><b>心障试炼</b><span>每日一次 · 单人</span></header>
        <p>心障复制你的功法与本命法宝，气血和攻击按层提升，但不享你的装备加成。双方均无灵兽和助战。{reduction>0 && <b>斩心劫瞳已削弱心障 {reduction}%。</b>}</p>
        <ol aria-label="心障层次">
          {stages.map((row, i) => {
            const current = !!stage && i === cleared;
            const status = i < cleared ? '已破' : current ? '可挑战' : failed && i === cleared ? '未破' : '未开启';
            return <li key={i} aria-current={current ? 'step' : undefined}>
              <b>{layer(i + 1)}</b><span>裸装 {row.strength}%</span>
              <strong>+{row.seconds / 3600} 小时</strong><small>{status}</small>
            </li>;
          })}
        </ol>
        <div role="status">
          <b>{summary}</b>
          {last && <p>今日已得修为 +{amount(String(total))}</p>}
          {reason === 'retreat_storage_full' ? <p>修为储备空间不足，请先突破。本层尚未挑战。</p>
            : stage && gainMicro && <p>本层获胜预计修为 +{amount(gainMicro)}</p>}
          {message && <p>{message}</p>}
        </div>
        <p>逐层结算，未胜即止，已得修为保留。中途退出可在今日继续，子时重置。与普通闭关次数独立。</p>
      </div>
    </ScrollModal>
    {showReport && <BattleReportModal report={last.report} title="心障试炼"
      scene={{id: 'heart_barrier', kind: 'trial', subtitle: layer(last.floor)}}
      settlementNote={failed ? summary : '破障成功 · 修为 +' + amount(last.gains[last.floor - 1])}
      onClose={() => setReplay(false)} />}
  </>;
}
