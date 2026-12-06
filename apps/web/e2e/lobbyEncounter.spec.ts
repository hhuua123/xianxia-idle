import { expect, test } from '@playwright/test';

for (const count of [1, 3])
  for (const viewport of [
    { width: 375, height: 667 },
    { width: 1280, height: 800 },
  ])
    for (const dark of [false, true]) {
      test(`奇遇独立通道：${count}条 ${viewport.width}×${viewport.height} ${dark ? '夜' : '昼'}`, async ({
        page,
      }, testInfo) => {
        const module = await import('@xianxia/shared');
        const g = ('default' in module ? module.default : module) as typeof module;
        let player = g.createInitialPlayerState();
        player.realm.realmId = 'yuanying';
        player.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
        player.realm.layer = g.getRealmConfig('yuanying').layersPerPeriod;
        player.realm.cultivationMicro = g.getCultivationStorageCap(player);
        player.spiritRoots.fateRemark = '金骨天成'; // 已测灵根才显示突破按钮
        player = g.joinSect(player, 'qingyun').nextState;
        // Genuine offline settlement, rather than manually injecting a pending list.
        player = g.applyTimeTick(player, count * g.ENCOUNTERS.intervalSeconds).nextState;
        expect(player.encounter.pending).toHaveLength(count);
        // 四项资源都有值，首页右列满员，覆盖最拥挤的布局。
        player.spiritQi = Math.max(player.spiritQi, 1);
        player.resources.spiritStone = Math.max(player.resources.spiritStone, g.unitsToMicros(1));
        player.immortalFate = Math.max(player.immortalFate, 1);
        player.reputation = Math.max(player.reputation, 1);
        await page.setViewportSize(viewport);
        await page.addInitScript(
          ({ player, dark }) => {
            if (localStorage.getItem('encounter-layout-seeded')) return;
            localStorage.setItem('encounter-layout-seeded', '1');
            localStorage.setItem(
              'xianxia-local-save-v1',
              JSON.stringify({
                schemaVersion: 7,
                player,
                savedAtMs: Date.now(),
                pendingMs: 0,
                devNonce: 1,
              }),
            );
            localStorage.setItem(
              'xianxia-ui-prefs',
              JSON.stringify({
                state: { isDark: dark, activeTab: 'cultivate' },
                version: 0,
              }),
            );
          },
          { player, dark },
        );
        await page.goto('/');
        const entry = page.getByRole('button', {
          name: `闭关偶得 · 查看机缘（${count}）`,
          exact: true,
        });
        await expect(entry).toBeVisible();
        await expect(page.locator('html')).toHaveClass(dark ? /dark/ : /^(?!.*dark)/);
        const stats = page.locator('.lv2-ledger [data-stat]');
        await expect(stats).toHaveCount(3);
        // 四项资源都在 DOM 中；手机顶栏只露前两项。
        await expect(page.locator('.lv2-resource')).toHaveCount(4);
        await expect(page.getByRole('region', { name: '修炼操作' }).locator('.lv2-primary')).toHaveCount(1);
        const topbar = (await page.locator('.lv2-topbar').boundingBox())!;
        const rect = (await entry.boundingBox())!;
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(topbar.height);
        expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width);
        expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height);
        // Include actual content boxes: a narrow parent can conceal overflowing text.
        const protectedElements = page
          .locator(
            '.lv2-ledger [data-stat], .lv2-ledger [data-stat] img, .lv2-ledger [data-stat] strong, .lv2-identity, .lv2-sectline, .lv2-resource, .lv2-log, .lv2-action, .lv2-landmark, .lv2-quick-item',
          )
          .filter({ visible: true });
        for (const element of await protectedElements.all()) {
          const other = (await element.boundingBox())!;
          const width = Math.max(
            0,
            Math.min(rect.x + rect.width, other.x + other.width) - Math.max(rect.x, other.x),
          );
          const height = Math.max(
            0,
            Math.min(rect.y + rect.height, other.y + other.height) - Math.max(rect.y, other.y),
          );
          expect(width * height, `overlap with ${await element.getAttribute('class')}`).toBe(0);
        }
        for (const stat of await stats.all()) {
          const statRect = (await stat.boundingBox())!;
          for (const action of await page.locator('.lv2-landmark, .lv2-action').all()) {
            const actionRect = (await action.boundingBox())!;
            const w = Math.max(
              0,
              Math.min(statRect.x + statRect.width, actionRect.x + actionRect.width) -
                Math.max(statRect.x, actionRect.x),
            );
            const h = Math.max(
              0,
              Math.min(statRect.y + statRect.height, actionRect.y + actionRect.height) -
                Math.max(statRect.y, actionRect.y),
            );
            expect(
              w * h,
              `stat ${await stat.getAttribute('data-stat')} ${JSON.stringify(statRect)} must not overlap ${await action.getAttribute('class')} ${JSON.stringify(actionRect)}`,
            ).toBe(0);
          }
        }
        // 首页属性栏已不再显示修为上限等小字提示，精确值见悬停提示。
        expect(
          await page
            .locator('.lv2-ledger img')
            .evaluateAll((nodes) =>
              nodes.every(
                (node) =>
                  /^\/assets\/(ui|lobby|lobby_v2)\//.test(node.getAttribute('src') ?? '') &&
                  (node as HTMLImageElement).naturalWidth > 0,
              ),
            ),
        ).toBe(true);
        await page.screenshot({ path: testInfo.outputPath('encounter-layout.png') });
        await entry.click();
        const modal = page.getByRole('dialog').filter({ visible: true });
        await expect(modal).toContainText(g.ENCOUNTERS.entries[0].text);
        await modal
          .getByRole('button', { name: g.ENCOUNTERS.entries[0].choices[0].label, exact: true })
          .click();
        await expect(modal.getByRole('status')).toBeVisible();
        await page.keyboard.press('Escape');
        expect(
          await page.evaluate(
            () =>
              JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player.encounter
                .pending.length,
          ),
        ).toBe(count - 1);
      });
    }

test('在线末条奇遇保留服务端结果文案，结算后刷新不重复领取', async ({ page }) => {
  const module = await import('@xianxia/shared');
  const g = ('default' in module ? module.default : module) as typeof module;
  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const settings = page.getByRole('dialog', { name: '系统设置' });
  await settings.getByLabel('账号', { exact: true }).fill('browser_encounter');
  await settings.getByLabel('密码', { exact: true }).fill('browser-encounter-password');
  await settings.getByRole('button', { name: '登录云籍', exact: true }).click();
  await expect(settings).not.toBeVisible();
  await page.getByRole('button', { name: '闭关偶得 · 查看机缘（1）', exact: true }).click();
  const modal = page.getByRole('dialog').filter({ visible: true });
  await modal
    .getByRole('button', { name: g.ENCOUNTERS.entries[0].choices[0].label, exact: true })
    .click();
  await expect(modal.getByRole('status')).toHaveText(
    g.ENCOUNTERS.entries[0].choices[0].resultText,
  );
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).state.encounter.pending
          .length,
    ),
  ).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.encounter-beacon')).not.toBeVisible();
  await page.reload();
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).state.encounter.pending
          .length,
    ),
  ).toBe(0);
});
