import { test, expect } from '@playwright/test';
import { navigateTo } from './lobbyHelpers';
for (const width of [375, 1280])
  for (const dark of [false, true]) {
    test(`中文大数修为及精确提示与内视术语 ${width}px ${dark ? '夜' : '昼'}`, async ({
      page,
    }, testInfo) => {
      const module = await import('@xianxia/shared'),
        g = ('default' in module ? module.default : module) as typeof module;
      const p = g.createInitialPlayerState();
      p.realm.realmId = 'qi';
      p.realm.layer = 10;
      p.realm.cultivationMicro = 12345 * g.CULTIVATION_MICROS_PER_POINT;
      p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
      p.spiritQi = 1;
      p.immortalFate = 1;
      p.reputation = 1;
      await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
      const at = new Date('2026-11-30T08:00:00Z');
      await page.clock.install({ time: at });
      await page.clock.pauseAt(new Date(at.getTime() + 1000));
      await page.addInitScript(
        ({ p, dark }) => {
          localStorage.setItem(
            'xianxia-local-save-v1',
            JSON.stringify({
              schemaVersion: 7,
              player: p,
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
        { p, dark },
      );
      await page.goto('/');
      const value = page.locator('[data-stat=cultivation] strong');
      await expect(value).toHaveText('12,345');
      await expect(page.locator('[data-stat=cultivation]')).toHaveAttribute(
        'title',
        '12,345',
      );
      // 首屏可能在存档迁移后重挂载一次，等元素稳定再取几何。
      await expect.poll(() => value.boundingBox()).not.toBeNull();
      const bounds = (await value.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      const columns = page.locator('.lobby-stat-column');
      await expect(columns.nth(0).locator('[data-stat] > div > span')).toHaveText([
        '境界',
        '寿元',
        '修为',
      ]);
      // 灵石为 0，首页先不显示；其余资源有值时按原顺序出现在顶部资源栏。
      await expect(page.locator('.lobby-resources [data-stat] > span')).toHaveText([
        '灵气储备',
        '仙缘',
        '声望',
      ]);
      await page.screenshot({ path: testInfo.outputPath('integer-cultivation.png') });
      await navigateTo(page, '内视');
      const lifespan = page.getByRole('progressbar', { name: '剩余寿元', exact: true });
      await expect(lifespan).toHaveAttribute(
        'aria-valuetext',
        '年龄 16.0岁 · 寿元上限 130岁',
      );
      await navigateTo(page, '功法');
      await expect(page.locator('.gongfa-qi')).toContainText('灵气储备');
    });
  }

for (const [width, height] of [[375, 667], [1280, 800]]) {
  test(`元婴境界换行后与年龄保留间距 ${width}px`, async ({ page }) => {
    const module = await import('@xianxia/shared');
    const g = ('default' in module ? module.default : module) as typeof module;
    const player = g.createInitialPlayerState();
    player.realm = { realmId: 'yuanying', periodIndex: 0, layer: 2, cultivationMicro: 0 };
    player.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
    player.age = 31.1;
    await page.setViewportSize({ width, height });
    await page.addInitScript((state) => {
      localStorage.setItem('xianxia-local-save-v1', JSON.stringify({
        schemaVersion: 7, player: state, savedAtMs: Date.now(), pendingMs: 0, devNonce: 1,
      }));
    }, player);
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const realm = page.locator('[data-stat=realm] strong');
    await expect(realm).toHaveText('元婴前期二层');
    const realmBounds = (await realm.boundingBox())!;
    const ageBounds = (await page.locator('[data-stat=lifespan] > div > span').boundingBox())!;
    expect(ageBounds.y - (realmBounds.y + realmBounds.height)).toBeGreaterThanOrEqual(3);
  });
}
