import { useDiscipleAction } from '../disciples/useDiscipleAction';
import { useState } from 'react';
import {
  playerAvatarPath, DISCIPLE_RULES, getEstate,
  getItemConfig,
  guestLimit,
  waitingGuests,
  todayGuests,
  visitOffer,
  visitBlock,
  VISITORS,
  RENOWN_RANKS,
  VISIT_RULES,
  type PlayerState,
  type GuestId,
  type VisitIntent,
  type BattleResult,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { BattleReportModal, GameButton as Button, ScrollModal, SealButton } from '../game';
import './renown.css';

const itemName = (id: string) => getItemConfig(id)?.name ?? id;
function rewards({
  gift,
  qty,
  stones,
  fame,
}: {
  gift?: string;
  qty: number;
  stones: number;
  fame: number;
}) {
  return [
    gift && itemName(gift) + ' ×' + qty,
    stones > 0 && '灵石 +' + stones,
    fame > 0 && '声望 +' + fame,
  ]
    .filter(Boolean)
    .join(' · ');
}
const reasons: Record<string, string> = {
  inventory_full: '纳戒空间不足，整理后可再次应帖。',
  insufficient_materials: '缺少未锁定的灵材。',
  insufficient_spirit_stone: '灵石不足。',
  visit_closed: '拜帖已过期，请查阅今日拜帖。',
  visit_changed: '这封拜帖已处理。',
};
export function GuestEntry({ p }: { p: PlayerState }) {
  const [open, setOpen] = useState(false);
  if (p.qiV2?.balanceVersion !== 2) return null;
  const n = waitingGuests(p);
  return (
    <>
      <Button className="rn-door" skin="custom" aria-label="洞府来客" onClick={() => setOpen(true)}>
        <img src="/assets/renown/letter.png" alt="" />
        来客{n > 0 && <b>{n}</b>}
      </Button>
      {open && <GuestRoom key={p.sect.dayIndex} p={p} close={() => setOpen(false)} />}
    </>
  );
}
function GuestRoom({ p, close }: { p: PlayerState; close: () => void }) {
  const [otherGuests,showOthers]=useState(false);
  const desk=useDiscipleAction(p), pupil=p.disciples?.units.find(u=>u.id===p.disciples?.visitor);
  const book = todayGuests(p);
  const [id, select] = useState<GuestId>(),
    [note, tell] = useState(''),
    [busy, lock] = useState(false);
  const [report, replay] = useState<BattleResult | null>(null);
  const entry =
    book?.entries.find((e) => e.id === id) ?? book?.entries.find((e) => !e.receipt) ?? book?.entries[0];
  const guest = entry && VISITORS[entry.id],
    receipt = entry?.receipt;
  const offer = entry && book && visitOffer(entry.id, book.grade),
    block = entry && book && visitBlock(p, entry.id, book.grade);
  const [confirm, ask] = useState(false);
  async function send(action: VisitIntent['action']) {
    if (busy) return;
    lock(true);
    tell('');
    ask(false);
    const generation = syncClient.getSnapshot().generation;
    try {
      if (action.op !== 'open') select(action.id);
      const result = await confirmProgressionAction(() =>
        useGameStore.getState().growthAction({
          type: 'estate',
          revision: getEstate(p).revision,
          intent: { type: 'visit', day: p.sect.dayIndex, action },
        }),
      );
      if (generation !== syncClient.getSnapshot().generation) return;
      if (!result.confirmed) {
        const message = syncClient.getSnapshot().message;
        tell(reasons[message] || result.feedback.message || '请核对拜帖后再试。');
      } else {
        const outcome = result.response?.actionResults.at(-1) as
          | { guestReport?: BattleResult }
          | undefined;
        if (outcome?.guestReport) replay(outcome.guestReport);
      }
    } catch {
      tell('尚未收到回音，请核对拜帖。');
    } finally {
      lock(false);
    }
  }
  const next = book?.entries.find((e) => !e.receipt);
  return (
    <ScrollModal
      scene
      open
      closePosition="top-right"
      title="洞府来客"
      className="renown-dialog rn-visits"
      onClose={close}
    >
      {pupil&&!otherGuests&&<div className="dt-visit">
        <img alt="" src={playerAvatarPath(pupil.avatar)}/>
        <div><b>{pupil.title||pupil.name} · 叩见师尊</b><p>“弟子得了块灵玉，连同 {DISCIPLE_RULES.visitStones} 灵石，一并奉上。”</p></div>
        <SealButton disabled={desk.busy||busy} onClick={async()=>{if(await desk.send({type:'visit',id:pupil.id}))tell(useGameStore.getState().player.disciples?.notice??'')}}>收下</SealButton>
      </div>}
      {pupil&&guestLimit(p)>0&&<SealButton variant="ink" onClick={()=>showOthers(!otherGuests)}>{otherGuests?'道徒拜帖':'其他来客'}</SealButton>}
      {(!pupil||otherGuests)&&<>
      <div className="rn-banner rn-guest">
        {guest && entry ? (
          <>
            <div>
              <small>
                {guest.role}　·　{guest.subject}
              </small>
              <h3>{guest.name}</h3>
              <p>
                今日拜帖 {(book?.entries.length??0)+(pupil?1:0)} 封　待回 {waitingGuests(p)} 封
              </p>
            </div>
            <img src={'/assets/npc/npc_' + guest.face + '.webp'} alt={guest.name} />
          </>
        ) : (
          <>
            <div>
              <small>山 门　·　知 客 堂</small>
              <h3>{guestLimit(p) ? '有客来访' : '静候佳音'}</h3>
              <p>
                {guestLimit(p)
                  ? '门童收到了 ' + guestLimit(p) + ' 封拜帖'
                  : `声望满 ${RENOWN_RANKS[2].at}，修士会慕名前来。`}
              </p>
            </div>
            <img src="/assets/renown/letter.png" alt="" />
          </>
        )}
      </div>
      {!book && (
        <div className="rn-open">
          <p>
            {guestLimit(p)
              ? '每日子时更换拜帖，来客可逐一接待。'
              : '当前声望 ' + p.reputation + '。完成宗门悬赏、参加大比或论剑，都能扬名川国。'}
          </p>
          {guestLimit(p) > 0 && (
            <SealButton disabled={busy} onClick={() => void send({ op: 'open' })}>
              拆阅拜帖
            </SealButton>
          )}
        </div>
      )}
      {book && entry && guest && offer && (
        <div className="rn-parlour">
          <nav className="rn-tabs" aria-label="今日拜帖">
            {book.entries.map((e) => (
              <Button
                key={e.id}
                skin="custom"
                disabled={busy}
                aria-pressed={entry === e}
                onClick={() => {
                  select(e.id);
                  ask(false);
                  tell('');
                }}
              >
                {VISITORS[e.id].name}
                {e.receipt ? ' ✓' : ''}
              </Button>
            ))}
          </nav>
          <blockquote>{guest.story}</blockquote>
          {receipt ? (
            <section className="rn-signed">
              <b>
                {receipt.choice === 'decline'
                  ? '已婉拒'
                  : receipt.choice === 'tea'
                    ? '已奉茶'
                    : receipt.won === false
                      ? '切磋惜败'
                      : '已应帖'}
              </b>
              <p>
                {receipt.choice === 'decline'
                  ? '来客知你正在清修，已告辞离去。'
                  : receipt.choice === 'tea'
                    ? '一盏清茶，宾主尽欢。'
                    : receipt.won === false
                      ? '胜负已分，沈砚舟拱手道谢。'
                      : guest.end}
              </p>
              <strong>{rewards(receipt)}{receipt.seed && ' · 另赠龙血神藤幼苗'}</strong>
              {next && <SealButton onClick={() => select(next.id)}>下一封拜帖</SealButton>}
            </section>
          ) : (
            <>
              <div className="rn-line">
                <div>
                  <b>{rewards(offer)}</b>
                  {offer.cost && <small>交付 {itemName(offer.cost)} ×1</small>}
                  {offer.stones < 0 && <small>花费 {-offer.stones} 灵石</small>}
                  {entry.id === 'challenger' && (
                    <small>胜出获上列彩头，落败仍得 {VISIT_RULES.duelLoss} 声望</small>
                  )}
                  {block && <small className="rn-low">{reasons[block]}</small>}
                </div>
                <SealButton
                  disabled={busy || !!block}
                  onClick={() => void send({ op: 'accept', id: entry.id })}
                >
                  {guest.verb}
                </SealButton>
              </div>
              <div className="rn-line">
                <div>
                  <b>以茶相待</b>
                  <small>声望 +{VISIT_RULES.tea}，不收取赠礼</small>
                </div>
                <SealButton
                  variant="ink"
                  disabled={busy}
                  onClick={() => void send({ op: 'tea', id: entry.id })}
                >
                  奉茶
                </SealButton>
              </div>
              <div className="rn-footer">
                <p>{confirm ? '婉拒后本次来客将离去。' : '每封拜帖只可回应一次。'}</p>
                {confirm && (
                  <Button skin="link" onClick={() => ask(false)}>
                    返回
                  </Button>
                )}
                <Button
                  skin="link"
                  disabled={busy}
                  onClick={() => (confirm ? void send({ op: 'decline', id: entry.id }) : ask(true))}
                >
                  {confirm ? '确认婉拒' : '婉拒来客'}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
      </>}
      <div role="status">{busy ? '正在回帖…' : desk.note||note}</div>
      <BattleReportModal
        report={report}
        title="洞府问剑"
        scene={{ id: 'estate_visit', kind: 'arena' }}
        settlementNote={receipt ? rewards(receipt) : undefined}
        onClose={() => replay(null)}
      />
    </ScrollModal>
  );
}
