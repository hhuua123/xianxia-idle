import { expect, test } from '@playwright/test';

for (const [width, height] of [[375, 667], [390, 844], [1280, 720], [1920, 1080]]) {
  test(`战斗在 ${width}×${height} 一屏内播放、结算及查看记录`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/e2e/fixtures/battle-numbers.html');
    await page.getByRole('button', { name: '打开战报' }).click();
    const dialog = page.getByRole('dialog', { name: '战斗纪要' });
    const fits = async () => {
      const geometry = await dialog.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const page = el.querySelector('.scroll-modal-page')!;
        return { top: r.top, bottom: r.bottom, overflow: el.scrollHeight - el.clientHeight,
          pageOverflow: page.scrollHeight - page.clientHeight };
      });
      expect(geometry.top).toBeGreaterThanOrEqual(0);
      expect(geometry.bottom).toBeLessThanOrEqual(height);
      expect(geometry.overflow).toBeLessThanOrEqual(1);
      expect(geometry.pageOverflow).toBeLessThanOrEqual(1);
      await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeInViewport();
      await expect(dialog.getByRole('button', { name: '跳过直达结算' })).toBeInViewport();
    };
    await fits();
    if (width >= 1024) {
      await expect(dialog.getByRole('log')).toBeVisible();
      const stage = await dialog.locator('.xl-stage').boundingBox();
      const log = await dialog.getByRole('log').boundingBox();
      expect(log!.x).toBeGreaterThan(stage!.x + stage!.width);
      expect(log!.y + log!.height).toBeLessThanOrEqual(stage!.y + stage!.height + 1);
    }
    await dialog.getByRole('button', { name: '跳过直达结算' }).click();
    await expect(dialog.locator('.battle-settlement')).toBeVisible();
    await fits();
    await dialog.locator('.xl-fulllog summary').click();
    await expect(dialog.getByRole('log')).toBeVisible();
    await fits();
    await dialog.locator('.xl-fulllog summary').click();
    await page.screenshot({ path: `/private/tmp/battle-one-screen-${width}.png` });
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(dialog).not.toBeVisible();
  });
}
