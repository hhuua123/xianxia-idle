import { test, expect } from '@playwright/test';

test('登录已有云籍，秘境结算回执播放真实战报且刷新不重复发奖', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: '登录 / 注册', exact: true }).click();
  const auth = page.getByRole('dialog', { name: '仙途云籍' });
  await auth.getByLabel('账号', { exact: true }).fill('browser_battle');
  await auth.getByLabel('密码', { exact: true }).fill('browser-battle-password');
  await auth.getByRole('button', { name: '登录云籍', exact: true }).click();
  await expect(auth).not.toBeVisible();
  await page
    .getByRole('navigation', { name: '主导航' })
    .filter({ visible: true })
    .getByRole('button', { name: '大地图', exact: true })
    .click();
  await page.getByRole('button', { name: '前往青石林', exact: true }).click();
  await page.getByRole('button', { name: '探索一次 · 1 精力', exact: true }).click();
  const battle = page.getByRole('dialog', { name: '天道回执 · 战报' });
  await expect(battle).toBeVisible();
  await battle.getByRole('button', { name: '跳过直达结算' }).click();
  await expect(battle.locator('.battle-settlement')).toBeVisible();
  await battle.getByRole('button', { name: '关闭', exact: true }).click();
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).state,
  );
  expect(saved.mapProgress.realms.qingshilin.bossDefeated).toBe(true);
  await page.reload();
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
  const next = await page.evaluate(
    () => JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).state,
  );
  expect(next.stamina.current).toBe(saved.stamina.current);
  expect(next.inventory).toEqual(saved.inventory);
  await expect(battle).not.toBeVisible();
  expect(errors).toEqual([]);
});

for (const width of [375, 1280]) {
  test(`在线注册、服务端测灵根、断网排队、刷新续档与单机隔离 ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    const local = await page.evaluate(() =>
      localStorage.getItem('xianxia-local-save-v1'),
    );
    await page.getByRole('button', { name: '登录 / 注册', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '仙途云籍' });
    await dialog.getByRole('button', { name: '创建新账号' }).click();
    await dialog.getByLabel('账号', { exact: true }).fill(`hero_${width}_${Date.now()}`);
    await dialog.getByLabel('密码', { exact: true }).fill('test-password-123');
    await dialog.getByRole('button', { name: '注册云籍' }).click();
    await expect(dialog).not.toBeVisible();
    const strip = page.getByLabel('云端同步状态');
    await expect(strip).toContainText('已同步');
    await expect(page.getByLabel('开发期调试')).toHaveCount(0);
    await page
      .getByRole('button', { name: '测灵根 · 窥探天机', exact: true })
      .filter({ visible: true })
      .click();
    await expect(strip).toContainText('已同步');
    const roots = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).state.spiritRoots
          .affinity,
    );
    expect(roots.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => localStorage.getItem('xianxia-local-save-v1'))).toBe(
      local,
    );
    await page
      .getByRole('navigation', { name: '主导航' })
      .filter({ visible: true })
      .getByRole('button', { name: '洞府', exact: true })
      .click();
    await page.getByRole('button', { name: '均衡发展', exact: true }).click();
    await expect(strip).toContainText('待存 1');
    await page.route('**/api/sync', (route) => route.abort());
    await strip.getByRole('button', { name: '手动保存' }).click();
    await expect(strip).toContainText('待存 1');
    await expect(strip.getByRole('button', { name: '手动保存' })).toBeEnabled();
    await page.unroute('**/api/sync');
    await page.reload();
    await expect(strip).toContainText('已同步');
    const session = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('xianxia-online-session-v1')!),
    );
    expect(session.pendingActions).toEqual([]);
    expect(session.state.spiritRoots.affinity).toEqual(roots);
    expect(session.version).toBeGreaterThan(2);
    for (const dark of [false, true]) {
      if (
        (await page.evaluate(() =>
          document.documentElement.classList.contains('dark'),
        )) !== dark
      )
        await page.getByRole('button', { name: '切换昼夜主题' }).click();
      await strip.getByRole('button', { name: '账号', exact: true }).click();
      await expect(dialog).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const bounds = await dialog.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: `/private/tmp/xianxia-t41-auth-${width}-${dark ? 'dark' : 'light'}.png`,
      });
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    }
    await strip.getByRole('button', { name: '账号', exact: true }).click();
    await dialog.getByRole('button', { name: '本地单机体验' }).click();
    await expect(strip).toContainText('本地单机');
    expect(
      await page.evaluate(() => localStorage.getItem('xianxia-online-session-v1')),
    ).toBeNull();
    await expect(page.getByLabel('开发期调试')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
