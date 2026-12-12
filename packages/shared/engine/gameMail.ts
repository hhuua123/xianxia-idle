import { RESOURCE_IDS, type PlayerState, type ResourceId } from '../types/player';
import { clonePlayerState } from './state';
import { addItem } from './inventory';
import { getItemConfig } from './itemConfig';
import { creditResourceMicro } from './qiEconomy';
import { unitsToMicros } from './precision';
import { validPlayerSaveState } from './playerSave';

export type Gift = { id: string; quantity: number };
export const mailResources: Record<ResourceId, string> = {
  spiritStone: '灵石',
  food: '灵粮',
  wood: '灵木',
  herb: '灵草',
  iron: '玄铁',
  rawOre: '原石',
};
const resource = (id: string): id is ResourceId => RESOURCE_IDS.some((r) => r === id);
export function giftLimit(id: string) {
  if (resource(id)) return id === 'spiritStone' ? 100000 : 10000;
  const item = getItemConfig(id);
  if (
    !item ||
    item.exclusiveSectId ||
    item.isSectCoreForbidden ||
    !['material', 'pill', 'equipment'].includes(item.category)
  )
    return 0;
  return item.stackable ? 999 : 5;
}
export const giftName = (id: string) => (resource(id) ? mailResources[id] : (getItemConfig(id)?.name ?? id));
export const giftText = (gifts: Gift[], n = 1) =>
  gifts.map((g) => giftName(g.id) + ' × ' + (g.quantity * n).toLocaleString('zh-CN')).join('、');
export function validGifts(gifts: Gift[]) {
  return (
    gifts.length <= 8 &&
    new Set(gifts.map((g) => g.id)).size === gifts.length &&
    gifts.every((g) => Number.isSafeInteger(g.quantity) && g.quantity > 0 && g.quantity <= giftLimit(g.id))
  );
}
// All or nothing. Never truncate a warehouse overflow, split a grant, or use client-supplied balances.
export function grantMail(state: PlayerState, gifts: Gift[]): PlayerState | null {
  if (!gifts.length || !validGifts(gifts) || !validPlayerSaveState(state)) return null;
  let next = clonePlayerState(state);
  for (const { id, quantity } of gifts) {
    if (resource(id)) {
      const { lost } = creditResourceMicro(next, next.resources, id, unitsToMicros(quantity));
      if (lost || !Number.isSafeInteger(next.resources[id])) return null;
    } else {
      const added = addItem(next, id, quantity);
      if (!added.ok) return null;
      next = added.nextState;
    }
  }
  return validPlayerSaveState(next) ? next : null;
}
