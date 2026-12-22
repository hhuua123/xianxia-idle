import { validSoulMix } from './soulSand';
import {vesselKind} from '../config/foundry';
import { ringSlots, RING_BAGS } from './qixianConfig';
import progression from '../config/progression.json';
import { CRAFTING_CONFIG } from './craftingConfig';
/** 纳戒纯函数：实例号单调递增，交易失败保持原引用，锁定物品不参与出售/消耗。 */
import { EQUIPMENT_SLOT_IDS, type InventoryEntry, type PlayerState } from '../types/player';
import { getGearConfig } from './skillConfig';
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
import legacyMigration from '../config/gongfa/legacy-migration.json';

const legacyBooks = new Set(legacyMigration.rows.map((row) => row.legacyManualItemId));
export function pruneLegacyBookAllowance(next: PlayerState) {
  const allowance = next.legacyBookAllowance;
  if (!allowance) return;
  const inventory = new Map(next.inventory.map((entry) => [String(entry.instanceId), entry]));
  for (const [id, allowed] of Object.entries(allowance)) {
    const entry = inventory.get(id);
    if (!entry) delete allowance[id];
    else allowed.quantity = Math.min(allowed.quantity, entry.quantity);
  }
}
export const occupiedSlots=(p:Pick<PlayerState,'inventory'>)=>p.inventory.filter(i=>!vesselKind(i.itemId)).length;
export const inventoryCapacity = (state:Partial<Pick<PlayerState,'commerce'|'forging'>>) => ITEM_CONFIG.limits.maxEntries + ringSlots(state);

export function validInventoryState(
  state: Pick<PlayerState, 'inventory' | 'inventoryNextId'> & Partial<Pick<PlayerState,'commerce'|'forging'>>,
): boolean {
  if (
    !Array.isArray(state.inventory) ||
    state.inventory.length > RING_BAGS.legacyCapacity + 2 ||
    !Number.isSafeInteger(state.inventoryNextId) ||
    state.inventoryNextId < 1
  )
    return false;
  const owned=new Set<string>();
  const ids = new Set<number>();
  for (const entry of state.inventory) {
    if (!entry || typeof entry !== 'object') return false;
    const cfg = getItemConfig(entry.itemId);
    const tool=vesselKind(entry.itemId);
    if(tool){
      if(owned.has(tool)||cfg?.realmGrade===1)return false;
      owned.add(tool);
    }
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
    if (entry.soulMix !== undefined && (!entry.forgedRolls || cfg.realmGrade!==4 || !validSoulMix(entry.soulMix))) return false;
    if (entry.forgedRolls !== undefined) {
      const base=getGearConfig(entry.itemId)?.statBonuses, rolls=entry.forgedRolls;
      if(!base||!rolls||typeof rolls!=='object'||Array.isArray(rolls)||Object.keys(rolls).length!==Object.keys(base).length||
        Object.entries(rolls).some(([key,n])=>!(key in base)||!Number.isSafeInteger(n)||n<progression.forgedMinBp||n>progression.forgedMaxBp))return false;
    }
    ids.add(entry.instanceId);
  }
  return state.inventory.length - owned.size <= RING_BAGS.legacyCapacity;
}

