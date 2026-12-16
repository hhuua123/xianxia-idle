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
  const owned = ITEMS.filter(
    (i) => i.icon.startsWith('/assets/icons/items/') && !i.id.startsWith('alchemy_'),
  );
  const illustrated = ITEMS.filter((i) => i.icon.startsWith('/assets/icons/catalog/'));
  expect(owned.length + illustrated.length).toBeGreaterThanOrEqual(64);
  for (const i of illustrated) {
    expect(i.icon).toBe('/assets/icons/catalog/' + i.id.replace(':', '-') + '.svg');
    expect(readFileSync(pub + i.icon, 'utf8')).toContain('data:image/png;base64,');
  }
  for (const i of owned) {
    expect(i.icon).toBe(`/assets/icons/items/${i.id}.png`);
    const file = pub + i.icon;
    expect(statSync(file).size).toBeLessThanOrEqual(30 * 1024);
    const head = readFileSync(file).subarray(0, 26);
    expect(head.subarray(1, 4).toString()).toBe('PNG');
    expect(head[25]).toBe(6); // color type 6 = RGBA
  }
});

import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { ITEM_REGISTRY, getGongfaByBook } from '@xianxia/shared';
import { resolveGongfaArtwork } from '../lib/gongfaAssets';

it('包括提纯材料及仙缘货品，换文件名的相同图也不能重复登记', () => {
  const seen = new Map<string, string>();
  for (const row of ITEM_REGISTRY) {
    const bytes = readFileSync(pub + row.icon);
    expect(bytes.length).toBeGreaterThan(0);
    const hash = createHash('sha256').update(bytes).digest('hex');
    expect(seen.get(hash), row.id + ' 与 ' + seen.get(hash) + ' 共用图片').toBeUndefined();
    seen.set(hash, row.id);
    const skill = getGongfaByBook(row.id);
    if (skill) expect(resolveGongfaArtwork(skill.id, 'thumb')!.src).toBe(row.icon);
  }
});

it('业务页面不另写物品图片路径，也不能引用已替换的旧图', () => {
  const banned = new Set(ITEM_REGISTRY.map((i) => i.icon));
  for (const path of [
    'icons/progression/map_token.png',
    'icons/progression/tower_token.png',
    'pets/v3/pill-marrow.png',
    'secret-realms/sha_pearl.png',
    'secret-realms/fu_stone.png',
    'secret-realms/immortal_wood.svg',
    'secret-realms/rainbow_stone.svg',
  ])
    banned.add('/assets/' + path);
  const src = resolve(__dirname, '..');
  const errors: string[] = [];
  for (const name of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!/\.(tsx?|css)$/.test(name) || name.includes('__tests__') || name.endsWith('.test.ts')) continue;
    const input = readFileSync(resolve(src, name), 'utf8');
    for (const path of input.match(/\/assets\/[\w/-]+\.(?:png|webp|svg)/g) ?? [])
      if (banned.has(path)) errors.push(name + ' ' + path);
  }
  expect(errors).toEqual([]);
});
