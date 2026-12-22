import { useEffect, useRef, useState } from 'react';
import { FISHING, fishAt, fishingKingWait, fishingNews, type FishConfig, type FishingSpot, type FishBand, type FishingState } from '@xianxia/shared';
import { GameButton } from '../game/GameButton';
import { ScrollModal } from '../game/ScrollModal';

export const fishArt = (id: string) => `/assets/fishing/${id}.webp`;
export const fishSize = (tenths: number) => (tenths / 10).toFixed(1) + ' 寸';
export const bandNames = (fish: FishConfig) => fish.bands.length === FISHING.bands.length ? '全天'
  : FISHING.bands.filter(b => fish.bands.includes(b.id as never)).map(b => b.name).join(' · ');
/** dayKey 按北京时间切日，直接当作日期换算。 */
const day = (key: number) => { const d = new Date(key * 86400000); return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`; };

export function FishBook({ open, onClose, state, spot: current, band, dayKey }: {
  open: boolean; onClose: () => void; state: FishingState; spot: FishingSpot; band: FishBand; dayKey: number;
}) {
  const [spot, setSpot] = useState(current);
  const [picked, setPicked] = useState<FishConfig | null>(null);
  /** 从详情返回时，回到刚才那条鱼的位置。 */
  const last = useRef<string | null>(null), grid = useRef<HTMLUListElement>(null);
  useEffect(() => { if (open) { setSpot(current); setPicked(null); last.current = null; } }, [open, current]);
  useEffect(() => { if (!picked && last.current) grid.current?.querySelector<HTMLElement>(`[data-fish="${last.current}"] button`)?.focus(); }, [picked]);
  const here = fishAt(spot, band), news = fishingNews(spot, dayKey);
  if (picked) return <ScrollModal open={open} onClose={onClose} title="鱼谱" className="fish-book" scrollBody closePosition="top-right">
    <FishDetail fish={picked} state={state} here={here.includes(picked)} news={news === picked} onBack={() => setPicked(null)} />
  </ScrollModal>;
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
    <ul className="fish-grid" ref={grid}>{spot.fish.map(fish => {
      const mine = state.fish[fish.id];
      return <li key={fish.id} data-fish={fish.id} data-known={!!mine} data-rarity={fish.rarity} data-king={!!mine?.kings || undefined}><GameButton skin="custom" onClick={() => { last.current = fish.id; setPicked(fish); }}>
        <img src={fishArt(fish.id)} alt="" />
        <strong>{mine ? fish.name : '未曾得见'}</strong>
        <small>{FISHING.rarities[fish.rarity].name} · {bandNames(fish)}{(here.includes(fish) || fish === news) && <b>{fish === news && '今日鱼讯'}{here.includes(fish) && fish === news && ' · '}{here.includes(fish) && '此时可钓'}</b>}</small>
        <span>{mine ? `最大 ${fishSize(mine.best)} · 共 ${mine.count} 尾` : `${fish.min}～${fish.max} 寸`}</span>
        {mine && <span>脾气 {FISHING.styles[fish.style].name} · {day(mine.firstDay)}初得</span>}
        {(!!mine?.flawless || !!mine?.kings) && <div className="fish-seals">{!!mine.kings && <i className="king-seal">鱼王 {mine.kings}</i>}{!!mine.flawless && <i>无瑕 {mine.flawless}</i>}</div>}
      </GameButton></li>;
    })}</ul>
    <p className="fish-bands">{FISHING.bands.map(b => `${b.name} ${b.from}～${b.to} 点`).join('，')}（北京时间）。溜鱼时玉钩几乎没离开金圈，即为无瑕。集齐一地鱼谱得称号「{spot.title}」，集齐一地鱼王得「{spot.kingTitle}」。</p>
    <p className="fish-bands">{fishingKingWait(state) ? `至多再上岸 ${fishingKingWait(state)} 尾，必遇鱼王` : '下一尾上钩的必是鱼王'}。鱼王会优先出还没有记录的种类。</p>
  </ScrollModal>;
}

function FishDetail({ fish, state, here, news, onBack }: {
  fish: FishConfig; state: FishingState; here: boolean; news: boolean; onBack: () => void;
}) {
  const mine = state.fish[fish.id], style = FISHING.styles[fish.style], K = FISHING.king;
  const back = useRef<HTMLDivElement>(null);
  useEffect(() => { back.current?.querySelector('button')?.focus(); }, []);
  return <section className="fish-detail" data-known={!!mine} data-king={!!mine?.kings || undefined} aria-label={mine ? fish.name : '未曾得见'}>
    <div ref={back}><GameButton fit className="fish-back" onClick={onBack}>返回列表</GameButton></div>
    <img src={fishArt(fish.id)} alt="" />
    <h3>{mine ? fish.name : '未曾得见'}</h3>
    {(news || !!mine?.kings || !!mine?.flawless) && <div className="fish-seals">{news && <i className="news-seal">今日鱼讯</i>}
      {!!mine?.kings && <i className="king-seal">鱼王</i>}{!!mine?.flawless && <i>无瑕</i>}</div>}
    {mine && <p>{fish.text}</p>}
    <dl>
      <div><dt>稀有度</dt><dd>{FISHING.rarities[fish.rarity].name}</dd></div>
      <div><dt>时辰</dt><dd>{bandNames(fish)}{here && <b> 此时可钓</b>}</dd></div>
      <div><dt>寻常尺寸</dt><dd>{fish.min}～{fish.max} 寸</dd></div>
      <div><dt>鱼王尺寸</dt><dd>{fishSize(fish.max * K.sizeMin * 10)}～{fishSize(fish.max * K.sizeMax * 10)}</dd></div>
      <div className="wide"><dt>脾气</dt><dd>{mine ? `${style.name}，${style.tip}` : '钓到后方知'}</dd></div>
      {mine && <>
        <div><dt>最大一尾</dt><dd>{fishSize(mine.best)}</dd></div>
        <div><dt>共上岸</dt><dd>{mine.count} 尾</dd></div>
        <div><dt>鱼王</dt><dd>{mine.kings ? `${mine.kings} 尾` : '尚未遇见'}</dd></div>
        <div><dt>无瑕</dt><dd>{mine.flawless ? `${mine.flawless} 次` : '尚无'}</dd></div>
        <div className="wide"><dt>初得</dt><dd>{day(mine.firstDay)}</dd></div>
      </>}
    </dl>
  </section>;
}
