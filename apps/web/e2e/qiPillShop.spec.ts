import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, storePlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;
for (const width of [375, 1280]) test(`练气未拜师可直接用灵石买破境丹 ${width}`, async ({page}) => {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'qi';
  p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  p = g.joinSect(p, 'qingyun').nextState;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  const now = Date.now();
  p = g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(p, now), now), now, true);
  p.qiV2!.rootTested = true;
  p.resources.spiritStone = g.unitsToMicros(2000);
  await page.setViewportSize({width,height:width===375?667:800});
  await enterWithPlayer(page,p);
  await navigateTo(page,'宗门');
  for(const name of ['炼丹房','与其交流','丹方与丹药']){
    await page.getByRole('button',{name,exact:true}).click();
  }
  const shop=page.getByRole('region',{name:'长老丹药铺'});
  await expect(shop.getByRole('button',{name:'购买丹药'})).toHaveAttribute('aria-pressed','true');
  const ranks=shop.getByRole('navigation',{name:'货架品阶'}).getByRole('button');
  await expect(ranks).toHaveCount(1);
  await expect(ranks).toHaveText('练气');
  const card=shop.locator('article').filter({hasText:'练气破境丹'});
  await page.screenshot({path:test.info().outputPath('shop.png')});
  await expect(card).toBeInViewport();
  await expect(shop.getByText('筑基破境丹')).toHaveCount(0);
  const buy=card.getByRole('button',{name:'购买练气破境丹'});
  await expect(buy).toBeEnabled();
  const before = await storePlayer(page);
  await card.getByLabel('练气破境丹购买数量',{exact:true}).fill('3');
  await expect(buy).toContainText('240');
  await page.screenshot({path:test.info().outputPath('bulk.png')});
  await buy.click();
  const dialog = page.getByRole('dialog',{name:'购入灵丹'});
  await expect(dialog).not.toBeVisible();
  await expect(card).toContainText('今日可购 3 / 6 颗');
  const after = await storePlayer(page);
  expect(g.countUnlockedItem(after,'pojing_pill_1')).toBe(g.countUnlockedItem(before,'pojing_pill_1')+3);
  expect(before.resources.spiritStone-after.resources.spiritStone).toBe(g.unitsToMicros(240));
});
