import { enterWithPlayer } from './accountHelpers';
import { expect, test } from '@playwright/test';
import { navigateTo, toggleTheme } from './lobbyHelpers';
for (const width of [375, 1280])
  for (const dark of [false, true]) {
    test(`云山大厅与测灵前后入口、仙途纪年、设置收纳、称号和ESC ${width}px ${dark ? '夜' : '昼'}`, async ({
      page,
    }, testInfo) => {
      const height = width === 1280 ? 800 : 812;
      await page.setViewportSize({ width, height });
      await enterWithPlayer(page);
      if (dark) await toggleTheme(page);
      const lobby = page.getByLabel('云山大厅');
      await expect(lobby).toHaveAttribute('data-backdrop', dark ? 'night' : 'day');
      // 顶栏：天时 · 游戏名 · 设置；云端新档读档时已攒下少许灵气储备，资源条只列这一项。
      const topbar = (await page.locator('.lv2-topbar').boundingBox())!;
      expect(topbar.height).toBeLessThanOrEqual(width === 1280 ? 44 : 49);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(page.locator('.lv2-time')).toContainText(/第一年 · (孟|仲|季)春$/);
      await expect(page.getByLabel(/^修行纪年 仙途 第一年 · (孟|仲|季)春$/)).toBeVisible();
      await expect(page.getByRole('list', { name: '随身资源' }).getByRole('listitem')).toHaveCount(1);
      await expect(page.getByRole('list', { name: '随身资源' })).toContainText('灵气储备');
      await page.getByRole('button',{name:'声望详情'}).click();
      await expect(page.locator('.rn-banner')).toContainText('无名小卒');
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-stat=fate]')).toContainText('仙缘 0');
      await expect(page.locator('[data-stat=fate]')).toBeVisible();
      for (const stat of ['spiritStone', 'reputation'])
        await expect(page.locator(`[data-stat=${stat}]`)).toHaveCount(0);
      // 命笺：仙缘、境界、年龄、修为。
      const ledger = page.getByRole('complementary', { name: '修士命笺' });
      await expect(ledger.locator('[data-stat]')).toHaveCount(4);
      await expect(ledger.locator('[data-stat=realm]')).toHaveText('凡人');
      await expect(ledger.locator('[data-stat=lifespan] strong')).toHaveText('16 岁');
      // 中轴：打坐图、修为进度与唯一主操作，最底一行修行见闻。
      await expect(page.getByRole('img', { name: '凡人打坐图' })).toHaveAttribute(
        'src',
        '/assets/lobby_v2/actors/actor_base.webp',
      );
      await expect(page.getByRole('img', { name: '凡人打坐图' })).toBeVisible();
      const action = page.getByRole('region', { name: '修炼操作' });
      await expect(action.getByRole('progressbar', { name: '修为进度' })).toBeVisible();
      await expect(action.getByRole('button', { name: '测灵根 · 窥探天机', exact: true })).toBeEnabled();
      await expect(page.locator('.lv2-log-entry')).toHaveText(/青石/);
      await expect(ledger.locator('[data-age=healthy]')).toBeVisible();
      await expect(page.locator('.lv2-landmark,.lv2-quick-item')).toHaveCount(0);
      await action.getByRole('button', { name: '测灵根 · 窥探天机', exact: true }).click();
      for(let n=0;n<7;n++) await page.locator('.guide-next').click();
      const landmarks = page.getByRole('navigation', { name: '主导航' }).getByRole('button');
      await expect(landmarks).toHaveCount(3);
      const quick = page.getByRole('navigation', { name: '随身玉简' }).getByRole('button');
      await expect(quick).toHaveCount(4);
      for (const button of [...(await landmarks.all()), ...(await quick.all())]) {
        const box = (await button.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(topbar.height);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      }
      await expect(page.getByRole('button', { name: /服用延寿丹/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '手动保存' })).toHaveCount(0);
      await page.getByRole('button', { name: '称号', exact: true }).click();
      const titles = page.getByRole('dialog', { name: '仙途称号' });
      await expect(titles).toContainText('已佩戴');
      await expect(titles.getByRole('listitem')).toHaveCount(1);
      await expect(titles).toContainText('初入仙途');
      await expect(titles).not.toContainText('未解锁');
      await page.keyboard.press('Escape');
      await expect(titles).not.toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('lobby.png') });
      for (const name of [
        '功法',
        '洞府',
        '地图',
        '坊市',
        '纳戒',
        '内视',
        '灵根',
      ]) {
        await navigateTo(page, name);
        await expect(page.getByRole('button', { name: '返回大厅', exact: true })).toBeVisible();
        await expect(page.getByRole('navigation', { name: '主导航' })).toHaveCount(0);
        if (name === '功法')
          await expect(page.getByRole(width===375?'button':'heading', { name: '修行总览', exact: true })).toBeVisible();
        if (name === '纳戒')
          await expect(page.getByRole('navigation', { name: '纳戒分类' })).toBeVisible();
        if (name === '坊市') {
          await expect(page.getByText('灵兽材料 · 限购与兑换')).toHaveCount(0);
          await expect(page.getByText('百宝商盟 · 游商')).toHaveCount(0);
          await expect(page.getByRole('button', { name: '奇物灵兽坊' })).toHaveCount(0);
          if(width===375)await page.getByRole('navigation',{name:'商盟事务翻页'}).getByRole('button',{name:/下一页/}).click();
          await expect(width===375
            ? page.getByRole('button',{name:/^易宝购入/}).first()
            : page.getByRole('heading', { name: '天川易宝会', exact: true })
          ).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(lobby).toBeVisible();
      }
      // 另一时段的背景按需懒加载，不计入；其余大厅图片须全部解码成功。
      expect(
        await page
          .locator('.lobby-v2 img:not([loading=lazy])')
          .evaluateAll((nodes) =>
            nodes.every(
              (n) =>
                (n as HTMLImageElement).complete && (n as HTMLImageElement).naturalWidth > 0,
            ),
          ),
      ).toBe(true);
      await page.getByRole('button', { name: '设置', exact: true }).click();
      const settings = page.getByRole('dialog', { name: '系统设置' });
      await expect(
        settings.getByRole('button', { name: '立即同步', exact: true }),
      ).toBeVisible();
      await settings.getByRole('button', { name: '立即同步', exact: true }).click();
      expect(
        await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('xianxia-local-save'))),
      ).toEqual([]);
      await expect(settings.getByRole('region', { name: '当前账号' })).toContainText('测试道友');
      await expect(settings.getByRole('button', { name: '切换账号', exact: true })).toBeVisible();
      await expect(settings.getByRole('button', { name: '切换昼夜主题' })).toBeVisible();
    });
  }
