import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
for (const width of [375, 1280])
  test('秘法与禁地外围 ' + width, async ({ page }) => {
    test.setTimeout(50000);
    page.setDefaultTimeout(7000);
    await page.setViewportSize({ width, height: 880 });
    const now = Date.now();
    let p = g.enableManualTribulation(
      g.migrateQiEconomyV2(
        g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
        now,
        true,
      ),
    );
    p.realm.realmId = 'yuanying';
    p.lifespan.base = 3500;
    p.immortalFate = 1500;
    p.qiV2!.rootTested = true;
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    p = g.joinSect(p, 'qingyun').nextState;
    p.sect.rank = 3;
    await enterWithPlayer(page, p);
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    await navigateTo(page, '坊市');
    await page
      .getByRole('navigation', { name: '外苑地点' })
      .getByRole('button', { name: /祈仙阶/ })
      .click();
    if (width === 375) await btn('仙缘货架').click();
    await btn('秘法').click();
    await btn('400 仙缘购入').first().click();
    await btn('确认购入').click();
    await expect.poll(async () => (await settledPlayer(page)).immortalFate).toBe(1100);
    await page.reload();
    await navigateTo(page, '纳戒');
    await page.getByRole('button', { name: /^秘法/ }).click();
    await btn('查看金乌巡天诀·初卷').click();
    await btn('学习秘法').click();
    await expect.poll(async () => (await settledPlayer(page)).mifa?.books.length).toBe(1);
    await navigateTo(page, '功法');
    await btn('秘法修炼').click();
    await expect(page.locator('.mf-shelf button')).toHaveCount(1);
    await page.getByRole('button', { name: /开始修炼《金乌/ }).click();
    await expect(page.locator('.mf-clock')).toBeVisible();
    await expect(page.locator('.floating-text')).toHaveCount(0);
    await page.screenshot({ path: '/tmp/live-study' + width + '.png' });
    await expect.poll(async () => (await settledPlayer(page)).mifa?.active).toBe('sun');
    await navigateTo(page, '宗门');
    await btn('宗门禁地').click();
    await btn('进入宗门禁地').click();
    await page
      .locator('.mf-paths img')
      .evaluateAll((imgs) => Promise.all(imgs.map((img) => (img as HTMLImageElement).decode())));
    await page.screenshot({ path: '/tmp/live-sect' + width + '.png' });
    await page.locator('.mf-paths button').first().click();
    await btn('挑战守门人').click();
    await btn('跳过直达结算').click();
    await page.locator('.battle-modal[open]').getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.locator('.mf-board')).toBeVisible();
    await page.screenshot({ path: '/tmp/live-puzzle' + width + '.png' });
    for (const i of [4, 8, 10, 11, 12, 15]) await page.locator('.mf-board button').nth(i).click();
    await btn('领取传承').click();
    await expect
      .poll(async () => (await settledPlayer(page)).inventory.some((i) => i.itemId === 'mifa_pine_1'))
      .toBe(true);
    await btn('重演此阵').click();
    await expect(page.locator('.mf-board')).toBeVisible();
    await btn('返回禁地外围').click();
    await page.locator('.mf-paths button').last().click();
    await btn('挑战守门人').click();
    await btn('跳过直达结算').click();
    await page.locator('.battle-modal[open]').getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.locator('.mf-board')).toBeVisible();
    await page.screenshot({ path: '/tmp/live-water' + width + '.png' });
    const moves: number[] = [];
    while (moves.length < 20) {
      const board = g.mifaPuzzle('lotus', 1, moves)!;
      if (board.won) break;
      const i = board.hint()!;
      await page.locator('.mf-board button').nth(i).click();
      moves.push(i);
    }
    await btn('领取传承').click();
    await expect
      .poll(async () => (await settledPlayer(page)).inventory.some((i) => i.itemId === 'mifa_lotus_1'))
      .toBe(true);
    await btn('返回禁地外围').click();
    await page.locator('.mf-inner').click();
    await expect(page.locator('.trial-forbidden')).toBeVisible();
  });

for (const width of [375, 1280]) test('炼神术购入、学习与常驻 ' + width, async ({page},info) => {
    await page.setViewportSize({width,height:width===375?667:800});
    const now = Date.now();
    let p = g.enableManualTribulation(
      g.migrateQiEconomyV2(
        g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
        now,
        true,
      ),
    );
    p.realm.realmId = 'yuanying';
    p.lifespan.base = 3500;
    p.immortalFate = 1500;
    p.qiV2!.rootTested = true;
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    p = g.joinSect(p, 'qingyun').nextState;
    p.sect.rank = 3;
    await enterWithPlayer(page, p);
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    await navigateTo(page, '坊市');
    await page
      .getByRole('navigation', { name: '外苑地点' })
      .getByRole('button', { name: /祈仙阶/ })
      .click();
    if (width === 375) await btn('仙缘货架').click();
    await btn('秘法').click();
    if (width === 375) await page.getByRole('navigation', {name:'秘法货架翻页'}).getByRole('button',{name:/下一页/}).click();
    await page.locator('.commerce-product img').last().evaluate((img) => (img as HTMLImageElement).decode());
    await page.screenshot({path:info.outputPath('shop.png')});
    await btn('680 仙缘购入').click();
    await btn('确认购入').click();
    await expect.poll(async () => (await settledPlayer(page)).immortalFate).toBe(820);
    await expect(page.getByText('已在纳戒中')).toBeVisible();
    await page.reload();
    await navigateTo(page,'纳戒');
    await page.getByRole('button',{name:/^秘法/}).click();
    await btn('查看炼神术·一层').click();
    await btn('学习秘法').click();
    await expect.poll(async () => (await settledPlayer(page)).mifa?.lianshenTier).toBe(1);
    await page.reload();
    await navigateTo(page,'功法');
    await btn('秘法修炼').click();
    await expect(page.locator('.mf-passive')).toContainText('每轮秘法经验 +10');
    await expect(page.locator('.mf-passive img')).toHaveJSProperty('complete',true);
    await expect(page.getByRole('button',{name:/开始修炼《炼神术/})).toHaveCount(0);
    await page.screenshot({path:info.outputPath('study.png')});
});
