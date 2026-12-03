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
      await expect(page.locator('[data-stat=lifespan]')).toContainText('寿元');
      await expect(page.locator('[data-stat=lifespan]')).toHaveAttribute('title', /寿元上限/);
      await expect(page.locator('[data-stat=spiritQi]')).toHaveAttribute(
        'title',
        /用于升级灵根与功法/,
      );
      await expect(page.locator('[data-stat=spiritStone] strong')).toHaveText('1.23万');
      await expect(page.locator('[data-stat=spiritStone]')).toHaveAttribute(
        'title',
        '12,345',
      );
      await expect(page.locator('[data-stat=cultivation]')).not.toContainText('×');
      await expect(page.locator('[data-stat=cultivation] small')).toHaveCount(0);
      await expect(
        page.getByRole('progressbar', { name: '修炼中 · 5秒一轮' }),
      ).toBeVisible();
      await expect(page.locator('.cultivation-round-progress')).toContainText('+20 / 轮');
      const nameSize = await page.getByRole('heading', { name: '无名散修' })
        .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      const styles = await page.evaluate(() => {
        const style = (selector: string) =>
          getComputedStyle(document.querySelector(selector)!);
        return {
          ui: style('.lobby-plaque span').fontFamily,
          title: style('.lobby-system h1').fontFamily,
          outline: style('.lobby-plaque').outlineStyle,
        };
      });
      expect(nameSize).toBeGreaterThanOrEqual(20);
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
      const at = new Date('2026-11-30T08:00:00Z');
      await page.clock.install({ time: at });
      await page.clock.pauseAt(new Date(at.getTime() + 1000));
      await seed(page, p, dark);
      await page.goto('/');
      await expect(page.locator('.tribulation-overlay')).not.toBeVisible();
      await page.locator('.scene-controls>button').click();
      const modal = page.getByRole('dialog', { name: '破境成功', exact: true });
      await expect(modal).toBeVisible();
      await expect(modal).toContainText('练气·中期');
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
      await page.evaluate(
        (player) =>
          localStorage.setItem(
            'xianxia-local-save-gongfa-v1-r1',
            JSON.stringify({
              schemaVersion: 7,
              player,
              savedAtMs: Date.now(),
              pendingMs: 0,
              devNonce: 1,
              revision: 1,
            }),
          ),
        mortal,
      );
      await page.goto('/');
      await page.locator('.scene-controls>button').click();
      const major = page.getByRole('dialog', { name: '境界晋升', exact: true });
      await expect(major).toBeVisible();
      await expect(major).toContainText('寿元上限');
      await expect(major).toContainText('锻体');
      await expect(major).not.toContainText('青石林');
      await page.screenshot({
        path: testInfo.outputPath('major-celebration.png'),
        animations: 'disabled',
      });
      await page.clock.runFor(3500);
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
    await expect(page.locator('.floating-text').filter({ hasText: /修为/ })).toHaveCount(0);
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '手动保存', exact: true }).click();
    await page.reload();
    await page.clock.runFor(1000);
    await expect(page.locator('[data-stat=cultivation] strong')).toHaveText('20 / 5,760');
    await expect(
      page.locator('.floating-text').filter({ hasText: '+20 修为' }),
    ).toBeVisible();
    await expect(page.locator('.cultivation-round-progress .jade-progress-fill')).toHaveCSS(
      'animation-name',
      motion === 'reduce' ? 'none' : 'cultivation-round-fill',
    );
  });
for (const success of [true, false]) {
  test(`真实渡劫三阶段：${success ? '成道' : '受挫'}`, async ({ page }, testInfo) => {
    const g = await shared();
    const p = g.createInitialPlayerState();
    const realm = g.getRealmConfig('qi');
    p.realm = {
      realmId: 'qi',
      periodIndex: 2,
      layer: 10,
      cultivationMicro: g.expPerLayerMicro(realm),
    };
    p.lifespan.base = realm.baseLifespan;
    const pill = g.BREAKTHROUGH_PILLS.find(
      (pill) => pill.targetRealmId === realm.nextRealmId,
    )!;
    if (success) p.breakthroughFailCount = 2;
    const rate = Math.min(
      1,
      realm.tribulation!.baseSuccessRate +
        p.breakthroughFailCount * g.TRIBULATION.failBonusPerFail +
        (success ? pill.patternedBonus : 0),
    );
    let nonce = 1;
    while (g.keyedUniform(0x1a2b3c4d, 0x5e6f7081, nonce) < rate !== success) nonce++;
    const expected = g.attemptRealmBreakthrough(p, {
      authoritativeRoll: g.keyedUniform(0x1a2b3c4d, 0x5e6f7081, nonce),
      ...(success ? { pillId: pill.id, pillQuality: 'patterned' as const } : {}),
    });
    const player = success ? g.addItem(p, `${pill.id}:patterned`, 1).nextState : p;
    const at = new Date('2026-11-30T08:00:00Z');
    await page.clock.install({ time: at });
    await page.clock.pauseAt(new Date(at.getTime() + 1000));
    await page.setViewportSize(
      success ? { width: 1280, height: 800 } : { width: 375, height: 667 },
    );
    await seed(page, player, !success, nonce);
    await page.goto('/');
    await page.locator('.scene-controls>button').click();
    const prepare = page.getByRole('dialog', { name: /渡劫准备/ });
    await expect(prepare).toContainText('成功率不足 100%');
    if (success) {
      await prepare.getByRole('checkbox').check();
      await expect(prepare.getByRole('combobox')).toHaveValue('patterned');
      await expect(prepare.getByText('合计成功率').locator('..')).toContainText('100%');
      await expect(prepare).not.toContainText('成功率不足 100%');
    } else {
      await expect(prepare.getByRole('checkbox')).toBeDisabled();
    }
    await prepare.getByRole('button', { name: '迎接天雷', exact: true }).click();
    const process = page.getByRole('dialog', { name: '渡劫天雷' });
    await expect(process).toContainText('浓云压境');
    await page.keyboard.press('Escape');
    await page.clock.runFor(900);
    await expect(process).toContainText('天雷落下');
    await page.screenshot({
      path: testInfo.outputPath('tribulation-process.png'),
      animations: 'disabled',
    });
    await page.clock.runFor(850);
    await expect(process).toContainText('雷声渐远');
    await page.clock.runFor(850);
    const result = page.getByRole('dialog', { name: success ? '境界晋升' : '渡劫受挫' });
    await expect(result).toContainText(success ? '渡劫成道' : '道体受损');
    if (success) {
      await expect(result).toContainText('寿元上限');
      await expect(result).toContainText('本命法宝');
    } else {
      const lost = (
        BigInt(p.realm.cultivationMicro) - BigInt(expected.nextState.realm.cultivationMicro)
      ) / BigInt(g.CULTIVATION_MICROS_PER_POINT);
      await expect(result).toContainText(`修为扣除 ${lost.toLocaleString('zh-CN')}`);
      await expect(result).toContainText('下次渡劫基础成功率永久 +10%');
    }
    await page.screenshot({
      path: testInfo.outputPath('tribulation-result.png'),
      animations: 'disabled',
    });
    await result.getByRole('button', { name: success ? '稳固道心' : '静心疗伤' }).click();
    await expect(result).not.toBeVisible();
    const save = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!),
    );
    expect(save.devNonce).toBe(nonce + 1);
    expect(save.player.breakthroughFailCount).toBe(success ? 0 : 1);
  });
}
