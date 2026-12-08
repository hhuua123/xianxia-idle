import { navigateTo, inspectAtlasNode } from './lobbyHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
const shared = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const {
  createInitialPlayerState,
  joinSect,
  addItem,
  getRealmConfig,
  unitsToMicros,
  CYCLE_CONFIG,
  TRIAL_CONFIG,
  getWorldCycleStatus,
} = shared;
const main = (p: Page) =>
  p.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true }).filter({ visible: true });
async function nav(p: Page, name: string) {
  await navigateTo(p, name);
}
async function saved(p: Page): Promise<PlayerState> {
  return p.evaluate(
    () => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player,
  );
}
async function seed(page: Page) {
  let p = createInitialPlayerState();
  p.realm.realmId = 'yuanying';
  p.realm.periodIndex = 3;
  for (const progress of Object.values(p.mapProgress.realms)) {
    progress.exploration = 50;
    progress.bossDefeated = true;
  }
  p.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  p.age = 33;
  p.natalArtifact.unlocked = true;
  p.resources.spiritStone = unitsToMicros(50000);
  p = joinSect(p, 'qingyun').nextState;
  p.sect.rank = 4;
  p.trials.sectForbiddenFloor = 5;
  p.trials.wendingMaxFloor = 9;
  await page.addInitScript((player) => {
    if (localStorage.getItem('events-seeded')) return;
    localStorage.setItem('events-seeded', '1');
    localStorage.setItem(
      'xianxia-local-save-v1',
      JSON.stringify({
        schemaVersion: 7,
        player,
        savedAtMs: Date.now(),
        pendingMs: 0,
        devNonce: 1,
      }),
    );
  }, p);
}
async function closeBattle(p: Page) {
  await button(p, '跳过直达结算').click();
  await expect(p.locator('.battle-settlement')).toContainText('胜');
  await button(p, '关闭').click();
}
async function capture(p: Page, width: number, name: string) {
  await expect(p.locator('.floating-text')).toHaveCount(0,{timeout:8000});
  for (const dark of [false, true]) {
    await p.evaluate(
      (value) => document.documentElement.classList.toggle('dark', value),
      dark,
    );
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await p.screenshot({
      path: `/private/tmp/xianxia-t32-${name}-${width}-${dark ? 'dark' : 'light'}.png`,
      fullPage: true,
    });
  }
}
for (const width of [375, 1280]) {
  test(`易宝限购刷新、天象提示与调试轮换 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await button(page, '查看天地天象').click();
    await expect(page.getByRole('dialog', { name: '天地有时' })).toContainText(
      '天川易宝会',
    );
    await button(page, '关闭').click();
    await nav(page, '大地图');
    await inspectAtlasNode(page, '天川主城');
    await button(page, '进入天川主城').click();
    const good = CYCLE_CONFIG.fairItems[0],
      name = shared.getItemConfig(shared.getGongfaSource(good.itemId)!.bookBySect.qingyun)!.name;
    await button(page, `易宝购入${name}`).click();
    await expect(button(page, `易宝购入${name}`)).toBeDisabled();
    const before = await saved(page);
    await page.reload();
    await inspectAtlasNode(page, '天川主城');
    await button(page, '进入天川主城').click();
    expect((await saved(page)).fairPurchases).toEqual(before.fairPurchases);
    await expect(button(page, `易宝购入${name}`)).toBeDisabled();
    await capture(page, width, 'fair');
    await button(page, '天道调试器').click();
    await button(page, '快速跳至下一天象周期').click();
    await button(page, '收起调试器').click();
    expect(getWorldCycleStatus((await saved(page)).age).type).toBe('alchemy_day');
    await expect(button(page, `易宝购入${name}`)).toBeDisabled();
    await expect(page.getByText(/距下一期易宝会/)).toBeVisible();
  });
  test(`禁地荐书、问鼎十层与俸禄、六派论剑、大晋启阵刷新 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await nav(page, '宗门');
    await button(page, '宗门禁地').click();
    await button(page, '挑战宗门禁地第6层').click();
    await closeBattle(page);
    expect((await saved(page)).inventory.some((i) => i.itemId === 'dajin_token')).toBe(
      true,
    );
    await expect(button(page, '挑战宗门禁地第6层')).toBeDisabled();
    await nav(page, '大地图');
    await inspectAtlasNode(page, '问鼎碑');
    await button(page, '进入问鼎碑').click();
    await button(page, '挑战问鼎碑第10层').click();
    await closeBattle(page);
    await page
      .getByRole('button', { name: /^领取问鼎俸禄/ })
      .filter({ visible: true })
      .click();
    await expect(
      page.getByRole('button', { name: /^领取问鼎俸禄/ }).filter({ visible: true }),
    ).toBeDisabled();
    await capture(page, width, 'tower');
    await button(page, '返回舆图').click();
    await inspectAtlasNode(page, '论剑台');
    await button(page, '进入论剑台').click();
    await button(page, '论剑青云剑宗').click();
    await closeBattle(page);
    await expect(button(page, '论剑青云剑宗')).toBeDisabled();
    await expect(
      page.getByText(TRIAL_CONFIG.arena.projections[0].title, { exact: true }),
    ).toBeVisible();
    await capture(page, width, 'arena');
    await button(page, '返回舆图').click();
    await inspectAtlasNode(page, '天川主城');
    await button(page, '进入天川主城').click();
    await button(page, '前往古传送阵遗址').click();
    await button(page, '举行启阵仪式').click();
    await button(page, '确认启阵').click();
    await expect(page.getByRole('dialog', { name: '界路已备' })).toContainText('剑意');
    await button(page, '关闭').click();
    const after = await saved(page);
    expect(after.trials.dajinPortalReady).toBe(true);
    expect(after.worldLayer).toBe('chuanguo');
    await capture(page, width, 'portal');
    await page.reload();
    await inspectAtlasNode(page, '天川主城');
    await button(page, '进入天川主城').click();
    await expect(button(page, '查看大晋篇预告')).toBeVisible();
    expect((await saved(page)).trials).toEqual(after.trials);
  });
}