export function validEquipmentSlots(
  state: Pick<PlayerState, 'inventory' | 'inventoryNextId' | 'equipmentSlots'>,
): boolean {
  if (
    !state.equipmentSlots ||
    Object.keys(state.equipmentSlots).some((key) => !EQUIPMENT_SLOT_IDS.some((slot) => slot === key))
  )
    return false;
  const ids = new Set(state.inventory.map((entry) => entry.instanceId));
  for (const slot of EQUIPMENT_SLOT_IDS) {
    const entry = state.equipmentSlots[slot];
    if (entry === null) continue;
    if (
      !entry ||
      entry.quantity !== 1 ||
      getGearConfig(entry.itemId)?.slot !== slot ||
      ids.has(entry.instanceId) ||
      !validInventoryState({ inventory: [entry], inventoryNextId: state.inventoryNextId })
    )
      return false;
    if (entry.forgedRolls !== undefined) {
      const base=getGearConfig(entry.itemId)?.statBonuses, rolls=entry.forgedRolls;
      if(!base||!rolls||typeof rolls!=='object'||Array.isArray(rolls)||Object.keys(rolls).length!==Object.keys(base).length||
        Object.entries(rolls).some(([key,n])=>!(key in base)||!Number.isSafeInteger(n)||n<progression.forgedMinBp||n>progression.forgedMaxBp))return false;
    }
    ids.add(entry.instanceId);
  }
  return true;
}
/** 可放入的件数，锁定的堆叠不能补入。 */
export function inventoryRoom(state: PlayerState, itemId: string): number {
  const cfg = getItemConfig(itemId);
  if (!cfg) return 0;
  const { maxStack } = ITEM_CONFIG.limits;
  // Over-capacity legacy inventories may top up existing stacks but never add slots.
  const slots = Math.max(0,inventoryCapacity(state) - occupiedSlots(state));
  const kind=vesselKind(itemId);
  if(kind)return cfg.realmGrade===2&&!state.inventory.some(i=>vesselKind(i.itemId)===kind)?1:0;
  if (!cfg.stackable) return slots;
  return state.inventory.reduce((room, entry) =>
    entry.itemId === itemId && !entry.locked ? room + maxStack - entry.quantity : room,
    slots * maxStack);
}

export function addItem(
  state: PlayerState,
  itemId: string,
  quantity = 1,
): GameActionResult<{ instanceIds: number[]; quantity: number }> {
  const cfg = getItemConfig(itemId);
  if (!cfg) return rejectAction(state, 'unknown_item');
  if (state.skillSystemVersion && legacyBooks.has(itemId)) return rejectAction(state, 'legacy_book_retired');
  if (!validInventoryState(state) || !Number.isSafeInteger(quantity) || quantity < 1)
    return rejectAction(state, 'invalid_quantity');
  if(vesselKind(itemId)&&quantity>inventoryRoom(state,itemId))return rejectAction(state,'workshop_tool_owned');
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
  if (!vesselKind(itemId) && entriesNeeded > Math.max(0, inventoryCapacity(next) - occupiedSlots(next)))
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
  if (vesselKind(entry.itemId)) return rejectAction(state,'绑定炉鼎不可移除');
  if (entry.quantity < quantity) return rejectAction(state, 'insufficient_items');
  const next = clonePlayerState(state),
    target = next.inventory.find((i) => i.instanceId === instanceId)!;
  target.quantity -= quantity;
  next.inventory = next.inventory.filter((i) => i.quantity > 0);
  pruneLegacyBookAllowance(next);
  return succeedAction(next, { quantity });
}
export function canDiscard(itemId:string) {
  const cfg=getItemConfig(itemId);
  return cfg?.category==='pill' || (cfg?.category==='misc' && ['map_token','tower_token'].includes(itemId));
}
export function discardConsumable(p:PlayerState,instanceId:number,itemId:string,quantity:number) {
  if(!canDiscard(itemId)||!p.inventory.some(i=>i.instanceId===instanceId&&i.itemId===itemId))return rejectAction(p,'item_missing');
  return removeItem(p,instanceId,quantity);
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
    return !i.locked && c.sellPrice > 0 && c.manualTier === undefined &&
      ITEM_QUALITY_IDS.indexOf(c.quality) <= max;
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
  pruneLegacyBookAllowance(next);
  next.resources.spiritStone += plan.spiritStoneMicro;
  return succeedAction(next, plan);
}

export interface EquipmentSaleReceipt {
  kind: 'equipment-sale';
  instanceIds: number[];
  soldCount: number;
  spiritStoneMicro: number;
}

export function validEquipmentSaleIds(ids: unknown): ids is number[] {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= RING_BAGS.legacyCapacity &&
    Array.from(ids).every((id) => Number.isSafeInteger(id) && id > 0) &&
    new Set(ids).size === ids.length
  );
}

