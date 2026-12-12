import { enterWithPlayer } from './accountHelpers';
import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
for (const width of [375, 1280]) {
  for (const realm of ['foundation', 'jindan', 'yuanying'] as const) {
    test(`坊市入口 ${realm} ${width}`, async ({ page }) => {
      const player = g.createInitialPlayerState();
      player.realm.realmId = realm;
      player.lifespan.base = g.getRealmConfig(realm).baseLifespan;
      player.mapProgress.lessons=[...g.GUIDE_MODULES];
      await enterWithPlayer(page, player);
      await page.setViewportSize({width, height: 900});
      await page.goto('/');
      await navigateTo(page, '坊市');
      await expect(page.getByText(/祈仙阶|祈仙台|天地灵池|姻缘台/)).toHaveCount(0);
      const ferry = page.getByRole('navigation', {name: '外苑地点'}).getByRole('button', {name: /须弥渡/});
      if (realm === 'foundation') await expect(ferry).toBeDisabled();
      else {
        await ferry.click();
        await expect(page.locator('.commerce-preview')).toContainText('镇压异兽');
        await expect(page.locator('.commerce-merchant h3')).toContainText('玉真子');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({path: `/private/tmp/market-entry-${realm}-${width}.png`, fullPage: true});
    });
  }
  test(`图鉴和道友导航 ${width}`, async ({ page }) => {
    await page.setViewportSize({width, height: 900});
    const player = g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
    player.mapProgress.lessons=[...g.GUIDE_MODULES];
    player.mapProgress.tianchuanCleared=g.TIANCHUAN.stages.length;
    await enterWithPlayer(page, player);
    await expect(page.getByRole('navigation', {name: '随身玉简'}).getByRole('button', {name: /^图鉴/})).toHaveCount(0);
    await navigateTo(page, '道友');
    await expect(page.getByRole('heading', {name:/苏若竹/})).toBeVisible();
    await page.screenshot({path: `/private/tmp/friends-entry-${width}.png`, fullPage: true});
    await navigateTo(page, '内视');
    await page.getByRole('button', {name: '图鉴', exact: true}).click();
    await expect(page.getByRole('heading', {name: '异闻录'})).toBeVisible();
    await page.getByRole('button', {name: '返回内视', exact: true}).click();
    await expect(page.getByRole('heading', {name: '内视', exact: true})).toBeVisible();
    await page.getByRole('button',{name:/调整配招/}).click();
    await expect(page.locator('.lobby-subview .game-back')).toHaveText('返回内视');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', {name:'内视',exact:true})).toBeVisible();
    await page.screenshot({path: `/private/tmp/neishi-entry-${width}.png`, fullPage: true});
    await page.getByRole('button', {name: '图鉴', exact: true}).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', {name: '内视', exact: true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
