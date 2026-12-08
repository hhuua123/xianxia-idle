import { test, expect } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';
const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
for (const width of [375, 1280]) for (const dark of [false, true]) {
  test(`人物会面与真实赠礼 ${width} ${dark}`, async ({ page }) => {
    let player = g.createInitialPlayerState();
    player.realm.realmId = 'foundation'; player.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    player = g.joinSect(player, 'qingyun').nextState;
    player = g.addItem(player, 'lingcao_2', 10).nextState;
    await page.addInitScript(p => localStorage.setItem('xianxia-local-save-v1', JSON.stringify({ schemaVersion: 7, player: p, savedAtMs: Date.now(), pendingMs: 0, devNonce: 1 })), player);
    await page.setViewportSize({ width, height: 900 }); await page.goto('/');
    if (dark) await toggleTheme(page);
    await navigateTo(page, '宗门'); await page.getByRole('button', { name: '炼丹房', exact: true }).click();
    await page.getByRole('button', { name: '与其交流', exact: true }).click();
    const modal = page.getByRole('dialog', { name: '与楚明炉交流' });
    await expect(modal).toBeVisible(); await expect(modal).toContainText('人物小记');
    await modal.getByRole('button', { name: '交谈', exact: true }).click();
    await modal.getByRole('button', { name: '谈及师门' }).click();
    await expect(modal.locator('blockquote')).toContainText(g.getSectConfig('qingyun')!.motto);
    const bounds = await modal.boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `/private/tmp/sect-npc-${width}-${dark ? 'dark' : 'light'}.png` });
    await modal.getByRole('button',{name:'返回选项',exact:true}).click();await modal.getByRole('button', { name: '送礼', exact: true }).click();
    await modal.locator('.sect-conversation-gift-list button').filter({ hasText: g.getItemConfig('lingcao_2')!.name }).click();
    await modal.getByRole('button', { name: '确认赠与楚明炉' }).click();
    await expect(page.locator('.action-notice-stack')).toContainText('收下了你的心意');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);
    expect(saved.alchemy.affinity['qingyun:alchemy']).toBe(g.getItemConfig('lingcao_2')!.sellPrice);
    expect(saved.inventory.find((i: { itemId: string }) => i.itemId === 'lingcao_2').quantity).toBe(9);
    await page.keyboard.press('Escape'); await expect(modal).toBeHidden();
    await expect(page.locator('.alchemy-workshop')).toBeVisible();
    await page.getByRole('button', { name: '与其交流', exact: true }).click();
    await modal.getByRole('button', { name: '前往炼丹房', exact: true }).click(); await expect(modal).toBeHidden();
  });
}
