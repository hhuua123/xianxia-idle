import { getItemConfig } from '@xianxia/shared';
import { useState } from 'react';
import { TRAVEL, type Puzzle } from '@xianxia/shared';
import { ScrollModal } from '../game';
import { puzzleTime } from './PuzzleRecords';

type Props = {
  game: number;
  tier: number;
  status: Exclude<Puzzle['status'], 'playing'>;
  loot?: string[];
  capped?: boolean;
  ms?: number;
  record?: boolean;
  playerKey?: string;
  seq?: number;
};

// Only acknowledgement is local. Opening, dismissing and reloading never claim a prize.
export function PuzzleResult({ game, tier, status, loot, capped, ms, record, playerKey, seq }: Props) {
  const [open, setOpen] = useState(() => {
    try { return !playerKey || sessionStorage.getItem(playerKey) !== String(seq); }
    catch { return true; }
  });
  const close = () => {
    setOpen(false);
    try { if (playerKey) sessionStorage.setItem(playerKey, String(seq)); }
    catch { /* Storage may be disabled. */ }
  };
  const won = status === 'won';
  const title = won ? '破解成功' : '破解失败';
  if (!open) return null;
  return (
    <ScrollModal scene open className={'ct-dialog ct-result ' + (won ? 'is-win' : 'is-loss')}
      title={title} onClose={close} closeLabel="知道了">
      <p>{TRAVEL.games[game].name} · {TRAVEL.tiers[tier]}</p>
      {ms !== undefined && <p className="ct-time">用时 <b>{puzzleTime(ms)}</b>{record && <em>新纪录</em>}</p>}
      {status === 'timeout' && <p>挑战时间已到</p>}
      {loot ? (
        <section aria-label="本局收获">
          <h3>本局收获</h3>
          <div>{loot.length ? loot.map((item) => (
            <strong key={item}>
              <img alt="" src={item.includes('闭关令') ? getItemConfig('retreat_1h')!.icon : item.startsWith('仙缘') ? '/assets/ui/stat_fate.png' : '/assets/icons/item_spirit_stone.png'} />
              {item}
            </strong>
          )) : '本局未获得奖励'}</div>
          {capped && <small>普通仙缘已满，改赠闭关令。纳戒已满时折为灵石。</small>}
        </section>
      ) : <p>练习不消耗精力，也不发放奖励。</p>}
    </ScrollModal>
  );
}
