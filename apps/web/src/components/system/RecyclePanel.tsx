import { useState } from 'react';
import { getSystemRecycleMax, getSystemRecycleRate, type SystemCommand } from '@xianxia/shared';
import { useSystem } from './systemBits';

type Submit = (command: SystemCommand) => Promise<unknown>;

function Converter({ source, submit, busy }: { source: 'cultivation' | 'spiritStone'; submit: Submit; busy: boolean }) {
  const { player } = useSystem();
  const rate = getSystemRecycleRate(player, source);
  const max = getSystemRecycleMax(player, source);
  const [points, setPoints] = useState(10);
  const amount = Math.max(1, Math.min(points, Math.max(1, max)));
  const name = source === 'cultivation' ? '修为' : '灵石';
  return (
    <article className={`sys-converter is-${source}`}>
      <span className="sys-card-corner is-tl" aria-hidden="true" />
      <span className="sys-card-corner is-br" aria-hidden="true" />
      <header>
        <span className="sys-converter-orb" aria-hidden="true">{source === 'cultivation' ? '修' : '石'}</span>
        <div>
          <h4>{name}回收</h4>
          <p>{rate ? <>每 <b>{rate.toLocaleString('zh-CN')}</b> {name}兑换 1 点金色系统点</> : '当前境界无法回收'}</p>
        </div>
      </header>
      <div className="sys-converter-flow" aria-hidden="true">
        <span>{name}</span><i /><span>金色系统点</span>
      </div>
      <label className="sys-converter-input">
        <span>兑换点数</span>
        <input type="number" min={1} max={Math.max(1, max)} value={points}
          onChange={(e) => setPoints(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
      </label>
      <div className="sys-quick">
        {[10, 100, 1000].map((n) => (
          <button key={n} type="button" className="sys-chip" disabled={max < 1} onClick={() => setPoints(Math.min(n, Math.max(1, max)))}>{n}</button>
        ))}
        <button type="button" className="sys-chip" disabled={max < 1} onClick={() => setPoints(Math.max(1, max))}>最大 {max.toLocaleString('zh-CN')}</button>
      </div>
      <p className="sys-converter-cost">消耗 <b>{(amount * rate).toLocaleString('zh-CN')}</b> {name} → 获得 <b>{amount.toLocaleString('zh-CN')}</b> 点</p>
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
      <p className="sys-section-lead">金色系统点用于青铜、赤铁、白银三档抽奖，一直用到化神。汇率随境界变化：境界越高，修为与灵石越充裕，兑换所需也越多。</p>
      <div className="sys-recycle-grid">
        <Converter source="cultivation" submit={submit} busy={busy} />
        <Converter source="spiritStone" submit={submit} busy={busy} />
      </div>
      <p className="sys-muted">回收只消耗当前修为余额，不会跌落境界层数；青色、红色系统点将在后续世界开放回收途径。</p>
    </section>
  );
}
