import { expect, test } from '@playwright/test';

for (const width of [1280]) {
  test(`素材图鉴 ${width}px：分类、搜索、预览和存档隔离`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const gameRequests: string[] = [];
    const errors: string[] = [];
    page.on('request', (request) => { if (new URL(request.url()).pathname.startsWith('/api/')) gameRequests.push(request.url()); });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      const prototype = Storage.prototype;
      for (const method of ['getItem', 'setItem', 'removeItem', 'clear'] as const) {
        Object.defineProperty(prototype, method, { value: () => { throw new Error(`Gallery touched storage: ${method}`); } });
      }
    });
    await page.goto('/materials.html');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('素材图鉴');
    await expect(page.locator('.mg-tile')).toHaveCount(60);
    const firstImage = page.locator('.mg-tile img').first();
    await expect.poll(() => firstImage.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    // Settle the displayed batch before capturing, including images below the fold.
    await page.locator('.mg-tile img').evaluateAll((images) => images.forEach((image) => { (image as HTMLImageElement).loading = 'eager'; }));
    await expect.poll(() => page.locator('.mg-tile img').evaluateAll((images) => images.every((image) =>
      (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    await page.locator('.mg-tile img').evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode())));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const columns = await page.locator('.mg-grid').first().evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    expect(columns).toBeGreaterThanOrEqual(4);
    await page.screenshot({ path: `../../docs/material-gallery-evidence/${width}-full.png`, fullPage: true });
    await page.screenshot({ path: `../../docs/material-gallery-evidence/${width}.png`, fullPage: false });
    await page.getByRole('button', { name: /继续展示/ }).click();
    await expect(page.locator('.mg-tile')).toHaveCount(120);
    await page.locator('.mg-sidebar button').filter({ hasText: /^灵兽/ }).click();
    await expect(page.locator('.mg-group h2')).toHaveText('灵兽');
    await page.locator('.mg-sidebar button').filter({ hasText: /^全部素材/ }).click();
    await page.getByRole('searchbox', { name: '查找素材' }).fill('starter_4_armor');
    await expect(page.locator('.mg-tile')).toHaveCount(1);
    await expect(page.locator('.mg-tile-name')).not.toHaveText('starter_4_armor');
    await page.getByLabel('预览底色').selectOption('ink');
    await expect(page.locator('.mg-app')).toHaveClass(/mg-preview-ink/);
    const opener = page.locator('.mg-tile');
    await opener.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByLabel('素材路径')).toHaveValue('/assets/icons/items/starter_4_armor.png');
    await expect(dialog.locator('dd').first()).toHaveText(/\d+ × \d+ px/);
    await page.screenshot({ path: `../../docs/material-gallery-evidence/${width}-detail.png` });
    await expect(dialog.getByRole('link', { name: '打开原图' })).toHaveAttribute('target', '_blank');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(opener).toBeFocused();
    await page.getByRole('searchbox').fill('不存在的素材-xyz');
    await expect(page.getByRole('heading', { name: '没有找到匹配的素材' })).toBeVisible();
    await page.getByRole('button', { name: '清除全部筛选' }).click();
    await expect(page.locator('.mg-tile')).toHaveCount(60);
    await page.getByRole('combobox', { name: '引用线索', exact: true }).selectOption('unconfirmed');
    await expect(page.locator('.mg-usage').first()).toContainText('目录收录');
    expect(gameRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
}
