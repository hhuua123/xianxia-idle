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
    await expect(floating).toHaveCSS('animation-name', motion === 'reduce' ? 'none' : 'float-up');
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
      await page.locator('.floating-text-layer').evaluate((node) => node.matches(':popover-open')),
    ).toBe(false);
  });
}

test('夜间装饰文字使用不透明主题底衬，手机和桌面对比度均达 4.5:1', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '切换昼夜主题' }).click();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const caption = page.locator('.scene-calligraphy span').filter({ visible: true });
    await expect(caption).toHaveCount(1);
    const style = await caption.evaluate((node) => ({
      fg: getComputedStyle(node).color,
      bg: getComputedStyle(node).backgroundColor,
    }));
    const luminance = (rgb: string) => {
      const numbers = rgb.match(/[\d.]+/g)!.map(Number);
      const channels = numbers.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    expect(style.bg).toBe('rgb(22, 24, 26)');
    const fg = luminance(style.fg),
      bg = luminance(style.bg);
    expect((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
});
