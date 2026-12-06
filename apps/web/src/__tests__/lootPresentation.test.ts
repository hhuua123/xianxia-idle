import { expect, it } from 'vitest';
import { groupLoot, lootGroupOf } from '../lib/lootPresentation';

it('扫荡掉落同物合并、按用途分组，组顺序固定且空组略去', () => {
  const groups = groupLoot([
    { itemId: 'lingcao_1', quantity: 1 }, { itemId: 'yaorou_1', quantity: 2 }, { itemId: 'lingcao_1', quantity: 2 },
    { itemId: 'starter_1_weapon', quantity: 1 }, { itemId: 'yaogu_1', quantity: 1 }, { itemId: 'jingpo_1', quantity: 1 },
    { itemId: 'yaodan_1', quantity: 1 }, { itemId: 'starter_1_weapon', quantity: 1 },
  ]);
  expect(groups.map((g) => g.id)).toEqual(['equipment', 'alchemy', 'forging', 'beast']);
  expect(groups[0]).toMatchObject({ total: 2, lines: [{ itemId: 'starter_1_weapon', quantity: 2 }] });
  expect(groups[1].lines).toEqual(expect.arrayContaining([{ itemId: 'lingcao_1', quantity: 3 }, { itemId: 'jingpo_1', quantity: 1 }]));
  expect(groups[1].total).toBe(4);
  expect(groups[3]).toMatchObject({ total: 2, lines: [{ itemId: 'yaorou_1', quantity: 2 }] });
  expect(groupLoot([])).toEqual([]);
});

it('四品材料与未知物品各归其类', () => {
  for (const g of [1, 2, 3, 4]) {
    expect(lootGroupOf(`lingcao_${g}`)).toBe('alchemy');
    expect(lootGroupOf(`jingpo_${g}`)).toBe('alchemy');
    expect(lootGroupOf(`yaogu_${g}`)).toBe('forging');
    expect(lootGroupOf(`yaodan_${g}`)).toBe('forging');
    expect(lootGroupOf(`yaorou_${g}`)).toBe('beast');
  }
  expect(lootGroupOf('pojing_pill_1')).toBe('pill');
  expect(lootGroupOf('nope')).toBe('other');
});
