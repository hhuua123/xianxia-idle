import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { E2E_RNG_SEED, enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;

function fixture(now = Date.now()) {
  let p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'jindan';
  p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.mapProgress.realms.qingshilin = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(now / 1000)));
  p.resources.spiritStone = g.unitsToMicros(5000);
  for (const id of ['disciple_recruit_blue', 'disciple_marrow', 'disciple_jade', 'lingcao_1'])
    p = g.addItem(p, id, 20).nextState;
  expect(g.validPlayerSaveState(p)).toBe(true);
  return p;
}
for (const width of [375, 1280])
  test('山门纳徒、传功与出战 ' + width, async ({ page }, info) => {
    test.setTimeout(55000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await enterWithPlayer(page, fixture(), { rngSeed: E2E_RNG_SEED });
    await navigateTo(page, '道友');
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 6000 });
    const snap = async (name: string) => {
      await page
        .locator('.dt-shell img')
        .evaluateAll((nodes) => Promise.all(nodes.map((n) => (n as HTMLImageElement).decode())));
      await page.waitForTimeout(200);
      await page.screenshot({ path: info.outputPath(name + '.png') });
      expect
        .soft(
          await page.locator('.dt-shell').evaluate((el) => ({
            fits:
              el.getBoundingClientRect().bottom <= innerHeight + 1 &&
              document.documentElement.scrollWidth <= innerWidth,
            overflow: [...el.querySelectorAll('.dt-unit,.dt-hall,.dt-body,.dt-duel,.dt-recruit,.dt-results')]
              .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
              .map((e) => e.className),
          })),
        )
        .toEqual({ fits: true, overflow: [] });
    };
    await click('修真道徒');
    await snap('recruit');
    await click('十招');
    const reveal = page.getByRole('dialog', { name: '纳徒结果' });
    await expect(reveal).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath('omen.png') });
    await expect(reveal.locator('.rd-cards li[data-shown]').nth(3)).toBeVisible();
    await page.screenshot({ path: info.outputPath('deal.png') });
    await expect(reveal.locator('.rd-cards li[data-shown]')).toHaveCount(10, { timeout: 15000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: info.outputPath('reveal.png') });
    const joined = (await settledPlayer(page)).disciples!.units.map((u) => u.name);
    await expect(reveal.locator('li[data-kind=disciple] b')).toHaveText(joined);
    await expect(reveal.locator('.rd-box')).toBeInViewport({ ratio: 1 });
    await expect(reveal.locator('.rd-accept button')).toBeInViewport({ ratio: 1 });
    await reveal.locator('.rd-accept button').click();
    await expect(reveal).toHaveCount(0);
    // 单招点击可跳过演出，跳过只展开卡片，不会直接关掉结果。
    await click('单招');
    await reveal.click({ position: { x: 8, y: 8 } });
    await expect(reveal.locator('.rd-cards li[data-shown]')).toHaveCount(1);
    await page.waitForTimeout(600);
    await page.screenshot({ path: info.outputPath('single.png') });
    await page.keyboard.press('Escape');
    await expect(reveal).toHaveCount(0);
    await click('奖励与概率');
    await expect(page.getByRole('dialog', { name: '奖励与概率' })).toContainText('上品道徒10.0%');
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath('odds.png') });
    await click('关闭');
    expect((await settledPlayer(page)).disciples?.units.length).toBeGreaterThan(0);
    await click('门下名册');
    await snap('roster');
    const top = await page.locator('.dt-body').boundingBox();
    await click('淬资质');
    await settledPlayer(page);
    await click('赐名');
    await page.getByLabel('道徒道号').fill('听雨真人');
    await click('记入门籍');
    expect((await settledPlayer(page)).disciples?.units[0].title).toBe('听雨真人');
    await click('赏赐');
    await click('赐予道徒');
    expect((await settledPlayer(page)).disciples?.units[0].gifts).toBe(1);
    await click('师缘');
    await click('逐出师门');
    await snap('story');
    await click('作罢');
    await click('驻守');
    expect(await page.locator('.dt-body').boundingBox()).toEqual(top);
    await click('派往驻守');
    expect((await settledPlayer(page)).disciples?.units[0].station).toBe('qingshilin');
    await expect(page.locator('.dt-body')).toContainText(/下轮 (10分0秒|9分\d+秒)/);
    await snap('station');
    await click('召回');
    await settledPlayer(page);
    await click('道徒大比');
    await snap('seats');
    await page.getByRole('button', { name: /^出战 \d/ }).click({ timeout: 5000 });
    expect((await settledPlayer(page)).disciples?.teams.length).toBe(1);
    await snap('results');
    expect(errors).toEqual([]);
  });

