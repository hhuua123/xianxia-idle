import { enterWithPlayer } from './accountHelpers';
import { test, expect, type Page } from '@playwright/test';
import type { PlayerState } from '@xianxia/shared';
async function shared() {
  const m = await import('@xianxia/shared');
  return ('default' in m ? m.default : m) as typeof m;
}
async function seed(page: Page, player: PlayerState, dark = false) {
  await page.addInitScript((dark) => {
    if (!localStorage.getItem('xianxia-ui-prefs'))
      localStorage.setItem('xianxia-ui-prefs', JSON.stringify({ state: { isDark: dark, activeTab: 'cultivate' }, version: 0 }));
  }, dark);
  await enterWithPlayer(page, player);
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
      // 新版大厅（lobby-v2）：寿元上限收进「寿元详情」，修炼区为「修为进度」与修炼效率。
      const lifespan = page.locator('[data-stat=lifespan]');
      await expect(lifespan).toContainText('寿元');
      await lifespan.getByRole('button', { name: '寿元详情', exact: true }).click();
      await expect(page.getByText(/^寿元上限：[\d,]+ 岁$/)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-stat=spiritQi]')).toHaveAttribute(
        'title',
        /用于升级灵根与功法/,
      );
      await expect(page.locator('[data-stat=spiritStone]')).toHaveAttribute('title', '12,345');
      // 资源条用万位简写，精确数值放在 title 里。
      await expect(page.locator('[data-stat=spiritStone] strong')).toHaveText('1.23万');
      await expect(page.locator('[data-stat=cultivation]')).not.toContainText('×');
      await expect(page.locator('[data-stat=cultivation] small')).toHaveCount(0);
      const action = page.getByRole('region', { name: '修炼操作' });
      await expect(action.getByRole('progressbar', { name: '修为进度' })).toBeVisible();
      await expect(action).toContainText('修炼效率');
      const nameSize = await page.getByRole('heading', { name: '测试道友' })
        .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      const styles = await page.evaluate(() => {
        const style = (selector: string) =>
          getComputedStyle(document.querySelector(selector)!);
        return {
          ui: style('.lobby-v2').fontFamily,
          landmark: style('.lv2-landmark-label').fontFamily,
          outline: style('.lv2-landmark').outlineStyle,
        };
      });
      expect(nameSize).toBeGreaterThanOrEqual(20);
      // 正文用 PingFang 无衬线，画中地标名用宋体衬线。
      expect(styles.ui).toContain('PingFang');
      expect(styles.landmark).toContain('Serif');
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
      p.spiritRoots.fateRemark = '金骨天成'; // 未测灵根时按现行规则不显示突破按钮
      await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
      // 云端版按服务端时间结算，不再暂停浏览器时钟。
      await seed(page, p, dark);
      await page.goto('/');
      await expect(page.locator('.tribulation-overlay')).not.toBeVisible();
      await page.getByRole('region', { name: '修炼操作' }).locator('.lv2-primary').click();
      const modal = page.getByRole('dialog', { name: '破境成功', exact: true });
      await expect(modal).toBeVisible();
      await expect(modal).toContainText('练气中期');
      await expect(modal).toContainText('生命');
      await page.screenshot({
        path: testInfo.outputPath('mid-celebration.png'),
        animations: 'disabled',
      });
      await modal.getByRole('button', { name: '稳固道心' }).click();
      await expect(modal).not.toBeVisible();
      await page.reload();
      await expect(page.locator('.tribulation-overlay')).not.toBeVisible();
      // New browser save, followed by the real first-realm breakthrough (no synthetic event).
      const mortal = g.createInitialPlayerState();
      mortal.realm.layer = 10;
      mortal.realm.cultivationMicro = g.expPerLayerMicro(g.getRealmConfig('mortal'));
      mortal.spiritRoots.affinity = ['metal'];
      mortal.spiritRoots.fateRemark = '金骨天成';
      await page.goto('/e2e/fixtures/floating-text.html');
      await page.evaluate(() => localStorage.removeItem('xianxia-online-session-v1'));
      await enterWithPlayer(page, mortal);
      await page.getByRole('region', { name: '修炼操作' }).locator('.lv2-primary').click();
      const major = page.getByRole('dialog', { name: '境界晋升', exact: true });
      await expect(major).toBeVisible();
      await expect(major).toContainText('寿元上限');
      await expect(major).toContainText('锻体');
      await expect(major).not.toContainText('青石林');
      await page.screenshot({
        path: testInfo.outputPath('major-celebration.png'),
        animations: 'disabled',
      });
      await page.waitForTimeout(3500);
      await expect(major).toBeVisible();
      await major.getByRole('button', { name: '稳固道心' }).click();
      await expect(major).not.toBeVisible();
    });
  }
// 旧版「5秒读条 + 修为飘字」随 lobby-v2 移除（修炼轮次改由服务端按时间结算，大厅只显示修为进度）。
// 旧版「渡劫丹勾选 → 迎接天雷」三阶段流程已由手动渡劫取代；
// 成败结算、雷数与存档见 manualTribulation / tribulationStrikeCount / continueTribulation。
