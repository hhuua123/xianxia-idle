import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DISCIPLE_RULES as R,
  DISCIPLE_TIERS,
  countUnlockedItem,
  getItemConfig,
  playerAvatarPath,
  type Disciple,
} from '@xianxia/shared';
import { recruitCards, recruitOdds, type RecruitCard } from '../../lib/discipleRecruit';
import { ScrollModal, SealButton } from '../game';
import type { Desk } from './useDiscipleAction';
import './recruit.css';

type Tier = Disciple['tier'];
type Draw = { id: number; tier: Tier; cards: RecruitCard[] };
const ticket = (tier: Tier) => 'disciple_recruit_' + tier;
const STONE = { name: '灵石', icon: '/assets/lobby_v2/icons/stat_spirit_stone.png' };
const lootOf = (id: string) => (id ? getItemConfig(id)! : STONE);
const OMEN_MS = 950;
const CARD_MS = 130;
const DISCIPLE_MS = 620;

export function Recruit({ p, busy, run }: Desk) {
  const [tier, set] = useState<Tier>(
    () => DISCIPLE_TIERS.find((t) => countUnlockedItem(p, ticket(t))) ?? 'blue',
  );
  const [draw, reveal] = useState<Draw>();
  const [odds, showOdds] = useState(false);
  const left = countUnlockedItem(p, ticket(tier)),
    seats = p.disciples?.units.filter((v) => v.tier === tier).length ?? 0,
    pity = p.disciples?.pity[tier] ?? 0,
    full = seats >= R.seats,
    rates = recruitOdds(full);
  async function open(count: 1 | 10) {
    const result = await run({ type: 'recruit', tier, count });
    const cards = result?.confirmed ? recruitCards(result.response, tier, count) : [];
    if (cards.length) reveal({ id: Date.now(), tier, cards });
  }
  return (
    <div className="dt-recruit" data-tier={tier}>
      <div className="rd-rail" role="group" aria-label="招募卷品阶">
        {DISCIPLE_TIERS.map((t) => (
          <button key={t} data-tier={t} aria-pressed={tier === t} disabled={busy} onClick={() => set(t)}>
            <img alt="" src={getItemConfig(ticket(t))!.icon} />
            <strong>{R.tiers[t].name}</strong>
            <span>× {countUnlockedItem(p, ticket(t))}</span>
          </button>
        ))}
      </div>
      <div className="rd-stage" data-casting={busy || undefined}>
        <div className="rd-altar" aria-hidden="true">
          <i className="rd-glow" />
          <i className="rd-ring" />
          <i className="rd-ring is-inner" />
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <i key={n} className="rd-mote" style={{ ['--n' as string]: n }} />
          ))}
          <img key={tier} src={getItemConfig(ticket(tier))!.icon} alt="" />
        </div>
        <div className="rd-panel">
          <h3>{R.tiers[tier].name}师缘</h3>
          <p>
            持卷 <b>{left}</b> · 门下 <b>{seats}</b> / {R.seats} 席
          </p>
          <div className="rd-pity" aria-hidden="true">
            {Array.from({ length: R.pity }, (_, n) => (
              <i key={n} data-lit={n < pity || undefined} />
            ))}
          </div>
          <small>
            {full ? '门下已满，本品只得物资，保底不变' : '至多再用 ' + (R.pity - pity) + ' 卷必得同品道徒'}
          </small>
          <div className="dt-row">
            {([1, 10] as const).map((count) => (
              <SealButton
                key={count}
                disabled={busy || left < count}
                variant={count === 1 ? 'jade' : 'gold'}
                onClick={() => void open(count)}
              >
                {count === 1 ? '单招' : '十招'}
              </SealButton>
            ))}
          </div>
          <button className="rd-odds-link" onClick={() => showOdds(true)}>
            奖励与概率
          </button>
        </div>
      </div>
      {odds && (
        <ScrollModal open title="奖励与概率" onClose={() => showOdds(false)}>
          <ul className="rd-odds">
            <li>
              <span>{R.tiers[tier].name}道徒</span>
              <b>{(rates.disciple * 100).toFixed(1)}%</b>
            </li>
            {rates.loot.map((l) => (
              <li key={l.itemId}>
                <img src={lootOf(l.itemId).icon} alt="" />
                <span>
                  {lootOf(l.itemId).name} ×{l.amount}
                </span>
                <b>{(l.chance * 100).toFixed(1)}%</b>
              </li>
            ))}
          </ul>
          <p>
            连续 {R.pity - 1} 卷未得道徒，下一卷必得。本品满 {R.seats} 席后只得物资。
          </p>
        </ScrollModal>
      )}
      {draw && <Reveal key={draw.id} draw={draw} onClose={() => reveal(undefined)} />}
    </div>
  );
}

