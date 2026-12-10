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
      await page.addInitScript(p => localStorage.setItem('xianxia-local-save-v1', JSON.stringify({schemaVersion: 7, player: p, savedAtMs: Date.now(), pendingMs: 0, devNonce: 1})), player);
      await page.setViewportSize({width, height: 900});
      await page.goto('/');
      await navigateTo(page, '坊市');
      await expect(page.getByRole('button', {name: '祈仙阶 · 待开放', exact: true})).toBeDisabled();
      await expect(page.getByRole('button', {name: '祈仙台 · 待开放', exact: true})).toBeDisabled();
      for (const name of ['须弥渡', '天地灵池', '姻缘台']) {
        const button = page.getByRole('navigation', {name: '外苑地点'}).getByRole('button', {name: new RegExp(name)});
        const locked = realm === 'foundation' || (name === '姻缘台' && realm !== 'yuanying');
        if (locked) await expect(button).toBeDisabled();
        else {
          await button.click();
          await expect(page.locator('.commerce-preview')).toContainText(name === '须弥渡' ? '镇压异兽' : '待开放');
          await expect(page.locator('.commerce-merchant h3')).toContainText(name === '须弥渡' ? '玉真子' : name === '天地灵池' ? '吞云兽' : '月下老人');
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({path: `/private/tmp/market-entry-${realm}-${width}.png`, fullPage: true});
    });
  }
  test(`图鉴和道友导航 ${width}`, async ({ page }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/');
    await expect(page.getByRole('navigation', {name: '随身玉简'}).getByRole('button', {name: /^图鉴/})).toHaveCount(0);
    await navigateTo(page, '道友');
    for (const name of ['傀儡机甲', '修真道徒', '宇内道友']) await expect(page.getByRole('heading', {name})).toBeVisible();
    await page.screenshot({path: `/private/tmp/friends-entry-${width}.png`, fullPage: true});
    await navigateTo(page, '内视');
    await page.getByRole('button', {name: '图鉴', exact: true}).click();
    await expect(page.getByRole('heading', {name: '川国异闻录'})).toBeVisible();
    await page.getByRole('button', {name: '返回内视', exact: true}).click();
    await expect(page.getByRole('heading', {name: '内视', exact: true})).toBeVisible();
    await page.screenshot({path: `/private/tmp/neishi-entry-${width}.png`, fullPage: true});
    await page.getByRole('button', {name: '图鉴', exact: true}).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', {name: '内视', exact: true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
