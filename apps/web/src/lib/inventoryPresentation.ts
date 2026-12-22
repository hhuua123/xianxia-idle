import { inventoryPlacement, type InventoryCategory } from './inventoryCategories';
import {
  ITEM_QUALITIES, SKILL_CONFIG, computeCombatStats, equipGear, getEquipmentSalePlan,
  getGearConfig, getItemConfig, type EquipmentSlot, type InventoryEntry,
  realmGradeName, GONGFA_RULES, type ManualTier, type RealmGrade, type ItemQuality, type PlayerState,
} from '@xianxia/shared';

export interface InventoryFilters {
  slot: EquipmentSlot | '';
  qualities: ItemQuality[];
  grades: (RealmGrade | null)[];
  locks: ('locked' | 'unlocked')[];
  enhancements: ('enhanced' | 'plain')[];
  manualTiers?: ManualTier[];
  purpose?: string;
}
export const emptyFilters: InventoryFilters = { slot: '', qualities: [], grades: [], locks: [], enhancements: [] };
export type InventorySort = 'instance' | 'grade' | 'quality' | 'name' | 'price';
const byName = new Intl.Collator('zh-CN');
const qualityOrder = ITEM_QUALITIES.map((q) => q.id);
export const manualTierOrder = Object.keys(GONGFA_RULES.tiers) as ManualTier[];
export const qualityName = (id: ItemQuality) => ITEM_QUALITIES.find((quality) => quality.id === id)?.name;
export const slotName = (id: EquipmentSlot | '') => SKILL_CONFIG.equipmentSlots.find((slot) => slot.id === id)?.name;

export function filterInventory(
  entries: readonly InventoryEntry[], category: InventoryCategory, query: string, filters: InventoryFilters,
) {
  const search = query.trim().toLocaleLowerCase();
  return entries.filter((entry) => {
    const item = getItemConfig(entry.itemId);
    const placement = inventoryPlacement(entry.itemId);
    if (!item || placement?.category !== category || (filters.purpose && filters.purpose !== placement.purpose)) return false;
    if (!item.name.toLocaleLowerCase().includes(search) && !item.no.toLowerCase().includes(search)) return false;
    return (
      (!filters.grades.length || filters.grades.includes(item.realmGrade)) &&
      (!filters.qualities.length || filters.qualities.includes(item.quality)) &&
      (!filters.manualTiers?.length || (item.manualTier && filters.manualTiers.includes(item.manualTier))) &&
      (!filters.locks.length || filters.locks.includes(entry.locked ? 'locked' : 'unlocked')) &&
      (category !== 'equipment' ||
        ((!filters.slot || getGearConfig(entry.itemId)?.slot === filters.slot) &&
          (!filters.enhancements.length || filters.enhancements.includes(entry.enhanceLevel > 0 ? 'enhanced' : 'plain'))))
    );
  });
}

export function sortInventory(entries: readonly InventoryEntry[], order: InventorySort) {
  return [...entries].sort((a, b) => {
    const first = getItemConfig(a.itemId)!;
    const second = getItemConfig(b.itemId)!;
    const orderDelta = (order === 'grade' || order === 'quality') && (first.manualTier || second.manualTier)
      ? (second.manualTier ? manualTierOrder.indexOf(second.manualTier) : -1) -
        (first.manualTier ? manualTierOrder.indexOf(first.manualTier) : -1)
      : order === 'grade'
      ? (second.realmGrade ?? -1) - (first.realmGrade ?? -1)
      : order === 'quality'
      ? qualityOrder.indexOf(second.quality) - qualityOrder.indexOf(first.quality)
      : order === 'price'
        ? second.sellPrice - first.sellPrice
        : order === 'name'
          ? byName.compare(first.name, second.name)
          : 0;
    return orderDelta || a.instanceId - b.instanceId;
  });
}

export function summarizeInventoryFilters(category: InventoryCategory, query: string, filters: InventoryFilters) {
  return [
    filters.purpose,
    query.trim() && `“${query.trim()}”`,
    category === 'equipment' && slotName(filters.slot),
    filters.grades.map(realmGradeName).join(' / '),
    filters.qualities.map(qualityName).join(' / '),
    filters.manualTiers?.map((tier) => GONGFA_RULES.tiers[tier].name).join(' / '),
    filters.locks.map((lock) => lock === 'locked' ? '已锁定' : '未锁定').join(' / '),
    category === 'equipment' && filters.enhancements.map((enhance) => enhance === 'enhanced' ? '已强化' : '未强化').join(' / '),
  ].filter(Boolean).join(' · ') || '全部藏物';
}

export function previewEquipmentSale(player: PlayerState, ids: readonly number[]) {
  const result = getEquipmentSalePlan(player, ids);
  if (!result.ok) return result;
  const inventory = new Map(player.inventory.map((entry) => [entry.instanceId, entry]));
  const rows = result.detail.instanceIds.map((id) => {
    const entry = inventory.get(id)!;
    const config = getItemConfig(entry.itemId)!;
    return {
      instanceId: id, itemId: entry.itemId, name: config.name, price: config.sellPrice,
      locked: entry.locked, quantity: entry.quantity, enhanceLevel: entry.enhanceLevel,
      soulMix: entry.soulMix,
      forgedRolls: Object.entries(entry.forgedRolls ?? {}).sort(([a],[b]) => a.localeCompare(b)),
    };
  });
  return { ...result, rows, signature: JSON.stringify(rows) };
}
export type SalePreview = Extract<ReturnType<typeof previewEquipmentSale>, { ok: true }>;

export function previewInventoryEquip(player: PlayerState, entry: InventoryEntry) {
  const gear = getGearConfig(entry.itemId);
  if (!gear) return null;
  const equipped = player.equipmentSlots[gear.slot];
  const equip = equipGear(player, entry.instanceId);
  const before = computeCombatStats(player);
  if (!equip.ok) return { equipped, gear, equip, before, after: null, inheritedLevel: 0 };
  return {
    equipped, gear, equip, before, after: computeCombatStats(equip.nextState),
    inheritedLevel: equip.nextState.equipmentSlots[gear.slot]!.enhanceLevel,
  };
}
