import { E2E_RNG_SEED, enterWithPlayer, settledPlayer } from './accountHelpers';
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
  TRIAL_CONFIG,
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
  await p.locator('.battle-modal[open]').getByRole('button', {name:'关闭',exact:true}).click();
  const desk = p.getByRole('dialog', {name: /^(宗门禁地|问鼎碑)$/});
  if (await desk.isVisible()) await desk.getByRole('button', {name:'关闭',exact:true}).click();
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
  test(`天象轮换与大门令符 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    // 新版大厅在窄屏收起天象入口（lobby-v2：.lv2-weather 窄屏隐藏），只在桌面核对。
    if (width >= 1024) {
      await button(page, '查看天地天象').click();
      await expect(page.getByRole('dialog', { name: '天地有时' })).toContainText(
        '丹火吉日',
      );
      await button(page, '关闭').click();
    } else await expect(page.getByRole('button', { name: '查看天地天象', exact: true }).filter({ visible: true })).toHaveCount(0);
    await nav(page, '坊市');
    await expect(button(page,'购买地图扫荡令')).toBeVisible();
    await expect(page.getByText(/易宝会|候会囤货/)).toHaveCount(0);
  });
  // 新版：禁地与问鼎改为独立试炼页（选层后「挑战守关」）；问鼎俸禄已取消；

  test(`禁地荐书、问鼎十层、六派论剑 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await nav(page, '宗门');
    await button(page, '宗门禁地').click();
    await button(page, '进入宗门禁地').click();
    await page.locator('.mf-inner').click();
    await button(page, '第6层待挑战').click();
    await button(page, '挑战守关').click();
    await closeBattle(page,'forbidden_6');
    await expect.poll(async () => (await saved(page)).inventory.some((i) => i.itemId === 'dajin_token')).toBe(true);
    expect((await saved(page)).trials.sectForbiddenFloor).toBe(6);
    await expect(button(page, '第6层已通关')).toBeVisible();
    await button(page, '返回禁地外围').click();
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
    await page.locator('.sword-court nav button').first().click();
    await button(page, '论剑青云剑宗').click();
    await closeBattle(page,'sword_arena_qingyun');
    await expect(button(page, '论剑青云剑宗')).toBeDisabled();
    await expect(
      page.getByText(TRIAL_CONFIG.arena.stages[0].title, { exact: true }),
    ).toBeVisible();
    expect((await saved(page)).unlockedTitleIds).not.toContain(TRIAL_CONFIG.arena.stages[0].title);
    await capture(page, width, 'arena');
    const after = await saved(page);
    await page.reload();
    expect((await saved(page)).trials).toEqual(after.trials);
  });
}

for (const width of [375, 1280]) test(`论剑三境、跨境补战只领首胜 ${width}`, async ({page}) => {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 780 });
  await seed(page);
  await nav(page, '大地图');
  await inspectAtlasNode(page, '论剑台');
  await button(page, '进入论剑台').click();
  const tabs = page.locator('.sword-court nav button');
  await expect(tabs.nth(2)).toHaveAttribute('aria-pressed', 'true');
  for (const i of [1, 0]) {
    await tabs.nth(i).click();
    await expect(page.locator('.sword-honor')).toContainText(TRIAL_CONFIG.arena.stages[i].title);
  }
  await expect(page.locator('.sword-roster img')).toHaveCount(6);
  await page.locator('.sword-hall img').evaluateAll(imgs => Promise.all(imgs.map(img => (img as HTMLImageElement).decode())));
  await page.screenshot({ path:test.info().outputPath('arena.png') });
  expect(await page.locator('.sword-hall').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  const title = TRIAL_CONFIG.arena.stages[0].title;
  for(const [i,projection] of TRIAL_CONFIG.arena.projections.entries()) {
    const name = shared.getSectConfig(projection.sectId)!.name;
    await button(page, '查看'+name+'投影').click();
    await expect(page.locator('.sword-profile')).toContainText(projection.enemy.intro);
    await button(page,'论剑'+name).click();
    await closeBattle(page,'sword_arena_'+projection.sectId);
    await expect(button(page,'论剑'+name)).toBeDisabled();
    const snapshot=await saved(page);
    expect(snapshot.trials.arenaWins?.qi).toHaveLength(i+1);
    expect(snapshot.unlockedTitleIds).not.toContain(title);
  }
  await expect(button(page,'佩戴称号')).toHaveCount(0);
  await expect(page.locator('.sword-honor')).toContainText('跨境补战 · 不授称号');
  await page.reload();
  await nav(page,'大地图'); await inspectAtlasNode(page,'论剑台'); await button(page,'进入论剑台').click();
  await tabs.first().click();
  await expect(button(page,'佩戴称号')).toHaveCount(0);
  await expect(button(page,'论剑青云剑宗')).toBeDisabled();
  await tabs.nth(1).click();
  await expect(button(page,'论剑青云剑宗')).toBeEnabled();
});

