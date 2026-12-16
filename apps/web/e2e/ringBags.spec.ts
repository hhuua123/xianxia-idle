import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
function seed() {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'foundation';
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.migrateQiEconomyV2(
    g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(p, 0), 1), 2),
    3,
    true,
  );
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.caveFacilityLevels.mine = 50;
  p.resources.iron = g.unitsToMicros(2000);
  p.resources.spiritStone = g.unitsToMicros(10000);
  p.forging = { ...g.freshForging(), rank: 1, apprenticed: true, blueprints: ['sack_1'] };
  for (const m of g.BAG_RECIPES[0].materials) p = g.addItem(p, m.itemId, m.quantity * 2).nextState;
  return p;
}
for (const width of [375, 1280]) {
  test('芥子袋图纸打造 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    const p = seed();
    delete p.forging!.blueprints;
    await enterWithPlayer(page, g.addItem(p, g.BAG_RECIPES[0].planId).nextState);
    await navigateTo(page, '纳戒');
    await page.getByRole('button', { name: /^图纸/ }).click();
    await btn(page, '查看一品芥子袋图纸').click();
    await btn(page, '学习图纸').click();
    await expect.poll(async () => g.knowsBlueprint(await settledPlayer(page), 'sack_1')).toBe(true);
    await navigateTo(page, '宗门');
    await btn(page, '炼器房').click();
    await btn(page, '进入炼器房').click();
    await btn(page, '图纸打造').click();
    await expect(page.getByText('一品芥子袋图纸', { exact: false }).first()).toBeVisible();
    await page
      .locator('.forge-plans img, .forge-bag-art')
      .evaluateAll(async (imgs) => Promise.all(imgs.map((i) => (i as HTMLImageElement).decode())));
    await page.screenshot({ path: info.outputPath('forge.png') });
    if (width === 375) await btn(page, '备料开炉').click();
    await btn(page, '开炉炼器').click();
    await expect(page.getByRole('dialog', { name: '确认炼器' })).toContainText('15 分钟');
    await btn(page, '确认').click();
    const timer = page.getByRole('region', { name: '炼器倒计时' });
    await expect(timer).toContainText('炼制中');
    const started = await settledPlayer(page);
    expect(started.forging!.job!.remainingMs).toBeGreaterThan(880000);
    expect(g.countUnlockedItem(started, 'sack_1')).toBe(0);
    await page.screenshot({ path: info.outputPath('timer.png') });
    await page.reload();
    await navigateTo(page, '宗门');
    await btn(page, '炼器房').click();
    await btn(page, '进入炼器房').click();
    await expect(timer).toContainText('炼制中');
    await expect(btn(page, '取器')).toHaveCount(0);
  });
  test('芥子袋离线炼成、手动取器并在纳戒使用 ' + width, async ({ page }, info) => {
    const p = seed(),
      intent = { type: 'craft' as const, recipeId: 'sack_1' };
    const started = g.executeForging(
      p,
      { intent, actionId: 1, quote: g.forgingQuote(p, intent) },
      { keyLow: 4, keyHigh: 9 },
    ).nextState;
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await enterWithPlayer(page, started, { awayMs: 901000 });
    await page.keyboard.press('Escape');
    await navigateTo(page, '宗门');
    await btn(page, '炼器房').click();
    await btn(page, '进入炼器房').click();
    await expect(btn(page, '取器')).toBeVisible();
    expect(g.countUnlockedItem(await settledPlayer(page), 'sack_1')).toBe(0);
    await page.screenshot({ path: info.outputPath('collect.png') });
    await btn(page, '取器').click();
    await expect(page.getByRole('dialog', { name: '器成 · 淬火收锋' })).toContainText('已收入纳戒');
    expect(g.countUnlockedItem(await settledPlayer(page), 'sack_1')).toBe(1);
    await expect(page.locator('.alch-result .workshop-item-link')).toHaveCSS('outline-style','none');
    await page.screenshot({path:info.outputPath('receipt.png')});
    await page.keyboard.press('Escape');
    await page.reload();
    await navigateTo(page, '纳戒');
    await page.getByRole('button', { name: /^道具/ }).click();
    await btn(page, '查看一品芥子袋').click();
    await page.getByRole('button', { name: /使用芥子袋/ }).click();
    await expect.poll(async () => g.inventoryCapacity(await settledPlayer(page))).toBe(40);
  });
  test('芥子袋扩容与销毁确认 ' + width, async ({ page }, info) => {
    let p = g.addItem(seed(), 'sack_1').nextState;
    p = g.addItem(p, 'healing_pill', 3).nextState;
    await page.setViewportSize({ width, height: 800 });
    await enterWithPlayer(page, p);
    await navigateTo(page, '纳戒');
    await page.getByRole('button', { name: /^道具/ }).click();
    await btn(page, '查看一品芥子袋').click();
    await page.getByRole('button', { name: /使用芥子袋/ }).click();
    await expect.poll(async () => g.inventoryCapacity(await settledPlayer(page))).toBe(40);
    await page.getByRole('button', { name: /^丹药/ }).first().click();
    await btn(page, '查看' + g.getItemConfig('healing_pill')!.name).click();
    await btn(page, '销毁').click();
    const dialog = page.getByRole('dialog', { name: '销毁物品' });
    await dialog.getByRole('button', { name: '取消' }).click();
    await expect(dialog).toBeHidden();
    expect(g.countUnlockedItem(await settledPlayer(page), 'healing_pill')).toBe(3);
    await btn(page, '销毁').click();
    await dialog.getByRole('spinbutton').fill('2');
    await page.screenshot({ path: info.outputPath('discard.png') });
    await btn(page, '确认销毁').click();
    await expect.poll(async () => g.countUnlockedItem(await settledPlayer(page), 'healing_pill')).toBe(1);
  });
  test('芥子袋和属性丹内视 ' + width, async ({ page }, info) => {
    const p = seed();
    p.forging!.bagsUsed = { sack_1: 3 };
    p.alchemy = { ...g.freshAlchemy(), used: { alchemy_foundation_health: 7 } };
    await page.setViewportSize({ width, height: 800 });
    await enterWithPlayer(page, p);
    await navigateTo(page, '内视');
    await btn(page, '丹器详情').click();
    const ledger = page.getByRole('dialog', { name: '丹器详情' });
    await expect(ledger).toContainText('纳戒共 44 格');
    await expect(ledger).toContainText('可用 13');
    await page.screenshot({ path: info.outputPath('ledger.png') });
    await ledger.getByRole('button', { name: '三品' }).click();
    await expect(ledger).toContainText('元婴');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for(const width of [375,1280])test('批量扩容用令 '+width,async({page},info)=>{
  let p=g.addItem(seed(),'sack_1',3).nextState;
  p=g.addItem(p,'retreat_30m',3).nextState;
  await page.setViewportSize({width,height:width===375?667:800});
  await enterWithPlayer(page,p);
  await navigateTo(page,'纳戒');
  await page.getByRole('button',{name:/^道具/}).click();
  await btn(page,'查看一品芥子袋').click();
  await btn(page,'最多 3').click();
  await page.screenshot({path:info.outputPath('bag.png')});
  await page.getByRole('button',{name:/使用芥子袋/}).click();
  await expect.poll(async()=>g.inventoryCapacity(await settledPlayer(page))).toBe(44);
  await btn(page,'查看半小时闭关令').click();
  await expect(page.locator('.inventory-detail')).toContainText('今日剩余 10 枚');
  await btn(page,'增加数量').click();
  await page.screenshot({path:info.outputPath('token.png')});
  await btn(page,'使用闭关令').click();
  await expect.poll(async()=>g.retreatTokensLeft(await settledPlayer(page))).toBe(8);
});
