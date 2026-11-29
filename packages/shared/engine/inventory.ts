import { CRAFTING_CONFIG } from './craftingConfig';
/** 纳戒纯函数：实例号单调递增，交易失败保持原引用，锁定物品不参与出售/消耗。 */
import type { PlayerState } from '../types/player';
import { clonePlayerState } from './state';
import {
  getItemConfig,
  ITEM_CONFIG,
  ITEM_QUALITY_IDS,
  ITEMS,
  type ItemQuality,
} from './itemConfig';
import { RESOURCE_MICROS_PER_UNIT } from './precision';
import { rejectAction, succeedAction, type GameActionResult } from './action';
export function validInventoryState(
  state: Pick<PlayerState, 'inventory' | 'inventoryNextId'>,
): boolean {
  if (
    !Array.isArray(state.inventory) ||
    state.inventory.length > ITEM_CONFIG.limits.maxEntries ||
    !Number.isSafeInteger(state.inventoryNextId) ||
    state.inventoryNextId < 1
  )
    return false;
  const ids = new Set<number>();
  for (const entry of state.inventory) {
    if (!entry || typeof entry !== 'object') return false;
    const cfg = getItemConfig(entry.itemId);
    if (
      !cfg ||
      !Number.isSafeInteger(entry.instanceId) ||
      entry.instanceId < 1 ||
      entry.instanceId >= state.inventoryNextId ||
      ids.has(entry.instanceId) ||
      !Number.isSafeInteger(entry.quantity) ||
      entry.quantity < 1 ||
      entry.quantity > (cfg.stackable ? ITEM_CONFIG.limits.maxStack : 1) ||
      !Number.isSafeInteger(entry.enhanceLevel) ||
      entry.enhanceLevel < 0 ||
      entry.enhanceLevel >
        (cfg.category === 'equipment' ? CRAFTING_CONFIG.enhancement.maxLevel : 0) ||
      typeof entry.locked !== 'boolean'
    )
      return false;
    ids.add(entry.instanceId);
  }
  return true;
}
export function addItem(
  state: PlayerState,
  itemId: string,
  quantity = 1,
): GameActionResult<{ instanceIds: number[]; quantity: number }> {
  const cfg = getItemConfig(itemId);
  if (!cfg) return rejectAction(state, 'unknown_item');
  if (!validInventoryState(state) || !Number.isSafeInteger(quantity) || quantity < 1)
    return rejectAction(state, 'invalid_quantity');
  const next = clonePlayerState(state),
    ids: number[] = [];
  let remaining = quantity;
  if (cfg.stackable) {
    for (const entry of next.inventory) {
      if (
        entry.itemId !== itemId ||
        entry.locked ||
        entry.quantity >= ITEM_CONFIG.limits.maxStack
      )
        continue;
      const add = Math.min(remaining, ITEM_CONFIG.limits.maxStack - entry.quantity);
      entry.quantity += add;
      remaining -= add;
      ids.push(entry.instanceId);
      if (remaining === 0) break;
    }
  }
  const perStack = cfg.stackable ? ITEM_CONFIG.limits.maxStack : 1;
  const entriesNeeded = Math.ceil(remaining / perStack);
  if (entriesNeeded > ITEM_CONFIG.limits.maxEntries - next.inventory.length)
    return rejectAction(state, 'inventory_full');
  if (!Number.isSafeInteger(next.inventoryNextId + entriesNeeded))
    return rejectAction(state, 'instance_overflow');
  while (remaining > 0) {
    const count = Math.min(remaining, perStack),
      id = next.inventoryNextId++;
    next.inventory.push({
      instanceId: id,
      itemId,
      quantity: count,
      locked: false,
      enhanceLevel: 0,
    });
    ids.push(id);
    remaining -= count;
  }
  return succeedAction(next, { instanceIds: ids, quantity });
}
export function removeItem(
  state: PlayerState,
  instanceId: number,
  quantity = 1,
): GameActionResult<{ quantity: number }> {
  if (
    !validInventoryState(state) ||
    !Number.isSafeInteger(instanceId) ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1
  )
    return rejectAction(state, 'invalid_quantity');
  const entry = state.inventory.find((i) => i.instanceId === instanceId);
  if (!entry) return rejectAction(state, 'item_missing');
  if (entry.locked) return rejectAction(state, 'item_locked');
  if (entry.quantity < quantity) return rejectAction(state, 'insufficient_items');
  const next = clonePlayerState(state),
    target = next.inventory.find((i) => i.instanceId === instanceId)!;
  target.quantity -= quantity;
  next.inventory = next.inventory.filter((i) => i.quantity > 0);
  return succeedAction(next, { quantity });
}
export function toggleItemLock(
  state: PlayerState,
  instanceId: number,
): GameActionResult<{ locked: boolean }> {
  if (!validInventoryState(state) || !Number.isSafeInteger(instanceId))
    return rejectAction(state, 'item_missing');
  const entry = state.inventory.find((i) => i.instanceId === instanceId);
  if (!entry) return rejectAction(state, 'item_missing');
  const next = clonePlayerState(state),
    target = next.inventory.find((i) => i.instanceId === instanceId)!;
  target.locked = !target.locked;
  return succeedAction(next, { locked: target.locked });
}
export interface BatchSalePlan {
  soldCount: number;
  stacksSold: number;
  spiritStones: number;
  spiritStoneMicro: number;
  instanceIds: number[];
}
export function getBatchSalePlan(
  state: PlayerState,
  maxQuality: ItemQuality,
): BatchSalePlan | undefined {
  const max = ITEM_QUALITY_IDS.indexOf(maxQuality);
  if (max < 0 || !validInventoryState(state)) return undefined;
  const selected = state.inventory.filter((i) => {
    const c = getItemConfig(i.itemId)!;
    return !i.locked && c.sellPrice > 0 && ITEM_QUALITY_IDS.indexOf(c.quality) <= max;
  });
  const micro = selected.reduce(
    (sum, i) =>
      sum +
      BigInt(getItemConfig(i.itemId)!.sellPrice) *
        BigInt(i.quantity) *
        BigInt(RESOURCE_MICROS_PER_UNIT),
    0n,
  );
  const soldCount = selected.reduce((sum, i) => sum + i.quantity, 0);
  if (micro > BigInt(Number.MAX_SAFE_INTEGER) || !Number.isSafeInteger(soldCount))
    return undefined;
  return {
    soldCount,
    stacksSold: selected.length,
    spiritStones: Number(micro) / RESOURCE_MICROS_PER_UNIT,
    spiritStoneMicro: Number(micro),
    instanceIds: selected.map((i) => i.instanceId),
  };
}
export function batchSellByQuality(
  state: PlayerState,
  maxQuality: ItemQuality,
): GameActionResult<BatchSalePlan> {
  const plan = getBatchSalePlan(state, maxQuality);
  if (!plan) return rejectAction(state, 'invalid_sale');
  if (!Number.isSafeInteger(state.resources.spiritStone + plan.spiritStoneMicro))
    return rejectAction(state, 'resource_overflow');
  if (plan.soldCount === 0) return rejectAction(state, 'nothing_to_sell');
  const next = clonePlayerState(state),
    ids = new Set(plan.instanceIds);
  next.inventory = next.inventory.filter((i) => !ids.has(i.instanceId));
  next.resources.spiritStone += plan.spiritStoneMicro;
  return succeedAction(next, plan);
}
export function countUnlockedItem(state: PlayerState, itemId: string): number {
  return state.inventory
    .filter((i) => i.itemId === itemId && !i.locked)
    .reduce((sum, i) => sum + i.quantity, 0);
}
export function getInventoryPillCounts(state: PlayerState): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(
    ITEMS.filter((i) => i.category === 'pill').map((i) => [i.id, 0]),
  );
  for (const entry of state.inventory)
    if (!entry.locked && getItemConfig(entry.itemId)?.category === 'pill')
      counts[entry.itemId] = (counts[entry.itemId] ?? 0) + entry.quantity;
  return counts;
}
