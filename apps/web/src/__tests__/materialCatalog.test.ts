import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createMaterialCatalog } from '../../materialCatalog';

const fixtures: string[] = [];
afterEach(async () => { await Promise.all(fixtures.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'material-catalog-'));
  fixtures.push(root);
  const web = path.join(root, 'apps/web');
  const config = path.join(root, 'packages/shared/config');
  await Promise.all([mkdir(path.join(web, 'public/assets/new-category'), { recursive: true }),
    mkdir(path.join(web, 'src'), { recursive: true }), mkdir(config, { recursive: true })]);
  return { web, config };
}

describe('automatic material catalog', () => {
  it('resolves shared IDs in their owning domain instead of letting unrelated configs overwrite names', async () => {
    const { web, config } = await fixture();
    await mkdir(path.join(web, 'public/assets/realm'), { recursive: true });
    await writeFile(path.join(web, 'public/assets/realm/realm_body.webp'), 'image');
    await writeFile(path.join(config, 'realms.json'), JSON.stringify([{ id: 'body', name: '锻体' }]));
    await writeFile(path.join(config, 'skills.json'), JSON.stringify([{ id: 'body', name: '锻体木人' }]));
    expect((await createMaterialCatalog(web, config)).assets[0]).toMatchObject({ name: '锻体', path: '/assets/realm/realm_body.webp' });
  });

  it('discovers new categories and add/remove/rename without an asset list', async () => {
    const { web, config } = await fixture();
    const directory = path.join(web, 'public/assets/new-category');
    await writeFile(path.join(directory, 'first.webp'), 'image');
    expect((await createMaterialCatalog(web, config)).assets[0]).toMatchObject({ path: '/assets/new-category/first.webp', categoryLabel: 'new-category', usage: 'unconfirmed' });
    await rm(path.join(directory, 'first.webp'));
    await mkdir(path.join(web, 'public/assets/materials'), { recursive: true });
    await writeFile(path.join(web, 'public/assets/materials/new.PNG'), 'new image');
    await writeFile(path.join(directory, 'notes.txt'), 'not an image');
    const assets = (await createMaterialCatalog(web, config)).assets;
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({ path: '/assets/materials/new.PNG', format: 'PNG', bytes: 9 });
  });

  it('reads Chinese names, nested base paths, and config name updates', async () => {
    const { web, config } = await fixture();
    await writeFile(path.join(web, 'public/assets/new-category/sword.webp'), 'image');
    await writeFile(path.join(config, 'items.json'), JSON.stringify({ items: [{ id: 'sword', name: '青云剑' }] }));
    await writeFile(path.join(web, 'src/art.json'), JSON.stringify({ basePath: '/assets/new-category/', assets: { sword: { file: 'sword.webp' } } }));
    expect((await createMaterialCatalog(web, config)).assets[0]).toMatchObject({ name: '青云剑', usage: 'referenced', references: ['apps/web/src/art.json'] });
    await writeFile(path.join(config, 'items.json'), JSON.stringify({ items: [{ id: 'sword', name: '青云灵剑' }] }));
    expect((await createMaterialCatalog(web, config)).assets[0]?.name).toBe('青云灵剑');
  });

  it('distinguishes inferred dynamic references and ignores gallery/test self references', async () => {
    const { web, config } = await fixture();
    await writeFile(path.join(web, 'public/assets/new-category/beast.webp'), 'image');
    await writeFile(path.join(config, 'beasts.json'), JSON.stringify([{ id: 'beast', name: '灵狐' }]));
    await writeFile(path.join(web, 'src/portrait.ts'), "const base = '/assets/new-category'; const image = `${base}/${id}.webp`;");
    let asset = (await createMaterialCatalog(web, config)).assets[0];
    expect(asset).toMatchObject({ name: '灵狐', usage: 'inferred', references: ['apps/web/src/portrait.ts'] });
    await rm(path.join(web, 'src/portrait.ts'));
    await mkdir(path.join(web, 'src/materials'), { recursive: true });
    await writeFile(path.join(web, 'src/materials/fixture.ts'), "'/assets/new-category/beast.webp'");
    await writeFile(path.join(web, 'src/fixture.test.ts'), "'/assets/new-category/beast.webp'");
    asset = (await createMaterialCatalog(web, config)).assets[0];
    expect(asset?.usage).toBe('unconfirmed');
    expect(asset?.references).toEqual([]);
  });
});
