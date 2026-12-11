import { navigateTo, toggleTheme, saveOnline } from './lobbyHelpers';
import { expect, test } from '@playwright/test';
for (const width of [375, 1280]) {
  // TODO(cloud-only): 设置弹窗已无「后端服务器地址 / 注册云籍 / 本地单机」入口，后端地址改在登录页填写；需按新登录页重写。
  test.fixme(`后端切换保留待存队列门禁，清除旧凭据并独立登录和刷新 ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const strip = page.getByLabel('云端同步状态');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '系统设置' });
    await dialog.getByRole('button', { name: '创建新账号', exact: true }).click();
    await dialog.getByLabel('账号', { exact: true }).fill(`origin_a_${width}_${Date.now()}`);
    await dialog.getByLabel('密码', { exact: true }).fill('test-password-123');
    await dialog.getByRole('button', { name: '注册云籍', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    const oldToken = await page.evaluate(
      () => JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).token,
    );
    await navigateTo(page, '洞府');
    // 新档灵仆已全部派驻（灵田 7/8）；洞府调配会即时同步，先断网再撤下一名，留下一条待存。
    await page.route('**/api/sync/gongfa-v1', (route) => route.abort());
    const farm = page.getByRole('region', { name: '灵田', exact: true });
    await farm.getByRole('button', { name: '灵田灵仆-1', exact: true }).click();
    await page.getByRole('button', { name: '返回大厅', exact: true }).click();
    await expect(strip).toContainText('待存 1');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await dialog
      .getByLabel('后端服务器地址', { exact: true })
      .fill('http://127.0.0.1:3184/');
    await dialog.getByRole('button', { name: '保存服务器地址', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('请先手动保存');
    expect(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).pendingActions
            .length,
      ),
    ).toBe(1);
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await page.unroute('**/api/sync/gongfa-v1');
    await saveOnline(page);
    await expect(strip).toContainText('已同步');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await dialog.getByRole('button', { name: '保存服务器地址', exact: true }).click();
    await expect(strip).toContainText('本地单机');
    expect(
      await page.evaluate(() => localStorage.getItem('xianxia-online-session-v1')),
    ).toBeNull();
    const sentTokens: (string | undefined)[] = [];
    page.on('request', (r) => {
      if (r.url().startsWith('http://127.0.0.1:3184/'))
        sentTokens.push(r.headers().authorization);
    });
    await dialog.getByLabel('账号', { exact: true }).fill(`origin_b_${width}_${Date.now()}`);
    await dialog.getByLabel('密码', { exact: true }).fill('test-password-123');
    await dialog.getByRole('button', { name: '注册云籍', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(strip).toContainText('已同步');
    expect(sentTokens.filter(Boolean)).not.toContain(`Bearer ${oldToken}`);
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('xianxia-online-session-v1')!),
    );
    expect(saved.apiBaseUrl).toBe('http://127.0.0.1:3184');
    expect(saved.token).not.toBe(oldToken);
    await page.reload();
    await expect(strip).toContainText('已同步');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await expect(dialog.getByLabel('后端服务器地址', { exact: true })).toHaveValue(
      'http://127.0.0.1:3184',
    );
    for (const dark of [false, true]) {
      await page.evaluate(
        (value) => document.documentElement.classList.toggle('dark', value),
        dark,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const bounds = await dialog.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.width).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: testInfo.outputPath(`login-${width}-${dark ? 'dark' : 'light'}.png`),
      });
    }
  });
}