for (const width of [375, 1280])
  test('执法堂与坊市 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    let p = fixture();
    const now = Date.now();
    p = g.executeDisciples(
      p,
      { type: 'recruit', tier: 'blue', count: 10 },
      0,
      p.stamina.lastResetDayKey,
      { keyLow: 22, keyHigh: 5 },
      now,
    ).nextState;
    await enterWithPlayer(page, p);
    await navigateTo(page, '宗门');
    await page.getByRole('navigation', { name: '宗门建筑' }).getByRole('button', { name: '执法堂' }).click();
    await page.getByRole('button', { name: '道徒出战' }).click({ timeout: 4500 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath('sect.png') });
    await expect(page.locator('.dt-sect .seal-gold')).toBeInViewport();
    await page.goto('/');
    await navigateTo(page, '洞府');
    await page.getByRole('button', { name: '洞府来客' }).click({ timeout: 4500 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: info.outputPath('visit.png') });
    await page.locator('.dt-visit').getByRole('button', { name: '收下' }).click({ timeout: 4500 });
    expect((await settledPlayer(page)).disciples?.visitor).toBe(0);
    await page.goto('/');
    await navigateTo(page, '坊市');
    await page.getByRole('button', { name: '商盟大门' }).click({ timeout: 4500 });
    await page.screenshot({ path: info.outputPath('street.png') });
    const shop = page.locator('.daily-map-shop');
    await shop.getByLabel('地图扫荡令购买数量', { exact: true }).fill('2', { timeout: 4000 });
    const before = await settledPlayer(page);
    await shop.getByRole('button', { name: '购买地图扫荡令', exact: true }).click();
    const after = await settledPlayer(page);
    expect(g.countUnlockedItem(after, 'map_token')).toBe(g.countUnlockedItem(before, 'map_token') + 2);
    expect(after.resources.spiritStone).toBe(before.resources.spiritStone - g.unitsToMicros(20));
  });

for (const width of [375, 1280])
  test('满员、驻守收取与双组大比 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    const now = Date.now() - g.DISCIPLE_RULES.roundMs * 3;
    const day = g.getMapDayKey(Math.floor(now / 1000));
    let p = fixture(now);
    p = g.addItem(p, 'disciple_recruit_blue', 60).nextState;
    for (let serial = 0; serial < 6; serial++)
      p = g.executeDisciples(
        p,
        { type: 'recruit', tier: 'blue', count: 10 },
        serial,
        day,
        { keyLow: serial, keyHigh: 99 },
        now,
      ).nextState;
    const all = p.disciples!.units;
    expect(all).toHaveLength(6);
    for (const u of all) Object.assign(u, { level: 59, root: 4, apt: 70 });
    all[0].title = '紫霞浩然剑道真人';
    p = g.executeDisciples(
      p,
      { type: 'station', id: 1, realmId: 'qingshilin' },
      6,
      day,
      { keyLow: 2, keyHigh: 99 },
      now,
    ).nextState;
    await enterWithPlayer(page, p);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 5000 });
    await navigateTo(page, '道友');
    await click('修真道徒');
    await click('驻守');
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await page.waitForTimeout(250);
    await page.screenshot({ path: info.outputPath('full.png') });
    await page.getByRole('button', { name: /待收 3 / }).click({ timeout: 5000 });
    await expect(page.getByRole('dialog', { name: '驻守所得' })).toContainText('灵石');
    await click('关闭');
    await click('收取所得');
    const after = await settledPlayer(page);
    expect(after.disciples?.units[0].pending).toBe(0);
    await click('道徒大比');
    for (const group of ['炼气组', '筑基组']) {
      await click(group);
      await click('门内');
      await click('出战 3 / 3');
      const result = (await settledPlayer(page)).disciples!.teams.at(-1)!;
      expect(result.results.length).toBe(3);
      await page.screenshot({ path: info.outputPath(group + '.png') });
      expect(
        await page.locator('.dt-duel').evaluate((el) => el.scrollHeight - el.clientHeight),
      ).toBeLessThanOrEqual(1);
      const qualified = result.results.filter((r) => r.rank <= g.DISCIPLE_QUALIFICATION).length;
      if (qualified) {
        await click('川国');
        await click('出战 ' + qualified + ' / 3');
        expect((await settledPlayer(page)).disciples!.teams.at(-1)!.scope).toBe('chuanguo');
      }
    }
  });
