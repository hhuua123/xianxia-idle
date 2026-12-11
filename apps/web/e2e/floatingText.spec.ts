import { enterWithPlayer } from './accountHelpers';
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
      motion === 'reduce' ? 'action-notice-fade' : 'action-notice-rise',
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
    await expect(floating).toHaveCount(0, { timeout: 6500 });
    expect(await page.evaluate(() => window.floatingHarness.activeTimers())).toBe(0);
    expect(await page.evaluate(() => window.floatingHarness.entries())).toBe(0);
    expect(await page.evaluate(() => window.floatingHarness.firedTimers())).toBeLessThanOrEqual(1);
    expect(
      await page
        .locator('.floating-text-layer')
        .evaluate((node) => node.matches(':popover-open')),
    ).toBe(false);
  });
}

test('夜间大厅数值与子页入口在手机和桌面均可见，无旧装饰遮挡', async ({ page }) => {
  await enterWithPlayer(page);
  await toggleTheme(page);
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.scene-calligraphy')).toHaveCount(0);
    // 大厅 v2：命笺里境界、寿元、修为三项始终可见。
    for (const stat of ['realm', 'lifespan', 'cultivation'])
      await expect(page.locator(`[data-stat=${stat}]`)).toBeVisible();
    await expect(page.getByRole('region', { name: '修炼操作' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('修为飘字只在无遮挡大厅播报，切换界面时清除旧飘字', async ({ page }) => {
  const now = new Date('2026-11-30T08:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await enterWithPlayer(page);
  const passive = page.locator('.floating-text.is-meditation');
  await page.clock.runFor(5100);
  await expect(passive).toHaveText(/^\+\d+ 修为$/);
  await expect(passive).toHaveCSS('pointer-events', 'none');
  await expect(passive).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(passive).toHaveCount(0);
  await page.clock.runFor(5000);
  await expect(passive).toHaveCount(0);
  await page
    .getByRole('dialog', { name: '系统设置' })
    .getByRole('button', { name: '关闭', exact: true })
    .click();
  await expect(passive).toHaveCount(0);
  await page.clock.runFor(5000);
  await expect(passive).toHaveText(/^\+\d+ 修为$/);
  await navigateTo(page, '功法');
  await expect(passive).toHaveCount(0);
  await page.clock.runFor(5000);
  await expect(passive).toHaveCount(0);
  await page.getByRole('button', { name: '返回大厅' }).click();
  await expect(passive).toHaveCount(0);
  await page.clock.runFor(5000);
  await expect(passive).toHaveText(/^\+\d+ 修为$/);
});
