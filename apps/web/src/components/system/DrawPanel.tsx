import { useEffect, useRef, useState } from 'react';
import {
  SYSTEM_CONFIG, getSubsystem, getSystemDrawPlan, getSystemItem, getSystemPoolOdds, getSystemPoolStatus,
  type SystemCommand, type SystemPoolId,
} from '@xianxia/shared';
import { PoolSeal, useSystem } from './systemBits';
import { drawResultLabel, systemArt, tierName } from '../../lib/systemPresentation';

type Submit = (command: SystemCommand) => Promise<unknown>;
const CURRENCY_NAME = Object.fromEntries(SYSTEM_CONFIG.currencies.map((c) => [c.id, c.name]));

const ITEM_ART: Record<string, string> = { claimCard: 'claimCard', bloodChest: 'bloodChest', artifactChest: 'artifactChest' };
/** 开奖卡面图标：碎片用碎片晶体（按品阶染光），经验与道具用各自图标；无素材时回退为宝石形。 */
function RevealIcon({ result }: { result: NonNullable<ReturnType<typeof useSystem>['sys']['lastDraw']>['results'][number] }) {
  const art = result.type === 'fragment' ? systemArt('fragment')
    : result.type === 'exp' ? systemArt('systemExp')
    : systemArt(ITEM_ART[result.item] ?? result.item);
  return art ? <img className="sys-reveal-art" src={art} alt="" aria-hidden="true" /> : <span className="sys-reveal-gem" aria-hidden="true" />;
}

function Reveal({ onClose }: { onClose: () => void }) {
  const { sys } = useSystem();
  const draw = sys.lastDraw;
  const [shown, setShown] = useState(0);
  // 挂机结算会不断生成新的存档对象，只能以抽奖序号作为翻牌触发键，否则每次刷新都会重翻。
  const serial = draw?.serial;
  const total = draw?.results.length ?? 0;
  useEffect(() => {
    if (serial === undefined) return;
    setShown(0);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setShown(total); return; }
    let i = 0;
    const t = window.setInterval(() => { i++; setShown(i); if (i >= total) window.clearInterval(t); }, 140);
    return () => window.clearInterval(t);
  }, [serial, total]);
  if (!draw) return null;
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
        <button type="button" className="sys-btn is-gold is-wide" onClick={onClose} autoFocus>收入囊中</button>
      </div>
    </div>
  );
}

export function DrawPanel({ submit, busy }: { submit: Submit; busy: boolean }) {
  const { player, sys } = useSystem();
  const pools = SYSTEM_CONFIG.pools.map((p) => ({ pool: p, status: getSystemPoolStatus(player, p) })).filter((x) => x.status !== 'hidden');
  const openPools = pools.filter((x) => x.status === 'open');
  const [selected, setSelected] = useState<SystemPoolId>(openPools.at(-1)?.pool.id ?? 'bronze');
  const [reveal, setReveal] = useState(false);
  const waiting = useRef<number | null>(null);
  useEffect(() => {
    if (waiting.current !== null && sys.lastDraw && sys.lastDraw.serial !== waiting.current) {
      waiting.current = null;
      setReveal(true);
    }
  }, [sys.lastDraw?.serial]);
  const pool = SYSTEM_CONFIG.pools.find((p) => p.id === selected)!;
  const status = getSystemPoolStatus(player, pool);
  const odds = getSystemPoolOdds(player, pool.id);
  const single = getSystemDrawPlan(player, pool.id, 1), ten = getSystemDrawPlan(player, pool.id, 10);
  const draw = async (count: 1 | 10) => {
    waiting.current = sys.lastDraw?.serial ?? -1;
    const result = await submit({ type: 'draw', pool: pool.id, count }) as { ok: boolean; pending?: boolean } | undefined;
    if (result && !result.ok && !result.pending) waiting.current = null;
  };
  return (
    <section className="sys-draw" aria-label="系统抽奖">
      <div className="sys-pool-rail" role="tablist" aria-label="抽奖档位">
        {pools.map(({ pool: p, status: s }) => (
          <button key={p.id} type="button" role="tab" aria-selected={p.id === selected}
            className={`sys-pool-tab${p.id === selected ? ' is-active' : ''}${s !== 'open' ? ' is-future' : ''}`}
            onClick={() => setSelected(p.id)}>
            <PoolSeal id={p.id} />
            <span>{p.name}</span>
            <small>{s === 'open' ? `${p.cost} ${CURRENCY_NAME[p.currency]?.slice(0, 2)}/抽` : '大晋开放'}</small>
          </button>
        ))}
        <p className="sys-pool-hint">当前档位全部子系统开启并升满后，显现下一档天机。</p>
      </div>
      <div className="sys-draw-stage" data-pool={pool.id}>
        <div className="sys-draw-altar" aria-hidden="true">
          <span className="sys-altar-ring is-outer" />
          <span className="sys-altar-ring is-inner" />
          <PoolSeal id={pool.id} size="lg" />
        </div>
        <h3 className="sys-draw-title">{pool.name}天机</h3>
        {status === 'open' ? (
          <>
            <p className="sys-draw-meta">
              今日已抽 <b>{sys.daily.draws}</b> / {SYSTEM_CONFIG.dailyDrawLimit} ·
              持有{CURRENCY_NAME[pool.currency]} <b>{sys.points[pool.currency].toLocaleString('zh-CN')}</b>
            </p>
            <div className="sys-draw-buttons">
              <button type="button" className="sys-btn is-large" disabled={busy || single.remaining < 1 || sys.points[pool.currency] < single.cost} onClick={() => void draw(1)}>
                单抽<small>{single.cost} 点</small>
              </button>
              <button type="button" className={`sys-btn is-large is-gold${ten.free ? ' is-pulse' : ''}`} disabled={busy || ten.remaining < 10 || (!ten.free && sys.points[pool.currency] < ten.cost)} onClick={() => void draw(10)}>
                十连<small>{ten.free ? '今日免费' : `${ten.cost} 点`}</small>
              </button>
            </div>
            <div className="sys-odds">
              <h4>可出天机</h4>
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
            </div>
          </>
        ) : (
          <p className="sys-draw-meta">此档天机将在大晋篇开放。</p>
        )}
      </div>
      {reveal && <Reveal onClose={() => setReveal(false)} />}
    </section>
  );
}
