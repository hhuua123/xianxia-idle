import { useEffect, useState } from 'react';
import { FISHING, fishAt, type FishConfig, type FishingSpot, type FishBand, type FishingState } from '@xianxia/shared';
import { GameButton } from '../game/GameButton';
import { ScrollModal } from '../game/ScrollModal';

export const fishArt = (id: string) => `/assets/fishing/${id}.webp`;
export const fishSize = (tenths: number) => (tenths / 10).toFixed(1) + ' 寸';
const bandNames = (fish: FishConfig) => fish.bands.length === FISHING.bands.length ? '全天'
  : FISHING.bands.filter(b => fish.bands.includes(b.id as never)).map(b => b.name).join(' · ');
/** dayKey 按北京时间切日，直接当作日期换算。 */
const day = (key: number) => { const d = new Date(key * 86400000); return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`; };

export function FishBook({ open, onClose, state, spot: current, band }: {
  open: boolean; onClose: () => void; state: FishingState; spot: FishingSpot; band: FishBand;
}) {
  const [spot, setSpot] = useState(current);
  useEffect(() => { if (open) setSpot(current); }, [open, current]);
  const here = fishAt(spot, band);
  return <ScrollModal open={open} onClose={onClose} title="鱼谱" className="fish-book" scrollBody closePosition="top-right">
    <div className="fish-tabs" role="group" aria-label="鱼谱地点">{FISHING.spots.map(s => <GameButton skin="tab" key={s.id} aria-pressed={s.id === spot.id}
      onClick={() => setSpot(s)}>{s.name}</GameButton>)}</div>
    <dl className="fish-totals">
      <div><dt>已集</dt><dd>{spot.fish.filter(f => state.fish[f.id]).length}/{spot.fish.length}</dd></div>
      <div><dt>无瑕</dt><dd>{spot.fish.filter(f => state.fish[f.id]?.flawless).length}/{spot.fish.length}</dd></div>
      <div><dt>鱼王</dt><dd>{spot.fish.filter(f => state.fish[f.id]?.kings).length}/{spot.fish.length}</dd></div>
      <div><dt>总上岸</dt><dd>{state.landed}</dd></div>
      <div><dt>最长连续</dt><dd>{state.topStreak}</dd></div>
    </dl>
    <ul className="fish-grid">{spot.fish.map(fish => {
      const mine = state.fish[fish.id];
      return <li key={fish.id} data-known={!!mine} data-rarity={fish.rarity} data-king={!!mine?.kings || undefined}>
        <img src={fishArt(fish.id)} alt="" />
        <strong>{mine ? fish.name : '未曾得见'}</strong>
        <small>{FISHING.rarities[fish.rarity].name} · {bandNames(fish)}{here.includes(fish) && <b>此时可钓</b>}</small>
        <span>{mine ? `最大 ${fishSize(mine.best)} · 共 ${mine.count} 尾` : `${fish.min}～${fish.max} 寸`}</span>
        {mine && <span>脾气 {FISHING.styles[fish.style].name} · {day(mine.firstDay)}初得</span>}
        {(!!mine?.flawless || !!mine?.kings) && <div className="fish-seals">{!!mine.kings && <i className="king-seal">鱼王 {mine.kings}</i>}{!!mine.flawless && <i>无瑕 {mine.flawless}</i>}</div>}
      </li>;
    })}</ul>
    <p className="fish-bands">{FISHING.bands.map(b => `${b.name} ${b.from}～${b.to} 点`).join('，')}（北京时间）。溜鱼时玉钩几乎没离开金圈，即为无瑕。每种鱼都有鱼王，集齐一地可得称号「{spot.title}」。</p>
  </ScrollModal>;
}
