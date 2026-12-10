import file from '../config/commerce.json';
import { isItemForSale } from './shopAvailability';
import { EQUIPMENT_SLOT_IDS, type RealmId } from '../types/player';
import { COMBAT_STAT_IDS, type CombatStats } from '../types/combat';
import { REALMS } from './config';
import { getItemConfig } from './itemConfig';
import { getGearConfig, getSkillConfig } from './skillConfig';
import { unitsToMicros } from './precision';
import {
  deepFreeze,
  expectArray,
  expectRecord,
  expectString,
  makeFail,
} from './configValidate';

export interface CommerceGood {
  itemId: string;
  price: number;
}
export interface CommerceNpc {
  name: string;
  role: string;
  avatar?: string;
  dialogue: string;
}
interface CommercePreview {
  title: string;
  description: string;
}
interface Shop {
  id: string;
  name: string;
  shelf?: string;
  goods: CommerceGood[];
  preview?: CommercePreview;
}
export interface CommerceLocation extends Shop {
  requiredRealm?: RealmId;
  intro: string;
  icon: string;
  npc: CommerceNpc;
}
export interface CommerceGuard {
  id: string;
  name: string;
  realmId: RealmId;
  periodIndex: number;
  benchmark: string;
  avatar: string;
  stats: CombatStats;
  activeSkillIds: string[];
}
export interface CommerceFloor extends Shop {
  level: number;
  npc?: CommerceNpc;
  guard: CommerceGuard;
}