export function isEquipmentSaleReceipt(value: unknown): value is EquipmentSaleReceipt {
  if (!value || typeof value !== 'object') return false;
  const { kind, instanceIds, soldCount, spiritStoneMicro } = value as Partial<EquipmentSaleReceipt>;
  return (
    kind === 'equipment-sale' &&
    validEquipmentSaleIds(instanceIds) &&
    soldCount === instanceIds.length &&
    typeof spiritStoneMicro === 'number' &&
    Number.isSafeInteger(spiritStoneMicro) &&
    spiritStoneMicro > 0 &&
    spiritStoneMicro % RESOURCE_MICROS_PER_UNIT === 0
  );
}

// Callers supplying an entry use the current inventory. The full planner also validates
// ownership, unique instance identity and equipment slots before quoting any proceeds.
export function getEquipmentSaleBlock(entry: InventoryEntry) {
  const item = getItemConfig(entry.itemId);
  if (item?.category !== 'equipment' || !getGearConfig(entry.itemId) || entry.quantity !== 1)
    return 'not_equipment';
  if (entry.locked) return 'item_locked';
  if (entry.enhanceLevel !== 0) return 'equipment_sale_enhanced';
  if (item.sellPrice <= 0) return 'equipment_sale_no_price';
}

export function getEquipmentSalePlan(state: PlayerState, instanceIds: readonly number[]) {
  if (!validEquipmentSaleIds(instanceIds)) return { ok: false, reason: 'invalid_sale' } as const;
  if (!validInventoryState(state) || !validEquipmentSlots(state))
    return { ok: false, reason: 'invalid_sale' } as const;
  const inventory = new Map(state.inventory.map((entry) => [entry.instanceId, entry]));
  const ids = [...instanceIds].sort((a, b) => a - b);
  let micro = 0n;
  for (const id of ids) {
    const entry = inventory.get(id);
    if (!entry) return { ok: false, reason: 'item_missing' } as const;
    const reason = getEquipmentSaleBlock(entry);
    if (reason) return { ok: false, reason } as const;
    micro += BigInt(getItemConfig(entry.itemId)!.sellPrice) * BigInt(RESOURCE_MICROS_PER_UNIT);
  }
  const balance = state.resources.spiritStone;
  if (
    !Number.isSafeInteger(balance) ||
    balance < 0 ||
    balance % RESOURCE_MICROS_PER_UNIT !== 0 ||
    BigInt(balance) + micro > BigInt(Number.MAX_SAFE_INTEGER)
  )
    return { ok: false, reason: 'resource_overflow' } as const;
  const detail: EquipmentSaleReceipt = {
    kind: 'equipment-sale',
    instanceIds: ids,
    soldCount: ids.length,
    spiritStoneMicro: Number(micro),
  };
  return { ok: true, detail } as const;
}

export function sellEquipmentInstances(
  state: PlayerState,
  instanceIds: readonly number[],
): GameActionResult<EquipmentSaleReceipt> {
  const plan = getEquipmentSalePlan(state, instanceIds);
  if (!plan.ok) return rejectAction(state, plan.reason);
  const next = clonePlayerState(state);
  const sold = new Set(plan.detail.instanceIds);
  next.inventory = next.inventory.filter((entry) => !sold.has(entry.instanceId));
  next.resources.spiritStone += plan.detail.spiritStoneMicro;
  return succeedAction(next, plan.detail);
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

export function sellGongfaBook(state: PlayerState, instanceId: number, quantity: number) {
  const entry = state.inventory.find((item) => item.instanceId === instanceId);
  const cfg = entry && getItemConfig(entry.itemId);
  if (!entry || !cfg || (!cfg.manualTier && !legacyBooks.has(cfg.id)) || cfg.sellPrice <= 0)
    return rejectAction(state, 'invalid_sale');
  const removed = removeItem(state, instanceId, quantity);
  if (!removed.ok) return removed;
  const proceeds = cfg.sellPrice * quantity * RESOURCE_MICROS_PER_UNIT;
  if (!Number.isSafeInteger(proceeds) || !Number.isSafeInteger(state.resources.spiritStone + proceeds))
    return rejectAction(state, 'resource_overflow');
  removed.nextState.resources.spiritStone += proceeds;
  return succeedAction(removed.nextState, { itemId: cfg.id, instanceId, quantity, proceeds });
}
