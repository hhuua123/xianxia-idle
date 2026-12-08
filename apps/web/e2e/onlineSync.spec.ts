import { inspectAtlasNode } from './lobbyHelpers';
import { navigateTo, toggleTheme, saveOnline } from './lobbyHelpers';
import { test, expect } from '@playwright/test';

test('登录已有云籍，秘境结算回执播放真实战报且刷新不重复发奖', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const auth = page.getByRole('dialog', { name: '系统设置' });
  await auth.getByLabel('账号', { exact: true }).fill('browser_battle');
  await auth.getByLabel('密码', { exact: true }).fill('browser-battle-password');
  await auth.getByRole('button', { name: '登录云籍', exact: true }).click();
  await expect(auth).not.toBeVisible();
  await navigateTo(page, '大地图');
  await inspectAtlasNode(page, '青石林');
  await page.getByRole('button', { name: '前往此处', exact: true }).click();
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
    const localSave = () => page.evaluate(() => localStorage.getItem('xianxia-local-save-gongfa-v1-r1'));
    await expect.poll(localSave).not.toBeNull();
    const local = await localSave();
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '系统设置' });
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
    expect(await localSave()).toBe(local);
    await navigateTo(page, '洞府');
    // 新档灵仆已全部派驻（灵田 7/8）；洞府调配会即时同步，先断网再撤下一名，留下一条待存。
    await page.route('**/api/sync/gongfa-v1', (route) => route.abort());
    const farm = page.getByRole('region', { name: '灵田', exact: true });
    await farm.getByRole('button', { name: '灵田灵仆-1', exact: true }).click();
    await page.getByRole('button', { name: '返回大厅', exact: true }).click();
    await expect(strip).toContainText('待存 1');
    await saveOnline(page);
    await expect(strip).toContainText('待存 1');

    await page.unroute('**/api/sync/gongfa-v1');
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
        (await page.evaluate(() => document.documentElement.classList.contains('dark'))) !==
        dark
      )
        await toggleTheme(page);
      await page.getByRole('button', { name: '设置', exact: true }).click();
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
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await dialog.getByRole('button', { name: '本地单机体验' }).click();
    await expect(strip).toContainText('本地单机');
    expect(
      await page.evaluate(() => localStorage.getItem('xianxia-online-session-v1')),
    ).toBeNull();
    await expect(page.getByLabel('开发期调试')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('在线渡劫播放结束后等待真实回执，只提交一次并显示服务端扣除', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const auth = page.getByRole('dialog', { name: '系统设置' });
  await auth.getByLabel('账号', { exact: true }).fill('browser_tribulation');
  await auth.getByLabel('密码', { exact: true }).fill('browser-tribulation-password');
  await auth.getByRole('button', { name: '登录云籍', exact: true }).click();
  await expect(auth).not.toBeVisible();
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');

  let requests = 0;
  let lost = 0;
  let resolve!: () => void;
  const release = new Promise<void>((done) => {
    resolve = done;
  });
  await page.route('**/api/sync/gongfa-v1', async (route) => {
    const payload = route.request().postDataJSON();
    if (!payload.actions.some((a: { kind: string }) => a.kind === 'realmBreakthrough'))
      return route.continue();
    requests++;
    expect(payload.actions).toEqual([{ kind: 'realmBreakthrough' }]);
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    const result = (await response.json()).actionResults[0];
    expect(result.success).toBe(false);
    expect(result.consumedCultivationMicro).toBeGreaterThan(0);
    lost = result.consumedCultivationMicro;
    // Hold the response after the server settles, past the full visual sequence.
    await release;
    await route.fulfill({ response });
  });

  try {
    await page.getByRole('region', { name: '修炼操作' }).getByRole('button', { name: /^渡劫/ }).click();
    await page.getByRole('button', { name: '确认渡劫', exact: true }).click();
    const process = page.getByRole('dialog', { name: '渡劫天雷' });
    await expect(process).toContainText('静候天道回执。');
    await expect(page.getByRole('dialog', { name: '渡劫受挫' })).not.toBeVisible();
    expect(requests).toBe(1);
  } finally {
    resolve();
  }
  const failure = page.getByRole('dialog', { name: '渡劫受挫' });
  await expect(failure).toBeVisible();
  const sharedModule = await import('@xianxia/shared');
  const g = (
    'default' in sharedModule ? sharedModule.default : sharedModule
  ) as typeof sharedModule;
  const exactLoss = g.cultivationPoints(lost).toLocaleString('zh-CN');
  await expect(failure.getByText('修为扣除').locator('[title]')).toHaveAttribute(
    'title',
    exactLoss,
  );
  await expect(failure.getByText('修为扣除')).toContainText(exactLoss);
  await failure.getByRole('button', { name: '静心疗伤' }).click();
  await expect(failure).not.toBeVisible();
  expect(requests).toBe(1);
});
