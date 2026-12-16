import { chooseGameOption } from './gameSelect';
import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo, inspectAtlasNode } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
function fixture() {
  const now = Date.now();
  let p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'foundation';
  p.lifespan.base = 600;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(now / 1000)));
  p.reputation = p.sect.reputation = 5020;
  p.resources.spiritStone = g.unitsToMicros(5000);
  expect(g.validPlayerSaveState(p)).toBe(true);
  return p;
}
for (const width of [375, 1280]) {
  test('声望、来客及拍卖求购 ' + width, async ({ page }, info) => {
    test.setTimeout(60000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    const p = fixture();
    await enterWithPlayer(page, p);
    const click = (name: string) =>
      page.getByRole('button', { name, exact: true }).click({ timeout: 6500 });
    const snap = async (name: string) => {
      await page
        .locator('dialog[open] img,.rn-door img')
        .evaluateAll((els) => Promise.all(els.map((el) => (el as HTMLImageElement).decode())));
      await page.screenshot({ path: info.outputPath(name + '.png') });
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [
              ...document.querySelectorAll(
                'dialog[open],.rn-list,.rn-banner,.rn-line,.rn-tabs,.rn-cave-actions,.rn-vip,.rn-request',
              ),
            ].every((el) => el.scrollWidth <= el.clientWidth + 1),
        ),
      ).toBe(true);
    };
    await snap('lobby');
    await click('声望详情');
    await expect(page.locator('.rn-banner')).toContainText('名满天下');
    await expect(page.locator('.rn-line[aria-current]')).toBeInViewport();
    await snap('renown');
    await click('如何扬名');
    await expect(page.locator('.rn-list')).toContainText('宗门大比');
    await click('佩戴称号');
    await expect.poll(async () => (await settledPlayer(page)).equippedTitleId).toBe('名满天下');
    await page.keyboard.press('Escape');
    await navigateTo(page, '洞府');
    await snap('cave');
    await click('洞府来客');
    await snap('door');
    await click('拆阅拜帖');
    await expect(page.locator('.rn-parlour')).toBeVisible();
    await snap('guests');
    await click('奉茶');
    await expect(page.locator('.rn-signed')).toContainText('声望 +5');
    await expect.poll(async () => g.waitingGuests(await settledPlayer(page))).toBe(2);
    await page.keyboard.press('Escape');
    await navigateTo(page, '坊市');
    await click('拍卖会');
    await click('查看今日拍单');
    await expect(page.locator('.rn-auction')).toContainText('明日上拍');
    await page.locator('.rn-vip summary').click();
    await chooseGameOption(page.getByRole('combobox', { name: '求购品类', exact: true }), '灵材');
    await chooseGameOption(page.getByRole('combobox', { name: '指定拍品', exact: true }), 'lingcao_2');
    await snap('auction');
    await click('登记求购');
    await expect
      .poll(async () => (await settledPlayer(page)).estate?.auction?.request)
      .toEqual({ kind: '灵材', id: 'lingcao_2' });
    await page.locator('.rn-vip summary').click();
    const rare = (await settledPlayer(page)).estate!.auction!.rare!;
    await page.locator('.auc-lot').filter({ hasText: '珍品专拍' }).getByRole('button').first().click();
    await click('一口价拍得 ' + g.directPrice(rare).toLocaleString('zh-CN'));
    await click('确认拍得');
    await expect(page.locator('.auc-pay')).toContainText('落槌成交');
    expect((await settledPlayer(page)).resources.spiritStone).toBe(
      g.unitsToMicros(5000 - g.directPrice(rare)),
    );
    await page.reload();
    await navigateTo(page, '洞府');
    await click('洞府来客');
    await expect(page.locator('.rn-guest')).toContainText('待回 2 封');
    expect((await settledPlayer(page)).reputation).toBe(p.reputation + 5);
    expect(errors).toEqual([]);
  });
}
test('零声望新档可查下一阶，无法提前接待', async ({ page }) => {
  const p = fixture();
  p.reputation = p.sect.reputation = 0;
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, p);
  await page.getByRole('button', { name: '声望详情' }).click();
  await expect(page.locator('.rn-banner')).toContainText('还差 100 声望');
  await expect(page.getByRole('button', { name: '佩戴称号' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await navigateTo(page, '洞府');
  await page.getByRole('button', { name: '洞府来客' }).click();
  await expect(page.locator('.rn-guest')).toContainText('声望满 300');
  await expect(page.getByRole('button', { name: '拆阅拜帖' })).toHaveCount(0);
});
test('四封拜帖，登门问剑有战报，婉拒须确认，不重复发奖', async ({ page }, info) => {
  const p = g.advanceSectDay(fixture(), Math.floor(Date.now() / 1000));
  p.reputation = p.sect.reputation = 10000;
  p.estate = {
    ...g.getEstate(p),
    visitors: {
      day: p.sect.dayIndex,
      grade: 2,
      entries: [{ id: 'challenger' }, { id: 'healer' }, { id: 'refugee' }, { id: 'wanderer' }],
    },
  };
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, p);
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click({ timeout: 6000 });
  await navigateTo(page, '洞府');
  await click('洞府来客');
  await expect(page.locator('.rn-tabs button')).toHaveCount(4);
  await page.locator('.rn-guest img').evaluate((el) => (el as HTMLImageElement).decode());
  await page.screenshot({ path: info.outputPath('four.png') });
  await click('应战切磋');
  const battle = page.getByRole('dialog', { name: '洞府问剑' });
  await expect(battle).toBeVisible();
  await expect(battle).toContainText('登门问剑');
  await battle.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.locator('.rn-signed')).toContainText('声望 +');
  await click('下一封拜帖');
  await click('婉拒来客');
  expect(g.waitingGuests(await settledPlayer(page))).toBe(3);
  await click('确认婉拒');
  await expect(page.locator('.rn-signed')).toContainText('已婉拒');
  await click('下一封拜帖');
  await click('安置救济');
  await expect(page.locator('.rn-signed')).toContainText('声望 +20');
  await click('下一封拜帖');
  await click('收下薄礼');
  await expect(page.locator('.rn-signed')).toContainText('二品灵草');
  const q = await settledPlayer(page);
  expect(g.waitingGuests(q)).toBe(0);
  expect(q.reputation).toBe(g.todayGuests(q)?.entries[0].receipt?.won ? 10035 : 10022);
  expect(g.countUnlockedItem(q, 'lingcao_2')).toBe(g.countUnlockedItem(p, 'lingcao_2') + 2);
});
for (const width of [375, 1280])
  test('声望跨阶 · 青石林首胜并读档 ' + width, async ({ page }) => {
    const p = fixture();
    p.realm.realmId = 'yuanying';
    p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
    p.mapProgress.currentMapNodeId = 'qingshilin';
    p.mapProgress.realms.qingshilin.exploration = 29;
    p.mapProgress.realms.qingshilin.claimedMilestones = [10, 20];
    p.reputation = p.sect.reputation = 290;
    await page.setViewportSize({ width, height: 800 });
    await enterWithPlayer(page, p);
    await navigateTo(page, '地图');
    await inspectAtlasNode(page, '青石林');
    await page.getByRole('button', { name: /^(进入|继续)山中历练$/ }).click({ timeout: 4000 });
    await expect(page.locator('.journey-gate')).toContainText('首胜声望 +10');
    await page.getByRole('button', { name: /挑战守关 Boss/ }).click();
    await expect.poll(async () => (await settledPlayer(page)).reputation).toBe(300);
    await page.reload();
    await navigateTo(page, '洞府');
    await expect(page.locator('.rn-door b')).toHaveText('1');
    expect((await settledPlayer(page)).sect.reputation).toBe(300);
  });
