import { dropInvalidSectTournaments } from './sectTournament';
import raw from '../config/retiredItems.json';
import type { PlayerState } from '../types/player';
import { getItemConfig } from './itemConfig';
import { expectArray, expectRecord, expectString, makeFail } from './configValidate';

/**
 * 已下架物品登记表。
 *
 * 物品从 items.json 删除时，必须把它的 id 登记在 config/retiredItems.json：
 * 读档时先用 purgeRetiredItems 把这些物品从纳戒、装备栏和灵兽旧档案里移除，再做存档校验，
 * 老存档因此不会因为"未知物品"被判为损坏。未登记的未知物品仍按损坏处理，不静默丢弃。
 */
export interface RetiredItem {
  readonly id: string;
  readonly name: string;
  readonly retiredAt: string;
  readonly reason: string;
}

function validateRetiredItems(value: unknown): readonly RetiredItem[] {
  const fail = makeFail('retiredItems');
  const root = expectRecord(value, 'root', fail);
  const items = expectArray(root.items, 'items', fail).map((entry) => {
    const item = expectRecord(entry, 'item', fail);
    const id = expectString(item.id, 'id', fail);
    if (getItemConfig(id)) fail(`物品 ${id} 仍在 items.json 中，不能同时登记为已下架`);
    const retiredAt = expectString(item.retiredAt, 'retiredAt', fail);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(retiredAt)) fail(`${id} 的 retiredAt 必须是 YYYY-MM-DD`);
    return Object.freeze({
      id,
      name: expectString(item.name, 'name', fail),
      retiredAt,
      reason: expectString(item.reason, 'reason', fail),
    });
  });
  if (new Set(items.map((item) => item.id)).size !== items.length) fail('已下架物品重复登记');
  return Object.freeze(items);
}

export const RETIRED_ITEMS = validateRetiredItems(raw);
const RETIRED_IDS = new Set(RETIRED_ITEMS.map((item) => item.id));

export const isRetiredItem = (itemId: unknown): boolean => typeof itemId === 'string' && RETIRED_IDS.has(itemId);

export interface RetiredItemPurge {
  readonly itemId: string;
  readonly quantity: number;
  readonly from: 'inventory' | 'equipment' | 'petArchive';
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const retiredEntry = (entry: unknown) => record(entry) && isRetiredItem(entry.itemId);
const quantityOf = (entry: unknown) =>
  record(entry) && Number.isSafeInteger(entry.quantity) ? (entry.quantity as number) : 1;

/**
 * 从任意来源的存档（本地、云端、旧版本）里移除已下架物品。纯函数，不改动入参。
 * 没有可清理的物品时原样返回同一引用；格式异常的字段保持原样，交给后续校验处理。
 */
export function purgeRetiredItemsWithReport<T extends PlayerState>(
  state: T,
): { state: T; removed: readonly RetiredItemPurge[] } {
  if (!record(state)) return { state, removed: [] };
  const removed: RetiredItemPurge[] = [];
  let next: T = state;
  const inventory = (state as Record<string, unknown>).inventory;
  if (Array.isArray(inventory) && inventory.some(retiredEntry)) {
    for (const entry of inventory)
      if (retiredEntry(entry))
        removed.push({ itemId: (entry as { itemId: string }).itemId, quantity: quantityOf(entry), from: 'inventory' });
    next = { ...next, inventory: inventory.filter((entry) => !retiredEntry(entry)) };
  }
  const slots = (state as Record<string, unknown>).equipmentSlots;
  if (record(slots) && Object.values(slots).some(retiredEntry)) {
    const cleared: Record<string, unknown> = {};
    for (const [slot, entry] of Object.entries(slots)) {
      if (retiredEntry(entry)) {
        removed.push({ itemId: (entry as { itemId: string }).itemId, quantity: quantityOf(entry), from: 'equipment' });
        cleared[slot] = null;
      } else cleared[slot] = entry;
    }
    next = { ...next, equipmentSlots: cleared as PlayerState['equipmentSlots'] };
  }
  const pets = (state as Record<string, unknown>).pets;
  const legacy = record(pets) ? pets.legacy : undefined;
  const contracts = record(legacy) ? legacy.contracts : undefined;
  if (record(pets) && record(legacy) && Array.isArray(contracts) && contracts.some(retiredEntry)) {
    for (const entry of contracts)
      if (retiredEntry(entry))
        removed.push({ itemId: (entry as { itemId: string }).itemId, quantity: quantityOf(entry), from: 'petArchive' });
    next = {
      ...next,
      pets: { ...pets, legacy: { ...legacy, contracts: contracts.filter((entry) => !retiredEntry(entry)) } },
    } as T;
  }
  return { state: next, removed };
}

/** 读档入口统一清理：已下架物品 + 无法再校验的宗门大比旧记录。 */
export const purgeRetiredItems = <T extends PlayerState>(state: T): T =>
  dropInvalidSectTournaments(purgeRetiredItemsWithReport(state).state);
