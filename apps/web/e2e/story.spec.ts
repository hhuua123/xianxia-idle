import { test, expect } from '@playwright/test';
import { loginAs, seedAccount } from './accountHelpers';

for (const width of [375, 1280])
  test(`序章：首次进入自动播放，逐字、分支、回看、快进，播完写入云端不再弹出 ${width}`, async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: width === 375 ? 812 : 820 });
    const account = await seedAccount(page, undefined, { prologue: true });
    await page.goto('/');
    await loginAs(page, account.username, account.password);

    const story = page.getByRole('dialog', { name: '序章 · 青石问道' });
    await expect(story).toBeVisible();
    await expect(story).toContainText('青石林外 · 拂晓');
    const line = story.locator('.story-line');
    const lineDone = story.locator('.story-next');
    /** 一路推进（空格或点击），直到指定人物开口且整句显示完毕。 */
    const advanceTo = async (speaker: string, via: 'space' | 'click') => {
      for (let i = 0; i < 20; i++) {
        if (await story.getByRole('heading', { name: speaker, exact: true }).isVisible() && await lineDone.isVisible()) return;
        if (via === 'space') await page.keyboard.press('Space'); else await line.click();
        await page.waitForTimeout(120);
      }
      throw new Error(`没有推进到 ${speaker}`);
    };
    // 逐字中第一次点击补全整句，不会跳到下一句。
    await expect(lineDone).toBeHidden();
    await line.click();
    await expect(line).toHaveText('川国东陲，青石林外。晨雾未散，山风里带着草木与露水的气味。');
    await expect(lineDone).toBeVisible();
    await expect(story.getByRole('heading')).toHaveCount(0);

    await advanceTo('苏若竹', 'space');
    await expect(story.locator('.story-actor[data-active] figcaption')).toHaveText('苏若竹');
    await expect(story).toContainText('采药弟子');

    await advanceTo('测试道友', 'click');
    await expect(line).toContainText('在下测试道友，一介散修');
    await expect(story).toContainText('#');
    await expect(story).not.toContainText('{道号}');

    await story.getByRole('button', { name: '快进', exact: true }).click();
    const choices = story.getByRole('navigation', { name: '请选择' });
    await expect(choices).toBeVisible();
    await expect(story.getByRole('button', { name: '快进', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(story.getByRole('button', { name: '跳过', exact: true })).toBeDisabled();
    await page.keyboard.press('2');
    await expect(choices).toBeHidden();

    await story.getByRole('button', { name: '回看', exact: true }).click();
    const log = story.getByRole('dialog', { name: '剧情回看' });
    await expect(log).toContainText('> 按剑不语，静观其变');
    await expect(log).toContainText('原来是测试道友道友');
    await log.getByRole('button', { name: '返回', exact: true }).click();
    await expect(log).toBeHidden();

    await story.getByRole('button', { name: '跳过', exact: true }).click();
    await story.getByRole('alertdialog').getByRole('button', { name: '跳过', exact: true }).click();
    await expect(story).toBeHidden();
    await expect(page.getByRole('navigation', { name: /^(主导航|随身玉简)$/ }).first()).toBeVisible();

    // 完成记录已由服务端写入：等同步落地后刷新，不再弹出。
    await expect.poll(() => page.evaluate(() => !!document.querySelector('.story'))).toBe(false);
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.getByRole('navigation', { name: /^(主导航|随身玉简)$/ }).first()).toBeVisible();
    await page.waitForTimeout(800);
    await expect(story).toBeHidden();
  });

test('预览参数 ?story= 可重看已完成的剧情', async ({ page }) => {
  const account = await seedAccount(page);
  await page.goto('/?story=prologue');
  await loginAs(page, account.username, account.password);
  await expect(page.getByRole('dialog', { name: '序章 · 青石问道' })).toBeVisible();
});