/** 开卷：先聚光，再逐张翻牌，新道徒压轴。点击任意处可跳过。 */
function Reveal({ draw, onClose }: { draw: Draw; onClose: () => void }) {
  const { cards, tier } = draw,
    total = cards.length;
  const dialog = useRef<HTMLDialogElement>(null),
    accept = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? total : -1,
  );
  const done = shown >= total,
    gained = cards.filter((c) => c.kind === 'disciple').length;
  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (done) {
      accept.current?.querySelector('button')?.focus({ preventScroll: true });
      return;
    }
    const wait = shown < 0 ? OMEN_MS : cards[shown].kind === 'disciple' ? DISCIPLE_MS : CARD_MS;
    const timer = window.setTimeout(() => setShown((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [shown, done, cards]);
  return createPortal(
    <dialog
      ref={dialog}
      className="rd-reveal"
      aria-label="纳徒结果"
      data-tier={tier}
      data-phase={shown < 0 ? 'omen' : done ? 'done' : 'deal'}
      data-lucky={gained > 0 || undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (done) onClose();
        else setShown(total);
      }}
      onClick={() => !done && setShown(total)}
    >
      <i className="rd-halo" aria-hidden="true" />
      {shown < 0 ? (
        <div className="rd-omen" aria-hidden="true">
          <i />
          <img src={getItemConfig(ticket(tier))!.icon} alt="" />
        </div>
      ) : (
        <div className="rd-box">
          <h3>
            {R.tiers[tier].name}师缘 · {total === 1 ? '单招' : '十招'}
          </h3>
          <ol className={'rd-cards is-' + total}>
            {cards.map((c, i) => (
              <li
                key={i}
                data-kind={c.kind}
                data-shown={i < shown || undefined}
                style={{ ['--i' as string]: i }}
              >
                <div>
                  <span className="rd-back" aria-hidden="true" />
                  <span className="rd-face" aria-hidden={i >= shown || undefined}>
                    {c.kind === 'disciple' ? (
                      <>
                        <img src={playerAvatarPath(c.unit.avatar)} alt="" />
                        <b>{c.unit.name}</b>
                        <small>{R.roots[c.unit.root]}</small>
                        <small>资质 {c.unit.apt}</small>
                      </>
                    ) : (
                      <>
                        <img src={lootOf(c.itemId).icon} alt="" />
                        <b>{lootOf(c.itemId).name}</b>
                        <small>×{c.amount}</small>
                      </>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ol>
          <div className="rd-accept" ref={accept}>
            {done ? (
              <>
                <p role="status">
                  {gained ? '喜得道徒 ' + gained + ' 人，已录入门籍' : '此番缘分未至，物资已收入纳戒'}
                </p>
                <SealButton variant="gold" onClick={onClose}>
                  {gained ? '收入门下' : '收入囊中'}
                </SealButton>
              </>
            ) : (
              <p>轻触跳过</p>
            )}
          </div>
        </div>
      )}
    </dialog>,
    document.body,
  );
}
