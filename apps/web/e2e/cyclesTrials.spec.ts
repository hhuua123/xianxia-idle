import { enterWithPlayer, settledPlayer } from './accountHelpers';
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
  // 云端版要等回执落地才算结算完成。
  return settledPlayer(p);
}
async function seed(page: Page) {
  let p = createInitialPlayerState();
  p.realm.realmId = 'yuanying';
  p.realm.periodIndex = 3;
  for (const progress of Object.values(p.mapProgress.realms)) {
    progress.exploration = 30;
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
  // 问鼎碑按日攀登：今日已登九层，下一层就是第十层。
  p.trials.wendingDailyFloor = 9;
  // 日键与服务端每日重置一致，免得读档时把今日层数清零。
  const today = shared.getMapDayKey(Math.floor(Date.now() / 1000));
  p.stamina.lastResetDayKey = today;
  p.trials.wendingDayKey = today;
  p.mapProgress.lessons=[...shared.GUIDE_MODULES];
  await enterWithPlayer(page, p);
}
async function closeBattle(p: Page, file:string) {
  await expect(p.locator('.xl-night')).toHaveAttribute('src',`/assets/battle/scenes/${file}.webp`);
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
    // 新版大厅在窄屏收起天象入口（lobby-v2：.lv2-weather 窄屏隐藏），只在桌面核对。
    if (width >= 1024) {
      await button(page, '查看天地天象').click();
      await expect(page.getByRole('dialog', { name: '天地有时' })).toContainText(
        '天川易宝会',
      );
      await button(page, '关闭').click();
    } else await expect(page.getByRole('button', { name: '查看天地天象', exact: true }).filter({ visible: true })).toHaveCount(0);
    // 天川易宝会移到坊市外苑的「奇物灵兽坊」。
    const openFair = async () => {
      await nav(page, '坊市');
      await page.getByRole('navigation', { name: '外苑地点' }).getByRole('button', { name: /奇物灵兽坊/ }).click();
    };
    await openFair();
    const good = CYCLE_CONFIG.fairItems[0],
      name = shared.getItemConfig(shared.getGongfaSource(good.itemId)!.bookBySect.qingyun)!.name;
    await button(page, `易宝购入${name}`).click();
    await expect(button(page, `易宝购入${name}`)).toBeDisabled();
    const before = await saved(page);
    await page.reload();
    await openFair();
    expect((await saved(page)).fairPurchases).toEqual(before.fairPurchases);
    await expect(button(page, `易宝购入${name}`)).toBeDisabled();
    await capture(page, width, 'fair');
    // TODO(cloud-only): 原「快速跳至下一天象周期」后的易宝会断言依赖已删除的本地调试器，需服务端测试时钟后再恢复。
  });
  // 新版：禁地与问鼎改为独立试炼页（选层后「挑战守关」）；问鼎俸禄已取消；

  test(`禁地荐书、问鼎十层、六派论剑 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await nav(page, '宗门');
    await button(page, '宗门禁地').click();
    await button(page, '进入宗门禁地').click();
    await button(page, '第6层待挑战').click();
    await button(page, '挑战守关').click();
    await closeBattle(page,'forbidden_6');
    await expect.poll(async () => (await saved(page)).inventory.some((i) => i.itemId === 'dajin_token')).toBe(true);
    expect((await saved(page)).trials.sectForbiddenFloor).toBe(6);
    await expect(button(page, '第6层已通关')).toBeVisible();
    await button(page, '返回宗门').click();
    await nav(page, '大地图');
    await inspectAtlasNode(page, '问鼎碑');
    await button(page, '进入问鼎碑').click();
    await button(page, '第10层待挑战').click();
    await button(page, '挑战守关').click();
    await closeBattle(page,'tower');
    await expect.poll(async () => (await saved(page)).trials.wendingMaxFloor).toBe(10);
    await expect(button(page, '第10层今日已通关')).toBeVisible();
    await capture(page, width, 'tower');
    await button(page, '返回山河图').click();
    await inspectAtlasNode(page, '论剑台');
    await button(page, '进入论剑台').click();
    await button(page, '论剑青云剑宗').click();
    await closeBattle(page,'sword_arena_qingyun');
    await expect(button(page, '论剑青云剑宗')).toBeDisabled();
    await expect(
      page.getByText(TRIAL_CONFIG.arena.projections[0].title, { exact: true }),
    ).toBeVisible();
    await capture(page, width, 'arena');
    const after = await saved(page);
    await page.reload();
    expect((await saved(page)).trials).toEqual(after.trials);
  });
}