for (const width of [375, 1280]) test('论剑同境全胜授称号并可佩戴 '+width, async ({page}) => {
  const p = createInitialPlayerState();
  p.realm.realmId='foundation';
  p.realm.periodIndex=2;
  p.lifespan.base=getRealmConfig('foundation').baseLifespan;
  p.mapProgress.lessons=[...shared.GUIDE_MODULES];
  p.trials.arenaWins={foundation:TRIAL_CONFIG.arena.projections.slice(1).map(r=>r.sectId)};
  p.estate={...shared.getEstate(p),puppet:{...shared.getPuppet(p),drawing:'learned',units:[
    {grade:4,parts:Array(9).fill(40),duty:{kind:'battle'}}]}};
  await page.setViewportSize({width,height:800});
  // Use the same battle roll for both viewport sizes when testing the title reward.
  await enterWithPlayer(page,p,{rngSeed:E2E_RNG_SEED});
  await nav(page,'大地图');
  await inspectAtlasNode(page,'论剑台');
  await button(page,'进入论剑台').click();
  await expect(page.locator('.sword-honor')).toContainText('同境击败六派');
  await button(page,'论剑青云剑宗').click();
  await closeBattle(page,'sword_arena_qingyun');
  await expect.poll(async()=>(await saved(page)).reputation).toBe(p.reputation+TRIAL_CONFIG.arena.stages[1].reputation);
  await button(page,'佩戴称号').click();
  await expect(button(page,'已佩戴')).toBeVisible();
  expect((await saved(page)).equippedTitleId).toBe(TRIAL_CONFIG.arena.stages[1].title);
});

for (const width of [375, 1280]) test('连破论剑：连胜记账，败退本轮首位，刷新保留 ' + width, async ({ page }, info) => {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 780 });
  const p = createInitialPlayerState();
  p.realm.realmId = 'qi';
  p.lifespan.base = getRealmConfig('qi').baseLifespan;
  p.mapProgress.lessons = [...shared.GUIDE_MODULES];
  p.trials.arenaLadder = { qi: { streak: 0, best: 3 } };
  await enterWithPlayer(page, p, { rngSeed: E2E_RNG_SEED });
  const enter = async () => {
    await nav(page, '大地图'); await inspectAtlasNode(page, '论剑台'); await button(page, '进入论剑台').click();
    await page.locator('.sword-modes button').last().click();
  };
  await enter();
  const honor = page.locator('.sword-honor');
  await expect(honor).toContainText('已连破 0 人');
  await expect(page.locator('.sword-profile')).toContainText('首次连破 6 人');
  await page.locator('.sword-hall img').evaluateAll(imgs => Promise.all(imgs.map(img => (img as HTMLImageElement).decode())));
  await page.waitForTimeout(1200); // 切页云雾散尽再截图
  await page.screenshot({ path: info.outputPath('ladder.png') });
  expect(await page.locator('.sword-hall').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const before = await saved(page);
  let wins = 0;
  // 初入练气、没有装备：先能赢，再必然止步。
  for (let i = 0; i < 24; i++) {
    const { streak } = (await saved(page)).trials.arenaLadder!.qi!;
    await button(page, `挑战第${streak + 1}位`).click();
    const dialog = page.locator('.battle-modal[open]');
    await dialog.getByRole('button', { name: '跳过直达结算' }).click();
    await expect(dialog).toContainText(/已连破 \d+ 人|止步第 \d+ 位/);
    if (!i) await page.screenshot({ path: info.outputPath('ladder-result.png') });
    const lost = await dialog.getByText(/止步第/).count();
    await dialog.getByRole('button', { name: /关闭/ }).first().click();
    if (lost) break;
    wins++;
  }
  expect(wins).toBeGreaterThan(0);
  const after = await saved(page);
  expect(after.trials.arenaLadder!.qi).toEqual({ streak: wins - wins % 6, best: Math.max(3, wins) });
  expect(after.stamina.current).toBe(before.stamina.current);
  await page.reload();
  await enter();
  await expect(honor).toContainText('最高纪录 ' + Math.max(3, wins));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('ladder-after.png') });
});
