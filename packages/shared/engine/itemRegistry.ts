import rows from '../config/itemRegistry.json';
import { deepFreeze } from './configValidate';

export const ITEM_GROUPS = [
  'equipment',
  'pill',
  'manual',
  'mifa',
  'blueprint',
  'pet',
  'material',
  'misc',
] as const;
export type ItemGroup = (typeof ITEM_GROUPS)[number];
export interface ItemRegistration {
  readonly id: string;
  readonly no: string;
  readonly group: ItemGroup;
  readonly purpose?: string;
  readonly icon: string;
}

// 编号是物品种类的永久编号，不是背包实例号。运行时拒绝部分覆盖、重号及一图多用。
export function validateItemRegistry(
  input: readonly (Omit<ItemRegistration, 'group'> & { group: string })[],
) {
  const ids = new Set<string>(),
    numbers = new Set<string>(),
    paths = new Set<string>();
  for (const row of input) {
    const { id, no, group, icon } = row;
    if (
      !/^[a-z][a-z0-9_:]*$/i.test(id) ||
      ids.has(id) ||
      !/^W[0-9]{4,}$/.test(no) ||
      numbers.has(no) ||
      !ITEM_GROUPS.includes(group as ItemGroup) ||
      !/^\/assets\/[a-zA-Z0-9_/-]+\.(png|webp|svg)$/.test(icon) ||
      paths.has(icon.toLowerCase())
    ) {
      throw new Error(`物品登记冲突或格式有误 ${id} / ${no} / ${group} / ${icon}`);
    }
    ids.add(id);
    numbers.add(no);
    paths.add(icon.toLowerCase());
  }
  return deepFreeze(input) as readonly ItemRegistration[];
}

export const ITEM_REGISTRY = validateItemRegistry(rows);
const byId = new Map(ITEM_REGISTRY.map((row) => [row.id, row]));
export function itemRegistration(id: string): ItemRegistration {
  const row = byId.get(id);
  if (!row) throw new Error('物品未登记 ' + id);
  return row;
}
