import { syncClient } from '../../services/syncClient';
import { GameButton } from '../game/GameButton';
import { useEffect, useState } from 'react';
import {
  SYSTEM_CONFIG, getRealmConfig, getSubsystem, getSystemDrawPlan, getSystemItem, getSystemPoolOdds, getSystemPoolStatus,
  type SystemState, type SystemPoolId,
} from '@xianxia/shared';
import { PoolSeal, useSystem, type useSystemSubmit } from './systemBits';
import { drawResultLabel, systemArt, tierName } from '../../lib/systemPresentation';

type Submit = ReturnType<typeof useSystemSubmit>['submit'];
type Draw = NonNullable<SystemState['lastDraw']>;
const CURRENCY_NAME = Object.fromEntries(SYSTEM_CONFIG.currencies.map((c) => [c.id, c.name]));

const ITEM_ART: Record<string, string> = { claimCard: 'claimCard', bloodChest: 'bloodChest', artifactChest: 'artifactChest' };
/** 开奖卡面图标：碎片用碎片晶体（按品阶染光），经验与道具用各自图标；无素材时回退为宝石形。 */
function RevealIcon({ result }: { result: NonNullable<ReturnType<typeof useSystem>['sys']['lastDraw']>['results'][number] }) {
  const art = result.type === 'fragment' ? systemArt('fragment')
    : result.type === 'exp' ? systemArt('systemExp')
    : systemArt(ITEM_ART[result.item] ?? result.item);
  return art ? <img className="sys-reveal-art" src={art} alt="" aria-hidden="true" /> : <span className="sys-reveal-gem" aria-hidden="true" />;
}

function Reveal({ draw, onClose }: { draw: Draw; onClose: () => void }) {
  const [shown, setShown] = useState(0);
  const total = draw.results.length;
  useEffect(() => {
    setShown(0);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setShown(total); return; }
    let i = 0;
    const t = window.setInterval(() => { i++; setShown(i); if (i >= total) window.clearInterval(t); }, 140);
    return () => window.clearInterval(t);
  }, [total]);
  const pool = SYSTEM_CONFIG.pools.find((p) => p.id === draw.poolId);
  return (
    <div className="sys-reveal" role="dialog" aria-modal="true" aria-label="抽奖结果">
      <div className="sys-reveal-halo" aria-hidden="true" />
      <div className="sys-reveal-box">
        <h3>{pool?.name}天机 · {draw.results.length === 10 ? '十连' : '单抽'}{draw.free ? '（免费）' : ''}</h3>
        <ol className={`sys-reveal-grid is-${draw.results.length}`}>
          {draw.results.map((r, i) => {
            const label = drawResultLabel(r);
            return (
              <li key={i} className={i < shown ? 'is-shown' : ''} data-tier={label.tier}>
                <span className="sys-reveal-card">
                  <span className="sys-reveal-back" aria-hidden="true" />
                  <span className="sys-reveal-face">
                    <RevealIcon result={r} />
                    <b>{label.title}</b>
                    <small>{label.sub}</small>
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        <GameButton skin="custom" type="button" className="sys-btn is-gold is-wide" onClick={onClose} autoFocus>收入囊中</GameButton>
      </div>
    </div>
  );
}

export function DrawPanel({ submit, busy }: { submit: Submit; busy: boolean }) {
  const { player, sys } = useSystem();
  const pools = SYSTEM_CONFIG.pools.filter(p => getSystemPoolStatus(player, p, syncClient.systemPoolRules) === 'open');
  const [selected, setSelected] = useState<SystemPoolId | undefined>(pools.at(-1)?.id);
  const [reveal, setReveal] = useState<Draw | null>(null);
  const pool = pools.find(p => p.id === selected) ?? pools.at(-1);
  if (!pool) return null;
  const next = SYSTEM_CONFIG.pools.find(p => p.requires === pool.id && p.worldLayers.includes(player.worldLayer) && !pools.includes(p));
  const odds = getSystemPoolOdds(player, pool.id);
  const single = getSystemDrawPlan(player, pool.id, 1), ten = getSystemDrawPlan(player, pool.id, 10);
  const draw = async (count: 1 | 10) => {
    const result = await submit({ type: 'draw', pool: pool.id, count });
    if (result.draw) setReveal(result.draw);
  };
  return (
    <section className="sys-draw" aria-label="系统抽奖">
      <div className="sys-pool-rail" role="tablist" aria-label="抽奖档位">
        {pools.map(p => (
          <GameButton skin="custom" key={p.id} type="button" role="tab" aria-selected={p.id === pool.id}
            className={`sys-pool-tab${p.id === pool.id ? ' is-active' : ''}`}
            onClick={() => setSelected(p.id)}>
            <PoolSeal id={p.id} />
            <span>{p.name}</span>
            <small>{p.cost} {CURRENCY_NAME[p.currency]?.slice(0, 2)}/抽</small>
          </GameButton>
        ))}
      </div>
      <div className="sys-draw-stage" data-pool={pool.id}>
        <div className="sys-draw-altar" aria-hidden="true">
          <span className="sys-altar-ring is-outer" />
          <span className="sys-altar-ring is-inner" />
          <PoolSeal id={pool.id} size="lg" />
        </div>
        <h3 className="sys-draw-title">{pool.name}天机</h3>
            <p className="sys-draw-meta">
              今日已抽 <b>{sys.daily.draws}</b> / {SYSTEM_CONFIG.dailyDrawLimit} ·
              持有{CURRENCY_NAME[pool.currency]} <b>{sys.points[pool.currency].toLocaleString('zh-CN')}</b>
            </p>
            <div className="sys-draw-buttons">
              <GameButton skin="custom" type="button" className="sys-btn is-large" disabled={busy || single.remaining < 1 || sys.points[pool.currency] < single.cost} onClick={() => void draw(1)}>
                单抽<small>{single.cost} 点</small>
              </GameButton>
              <GameButton skin="custom" type="button" className={`sys-btn is-large is-gold${ten.free ? ' is-pulse' : ''}`} disabled={busy || ten.remaining < 10 || (!ten.free && sys.points[pool.currency] < ten.cost)} onClick={() => void draw(10)}>
                十连<small>{ten.free ? '今日免费' : `${ten.cost} 点`}</small>
              </GameButton>
            </div>
            {next && syncClient.systemPoolRules === 2 && <p className="sys-pool-hint">{next.name}开启条件 · {next.minRealm && `${getRealmConfig(next.minRealm).name}期 · `}激活全部{pool.name}子系统 · {player.commerce.qixian?.lifetime['fragment_'+next.id]?'已持碎片':'祈仙阶购入'+next.name+'系统碎片'}</p>}
            <details className="sys-odds">
              <summary>奖励与概率</summary>
              <ul>
                {odds.map(({ entry, chance }, i) => (
                  <li key={i} data-tier={entry.type === 'fragment' ? entry.tier : entry.type}>
                    <span>
                      {entry.type === 'fragment' ? `${tierName(entry.tier)}${getSubsystem(entry.system)?.name}碎片`
                        : entry.type === 'exp' ? `系统经验 ${entry.amount}` : `${getSystemItem(entry.item)?.name} ×${entry.count}`}
                    </span>
                    <b>{(chance * 100).toFixed(1)}%</b>
                  </li>
                ))}
              </ul>
              <p className="sys-muted">已开启子系统或已集满五枚的碎片不再出现。</p>
            </details>
      </div>
      {reveal && <Reveal draw={reveal} onClose={() => setReveal(null)} />}
    </section>
  );
}
