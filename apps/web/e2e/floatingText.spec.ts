import { navigateTo, toggleTheme, saveOnline } from './lobbyHelpers';
import { test, expect } from '@playwright/test';
import type { FloatingHarness } from './fixtures/floatingText';
declare global {
  interface Window {
    floatingHarness: FloatingHarness;
  }
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`真实组件卸载清理定时器与队列，再次挂载可回收飘字：${motion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto('/e2e/fixtures/floating-text.html');
    await page.waitForFunction(() => !!window.floatingHarness);
    await page.evaluate(() => window.floatingHarness.show('卸载前的飘字'));
    const floating = page.locator('.floating-text');
    await expect(floating).toBeVisible();
    await expect(floating).toHaveCSS(
      'animation-name',
      motion === 'reduce' ? 'none' : 'float-up',
    );
    expect(await page.evaluate(() => window.floatingHarness.activeTimers())).toBe(1);
    await page.evaluate(() => window.floatingHarness.unmount());
    await expect(page.locator('.floating-text-layer')).toHaveCount(0);
    expect(await page.evaluate(() => window.floatingHarness.entries())).toBe(0);
    expect(await page.evaluate(() => window.floatingHarness.activeTimers())).toBe(0);
    await page.waitForTimeout(1900);
    expect(await page.evaluate(() => window.floatingHarness.firedTimers())).toBe(0);

    // 重挂载真实组件，减少动态效果时没有 animationend，须由回收定时器清理。
    await page.evaluate(() => {
      window.floatingHarness.mount();
      window.floatingHarness.show('再次挂载的飘字');
    });
    await expect(floating).toBeVisible();
    await expect(floating).toHaveCount(0, { timeout: 3000 });
    expect(await page.evaluate(() => window.floatingHarness.activeTimers())).toBe(0);
    expect(await page.evaluate(() => window.floatingHarness.entries())).toBe(0);
    expect(await page.evaluate(() => window.floatingHarness.firedTimers())).toBe(
      motion === 'reduce' ? 1 : 0,
    );
    expect(
      await page
        .locator('.floating-text-layer')
        .evaluate((node) => node.matches(':popover-open')),
    ).toBe(false);
  });
}

test('夜间大厅数值与子页入口在手机和桌面均可见，无旧装饰遮挡', async ({ page }) => {
  await page.goto('/');
  await toggleTheme(page);
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.scene-calligraphy')).toHaveCount(0);
    await expect(page.locator('.lobby-stat')).toHaveCount(7);
    await expect(page.getByRole('heading', { name: '川国修仙录' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
