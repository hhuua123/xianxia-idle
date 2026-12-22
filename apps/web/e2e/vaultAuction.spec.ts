import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;

function player() {
  const now = Date.now();
  const p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'foundation';
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.resources.spiritStone = g.unitsToMicros(5000);
  return p;
}

const samples = [
  ['装备', 'gift_sword'],
  ['丹药', 'pojing_pill_2', '破境'],
  ['功法', 'book_gf_common_origin'],
  ['秘法', 'mifa_sun_1', '修为'],
  ['图纸', 'plan_sack_1', '芥子袋'],
  ['灵兽', 'pet_blood_wolf_drop', '精血'],
  ['材料', 'lingcao_2', '炼丹'],
  ['道具', 'sack_1', '芥子袋'],
] as const;

for (const width of [375, 1280]) {
  test.describe('纳戒与让拍 ' + width, () => {
    test.use({ viewport: { width, height: width === 375 ? 667 : 800 } });
    test('八类可直达，用途筛选不串类', async ({ page }, info) => {
      let p = player();
      for (const id of [
        ...samples.map(([, id]) => id),
        'alchemy_qi_pet',
        'forge_weapon_core',
        'mifa_moon_1',
        'retreat_1h',
        'healing_pill',
      ]) {
        p = g.addItem(p, id).nextState;
      }
      await enterWithPlayer(page, p);
      await navigateTo(page, '纳戒');
      const tabs = page.getByRole('navigation', { name: '纳戒分类' });
      await expect(tabs.getByRole('button')).toHaveCount(8);
      await tabs
        .locator('img')
        .evaluateAll((images) => Promise.all(images.map((img) => (img as HTMLImageElement).decode())));
      expect(
        await tabs.evaluate(
          (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
        ),
      ).toBe(true);
      for (const [name, id, purpose] of samples) {
        const tab = tabs.getByRole('button', { name: new RegExp('^' + name) });
        await tab.click();
        await expect(tab).toHaveAttribute('aria-pressed', 'true');
        const row = page.getByRole('button', { name: '查看' + g.getItemConfig(id)!.name, exact: true });
        await expect(row).toBeVisible();
        if (name === '灵兽') {
          await page
            .locator('.inventory-row img')
            .evaluateAll((images) =>
              Promise.all(images.map((img) => (img as HTMLImageElement).decode())),
            );
          await page.screenshot({ path: info.outputPath('vault.png') });
        }
        if (purpose) {
          const quick = page.getByRole('navigation', { name: '藏物用途' });
          await expect(quick.getByRole('button', { name: '全部', exact: true })).toHaveAttribute(
            'aria-pressed',
            'true',
          );
          await quick.getByRole('button', { name: purpose, exact: true }).click();
          await expect(page.locator('.inventory-row')).toHaveCount(1);
          await expect(row).toBeVisible();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    });
    test('蜃天幻瞳的关注估价、一口价和实际扣款一致', async ({page}, info) => {
      const p=player();
      p.realm.realmId='jindan';
      p.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
      p.spiritEyes=g.spiritPoolState(p);
      p.spiritEyes.levels.auction=4;
      await enterWithPlayer(page,p);
      await navigateTo(page,'坊市');
      const click=(name:string)=>page.getByRole('button',{name,exact:true}).click({timeout:6000});
      await click('拍卖会');
      await click('查看今日拍单');
      const row=page.locator('.auc-lot').first();
      await expect(row).toBeVisible();
      const before=await settledPlayer(page);
      const l=before.estate!.auction!.lots[0];
      const buy=Math.floor(l.step*15*.8), label=buy.toLocaleString('zh-CN');
      await expect(row).toContainText('一口价'+label);
      await row.getByRole('button',{name:/^关注/}).click();
      await expect(page.locator('.auc')).toContainText('关注估价 '+label);
      await click('入席 · 第 1 件');
      await expect(page.locator('.auc-bar .auc-mirage')).toContainText('蜃天幻瞳 −20%');
      await expect(page.locator('.auc-pay')).toContainText('举牌 '+Math.floor(l.step*12*.8).toLocaleString('zh-CN'));
      await expect(page.locator('.auc-pay s')).toHaveText((l.step*15).toLocaleString('zh-CN'));
      await expect(page.locator('.auc-pay bdi')).toHaveText(label);
      await expect(page.locator('.auc-gold')).toBeInViewport({ratio:1});
      await page.screenshot({path:info.outputPath('mirage.png')});
      await click('一口价拍得 '+label);
      await click('确认拍得');
      await expect(page.locator('.auc-pay h3')).toContainText('落槌成交 · '+label);
      const after=await settledPlayer(page);
      expect(after.estate!.auction!.lots[0].paid).toBe(buy);
      expect(before.resources.spiritStone-after.resources.spiritStone).toBe(g.unitsToMicros(buy));
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    });
    test('让拍一次只结算一件，直接展示下一件，最后返回拍单', async ({ page }, info) => {
      const p = player();
      await enterWithPlayer(page, p);
      await navigateTo(page, '坊市');
      const click = (name: string) =>
        page.getByRole('button', { name, exact: true }).click({ timeout: 6000 });
      await click('拍卖会');
      await click('查看今日拍单');
      await click('入席 · 第 1 件');
      const initial = await settledPlayer(page);
      const lots = initial.estate!.auction!.lots;
      expect(lots.length).toBeGreaterThanOrEqual(3);
      for (const [i, lot] of lots.entries()) {
        await expect(page.locator('.auc-bar').last()).toContainText(
          '第 ' + (i + 1) + ' / ' + lots.length + ' 件',
        );
        await expect(page.locator('.auc-show h3')).toContainText(g.auctionName(lot, initial));
        if (i === 1) await page.screenshot({ path: info.outputPath('next.png') });
        await click('让拍');
      }
      await expect(page.locator('.auc-lot').first()).toBeVisible();
      const after = await settledPlayer(page);
      expect(after.estate!.auction!.lots.map((l) => l.status)).toEqual(lots.map(() => 'passed'));
      expect(after.resources.spiritStone).toBe(initial.resources.spiritStone);
    });
  });
}

test('让拍等候回执，贵宾增拍接珍品专拍，再进入首件普通拍品', async ({ page }) => {
  const p = g.joinSect(player(), 'qingyun').nextState;
  p.sect.reputation = p.reputation = 5020;
  await enterWithPlayer(page, p);
  await navigateTo(page, '坊市');
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click({ timeout: 6000 });
  await click('拍卖会');
  await click('查看今日拍单');
  await page.locator('.auc-lot').filter({ hasText: '贵宾增拍' }).getByRole('button').first().click();
  const stage = page.locator('.auc-bar').last();
  await expect(stage).toContainText('贵宾增拍');

  let resume!: () => void;
  const hold = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route('**/api/sync/gongfa-v1', async (route) => {
    if (route.request().postData()?.includes('"skip"')) await hold;
    await route.continue();
  });
  try {
    await click('让拍');
    await expect(page.getByRole('button', { name: '让拍', exact: true })).toBeDisabled();
    await expect(stage).toContainText('贵宾增拍');
  } finally {
    resume();
  }
  await expect(stage).toContainText('珍品专拍');
  await click('让拍');
  await expect(stage).toContainText('第 1 /');
  const book = (await settledPlayer(page)).estate!.auction!;
  expect(book.vip!.status).toBe('passed');
  expect(book.rare!.status).toBe('passed');
  expect(book.lots[0].status).toBe('open');
});
