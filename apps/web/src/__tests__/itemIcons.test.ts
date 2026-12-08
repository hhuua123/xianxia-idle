import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { ITEMS } from '@xianxia/shared';

const pub = resolve(__dirname, '../../public');

it('每件物品的图标文件都真实存在，不会显示裂图', () => {
  const missing = ITEMS.filter((i) => !existsSync(pub + i.icon)).map((i) => `${i.id} → ${i.icon}`);
  expect(missing).toEqual([]);
});

it('副本掉落与宗门新增物品各有独立图标位，透明 PNG 且不超过 30KB', () => {
  const owned = ITEMS.filter((i) => i.icon.startsWith('/assets/icons/items/') && !i.id.startsWith('alchemy_'));
  expect(owned.length).toBeGreaterThanOrEqual(64);
  for (const i of owned) {
    expect(i.icon).toBe(`/assets/icons/items/${i.id}.png`);
    const file = pub + i.icon;
    expect(statSync(file).size).toBeLessThanOrEqual(30 * 1024);
    const head = readFileSync(file).subarray(0, 26);
    expect(head.subarray(1, 4).toString()).toBe('PNG');
    expect(head[25]).toBe(6); // color type 6 = RGBA
  }
});
