import { expect, test } from '@playwright/test';
import { enterWithPlayer } from './accountHelpers';

for (const width of [375, 1280])
  test('天机系统静默同步与布局 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 820 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await enterWithPlayer(page, undefined, { autoFlush: false });
    const snap = async (name: string) => {
      const panel = page.locator('.sys-page');
      await expect(panel).toBeVisible();
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
      await expect(panel).not.toContainText(/等待天道|等待回应|随下次同步/);
      await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' });
    };
    await page.locator('.sys-sprite').click();
    await snap('overview');
    await expect(page.locator('.sys-cat').last()).toBeInViewport({ ratio: 1 });
    expect(await page.locator('.sys-cats').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: '签到', exact: true }).click();
    await expect(page.getByRole('button', { name: '今日已签到' })).toBeDisabled();
    await page.locator('.sys-cat').last().click();
    await snap('tasks');
    await page.getByRole('tab', { name: /天机抽奖/ }).click();
    await snap('draw');
    await page.getByRole('button', { name: /十连/ }).click();
    await expect(page.locator('.sys-reveal-grid li.is-shown')).toHaveCount(10);
    await snap('reveal');
    await page.locator('.sys-reveal button').last().click();
    await page.getByRole('tab', { name: /系统回收/ }).click();
    await snap('recycle');
    expect(errors).toEqual([]);
  });
