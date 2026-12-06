import { CRAFTING_CONFIG, getItemConfig, type MapReward } from '@xianxia/shared';

export type LootGroupId = 'equipment' | 'alchemy' | 'forging' | 'beast' | 'pill' | 'other';
export interface LootLine { itemId: string; quantity: number }
export interface LootGroup { id: LootGroupId; label: string; hint: string; lines: LootLine[]; total: number }

const GROUPS: { id: LootGroupId; label: string; hint: string }[] = [
  { id: 'equipment', label: '法器', hint: '可穿戴或出售' },
  { id: 'alchemy', label: '炼丹材料', hint: '丹房炼制破境丹' },
  { id: 'forging', label: '炼器材料', hint: '留待炼器' },
  { id: 'beast', label: '灵兽食材', hint: '留待培养灵兽' },
  { id: 'pill', label: '丹药', hint: '' },
  { id: 'other', label: '其他', hint: '' },
];

// 丹材从炼丹配方反推；炼器、灵兽两类玩法未上线，暂按妖兽材料家族归类。
const alchemyIds = new Set(CRAFTING_CONFIG.recipes.flatMap((r) => r.materials.map((m) => m.materialId)));
const FAMILY: [RegExp, LootGroupId][] = [[/^(yaogu|yaodan)_\d$/, 'forging'], [/^yaorou_\d$/, 'beast']];

export function lootGroupOf(itemId: string): LootGroupId {
  const item = getItemConfig(itemId);
  if (!item) return 'other';
  if (item.category === 'equipment') return 'equipment';
  if (item.category === 'pill') return 'pill';
  if (alchemyIds.has(itemId)) return 'alchemy';
  return FAMILY.find(([re]) => re.test(itemId))?.[1] ?? 'other';
}

/** 同物合并、按类分组；组内按品级高到低、再按配置名排序，空组略去。 */
export function groupLoot(items: MapReward['items']): LootGroup[] {
  const merged = new Map<string, number>();
  for (const { itemId, quantity } of items) merged.set(itemId, (merged.get(itemId) ?? 0) + quantity);
  return GROUPS.map((g) => {
    const lines = [...merged]
      .filter(([id]) => lootGroupOf(id) === g.id)
      .map(([itemId, quantity]) => ({ itemId, quantity }))
      .sort((a, b) => (getItemConfig(b.itemId)?.realmGrade ?? 0) - (getItemConfig(a.itemId)?.realmGrade ?? 0) ||
        (getItemConfig(a.itemId)?.name ?? '').localeCompare(getItemConfig(b.itemId)?.name ?? '', 'zh'));
    return { ...g, lines, total: lines.reduce((n, l) => n + l.quantity, 0) };
  }).filter((g) => g.lines.length);
}
