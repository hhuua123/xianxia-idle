import { itemRegistration, type ItemRegistration } from './itemRegistry';
import {MIFA, mifaTitle, mifaScrolls} from './mifaRules';
import { isRealmGrade, getRealmGradeById, type RealmGrade } from './realmGrade';
import file from '../config/items.json';
import { SECT_IDS, type SectId } from '../types/player';
import { deepFreeze, expectRecord, expectArray, expectString, makeFail } from './configValidate';
import { RESOURCE_MICROS_PER_UNIT } from './precision';
import { POJING } from './config';
import { GONGFA_BOOKS, getGongfaByBook, type ManualTier } from './gongfaConfig';
export const ITEM_CATEGORY_IDS = ['equipment', 'pill', 'manual', 'material', 'misc'] as const;
export const ITEM_QUALITY_IDS = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type ItemCategory = (typeof ITEM_CATEGORY_IDS)[number];
export type ItemQuality = (typeof ITEM_QUALITY_IDS)[number];
export interface ItemConfig extends ItemRegistration {
  name: string;
  category: ItemCategory;
  quality: ItemQuality;
  realmGrade: RealmGrade | null;
  sellPrice: number;
  stackable: boolean;
  isSectCoreForbidden: boolean;
  description: string;
  exclusiveSectId?: SectId;
  manualTier?: ManualTier;
}
export function validateItemsFile(raw: unknown) {
  const fail = makeFail('items.json'),
    root = expectRecord(raw, 'root', fail);
  const safeInt = (v: unknown, label: string, min = 0) => {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min)
      fail(`${label} 必须为安全整数且不小于${min}`);
    return v as number;
  };
  const categories = expectArray(root.categories, 'categories', fail).map((v) => {
    const c = expectRecord(v, 'category', fail);
    return { id: expectString(c.id, 'id', fail), name: expectString(c.name, 'name', fail) };
  });
  const qualities = expectArray(root.qualities, 'qualities', fail).map((v) => {
    const q = expectRecord(v, 'quality', fail);
    return { id: expectString(q.id, 'id', fail), name: expectString(q.name, 'name', fail) };
  });
  if (
    categories.map((c) => c.id).join('/') !== ITEM_CATEGORY_IDS.join('/') ||
    qualities.map((q) => q.id).join('/') !== ITEM_QUALITY_IDS.join('/')
  )
    fail('分类/品质集合或顺序不符');
  const limitsRaw = expectRecord(root.limits, 'limits', fail);
  const limits = {
    maxEntries: safeInt(limitsRaw.maxEntries, 'maxEntries', 1),
    maxStack: safeInt(limitsRaw.maxStack, 'maxStack', 1),
  };
  const items: ItemConfig[] = expectArray(root.items, 'items', fail).map((v) => {
    const i = expectRecord(v, 'item', fail),
      id = expectString(i.id, 'id', fail);
    if (!/^[a-z][a-z0-9_:]*$/.test(id)) fail('物品ID非法');
    if (
      !ITEM_CATEGORY_IDS.includes(i.category as ItemCategory) ||
      !ITEM_QUALITY_IDS.includes(i.quality as ItemQuality)
    )
      fail('未知物品分类/品质');
    if (typeof i.stackable !== 'boolean' || typeof i.isSectCoreForbidden !== 'boolean')
      fail('物品布尔字段非法');
    const realmGrade = i.realmGrade;
    if (realmGrade !== null && !isRealmGrade(realmGrade)) fail(`${id}: realmGrade 必须是 0–9 或 null`);
    const sellPrice = safeInt(i.sellPrice, 'sellPrice');
    if (!Number.isSafeInteger(sellPrice * RESOURCE_MICROS_PER_UNIT)) fail('售价微单位越界');
    if (
      (POJING.pills.some((p) => id === p.id) ||
        (i.category === 'manual' && ITEM_QUALITY_IDS.indexOf(i.quality as ItemQuality) >= 3)) &&
      !i.isSectCoreForbidden
    )
      fail('破境丹与高阶秘籍必须标注核心禁售');
    const exclusiveSectId = i.exclusiveSectId as SectId | undefined;
    const book = getGongfaByBook(id);
    if (
      exclusiveSectId !== undefined &&
      (!SECT_IDS.includes(exclusiveSectId) || i.category !== 'manual' || (!book && !i.isSectCoreForbidden))
    )
      fail('专属功法必须是宗门核心秘籍');
    if ('icon' in i || 'no' in i || 'group' in i) fail(id + ' 的图标、编号与分类只能在物品登记表配置');
    return {
      ...itemRegistration(id),
      name: expectString(i.name, 'name', fail),
      category: i.category as ItemCategory,
      quality: i.quality as ItemQuality,
      realmGrade: realmGrade as RealmGrade | null,
      sellPrice,
      stackable: i.stackable as boolean,
      isSectCoreForbidden: i.isSectCoreForbidden as boolean,
      description: expectString(i.description, 'description', fail),
      ...(exclusiveSectId ? { exclusiveSectId } : {}),
      ...(book ? { manualTier: book.manualTier } : {}),
    };
  });
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const item of items) {
    if (item.id.endsWith(':patterned')) {
      const base = byId.get(item.id.slice(0, -':patterned'.length));
      if (!base || base.realmGrade !== item.realmGrade) fail(`${item.id}: 丹纹和普通丹药必须同品`);
    }
  }
  for (const pill of POJING.pills) {
    if (byId.get(pill.id)?.category !== 'pill' || byId.get(pill.id)?.realmGrade !== getRealmGradeById(pill.realmId)?.grade)
      fail(`${pill.id}: 破境丹品级必须对应所在境界`);
  }
  if (new Set(items.map((i) => i.id)).size !== items.length) fail('物品ID重复');
  return deepFreeze({ categories, qualities, limits, items });
}
export const ITEM_CONFIG = validateItemsFile({
  ...file,
  items: [...file.items, ...mifaScrolls.map(({id, book, tier}) => ({
    id, name: mifaTitle(book,tier), description: book.description,
    category: 'misc', quality: tier === 1 ? 'uncommon' : 'rare',
    realmGrade: getRealmGradeById(book.id === MIFA.lianshen.id ? MIFA.lianshen.tiers[tier-1].realm : tier === 1 ? 'qi' : 'yuanying')?.grade,
    sellPrice: 0, stackable: false, isSectCoreForbidden: true,
  })), ...GONGFA_BOOKS.map((book) => ({
    ...book,
    exclusiveSectId: book.exclusiveSectId ?? undefined,
  }))],
});
export const ITEMS = ITEM_CONFIG.items;
export const ITEM_CATEGORIES = ITEM_CONFIG.categories;
export const ITEM_QUALITIES = ITEM_CONFIG.qualities;
export function getItemConfig(id: string): ItemConfig | undefined {
  return ITEMS.find((i) => i.id === id);
}

export function getItemRealmGrade(id: string): RealmGrade | null | undefined {
  return getItemConfig(id)?.realmGrade;
}
