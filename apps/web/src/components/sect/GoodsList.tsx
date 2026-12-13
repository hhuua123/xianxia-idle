import { PurchaseControl } from '../game/PurchaseControl';
import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import {
  getItemConfig,
  canViewItemGoods,
  getGongfaByBook,
  getSectShopOffer,
  SECT_RANKS,
  type SectId,
  type SectShopEntry,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { SECT_RULE_LABELS as labels } from '../../lib/sectPresentation';
import { GameNumber, SealBadge } from '../game';

export function GoodsList({
  sectId,
  goods,
}: {
  sectId: SectId;
  goods: readonly SectShopEntry[];
}) {
  const player = useGameStore((s) => s.player);
  return (
    <>
      <ul className="sect-goods-list">
        {goods.filter(g=>canViewItemGoods(player,g.itemId)).map((g) => {
          const item = getItemConfig(g.itemId)!,
            offer = getSectShopOffer(player, sectId, g.itemId)!;
          return (
            <li key={g.itemId}>
              <div className="sect-goods-copy">
                <strong><ItemName itemId={item.id} /></strong> <ItemGrade itemId={item.id} />
                <span>
                  <GameNumber value={offer.price} />{' '}
                  {offer.currency === 'contribution' ? '贡献' : '灵石'}
                  {offer.hostile ? ` · 原价 ${labels.hostileMultiplier}` : ''}
                </span>
                {offer.paused ? (
                  <SealBadge variant="ink">用途调整中，暂停售卖</SealBadge>
                ) : offer.forbidden ? (
                  <SealBadge variant="cinnabar">仇恨核心禁售</SealBadge>
                ) : offer.rankRequired ? (
                  <SealBadge variant="ink">{SECT_RANKS[g.minRank].name}解锁</SealBadge>
                ) : offer.memberOnly ? (
                  <SealBadge variant="ink">本门弟子专享</SealBadge>
                ) : offer.realmRequired ? (
                  <SealBadge variant="ink"><RealmLabel realmId={getGongfaByBook(g.itemId)!.forms[0].realmGate} />解锁</SealBadge>
                ) : null}
              </div>
              <PurchaseControl source={{type:'sect',sectId}} itemId={item.id} price={offer.price}
                contribution={offer.currency==='contribution'} disabled={!offer.affordable} />
            </li>
          );
        })}
      </ul>
    </>
  );
}
