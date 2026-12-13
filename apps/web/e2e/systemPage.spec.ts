import { expect, test } from '@playwright/test';
import { enterWithPlayer, settledPlayer } from './accountHelpers';

for (const width of [375, 1280])
  test('天机系统静默同步与布局 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 820 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await enterWithPlayer(page, undefined, { autoFlush: false });
    const snap = async (name: string) => {
      const panel = page.locator('.sys-page');
      await expect(panel).toBeVisible();
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
      await expect(panel).not.toContainText(/等待天道|等待回应|随下次同步/);
      await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' });
    };
    await page.locator('.sys-sprite').click();
    await snap('overview');
    await expect(page.locator('.sys-cat-body')).not.toContainText(/后续开放|强化援助|灵兽残液|法宝援助/);
    await expect(page.locator('.sys-cat-body')).toContainText('灵田辅助');
    await expect(page.locator('.sys-cat').last()).toBeInViewport({ ratio: 1 });
    expect(await page.locator('.sys-cats').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: '签到', exact: true }).click();
    await expect(page.getByRole('button', { name: '今日已签到' })).toBeDisabled();
    await page.locator('.sys-cat').last().click();
    await snap('tasks');
    await page.getByRole('tab', { name: /天机抽奖/ }).click();
    await snap('draw');
    await page.getByRole('button', { name: /十连/ }).click();
    await expect(page.locator('.sys-reveal-grid li.is-shown')).toHaveCount(10);
    await snap('reveal');
    await page.locator('.sys-reveal button').last().click();
    await page.getByRole('tab', { name: /系统回收/ }).click();
    await snap('recycle');
    expect(errors).toEqual([]);
  });

import * as sharedModule from '@xianxia/shared';
const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
for (const width of [375, 1280]) test('系统任务仅待领宝箱亮红点 ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  const day = g.getMapDayKey(Math.floor(Date.now()/1000));
  const p = g.applyDailyStaminaReset(g.createInitialPlayerState(), day);
  p.system = g.createInitialSystemState(p, day);
  Object.assign(p.system.daily, { checkin:true, draws:1, recycles:1 });
  expect(g.getSystemAttention(p).chests).toBe(1);
  await enterWithPlayer(page, p);
  await page.locator('.sys-sprite').click();
  const tasks = page.locator('.sys-cat').filter({ hasText: '系统任务' });
  await expect(tasks.locator('.sys-dot')).toBeVisible();
  await tasks.click();
  await expect(page.locator('.sys-chest .sys-dot')).toHaveCount(1);
  await page.screenshot({path:test.info().outputPath('tasks-ready.png')});
  await page.locator('.sys-chest.is-ready').click();
  await expect(tasks.locator('.sys-dot')).toHaveCount(0);
  await expect(page.locator('.sys-chest .sys-dot')).toHaveCount(0);
});

for (const width of [375, 1280]) test('系统回收取消重开、到时不自动扣除 ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  const player = g.createInitialPlayerState();
  player.resources.spiritStone = g.unitsToMicros(1000);
  await enterWithPlayer(page, player);
  await page.locator('.sys-sprite').click();
  await page.getByRole('tab', { name: /系统回收/ }).click();
  if (width === 375) await page.getByRole('navigation', { name:'系统回收翻页' }).getByRole('button', {name:/下一页/}).click();
  const start = page.locator('.sys-converter.is-spiritStone').getByRole('button', { name: '回收', exact: true });
  const review = page.getByRole('dialog', { name: '灵石回收' });
  const confirm = review.getByRole('button', { name: '确认回收', exact: true });
  await start.click();
  await expect(confirm).toBeDisabled();
  await expect(review).toContainText('回收后无法换回灵石');
  await expect(confirm).toContainText('2 秒');
  await review.getByRole('button', {name:'取消'}).click();
  await start.click();
  await expect(confirm).toContainText('3 秒');
  await expect(confirm).toBeDisabled();
  await expect(confirm).toBeInViewport({ratio: 1});
  await page.screenshot({ path:test.info().outputPath('confirm-recycle.png') });
  await expect(confirm).toBeEnabled();
  expect((await settledPlayer(page)).resources.spiritStone).toBe(player.resources.spiritStone);
  await confirm.click();
  await expect(review).toBeHidden();
  const after = await settledPlayer(page);
  expect(after.resources.spiritStone).toBe(player.resources.spiritStone - g.unitsToMicros(10 * g.getSystemRecycleRate(player,'spiritStone')));
});

for (const [width, chest] of [[375, 'artifactChest'], [1280, 'bloodChest']] as const)
  test('自选宝箱仅在确认后扣除 ' + chest, async ({page}) => {
    await page.setViewportSize({width, height:812});
    const p = g.createInitialPlayerState();
    p.system = g.createInitialSystemState(p, g.getMapDayKey(Math.floor(Date.now()/1000)));
    p.system.items[chest] = 1;
    await enterWithPlayer(page, p);
    await page.locator('.sys-sprite').click();
    await page.locator('.sys-coin.is-' + chest).click();
    const choices = page.locator('.sys-pick');
    await choices.first().click();
    const review = page.getByRole('dialog', {name:'核对自选材料'});
    const confirm = review.getByRole('button', {name:'确认开箱'});
    await expect(confirm).toBeDisabled();
    await review.getByRole('button', {name:'取消'}).click();
    expect((await settledPlayer(page)).system!.items[chest]).toBe(1);
    const cfg = g.getSystemItem(chest)!;
    const chosen = cfg.picks![1];
    await choices.nth(1).click();
    await expect(review).toContainText(g.getItemConfig(chosen)!.name + ' ×' + cfg.amount);
    await expect(confirm).toContainText('3 秒');
    await confirm.click();
    await expect(review).toBeHidden();
    const after = await settledPlayer(page);
    expect(after.system!.items[chest]).toBe(0);
    expect(g.countUnlockedItem(after, chosen)).toBe(g.countUnlockedItem(p, chosen) + cfg.amount!);
  });
