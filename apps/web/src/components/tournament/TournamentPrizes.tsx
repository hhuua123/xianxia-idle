import { GameButton } from '../game/GameButton';
import { useState } from 'react';
import {
  RENOWN, getItemConfig, tournamentPrizeRows, type RealmId, type TournamentPrize,
  type TournamentScope, type TournamentTrack,
} from '@xianxia/shared';
import { ScrollModal } from '../game';
import { SCOPE_NAMES, TRACK_NAMES } from './tournamentModel';

const stoneIcon = '/assets/icons/item_spirit_stone.png';

export function PrizeReceipt({ prize }: { prize: TournamentPrize }) {
  return (
    <section className="td-receipt" aria-label="本场所得">
      <small>本场所得 · 已发放</small>
      <div>
        <span><img src={stoneIcon} alt="" />灵石 ×{prize.stones}</span>
        {!!prize.reputation&&<span><img src="/assets/ui/stat_reputation.png" alt=""/>声望 +{prize.reputation}</span>}
        {prize.items.map(({ itemId, quantity }) => {
          const item = getItemConfig(itemId);
          if (!item) return <span key={itemId}>旧藏物品 ×{quantity}</span>;
          return <span key={itemId}><img src={item.icon} alt="" />{item.name} ×{quantity}</span>;
        })}
      </div>
    </section>
  );
}

type Props = { scope: TournamentScope; track: TournamentTrack; realm: RealmId; rank?: number };

export function PrizePreview({ scope, track, realm, rank }: Props) {
  const [open, setOpen] = useState(false);
  const rows = tournamentPrizeRows(scope, track, realm);
  if (!rows.length) return null;
  const pill = getItemConfig(rows[0].prize.items[0].itemId)!;
  return (
    <>
      <GameButton skin="custom" className="td-prize-link" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <img src={pill.icon} alt="" /> 查看名次奖励 <span aria-hidden="true">›</span>
      </GameButton>
      <ScrollModal scene open={open} title="名次奖励" className="td-prize-modal" closePosition="top-right"
        onClose={() => setOpen(false)}>
        <p>{SCOPE_NAMES[scope]} · {TRACK_NAMES[track]}　完赛自动发放</p>
        <p>声望 · 参赛 +{RENOWN.tournament[scope][0]}，前八 +{RENOWN.tournament[scope][1]}，冠军 +{RENOWN.tournament[scope][2]}，取最高档。</p>
        <table>
          <thead><tr>
            <th>名次</th>
            <th><img src={stoneIcon} alt="" />灵石</th>
            <th><img src={pill.icon} alt="" />{pill.name}</th>
            <th>闭关令</th>
          </tr></thead>
          <tbody>
            {rows.map(({ from, to, prize }) => {
              const token = prize.items.find(i => i.itemId !== pill.id);
              const item = token && getItemConfig(token.itemId);
              return (
                <tr key={from} aria-current={!!rank && rank >= from && rank <= to}>
                  <th scope="row">{from === to ? from : from + '–' + to}</th>
                  <td>{prize.stones}</td>
                  <td>{prize.items.find(i => i.itemId === pill.id)?.quantity ?? '—'}</td>
                  <td>{item ? <span><img src={item.icon} alt="" />{item.name.replace('闭关令', '')}</span> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollModal>
    </>
  );
}
