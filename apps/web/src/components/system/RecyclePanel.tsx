import { useState } from 'react';
import { getSystemRecycleMax, getSystemRecycleRate, type SystemCommand } from '@xianxia/shared';
import { CoinIcon, Stepper, useSystem } from './systemBits';

type Submit = (command: SystemCommand) => Promise<unknown>;

function Converter({ source, submit, busy }: { source: 'cultivation' | 'spiritStone'; submit: Submit; busy: boolean }) {
  const { player } = useSystem();
  const rate = getSystemRecycleRate(player, source);
  const max = getSystemRecycleMax(player, source);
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
          <button key={n} type="button" className="sys-chip" disabled={max < 1} onClick={() => setPoints(Math.min(n, Math.max(1, max)))}>{n}</button>
        ))}
        <button type="button" className="sys-chip" disabled={max < 1} onClick={() => setPoints(Math.max(1, max))}>最大 {max.toLocaleString('zh-CN')}</button>
      </div>
      <p className="sys-converter-cost">消耗 <b>{(amount * rate).toLocaleString('zh-CN')}</b> <img src={icon} alt={name}/> → 获得 <b>{amount.toLocaleString('zh-CN')}</b> <CoinIcon kind="gold"/> 金色系统点</p>
      <button type="button" className="sys-btn is-gold is-wide" disabled={busy || max < amount || !rate}
        onClick={() => void submit({ type: 'recycle', source, points: amount })}>
        回收
      </button>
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
