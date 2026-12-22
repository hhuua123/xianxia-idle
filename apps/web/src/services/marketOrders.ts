import {
  alchemyQuote, fateOffer, streetTokenOffer,
  forgingQuote,
  getAlchemy,
  getForging,
  getSectShopOffer, getCommerceOffer,
  replayAction,
  type ClientAction,
  type GongfaOfferQuote,
  type PlayerState,
  type SectId,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { syncClient } from './syncClient';

export type MarketSource =
  | { type: 'commerce'; locationId: string }
  | { type: 'sect'; sectId: SectId }
  | { type: 'city'; inheritance?: GongfaOfferQuote }
  | { type: 'supply' | 'street' | 'pill' }
  | { type: 'recipe'; recipeId: string }
  | { type: 'tool'; profession: 'alchemy' | 'forging' }
  | { type: 'forging'; rank: number };

export interface MarketOrder {
  source: MarketSource;
  itemId: string;
  price: number;
  contribution?: boolean;
  quantity: number;
}

function actionFor(p: PlayerState, order: MarketOrder): ClientAction | undefined {
  const { source, itemId, quantity } = order;
  switch (source.type) {
    case 'commerce':
      if ((source.locationId==='qixian' ? fateOffer(p,itemId)?.good.price
        : getCommerceOffer(p,source.locationId,itemId)?.price)!==order.price) return;
      return { kind: 'commerce', command: { type: 'buy', locationId: source.locationId, itemId, quantity } };
    case 'sect': {
      const offer = getSectShopOffer(p, source.sectId, itemId);
      if (
        !offer ||
        offer.price !== order.price ||
        (offer.currency === 'contribution') !== !!order.contribution
      )
        return;
      return { kind: 'sect', command: { type: 'buy', sectId: source.sectId, itemId, quantity } };
    }
    case 'city':
      return { kind: 'map', command: { type: 'cityBuy', itemId, inheritance: source.inheritance, quantity } };
    case 'street':
      if (itemId !== 'map_token' || order.contribution || streetTokenOffer(p).price !== order.price) return;
      return { kind: 'growth', command: {type:'buySupply',street:true,itemId,quantity} };
    case 'supply':
      return { kind: 'growth', command: { type: 'buySupply', itemId, quantity } };
    case 'tool':
      return { kind: 'sect', command: { type: 'buyWorkshopTool', profession: source.profession, itemId } };
    case 'recipe':
    case 'pill': {
      const intent =
        source.type === 'recipe'
          ? { type: 'buyManual' as const, recipeId: source.recipeId }
          : { type: 'buyPill' as const, itemId, quantity };
      return {
        kind: 'growth',
        command: {
          type: 'alchemy',
          intent,
          actionId: getAlchemy(p).actionId + 1,
          quote: alchemyQuote(p, intent),
        },
      };
    }
    case 'forging': {
      const intent = { type: 'buyManual' as const, rank: source.rank };
      return {
        kind: 'growth',
        command: {
          type: 'forging',
          intent,
          actionId: getForging(p).actionId + 1,
          quote: forgingQuote(p, intent),
        },
      };
    }
  }
}

// 只排队点击时选定的整单。发出前用最新存档复核，不预扣、不自动减量，也不重发未决请求。
const pending = new Set<string>();
const listeners = new Set<() => void>();
export function subscribeOrders(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const isOrdering = (key: string) => pending.has(key);
let tail = Promise.resolve();
let cancelledThrough = 0;
let sequence = 0;

export function placeOrder(
  key: string,
  order: MarketOrder,
  warn: (message: string) => void,
  received?: () => void,
) {
  if (pending.has(key)) return;
  const id = ++sequence;
  const { generation } = syncClient.getSnapshot();
  const { inventorySaveEpoch, player } = useGameStore.getState();
  const current = () =>
    generation === syncClient.getSnapshot().generation &&
    inventorySaveEpoch === useGameStore.getState().inventorySaveEpoch;
  pending.add(key);
  listeners.forEach((fn) => fn());
  const stop = (message: string) => {
    if (!current()) return;
    cancelledThrough = sequence;
    warn(message + (id < sequence ? '，其余排队购买已取消' : ''));
  };
  tail = tail
    .then(async () => {
      if (id <= cancelledThrough || !current()) return;
      if (syncClient.getSnapshot().busy && !(await syncClient.waitForSettlement()))
        return stop('同步未完成，本次未下单');
      if (!current()) return;
      if (syncClient.hasUnsettledAction()) return stop('上一笔尚未核实，本次未下单');
      const p = useGameStore.getState().player;
      if (
        p.realm.realmId !== player.realm.realmId ||
        p.sect.currentSectId !== player.sect.currentSectId ||
        p.stamina.lastResetDayKey !== player.stamina.lastResetDayKey
      )
        return warn('角色或商店已变化，请重新选购');
      const action = actionFor(p, order);
      if (!action) return warn('报价已变化，请重新选购');
      const preview = replayAction(p, action, { keyLow: 0, keyHigh: 0 });
      if (!preview.ok)
        return warn(
          preview.reason === 'inventory_full' ? '纳戒空间不足' : '余额或可购数量已变化，本次未下单',
        );
      const result = syncClient.queue(action);
      if (!result?.ok) return stop(result?.message || '未能下单');
      if (!(await syncClient.waitForSettlement())) return stop('交易未获确认，请核对同步结果');
      if (current()) received?.();
    })
    .catch(() => stop('交易异常，请核对同步结果'))
    .finally(() => {
      pending.delete(key);
      listeners.forEach((fn) => fn());
    });
}
