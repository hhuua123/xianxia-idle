import { test, expect, type Page } from '@playwright/test';
import type { PlayerState } from '@xianxia/shared';
async function shared() {
  const m = await import('@xianxia/shared');
  return ('default' in m ? m.default : m) as typeof m;
}
async function seed(page: Page, player: PlayerState, dark = false, devNonce = 1) {
  await page.addInitScript(
    ({ player, dark, devNonce }) => {
      if (localStorage.getItem('polish-seeded')) return;
      localStorage.setItem('polish-seeded', '1');
      localStorage.setItem(
        'xianxia-local-save-v1',
        JSON.stringify({
          schemaVersion: 7,
          player,
          savedAtMs: Date.now(),
          pendingMs: 0,
          devNonce,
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
    { player, dark, devNonce },
  );
}
for (const width of [375, 1280])
  for (const dark of [false, true]) {
    test(`整数数值、字阶与单线入口 ${width} ${dark ? '夜' : '昼'}`, async ({
      page,
    }, testInfo) => {
      const g = await shared(),
        p = g.createInitialPlayerState();
      p.resources.spiritStone = g.unitsToMicros(12345);
      await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
      await seed(page, p, dark);
      await page.goto('/');
      await expect(page.locator('[data-stat=lifespan]')).toContainText('年龄');
      await expect(page.locator('[data-stat=lifespan]')).toContainText('寿元上限');
      await expect(page.locator('[data-stat=spiritQi]')).toHaveAttribute(
        'title',
        '用于升级灵根与功法',
      );
      await expect(page.locator('[data-stat=spiritStone] strong')).toHaveText('12,345');
      await expect(page.locator('[data-stat=cultivation]')).not.toContainText('×');
      await expect(page.locator('[data-stat=cultivation] small')).toHaveCount(0);
      await expect(
        page.getByRole('progressbar', { name: '修炼中 · 5秒一轮' }),
      ).toBeVisible();
      await expect(page.locator('.cultivation-round-progress')).toContainText('+20 / 轮');
      const styles = await page.evaluate(() => {
        const style = (selector: string) =>
          getComputedStyle(document.querySelector(selector)!);
        return {
          name: parseFloat(style('.lobby-identity strong').fontSize),
          ui: style('.lobby-plaque span').fontFamily,
          title: style('.lobby-system h1').fontFamily,
          outline: style('.lobby-plaque').outlineStyle,
        };
      });
      expect(styles.name).toBeGreaterThanOrEqual(20);
      expect(styles.ui).toContain('PingFang');
      expect(styles.title).toContain('Serif');
      expect(styles.outline).toBe('none');
      await page.screenshot({
        path: testInfo.outputPath('polished-lobby.png'),
      });
    });
    test(`真实中阶破境演出与大境界确认 ${width} ${dark ? '夜' : '昼'}`, async ({
      page,
    }, testInfo) => {
      const g = await shared(),
        p = g.createInitialPlayerState();
      p.realm.realmId = 'qi';
      p.realm.layer = 10;
      p.realm.cultivationMicro = g.expPerLayerMicro(g.getRealmConfig('qi'));
      p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
      await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
      await seed(page, p, dark);
      await page.goto('/');
      await expect(page.locator('.breakthrough-celebration')).not.toBeVisible();
      await page.locator('.scene-controls>button').click();
      const modal = page.getByRole('dialog', { name: '破境成功', exact: true });
      await expect(modal).toBeVisible();
      await expect(modal).toContainText('练气·中期');
      await expect(modal).toContainText('生命');
      await page.screenshot({
        path: testInfo.outputPath('mid-celebration.png'),
      });
      await expect(modal).not.toBeVisible({ timeout: 4000 });
      await page.reload();
      await expect(page.locator('.breakthrough-celebration')).not.toBeVisible();
      // New browser save, followed by the real first-realm breakthrough (no synthetic event).
      const mortal = g.createInitialPlayerState();
      mortal.realm.layer = 10;
      mortal.realm.cultivationMicro = g.expPerLayerMicro(g.getRealmConfig('mortal'));
      mortal.spiritRoots.affinity = ['metal'];
      mortal.spiritRoots.fateRemark = '金骨天成';
      await page.goto('/e2e/fixtures/floating-text.html');
      await page.evaluate(
        (player) =>
          localStorage.setItem(
            'xianxia-local-save-v1',
            JSON.stringify({
              schemaVersion: 7,
              player,
              savedAtMs: Date.now(),
              pendingMs: 0,
              devNonce: 1,
            }),
          ),
        mortal,
      );
      await page.goto('/');
      await page.locator('.scene-controls>button').click();
      const major = page.getByRole('dialog', { name: '境界晋升', exact: true });
      await expect(major).toBeVisible();
      await expect(major).toContainText('寿元上限');
      await expect(major).toContainText('青石林');
      await page.waitForTimeout(500);
      await page.screenshot({
        path: testInfo.outputPath('major-celebration.png'),
      });
      await page.waitForTimeout(3000);
      await expect(major).toBeVisible();
      await major.getByRole('button', { name: '稳固道心' }).click();
      await expect(major).not.toBeVisible();
    });
  }
for (const motion of ['reduce', 'no-preference'] as const)
  test(`5秒读条、整数飘字、刷新保留轮次 ${motion}`, async ({ page }) => {
    const g = await shared();
    await page.emulateMedia({ reducedMotion: motion });
    const at = new Date('2026-11-30T08:00:00Z');
    await page.clock.install({ time: at });
    await page.clock.pauseAt(new Date(at.getTime() + 1000));
    await seed(page, g.createInitialPlayerState());
    await page.goto('/');
    await page.clock.runFor(4000);
    await expect(page.locator('[data-stat=cultivation] strong')).toHaveText('0 / 5,760');
    await expect(page.locator('.floating-text').filter({ hasText: /修为/ })).toHaveCount(
      0,
    );
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '手动保存', exact: true }).click();
    await page.reload();
    await page.clock.runFor(1000);
    await expect(page.locator('[data-stat=cultivation] strong')).toHaveText('20 / 5,760');
    await expect(
      page.locator('.floating-text').filter({ hasText: '+20 修为' }),
    ).toBeVisible();
    await expect(
      page.locator('.cultivation-round-progress .jade-progress-fill'),
    ).toHaveCSS(
      'animation-name',
      motion === 'reduce' ? 'none' : 'cultivation-round-fill',
    );
  });
test('真实渡劫失败不播放成功演出', async ({ page }) => {
  const g = await shared(),
    p = g.createInitialPlayerState();
  p.realm.realmId = 'qi';
  p.realm.periodIndex = 2;
  p.realm.layer = 10;
  p.realm.cultivationMicro = g.expPerLayerMicro(g.getRealmConfig('qi'));
  p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  let nonce = 1;
  while (
    g.keyedUniform(0x1a2b3c4d, 0x5e6f7081, nonce) <
    g.getRealmConfig('qi').tribulation!.baseSuccessRate
  )
    nonce++;
  await seed(page, p, false, nonce);
  await page.goto('/');
  await page.locator('.scene-controls>button').click();
  await page.getByRole('button', { name: '迎接天雷', exact: true }).click();
  await expect(page.locator('.breakthrough-celebration')).not.toBeVisible();
  await expect(page.getByRole('dialog').filter({ visible: true })).toContainText(
    '渡劫失败',
  );
});