export function validateCommerceFile(value: unknown) {
  const fail = makeFail('commerce.json');
  const root = expectRecord(value, 'root', fail);
  const label = (v: unknown, field: string) => expectString(v, field, fail);
  const integer = (v: unknown, field: string, min: number) => {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min)
      return fail(`${field} 需为整数`);
    return v;
  };
  const price = (v: unknown) => {
    const n = integer(v, '灵石价格', 1);
    if (!Number.isSafeInteger(unitsToMicros(n))) fail('价格超出记账范围');
    return n;
  };
  const npc = (v: unknown): CommerceNpc => {
    const row = expectRecord(v, 'NPC', fail);
    const avatar = row.avatar === undefined ? undefined : label(row.avatar, 'avatar');
    if (avatar !== undefined && !/^\/assets\/npc\/npc_[a-z_0-9]+\.webp$/.test(avatar)) fail('掌柜头像路径非法');
    return {
      avatar,
      name: label(row.name, 'name'),
      role: label(row.role, 'role'),
      dialogue: label(row.dialogue, 'dialogue'),
    };
  };
  const shop = (row: Record<string, unknown>): Shop => {
    const id = label(row.id, 'id');
    if (!/^[a-z][a-z0-9_]*$/.test(id)) fail('货架 ID 非法');
    const goods = (Array.isArray(row.goods) ? row.goods : fail('货架必须为数组')).map(
      (v: unknown) => {
        const entry = expectRecord(v, 'good', fail);
        const itemId = label(entry.itemId, 'itemId');
        const item = getItemConfig(itemId);
        const amount = price(entry.price);
        if (!item || item.sellPrice >= amount) fail('商品不存在或可套利');
        return { itemId, price: amount };
      },
    );
    if (new Set(goods.map((g) => g.itemId)).size !== goods.length) fail('货架商品重复');
    const preview =
      row.preview === undefined ? undefined : expectRecord(row.preview, 'preview', fail);
    return {
      id,
      name: label(row.name, 'name'),
      goods,
      ...(preview
        ? {
            preview: {
              title: label(preview.title, 'title'),
              description: label(preview.description, 'description'),
            },
          }
        : {}),
      ...(goods.length ? { shelf: label(row.shelf, 'shelf') } : {}),
    };
  };
  const guard = (v: unknown, i: number): CommerceGuard => {
    const row = expectRecord(v, 'guard', fail);
    const id = ['wood', 'iron', 'copper', 'silver'][i];
    if (!id || row.id !== id || row.avatar !== `/assets/npc/golem_${id}.webp`)
      fail('守阁甲人次序或头像无效');
    const realm =
      REALMS.find((entry) => entry.id === row.realmId) ?? fail('甲人境界不存在');
    const periodIndex = integer(row.periodIndex, '甲人阶段', 0);
    if (periodIndex >= realm.periodNames.length) fail('甲人阶段越界');
    const rawStats = expectRecord(row.stats, '甲人属性', fail);
    const stats = Object.fromEntries(
      COMBAT_STAT_IDS.map((key) => [
        key,
        (() => {
          const value = rawStats[key];
          const min = ['health', 'attack', 'spirit', 'speed'].includes(key) ? 1 : 0;
          if (typeof value !== 'number' || !Number.isFinite(value) || value < min ||
              value > 1e9 || value !== Math.round(value * 1e6) / 1e6)
            return fail(`${key} 需为至多六位小数的有效属性`);
          return value;
        })(),
      ]),
    ) as unknown as CombatStats;
    const activeSkillIds = expectArray(row.activeSkillIds, '甲人招式', fail).map((v) =>
      label(v, 'skillId'),
    );
    if (
      !activeSkillIds.length ||
      activeSkillIds.length > 6 ||
      activeSkillIds.some((skill) => getSkillConfig(skill)?.track !== 'active')
    )
      fail('甲人招式非法');
    return {
      id,
      avatar: row.avatar as string,
      name: label(row.name, 'name'),
      realmId: realm.id,
      periodIndex,
      benchmark: label(row.benchmark, '甲人战力'),
      stats,
      activeSkillIds,
    };
  };
  const locations: CommerceLocation[] = expectArray(root.locations, 'locations', fail).map(
    (v) => {
      const row = expectRecord(v, 'location', fail);
      const icon = label(row.icon, 'icon');
      if (!/^\/assets\/ui\/market_tab_[a-z0-9_]+\.png$/.test(icon))
        fail('外苑地点图标非法');
      const requiredRealm = row.requiredRealm === undefined ? undefined
        : REALMS.find((realm) => realm.id === row.requiredRealm)?.id ?? fail('地点开放境界不存在');
      return { ...shop(row), requiredRealm, intro: label(row.intro, 'intro'), icon, npc: npc(row.npc) };
    },
  );
  const floors: CommerceFloor[] = expectArray(root.floors, 'floors', fail).map((v, i) => {
    const row = expectRecord(v, 'floor', fail);
    const level = integer(row.level, '楼层', 1);
    if (level !== i + 1) fail('楼层编号必须连续');
    if (level === 4 ? row.npc !== undefined || !row.preview : row.npc === undefined)
      fail('楼层掌柜或封印缺失');
    return {
      ...shop(row),
      level,
      guard: guard(row.guard, i),
      ...(row.npc === undefined ? {} : { npc: npc(row.npc) }),
    };
  });
  if (
    floors.length !== 4 ||
    !['gate', 'curio', 'marriage', 'ferry'].every((id) =>
      locations.some((l) => l.id === id),
    ) ||
    new Set([...locations, ...floors].map((e) => e.id)).size !==
      locations.length + floors.length
  )
    fail('地点或楼层配置不全或重复');
  if (
    floors[3].goods.length ||
    floors.some((f, i) => i > 0 && f.guard.stats.health <= floors[i - 1].guard.stats.health)
  )
    fail('封印楼层不可交易，甲人属性须递进');

  const gearShelves = [locations.find((e) => e.id === 'gate')!, ...floors.slice(0, -1)];
  for (const entry of gearShelves) {
    const slots = entry.goods.flatMap(({ itemId }) => {
      const gear = getGearConfig(itemId);
      if (!gear) return [];
      if (!['/assets/icons/gear_'+gear.slot+'.png','/assets/icons/items/'+itemId+'.png'].includes(getItemConfig(itemId)?.icon??''))
        fail('商盟装备图标与部位不符');
      return [gear.slot];
    });
    if (entry.id === 'foundation' && slots.length === 0) continue;
    if (slots.length !== EQUIPMENT_SLOT_IDS.length || new Set(slots).size !== slots.length)
      fail('商盟装备货架须配齐六个部位');
  }
  return deepFreeze({
    locations,
    floors,
    bribeSpiritStones: price(root.bribeSpiritStones),
  });
}

export const COMMERCE_CONFIG = validateCommerceFile({
  ...file,
  locations: file.locations.map((shop) => ({
    ...shop, goods: shop.goods.filter((g) => isItemForSale(g.itemId) && !(getItemConfig(g.itemId)?.category === 'equipment' && getItemConfig(g.itemId)?.realmGrade === 2)),
  })),
  floors: file.floors.map((shop) => ({
    ...shop, goods: shop.goods.filter((g) => isItemForSale(g.itemId) && !(getItemConfig(g.itemId)?.category === 'equipment' && getItemConfig(g.itemId)?.realmGrade === 2)),
  })),
});
export const getCommerceGolem = (id: string) =>
  COMMERCE_CONFIG.floors.find(({ guard }) => guard.id === id)?.guard;

export function canEnterCommerceLocation(realmId: RealmId, location: CommerceLocation): boolean {
  const current = REALMS.findIndex((realm) => realm.id === realmId);
  return current >= 0 && (!location.requiredRealm ||
    current >= REALMS.findIndex((realm) => realm.id === location.requiredRealm));
}
