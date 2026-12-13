import { ConfirmDialog } from '../game/ConfirmButton';
import { GameButton } from '../game/GameButton';
import { useState } from 'react';
import { getSystemRecycleMax, getSystemRecycleRate, type SystemCommand } from '@xianxia/shared';
import { CoinIcon, Stepper, useSystem } from './systemBits';

type Submit = (command: SystemCommand) => Promise<unknown>;

function Converter({ source, submit, busy }: { source: 'cultivation' | 'spiritStone'; submit: Submit; busy: boolean }) {
  const { player } = useSystem();
  const rate = getSystemRecycleRate(player, source);
  const max = getSystemRecycleMax(player, source);
  const [quote, setQuote] = useState<{ amount: number; rate: number } | null>(null);
  const stale = !!quote && (quote.rate !== rate || quote.amount > max);
  const [points, setPoints] = useState(10);
  const amount = Math.max(1, Math.min(points, Math.max(1, max)));
  const icon = source === 'cultivation' ? '/assets/lobby_v2/icons/stat_cultivation.png' : '/assets/lobby_v2/icons/stat_spirit_stone.png';
  const name = source === 'cultivation' ? '修为' : '灵石';
  return (
    <article className={`sys-converter is-${source}`}>
      <span className="sys-card-corner is-tl" aria-hidden="true" />
      <span className="sys-card-corner is-br" aria-hidden="true" />
      <header>
        <img className="sys-converter-orb" src={icon} alt="" />
        <div>
          <h4>{name}回收</h4>
          <p>{rate ? <>每 <b>{rate.toLocaleString('zh-CN')}</b> {name}兑换 1 点金色系统点</> : '当前境界无法回收'}</p>
        </div>
      </header>
      <div className="sys-converter-flow" aria-hidden="true">
        <span><img src={icon} alt=""/>{name}</span><i /><span><CoinIcon kind="gold"/>金色系统点</span>
      </div>
      <div className="sys-converter-input">
        <span>兑换点数</span>
        <Stepper label={`${name}兑换点数`} value={amount} max={max} onChange={setPoints} />
      </div>
      <div className="sys-quick">
        {[10, 100, 1000].map((n) => (
          <GameButton skin="custom" key={n} type="button" className="sys-chip" disabled={max < 1} onClick={() => setPoints(Math.min(n, Math.max(1, max)))}>{n}</GameButton>
        ))}
        <GameButton skin="custom" type="button" className="sys-chip" disabled={max < 1} onClick={() => setPoints(Math.max(1, max))}>最大 {max.toLocaleString('zh-CN')}</GameButton>
      </div>
      <p className="sys-converter-cost">消耗 <b>{(amount * rate).toLocaleString('zh-CN')}</b> <img src={icon} alt={name}/> → 获得 <b>{amount.toLocaleString('zh-CN')}</b> <CoinIcon kind="gold"/> 金色系统点</p>
      <GameButton skin="custom" type="button" className="sys-btn is-gold is-wide" disabled={busy || max < amount || !rate}
        onClick={() => setQuote({ amount, rate })}>
        回收
      </GameButton>
      {quote && <ConfirmDialog title={name + '回收'} label="确认回收" risk="change"
        resetKey={source + ':' + quote.amount + ':' + quote.rate} disabled={busy || stale}
        onCancel={() => setQuote(null)} onConfirm={() => {
          setQuote(null);
          void submit({ type: 'recycle', source, points: quote.amount });
        }}>
        <p>扣除 <strong>{(quote.amount * quote.rate).toLocaleString('zh-CN')} {name}</strong>，获得 {quote.amount.toLocaleString('zh-CN')} 点金色系统点。</p>
        <p>回收后无法换回{name}。{source === 'cultivation' && '当前修为进度减少，境界保留。'}</p>
        {stale && <p role="alert">余额或兑换比例已变化，请取消后重新核对。</p>}
      </ConfirmDialog>}
    </article>
  );
}

export function RecyclePanel({ submit, busy }: { submit: Submit; busy: boolean }) {
  return (
    <section className="sys-recycle" aria-label="系统回收">
      <p className="sys-section-lead">回收所得可用于抽奖，不会跌落境界。</p>
      <div className="sys-recycle-grid">
        <Converter source="cultivation" submit={submit} busy={busy} />
        <Converter source="spiritStone" submit={submit} busy={busy} />
      </div>
    </section>
  );
}
