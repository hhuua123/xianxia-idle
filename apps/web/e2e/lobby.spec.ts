import { expect, test } from '@playwright/test';
import { navigateTo } from './lobbyHelpers';
for (const width of [375, 1280])
  for (const dark of [false, true]) {
    test(`四象大厅与9个已开放入口、仙途纪年、设置收纳、称号和ESC ${width}px ${dark ? '夜' : '昼'}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: width === 1280 ? 800 : 812 });
      await page.goto('/');
      if (dark) {
        await page.getByRole('button', { name: '设置', exact: true }).click();
        await page.getByRole('button', { name: '切换昼夜主题' }).click();
        await page
          .getByRole('dialog', { name: '系统设置' })
          .getByRole('button', { name: '关闭', exact: true })
          .click();
      }
      const header = page.locator('.lobby-system');
      expect((await header.boundingBox())!.height).toBeLessThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(page.locator('.lobby-stats-left .lobby-stat')).toHaveCount(3);
      for (const stat of ['spiritStone', 'fate', 'reputation'])
        await expect(page.locator(`[data-stat=${stat}]`)).toHaveCount(0);
      await expect(page.locator('[data-stat=lifespan] strong')).toHaveText('16 / 80 岁');
      await expect(page.locator('.lobby-guide')).toHaveText('第一步：测灵根，窥探天机');
      await expect(page.locator('.lobby-journal li').first()).toHaveText(/青石/);
      await expect(page.getByRole('img', { name: /^修为进度 \d+%$/ })).toBeVisible();
      await expect(page.locator('.lobby-calendar')).toHaveText(/^仙途 第一年 · (孟|仲|季)春$/);
      await expect(page.locator('.lobby-system time')).toHaveCount(0);
      await expect(page.locator('.lobby-prop')).toHaveCount(4);
      // P2：全屏山水场景按主题取时段，四个入口是画中物件且完整落在视口内。
      await expect(page.locator('.lobby-scene')).toHaveAttribute('data-phase', dark ? 'night' : 'day');
      for (const prop of await page.locator('.lobby-prop').all()) {
        const box = (await prop.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(width === 1280 ? 800 : 812);
      }
      await expect(page.getByRole('img', { name: '凡人打坐图' })).toHaveAttribute(
        'src',
        '/assets/realm/cutout/realm_mortal.webp',
      );
      await expect(page.locator('.lobby-token')).toHaveCount(5);
      await expect(
        page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '道友' }),
      ).toHaveCount(0);
      await expect(page.getByRole('button', { name: /服用延寿丹/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '手动保存' })).toHaveCount(0);
      await expect(page.getByRole('img', { name: '凡人打坐图' })).toBeVisible();
      await page.getByRole('button', { name: '称号', exact: true }).click();
      const titles = page.getByRole('dialog', { name: '仙途称号' });
      await expect(titles).toContainText('已佩戴');
      await expect(titles.getByRole('listitem')).toHaveCount(1);
      await expect(titles).toContainText('初入仙途');
      await expect(titles).not.toContainText('未解锁');
      await page.keyboard.press('Escape');
      await expect(titles).not.toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('lobby.png') });
      for (const name of [
        '功法',
        '洞府',
        '地图',
        '师门',
        '坊市',
        '纳戒',
        '内视',
        '灵根',
        '灵兽',
      ]) {
        await navigateTo(page, name);
        await expect(page.getByRole('button', { name: '返回大厅', exact: true })).toBeVisible();
        await expect(page.getByRole('navigation', { name: '主导航' })).toHaveCount(0);
        if (name === '功法')
          await expect(page.getByRole('heading', { name: '修行总览', exact: true })).toBeVisible();
        if (name === '纳戒')
          await expect(page.getByRole('navigation', { name: '纳戒分类' })).toBeVisible();
        if (name === '坊市') {
          await page.getByRole('button', { name: '奇物灵兽坊', exact: true }).click();
          await expect(
            page.getByRole('heading', { name: '天川易宝会', exact: true }),
          ).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(page.getByLabel('四象大厅')).toBeVisible();
      }
      expect(
        await page
          .locator('.lobby img')
          .evaluateAll((nodes) =>
            nodes.every(
              (n) =>
                (n as HTMLImageElement).complete && (n as HTMLImageElement).naturalWidth > 0,
            ),
          ),
      ).toBe(true);
      await page.getByRole('button', { name: '设置', exact: true }).click();
      const settings = page.getByRole('dialog', { name: '系统设置' });
      await expect(
        settings.getByRole('button', { name: '手动保存', exact: true }),
      ).toBeVisible();
      await settings.getByRole('button', { name: '手动保存', exact: true }).click();
      expect(
        await page.evaluate(() => localStorage.getItem('xianxia-local-save-gongfa-v1-r1')),
      ).not.toBeNull();
      await expect(settings.getByLabel('后端服务器地址')).toBeVisible();
      await expect(settings.getByLabel('账号', { exact: true })).toBeVisible();
      await expect(settings.getByRole('button', { name: '切换昼夜主题' })).toBeVisible();
    });
  }
test('称号佩戴后的大厅身份与本地刷新保持一致', async ({ page }) => {
  const module = await import('@xianxia/shared');
  const g = ('default' in module ? module.default : module) as typeof module;
  const player = g.createInitialPlayerState(),
    title = g.TITLES[1].id;
  player.unlockedTitleIds.push(title);
  await page.addInitScript((player) => {
    if (localStorage.getItem('xianxia-local-save-v1')) return;
    localStorage.setItem(
      'xianxia-local-save-v1',
      JSON.stringify({
        schemaVersion: 7,
        player,
        savedAtMs: Date.now(),
        pendingMs: 0,
        devNonce: 1,
      }),
    );
  }, player);
  await page.goto('/');
  await page.getByRole('button', { name: '称号', exact: true }).click();
  await page
    .locator('.title-option')
    .filter({ has: page.getByText(title, { exact: true }) })
    .getByRole('button', { name: '佩戴', exact: true })
    .click();
  await expect(page.getByRole('dialog', { name: '仙途称号' })).toContainText('称号已佩戴');
  await page.keyboard.press('Escape');
  await expect(page.locator('.lobby-title')).toHaveText(title);
  await page.reload();
  await expect(page.locator('.lobby-title')).toHaveText(title);
});
for (const viewport of [
  { width: 375, height: 667 },
  { width: 1280, height: 640 },
]) {
  test(`较矮窗口大厅仍完整呈现所有入口 ${viewport.width}×${viewport.height}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const navigation = page.getByRole('navigation', { name: '主导航' });
    for (const button of await navigation.getByRole('button').all()) {
      const rect = (await button.boundingBox())!;
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(44);
      expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(
      viewport.height,
    );
    await page.screenshot({ path: testInfo.outputPath('compact-lobby.png') });
  });
}
