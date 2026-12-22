import { FISHING, fishingBand, fishingDay, fishingNews, fishingPaidLeft, fishingPrizesLeft, fishingState, fishingUnlocked, type PlayerState } from '@xianxia/shared';
import { syncClient } from '../../services/syncClient';
import { bandNames } from './FishBook';
import './fishing.css';

/** 行程笺里的钓场近况：今日鱼讯、剩余奖励与鱼谱进度。 */
export function FishingItinerary({ player }: { player: PlayerState }) {
  const now = syncClient.now(), state = fishingState(player);
  return <div className="fishing-itinerary">
    <ul>{FISHING.spots.map(spot => {
      const news = fishingNews(spot, fishingDay(now)), got = spot.fish.filter(f => state.fish[f.id]).length;
      return <li key={spot.id}><strong>{spot.name}</strong>{fishingUnlocked(player, spot)
        ? <span>鱼讯 <b>{news.name}</b> · {news.bands.includes(fishingBand(now)) ? '此时可钓' : `${bandNames(news)}出没`} · 鱼谱 {got}/{spot.fish.length}</span>
        : <span>{spot.requiredPeriod ? '练气后期开放' : '练气初期开放'}</span>}</li>;
    })}</ul>
    {fishingUnlocked(player) && <p>今日有奖还剩 {fishingPaidLeft(player, now)} 竿 · 鱼王大奖还剩 {fishingPrizesLeft(player, now)} 次</p>}
  </div>;
}
