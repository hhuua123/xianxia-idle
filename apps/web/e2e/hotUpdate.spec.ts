import { expect, test } from '@playwright/test';
import { seedAccount, loginAs } from './accountHelpers';

for (const width of [375, 1280]) test(`桌面热更新桥接、重载与账号恢复 ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
  const account = await seedAccount(page);
  await page.addInitScript(() => {
    const invoke = async (command: string) => {
      const current = sessionStorage.getItem('test-version') ?? '0.2.0';
      const status = { shell: '0.2.0', current, ready: null, enabled: true, downloaded: 0 };
      if (command === 'hot_update_boot') return status;
      if (command === 'hot_update_check') {
        if (current === '0.2.0') return { ...status, ready: '0.2.2', downloaded: 1000 };
        return status;
      }
      if (command === 'hot_update_apply') {
        sessionStorage.setItem('test-version', '0.2.2');
        window.location.reload();
      }
      return null;
    };
    Object.defineProperty(globalThis, '__TAURI_INTERNALS__', { value: { invoke } });
  });
  await page.goto('/');
  const controls = page.getByRole('region', { name: '游戏更新' });
  const apply = controls.getByRole('button', { name: '更新并重载' });
  await expect(apply).toBeVisible();
  expect(await controls.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await apply.scrollIntoViewIfNeeded();
  await expect(apply).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('login.png') });
  const sync = page.waitForRequest(req => req.url().includes('/api/sync/gongfa-v1') && req.method() === 'POST');
  await loginAs(page, account.username, account.password);
  expect((await sync).headers()['x-game-rules']).toMatch(/^0\./);
  const settings = page.getByRole('button', { name: '设置', exact: true });
  await settings.click();
  await expect(apply).toBeEnabled();
  await apply.scrollIntoViewIfNeeded();
  await expect(apply).toBeInViewport();
  expect(await controls.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('settings.png') });
  await apply.click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('test-version'))).toBe('0.2.2');
  await expect(page.getByRole('dialog', { name: '系统设置' })).toBeHidden();
  await settings.click();
  await expect(controls).toContainText('游戏 v0.2.2 · 客户端 v0.2.0');
  await controls.getByRole('button', { name: '检查更新' }).click();
  await expect(controls).toContainText('已是最新版本');
});
