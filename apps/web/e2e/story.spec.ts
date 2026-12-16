import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, loginAs, seedAccount, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

for (const width of [375, 1280])
  test(`序章：首次进入自动播放，逐字、分支、自动、静音，播完写入云端不再弹出 ${width}`, async ({ page }) => {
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
    await expect(line).toHaveText('我叫测试道友。方才那声铃响，你也听见了？');
    await expect(lineDone).toBeVisible();
    await expect(story.getByRole('heading')).toHaveText('测试道友');

    await advanceTo('苏若竹', 'space');
    await expect(story.locator('.story-actor[data-active] figcaption')).toHaveText('苏若竹');
    await expect(story).toContainText('采药弟子');

    await advanceTo('测试道友', 'click');
    await expect(line).toContainText('引清炁，归丹田');
    await expect(story).toContainText('#');
    await expect(story).not.toContainText('{道号}');

    await advanceTo('天机系统', 'click');
    await expect(line).toContainText('测试道友，我是天机系统');
    const toolbar = story.getByRole('toolbar');
    await expect(toolbar.getByRole('button')).toHaveText(['自动', '静音', '跳过']);
    const mute = toolbar.getByRole('button', { name: '静音' });
    const auto = toolbar.getByRole('button', { name: '自动' });
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
    await auto.click();
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    const choices = story.getByRole('navigation', { name: '请选择' });
    await expect(choices).toBeVisible({ timeout: 20000 });
    await expect(auto).toHaveAttribute('aria-pressed', 'false');
    await expect(toolbar.getByRole('button', { name: '跳过' })).toBeDisabled();
    await page.keyboard.press('2');
    await expect(choices).toBeHidden();
    await expect(mute).toHaveAttribute('aria-pressed', 'true');

    await story.getByRole('button', { name: '跳过', exact: true }).click();
    await story.getByRole('alertdialog').getByRole('button', { name: '跳过', exact: true }).click();
    await expect(story).toBeHidden();
    await expect(page.getByRole('button', { name: '免费测灵根', exact: true })).toBeVisible();

    // 完成记录已由服务端写入：等同步落地后刷新，不再弹出。
    await expect.poll(() => page.evaluate(() => !!document.querySelector('.story'))).toBe(false);
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.getByRole('button', { name: '免费测灵根', exact: true })).toBeVisible();
    await page.waitForTimeout(800);
    await expect(story).toBeHidden();
    await page.goto('/?story=prologue');
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
  });

test('预览参数 ?story= 可重看已完成的剧情', async ({ page }) => {
  const account = await seedAccount(page);
  await page.goto('/?story=prologue');
  await loginAs(page, account.username, account.password);
  await expect(page.getByRole('dialog', { name: '序章 · 青石问道' })).toBeVisible();
});

test('已测灵但缺少序章记录的存档直接进入大厅', async ({ page }) => {
  const engine = ('default' in shared ? shared.default : shared) as typeof shared;
  const player = engine.testSpiritRoots(engine.createInitialPlayerState(), 11, 22).nextState;
  const account = await seedAccount(page, player, { prologue: true });
  await page.goto('/');
  await loginAs(page, account.username, account.password);
  await expect(page.getByRole('main', { name: '云山大厅' })).toBeVisible();
  await expect(page.locator('.story')).toHaveCount(0);
});

test('天川十关后可赴约吃面，跳过仍需选择水路，结局写入存档', async ({ page }) => {
  const engine = ('default' in shared ? shared.default : shared) as typeof shared;
  const player = engine.testSpiritRoots(engine.createInitialPlayerState(), 11, 22).nextState;
  player.mapProgress.tianchuanCleared = engine.TIANCHUAN.stages.length;
  player.mapProgress.lessons = [...engine.GUIDE_MODULES];
  player.story = { version: 1, completed: { tianchuan: 'promise' } };
  await enterWithPlayer(page, player);
  await navigateTo(page, '大地图');
  await page.getByRole('button', { name: '天川主城 · 行程' }).click();
  await page.getByText('进入天川主城', { exact: true }).click();
  const story = page.getByRole('dialog', { name: '川国 · 碗里有条川' });
  const skip = async () => {
    await story.getByRole('toolbar').getByText('跳过').click();
    await story.getByRole('alertdialog').getByText('跳过', { exact: true }).click();
  };
  await page.getByRole('button', { name: '赴约吃面' }).click();
  await skip();
  await story.getByRole('button', { name: /井底是谁在数钱/ }).click();
  await skip();
  await story.getByRole('button', { name: /百家水门阵/ }).click();
  await skip();
  await expect(story).toBeHidden();
  await expect(page.getByRole('button', { name: '重温 · 碗里有条川' })).toBeVisible();
  expect((await settledPlayer(page)).story?.completed.tianchuan_jiuqu).toBe('households');
});