test('称号佩戴后的大厅身份与本地刷新保持一致', async ({ page }) => {
  const module = await import('@xianxia/shared');
  const g = ('default' in module ? module.default : module) as typeof module;
  const player = g.createInitialPlayerState(),
    title = g.TITLES[1].id;
  player.immortalFate = 87;
  player.unlockedTitleIds.push(title);
  await enterWithPlayer(page, player);
  await expect(page.locator('[data-stat=fate]')).toContainText('仙缘 87');
  await expect(page.locator('.lobby-title + .lv2-title-seal')).toBeVisible();
  await page.getByRole('button', { name: '称号', exact: true }).click();
  await page
    .locator('.title-option')
    .filter({ has: page.getByText(title, { exact: true }) })
    .getByRole('button', { name: '佩戴', exact: true })
    .click();
  // 云端版不再弹「称号已佩戴」，以该称号条目转为「已佩戴」为准。
  await expect(
    page.locator('.title-option').filter({ has: page.getByText(title, { exact: true }) }),
  ).toContainText('已佩戴');
  await page.keyboard.press('Escape');
  await expect(page.locator('.lobby-title')).toHaveText(title);
  await page.reload();
  await expect(page.locator('.lobby-title')).toHaveText(title);
});
for (const viewport of [
  { width: 375, height: 667 },
  { width: 1280, height: 640 },
]) {
  test(`较矮窗口大厅仍完整呈现所有入口 ${viewport.width}×${viewport.height}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    const source=await import('@xianxia/shared');
    const g=('default' in source?source.default:source) as typeof source;
    const p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
    p.realm.realmId='qi';
    p.lifespan.base=g.getRealmConfig('qi').baseLifespan;
    p.mapProgress.tianchuanCleared=10;
    p.mapProgress.lessons=[...g.GUIDE_MODULES];
    await enterWithPlayer(page,p);
    await expect(page.locator('.lv2-landmark')).toHaveCount(4);
    await expect(page.locator('.lv2-quick-item')).toHaveCount(6);
    const navigation = page.getByRole('navigation', { name: '主导航' });
    for (const button of await navigation.getByRole('button').all()) {
      const rect = (await button.boundingBox())!;
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(44);
      expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(
      viewport.height,
    );
    await page.screenshot({ path: testInfo.outputPath('compact-lobby.png') });
  });
}
