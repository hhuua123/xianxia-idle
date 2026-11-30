import { test, expect } from '@playwright/test';
import { navigateTo } from './lobbyHelpers';
for (const width of [375, 1280])
  for (const dark of [false, true]) {
    test(`R2大数修为完整整数与内视术语 ${width}px ${dark ? '夜' : '昼'}`, async ({
      page,
    }, testInfo) => {
      const module = await import('@xianxia/shared'),
        g = ('default' in module ? module.default : module) as typeof module;
      const p = g.createInitialPlayerState();
      p.realm.realmId = 'qi';
      p.realm.layer = 10;
      p.realm.cultivationMicro = 12345 * g.CULTIVATION_MICROS_PER_POINT;
      p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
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
      await expect(value).toHaveText('12,345 / 115,200');
      await expect(value).not.toContainText('.');
      await expect(page.locator('[data-stat=cultivation]')).toHaveAttribute(
        'title',
        '12,345 / 115,200',
      );
      const bounds = (await value.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('integer-cultivation.png') });
      await navigateTo(page, '内视');
      const lifespan = page.getByRole('progressbar', { name: '剩余寿元', exact: true });
      await expect(lifespan).toHaveAttribute(
        'aria-valuetext',
        '年龄 16.0岁 · 寿元上限 130岁',
      );
      await navigateTo(page, '功法');
      await expect(page.locator('.neishi-skill-heading')).toContainText('灵气储备');
    });
  }
