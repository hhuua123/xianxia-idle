import { expect, test } from '@playwright/test';
import { cloudState, enterWithPlayer, settledPlayer } from './accountHelpers';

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
    for (const label of ['仙缘','灵石']) {
      const icon = page.locator(`.sys-wallet [title="${label}"] img`);
      await expect(icon).toBeVisible();
      await icon.evaluate(el => (el as HTMLImageElement).decode());
    }
    await expect(page.locator('.sys-cat-body')).not.toContainText(/后续开放|强化援助|灵兽残液|法宝援助/);
    await expect(page.locator('.sys-cat-body')).toContainText('灵田辅助');
    await expect(page.locator('.sys-cat').last()).toBeInViewport({ ratio: 1 });
    expect(await page.locator('.sys-cats').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: '签到', exact: true }).click();
    const calendar = page.getByRole('dialog', { name: '月度签到' });
    await expect(calendar).toBeVisible();
    await expect(calendar.locator('[aria-current=date]')).toHaveAttribute('aria-pressed', 'true');
    await calendar.locator('img').evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())));
    await snap('checkin');
    expect(await calendar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await calendar.getByRole('button', { name: '今日签到' }).click();
    await expect(calendar.locator('[aria-current=date]')).toHaveAttribute('data-signed', 'true');
    await calendar.getByRole('button', { name: '关闭' }).click();
    await page.getByRole('button', { name: '今日已签到' }).click();
    await expect(calendar.locator('.sign-claim')).toBeDisabled();
    await calendar.getByRole('button', { name: '关闭' }).click();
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

for (const width of [375,1280]) test('筑基激活青铜全套一级并持碎片可抽赤铁 '+width,async({page})=>{
  await page.setViewportSize({width,height:width===375?667:720});
  const p=g.createInitialPlayerState();
  p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;
  p.mapProgress.lessons=[...g.GUIDE_MODULES];
  p.system=g.getSystemState(p);
  for(const row of g.getSystemPool('bronze')!.entries)
    if(row.type==='fragment')p.system.subsystems[row.system]={tier:row.tier,level:1};
  p.immortalFate=300;
  Object.assign(p,g.buyCommerceItem(p,'qixian','fragment_iron').nextState);
  await enterWithPlayer(page,p);
  await page.locator('.sys-sprite').click();
  await page.getByRole('tab',{name:/天机抽奖/}).click();
  await expect(page.getByRole('tab',{name:/赤铁/})).toHaveAttribute('aria-selected','true');
  await page.getByRole('button',{name:/十连/}).click();
  await expect(page.locator('.sys-reveal-grid li.is-shown')).toHaveCount(10);
  expect((await settledPlayer(page)).system?.lastDraw?.poolId).toBe('iron');
});

for(const width of [375,1280])test('灵气援助满池领取并同步 '+width,async({page})=>{
  const mod=await import('@xianxia/shared');
  const g=('default' in mod?mod.default:mod) as typeof mod;
  const now=Date.now();
  const p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true);
  p.mapProgress.lessons=[...g.GUIDE_MODULES];
  p.system={...g.getSystemState(p),subsystems:{qi_aid:{level:2,tier:'green'}}};
  const cap=g.qiV2Array(p.spiritArrayLevel).capacity;
  p.spiritQi=cap;
  await page.setViewportSize({width,height:820});
  await enterWithPlayer(page,p);
  await page.locator('.sys-sprite').click();
  if(width===375)await page.locator('.sys-choices').getByText('灵气援助').click();
  const card=page.locator('.sys-card').filter({hasText:'灵气援助'});
  await expect(card).toContainText('灵气每轮产出 +3%');
  await card.getByRole('button',{name:'领取',exact:true}).click();
  await expect(card.getByRole('button',{name:'今日已领'})).toBeDisabled();
  expect((await settledPlayer(page)).spiritQi).toBe(cap+Math.floor(cap*0.22));
});

test('月历补签以云端入账为准，不影响今日签到', async ({ page }) => {
  const day = g.getMapDayKey(Math.floor(Date.now() / 1000));
  const { start } = g.checkinMonth(day);
  test.skip(day === start, '月初第一天没有可补签的日期');
  const player = g.createInitialPlayerState();
  player.immortalFate = 15;
  await enterWithPlayer(page, player);
  await page.locator('.sys-sprite').click();
  await page.getByRole('button', { name: '签到', exact: true }).click();
  const modal = page.getByRole('dialog', { name: '月度签到' });
  await modal.getByRole('button', { name: /^1日 漏签/ }).click();
  await expect(modal).toContainText('持有 15 仙缘');
  await modal.getByRole('button', { name: '补签 · 5仙缘' }).click();
  await expect(modal).toContainText('持有 10 仙缘');
  await expect(modal).toContainText('今日补签剩余 2/3');
  await expect(modal.locator('.sign-claim')).toBeDisabled();
  await settledPlayer(page);
  const saved = await cloudState(page);
  expect(saved.immortalFate).toBe(10);
  expect(saved.system!.checkinDays).toEqual([start]);
  expect(saved.system!.daily.checkin).toBe(false);
  await modal.locator('[aria-current=date]').click();
  await expect(modal.getByRole('button', { name: '今日签到' })).toBeEnabled();
});
