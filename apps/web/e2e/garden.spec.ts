import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
for (const width of [375, 430, 1280])
  test('药圃场景 ' + width, async ({ page }, info) => {
    const now = 1800000000000;
    const p = g.enableManualTribulation(
      g.migrateQiEconomyV2(
        g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
        now,
        true,
      ),
    );
    p.realm.realmId = 'yuanying';
    p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
    p.qiV2!.rootTested = true;
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    p.estate = {
      ...g.getEstate(p),
      rank: 2,
      paid: 2250,
      placedAt: p.age,
      planted: true,
      puppet: g.getPuppet(p),
    };
    const a = g.getGarden(p);
    p.estate.garden = a;
    a.active = 'wisdom';
    a.chosen = true;
    a.trees.wisdom = { age: g.treeAgeMs(5900), fruitMs: g.HOUR * 18 };
    for (const id of Object.keys(g.goods)) a.stock[id] = 4;
    (['sunflower', 'violet', 'wind', 'lingzhi', 'sage', null] as const).forEach((crop, i) => {
      a.plots[i] = {
        crop,
        elapsed: crop ? g.cropTime(crop) * (i % 3 === 1 ? 0.5 : 1) : 0,
        fed: false,
        repeat: false,
        fertilize: false,
      };
    });
    await page.setViewportSize({ width, height: width === 375 ? 667 : width === 430 ? 932 : 800 });
    await enterWithPlayer(page, p);
    await navigateTo(page, '洞府');
    await page.locator(width === 430 ? '.estate-anchor' : '.estate-goal').click();
    const snap = async (name: string) => {
      await page.locator('.garden-scene').waitFor({ state: 'visible', timeout: 5000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [...document.querySelectorAll<HTMLImageElement>('.garden-scene img,.garden-sheet img')].map(
            (x) => x.decode(),
          ),
        );
      });
      await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
      expect(
        await page
          .locator('dialog[open]')
          .evaluateAll((ds) => ds.every((d) => d.scrollWidth <= d.clientWidth + 1)),
      ).toBe(true);
    };
    const click = (name: string) =>
      page.getByRole('button', { name, exact: true }).click({ timeout: 5000 });
    const back = () => page.keyboard.press('Escape');
    await snap('garden');
    expect(await page.locator('.gr-field').count()).toBe(width > 760 ? 6 : 3);
    await click('药藏');
    await snap('stock');
    await click('仙植所出');
    await snap('fruit');
    await click('香茶');
    await expect(page.locator('.gr-store-sheet')).toContainText('百炼香');
    await back();
    await click('傀儡');
    await snap('keeper');
    await back();
    await click('开田');
    await snap('open');
    await back();
    await click('上一片药田');
    if (width <= 760) await click('上一片药田');
    await page.locator('.gr-tree').click();
    await snap('tree');
    await back();
    await click('洗髓灵池');
    await snap('spring');
    await click('入池沐浴');
    await expect(page.locator('.gr-bath-sheet h3')).toContainText('1 / 30');
    await back();
    await click('松风茶亭');
    await snap('tea');
    const tea=page.locator('.gr-tea-sheet');
    const frame=()=>tea.locator('.gr-picks button,.gr-primary,.gr-secondary').evaluateAll(els=>els.map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height];
    }));
    const before=await frame();
    for(const i of [2,5,4,1,3,0]){
      await tea.locator('.gr-picks button').nth(i).click();
      expect(await frame()).toEqual(before);
    }
    await click('燃香');
    await expect(page.locator('.gr-tea-sheet')).toContainText('自动续香');
    expect(await frame()).toEqual(before);
    await back();
    await click('一键采收 · 3');
    await expect(page.locator('.gr-terrace')).toContainText('播种');
    await click('药田1 播种');
    await snap('seeds');
    await back();
    await click('下一片药田');
    if (width <= 760) await click('下一片药田');
    await expect(page.locator('.gr-terrace')).toContainText('仙田');
    await snap('immortal');
    const end = await settledPlayer(page);
    expect(end.estate?.garden?.baths[2].jade).toBe(1);
    expect(end.estate?.garden?.incense?.id).toBe('focus');
    expect(end.estate?.garden?.stock.sunflower).toBe(5);
  });
