import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import { useState } from 'react';
import {
  getItemConfig,
  canViewItemGoods,
  getGongfaByBook,
  getSectShopOffer,
  SECT_RANKS,
  type SectId,
  type SectShopEntry,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type ActionFeedback } from '../../stores/gameStore';
import { SECT_RULE_LABELS as labels } from '../../lib/sectPresentation';
import { GameNumber, ScrollModal, SealBadge, SealButton } from '../game';

export function GoodsList({
  sectId,
  goods,
  onResult,
  confirmPurchase = false,
}: {
  sectId: SectId;
  goods: readonly SectShopEntry[];
  onResult: (r: ActionFeedback) => void;
  confirmPurchase?: boolean;
}) {
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.sectAction);
  const [selected, setSelected] = useState<string | null>(null);
  const offer = selected && canViewItemGoods(player,selected) && getSectShopOffer(player, sectId, selected);
  const item = selected && canViewItemGoods(player,selected) && getItemConfig(selected);
  const buy = async (itemId: string) => onResult(await settledLocalAction(act({ type: 'buy', sectId, itemId })));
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
              <SealButton
                variant="jade"
                disabled={!offer.affordable}
                onClick={() => (confirmPurchase ? setSelected(g.itemId) : buy(g.itemId))}
                aria-label={`购买${item.name}`}
              >
                购入
              </SealButton>
            </li>
          );
        })}
      </ul>
      {confirmPurchase && (
        <ScrollModal open={!!item} title="确认兑换" onClose={() => setSelected(null)}>
          {item && offer && selected && (
            <>
              <p className="sect-intro">
                兑换 <ItemName itemId={item.id} /> <ItemGrade itemId={item.id} /> 一份，消耗{' '}
                <GameNumber
                  value={offer.price}
                  suffix={offer.currency === 'contribution' ? ' 贡献' : ' 灵石'}
                />
                。
              </p>
              <SealButton
                disabled={!offer.affordable}
                onClick={() => {
                  buy(selected);
                  setSelected(null);
                }}
              >
                确认购入
              </SealButton>
            </>
          )}
        </ScrollModal>
      )}
    </>
  );
}
