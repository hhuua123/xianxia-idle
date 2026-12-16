import { useState } from 'react';
import { checkinCalendar, getItemConfig, MAKEUP_COST, MAKEUP_LIMIT } from '@xianxia/shared';
import { ScrollModal, GameButton } from '../game';
import { CoinIcon, useSystem, type useSystemSubmit } from './systemBits';
import './checkin.css';

type Day = ReturnType<typeof checkinCalendar>['days'][number];
function rewardName({ reward }: Day) {
  return reward.kind === 'material' ? getItemConfig(reward.itemId)!.name
    : reward.kind === 'fate' ? '仙缘' : '灵石';
}
function RewardIcon({ reward }: Day) {
  return reward.kind === 'material'
    ? <img src={getItemConfig(reward.itemId)!.icon} alt="" />
    : <CoinIcon kind={reward.kind} />;
}

export function CheckinCalendar({ submit, busy, onClose }: {
  submit: ReturnType<typeof useSystemSubmit>['submit']; busy: boolean; onClose: () => void;
}) {
  const { sys, player } = useSystem();
  const { days, year, month, offset, today, remaining } = checkinCalendar(sys);
  const [selection, select] = useState(today);
  const [error, setError] = useState('');
  const chosen = days.find(d => d.day === selection) ?? days.find(d => d.day === today)!;
  const past = chosen.day < today;
  const blocked = chosen.claimed ? '已领取' : chosen.day > today ? '尚未到期'
    : past && !remaining ? '次数已用完' : past && player.immortalFate < MAKEUP_COST ? '仙缘不足' : '';
  async function claim() {
    if (busy || blocked) return;
    setError('');
    const result = await submit({ type: past ? 'makeup' : 'checkin', day: chosen.day });
    if (!result.ok) setError(result.message);
  }
  return <ScrollModal scene open title="月度签到" closePosition="top-right" onClose={onClose} className="sign-scroll"
    titleContent={<><small>{year} 年</small>{month} 月签到</>}>
    <div className="sign-tally">
      <span>本月已签 <b>{days.filter(d => d.claimed).length}</b> 天</span>
      <span>今日补签剩余 <b>{remaining}/{MAKEUP_LIMIT}</b></span>
    </div>
    <div className="sign-grid">
      {[...'一二三四五六日'].map(w => <span key={w}>{w}</span>)}
      {days.map(d => {
        const status = d.claimed ? '已签到' : d.day === today ? '今日' : d.day < today ? '漏签' : '未到';
        return <GameButton key={d.day} skin="custom" className={'sign-day is-' + d.reward.kind}
          style={d.date === 1 ? { gridColumnStart: offset + 1 } : undefined}
          aria-label={`${d.date}日 ${status} ${rewardName(d)} × ${d.reward.amount}`}
          aria-pressed={chosen.day === d.day} aria-current={d.day === today ? 'date' : undefined}
          data-signed={d.claimed || undefined} disabled={busy}
          onClick={() => { select(d.day); setError(''); }}>
          <small>{d.day === today ? '今日' : d.date}</small>
          <RewardIcon {...d} />
          <b>×{d.reward.amount}</b>
          {d.claimed ? <i>签</i> : d.day < today && <em>补</em>}
        </GameButton>;
      })}
    </div>
    <div className="sign-summary" aria-live="polite">
      <RewardIcon {...chosen} />
      <div><strong>{chosen.date}日 · {rewardName(chosen)} × {chosen.reward.amount}</strong>
        <small>持有 {player.immortalFate} 仙缘</small></div>
      <GameButton skin="custom" className="sign-claim" disabled={!!blocked || busy} onClick={() => void claim()}>
        {busy ? '领取中' : blocked || (past ? `补签 · ${MAKEUP_COST}仙缘` : '今日签到')}
      </GameButton>
    </div>
    <p className="sign-help" role="status">{error || `点选本月漏签日期可补签，每次消耗 ${MAKEUP_COST} 仙缘`}</p>
  </ScrollModal>;
}
