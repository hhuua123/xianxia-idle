import { useState, useSyncExternalStore } from 'react';
import { fateOffer, getItemConfig, inventoryRoom, PURCHASE_LIMIT, unitsToMicros } from '@xianxia/shared';
import { isOrdering, placeOrder, subscribeOrders, type MarketOrder } from '../../services/marketOrders';
import { useGameStore } from '../../stores/gameStore';
import { GameQuantity } from './GameFields';
import { SealButton } from './SealButton';
import { floatText } from './FloatingTextLayer';
import './purchase-control.css';

type Props = Omit<MarketOrder, 'quantity' | 'source'> &
  (
    | { source: MarketOrder['source']; submit?: never }
    | { source: { type: 'pet' }; submit: (quantity: number) => void }
  ) & {
    label?: string;
    text?: string;
    disabled?: boolean;
    remaining?: number;
    bundle?: number;
    inlinePrice?: boolean;
    selection?: { value: number; change: (n: number) => void };
  };

// 货架与详情共用同一份数量，换商品不会把上一件的数量带过去。
export function usePurchaseSelection() {
  const [counts, set] = useState<Record<string, number>>({});
  return (id: string) => ({
    value: counts[id] ?? 1,
    change: (n: number) => set((old) => ({ ...old, [id]: n })),
  });
}

export function PurchaseControl(props: Props) {
  const identity = JSON.stringify([props.source, props.itemId, props.price, props.contribution]);
  return <Purchase key={identity} {...props} identity={identity} />;
}

function Purchase({
  source,
  submit,
  itemId,
  price,
  contribution,
  remaining = PURCHASE_LIMIT,
  bundle = 1,
  inlinePrice,
  selection,
  label,
  text = '购入',
  disabled,
  identity,
}: Props & { identity: string }) {
  const p = useGameStore((s) => s.player);
  const pending = useSyncExternalStore(subscribeOrders, () => isOrdering(identity));
  const [local, setLocal] = useState(1);
  const count = selection?.value ?? local;
  const setCount = selection?.change ?? setLocal;
  const unique = source.type === 'recipe' || source.type === 'forging' || source.type === 'tool';
  const cap = unique ? 1 : source.type === 'pill' ? 30 : source.type === 'pet' ? 64 : PURCHASE_LIMIT;
  const fate=source.type==='commerce'&&source.locationId==='qixian'?fateOffer(p,itemId):undefined;
  const funds = fate?p.immortalFate:contribution ? p.sect.contribution : p.resources.spiritStone;
  const cost = fate?price:contribution ? price : unitsToMicros(price);
  const room = fate ? (fate.good.item?Math.floor(inventoryRoom(p,fate.good.item)/fate.good.units):fate.remaining) : unique && source.type !== 'tool' ? 1 : Math.floor(inventoryRoom(p, itemId) / bundle);
  const max = Math.max(0, Math.min(cap, remaining, room, cost ? Math.floor(funds / cost) : cap));
  const quantity = Math.min(count, Math.max(1, max));
  const item = getItemConfig(itemId);
  const name = fate?.good.name ?? item?.name ?? (source.type === 'forging' ? itemId : '宗门传承');
  const off = disabled || max < 1 || pending;
  const total = (price * quantity).toLocaleString('zh-CN') + (fate ? ' 仙缘' : contribution ? ' 贡献' : ' 灵石');
  return (
    <span className="purchase-control" role="group" aria-label={name + '选购'}>
      {inlinePrice && <span className="purchase-total">{total}</span>}
      {(item || fate) && !unique && remaining > 1 && (
        <GameQuantity label={name + '购买数量'} value={quantity} max={max} disabled={off} change={setCount} />
      )}
      <SealButton
        variant={source.type === 'fair' ? 'gold' : 'jade'}
        disabled={off}
        aria-busy={pending}
        aria-label={label ?? '购买' + name}
        title={room < 1 && !disabled ? '纳戒空间不足' : total}
        onClick={() => {
          if (off) return;
          if (source.type === 'pet') submit?.(quantity);
          else
            placeOrder(
              identity,
              { source, itemId, price, contribution, quantity },
              (message) => floatText(name + ' · ' + message, 'cinnabar'),
              () => {
                if(fate)floatText(`购得 ${name} ×${quantity}`);
                if (source.type === 'recipe') floatText('丹方已掌握，可前往丹房配药');
                if (source.type === 'pill') floatText(`购得 ${name} ${quantity}颗，已收入纳戒`);
              },
            );
          setCount(1);
        }}
      >
        {pending
          ? '购入中'
          : room < 1 && !disabled
            ? '纳戒已满'
            : quantity > 1 && !inlinePrice
              ? '购入 ' + total
              : text}
      </SealButton>
    </span>
  );
}
