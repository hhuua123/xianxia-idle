import { expect, it } from 'vitest';
import {
  ITEM_REGISTRY, SOUL_BOOK, soulRelic,
  validateItemRegistry,
  ITEMS,
  FATE_GOODS,
  fateItem,
  itemRegistration,
  refinedItem,
  puppetRules,
} from '../index';

it('每个实体只登记一次，祈仙阶售卖已有物品时复用同一个编号和图标', () => {
  const ids = ITEMS.map((i) => i.id);
  for (const item of ITEMS) expect(item).toMatchObject(itemRegistration(item.id));
  for (const good of FATE_GOODS) {
    const row = fateItem(good);
    if (good.item) expect(ITEMS.find((i) => i.id === good.item)).toMatchObject(row);
    else ids.push(row.id);
  }
  puppetRules.resources.forEach((_, i) =>
    puppetRules.ages.forEach((_, tier) => ids.push(refinedItem(i, tier).id)),
  );
  for (const volume of SOUL_BOOK.volumes)
    for (const item of volume.items) ids.push(soulRelic(item.no).id);
  expect(ids.sort()).toEqual(ITEM_REGISTRY.map((i) => i.id).sort());
  expect(itemRegistration('map_token')).toMatchObject({
    no: 'W0201',
    icon: '/assets/qixian/map_token.png',
  });
  expect(itemRegistration('tower_token')).toMatchObject({
    no: 'W0200',
    icon: '/assets/qixian/tower_token.png',
  });
});
it('阻止重复物品、重号、图标混用、无效分类和缺失登记', () => {
  const [first, second] = ITEM_REGISTRY;
  for (const patch of [{ id: first.id }, { no: first.no }, { icon: first.icon }, { group: 'unknown' }]) {
    expect(() => validateItemRegistry([first, { ...second, ...patch }])).toThrow();
  }
  expect(() => itemRegistration('unknown_item')).toThrow();
});
