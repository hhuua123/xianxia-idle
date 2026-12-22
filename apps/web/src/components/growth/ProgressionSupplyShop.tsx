import { PurchaseControl } from '../game/PurchaseControl';
import { getSupplyOffers, getItemConfig } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { GameNumber } from '../game';
import { ItemName } from '../game/RealmGrade';
import './progression-supplies.css';
export function ProgressionSupplyShop({ vendor }: { vendor: 'market' | 'forging' }) {
  const p = useGameStore((s) => s.player);
  const offers = getSupplyOffers(p, vendor);
  return (
    <section
      className="progression-shop"
      aria-label={vendor === 'market' ? '每日扫荡令' : '炼器材料与洗练石'}
    >
      <h3>{vendor === 'market' ? '每日扫荡令' : '炼器材料与洗练石'}</h3>
      <p>
        子时补货，各宗门共用每日限额。
        {vendor === 'forging' ? '六部位材料每种每日三件。' : '地图扫荡令以贡献兑换。'}
      </p>
      {!offers.length && (
        <p>{vendor === 'market' ? '练气开放地图扫荡令，筑基开放秘境扫荡令。' : '筑基后可购置炼器材料。'}</p>
      )}
      <div className="progression-offers">
        {offers.map((o) => (
          <article key={o.itemId}>
            <img src={getItemConfig(o.itemId)?.icon} alt="" />
            <div>
              <h4>
                <ItemName itemId={o.itemId} />
              </h4>
              <p>
                <GameNumber value={o.price} /> {o.contribution?'贡献':'灵石'} / 件 · 今日余 {o.remaining}/{o.limit}
              </p>
            </div>
            <PurchaseControl
              source={{ type: 'supply' }}
              itemId={o.itemId}
              price={o.price}
              contribution={o.contribution}
              remaining={o.remaining}
              disabled={!p.sect.currentSectId}
            />
          </article>
        ))}
      </div>
    </section>
  );
}
