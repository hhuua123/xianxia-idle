import { cloudActionSeed, E2E_RNG_SEED, enterWithPlayer, storePlayer } from './accountHelpers';
import { navigateTo, inspectAtlasNode as inspectMapNode } from './lobbyHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState, ExpeditionPath } from '@xianxia/shared';
const shared = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const {
  createInitialPlayerState,
  getRealmConfig,
  applyDailyStaminaReset,
  getMapDayKey,
  getDailyWanderer,
  getMudRoomConfig,
  exploreSecretRealm,
  getExpeditionPaths,
  getSecretRealmConfig,
  getSecretEncounter,
  getExpeditionStep,
  getExpeditionGuardian,
  isExpeditionChainDue,
  unitsToMicros,
  clonePlayerState,
  addItem,
  countUnlockedItem,
} = shared;
// 建号固定 E2E_RNG_SEED：建号后的第 1 个云端动作（开荒选路）使用此种子，可提前推算结果。
const devSeed = cloudActionSeed({ rngSeed: E2E_RNG_SEED, nonce: '0' }, 1);
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).last();
const main = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
async function openExpedition(page: Page) {
  const entry = page.getByRole('button', { name: /^(进入|继续)山中历练$/ });
  if (await entry.count()) await entry.click();
}
async function inspectAtlasNode(page: Page, name: string, locked = false) {
  const itinerary = page.getByRole('dialog',{name:/行程笺$/});
  if(await itinerary.isVisible())await itinerary.getByRole('button',{name:'关闭',exact:true}).click();
  await inspectMapNode(page, name, locked);
  await openExpedition(page);
}
async function saved(page: Page): Promise<PlayerState> {
  return storePlayer(page);
}
function ready() {
  const p = applyDailyStaminaReset(
    createInitialPlayerState(),
    getMapDayKey(Math.floor(Date.now() / 1000)),
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  p.resources.spiritStone = unitsToMicros(10000);
  return p;
}
/** 青石林要求炼气：炼气以上会气势碾压免战、不出战报。要看真实战报用炼气九层（可胜守关）。 */
function fighter() {
  const p = ready();
  p.realm.realmId = 'qi';
  p.realm.periodIndex = 0;
  p.realm.layer = 9;
  p.lifespan.base = getRealmConfig('qi').baseLifespan;
  return p;
}
const PATH_NAMES: Record<ExpeditionPath, string> = {
  stoneCreek:'灵石涧', lostCache:'遗宝窟', mistMarsh:'迷雾泽', sealedShrine:'封灵祠', beastKing:'兽王穴', swordArray:'古剑阵',
  beastDen: '妖兽巢', herbSlope: '灵草坡', perilous: '险地', encounter: '奇遇', rest: '歇脚处',
};
/** 找到某 nonce 下能触发指定结果的路口；返回存档与要点的路口按钮名。 */
function withKind(p: PlayerState, kind: string) {
  for (let nonce = 0; nonce < 100; nonce++) {
    const next = clonePlayerState(p);
    next.mapProgress.actionNonce = nonce;
    next.mapProgress.currentMapNodeId = 'qingshilin';
    const paths = getExpeditionPaths(next, 'qingshilin')!;
    for (const [index, path] of paths.entries()) {
      const r = exploreSecretRealm(next, 'qingshilin', devSeed, index);
      const due = path === 'encounter' && isExpeditionChainDue(next, 'qingshilin', getExpeditionStep(next, 'qingshilin')!.step);
      if (r.ok && r.detail.kind === kind) return { state: next, index, label: `选择${due ? '奇遇·续' : PATH_NAMES[path]}` };
    }
  }
  throw new Error('kind missing');
}
async function seed(page: Page, p: PlayerState) {
  p.mapProgress.lessons=[...shared.GUIDE_MODULES];
  await enterWithPlayer(page, p, { rngSeed: E2E_RNG_SEED });
}
async function openMap(page: Page) {
  await page.goto('/');
  await navigateTo(page, '大地图');
}
async function closeBattle(page: Page) {
  await button(page, '跳过直达结算').click();
  await expect(page.locator('.battle-settlement')).toBeVisible();
  await page.locator('.battle-modal[open]').getByRole('button',{name:'关闭',exact:true}).click();
  await expect(page.locator('.battle-modal[open]')).toHaveCount(0);
}
for (const width of [375, 1280]) {
  test(`舆图坐标、锁态、问鼎碑与宗门志 ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = shared.testSpiritRoots(createInitialPlayerState(),7,19).nextState;
    p.realm.realmId = 'mortal';
    p.lifespan.base = 80;
    p.sect.sectRelations.qingyun = 'hostile';
    await seed(page, p);
    await openMap(page);
    await expect(page.locator('.atlas-node')).toHaveCount(12);
    expect(await page.locator('.atlas-segment').count()).toBe(3);
    await inspectAtlasNode(page, '青石林', true);
    await expect(button(page,'查看青石林 · 未解锁')).toHaveAttribute('aria-pressed','true');
    await expect(button(page, '前往此处')).toHaveCount(0);
    expect((await saved(page)).mapProgress.currentMapNodeId).toBe('tianchuan_city');
    await expect(button(page, '查看白羽山 · 未解锁')).toHaveCount(0);
    for (const dark of [false, true]) {
      await page.evaluate(
        (value) => document.documentElement.classList.toggle('dark', value),
        dark,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({
        path: `/private/tmp/xianxia-t49-atlas-${width}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
    }
    await inspectAtlasNode(page, '问鼎碑');
    await button(page, '进入问鼎碑').click();
    await expect(page.getByText(/请修炼至筑基.*再来/).first()).toBeVisible();
    await expect(page.locator('.trial-sanctuary-top')).toHaveCount(0);
    await expect(page.locator('.atlas-shell .game-back')).toHaveCount(1);
    await inspectAtlasNode(page, '青云剑宗');
    await expect(button(page, '去拜入宗门')).toBeDisabled();
    await button(page, '查看宗门详情').click();
    const dossier = page.getByRole('dialog', { name: '宗门志 · 青云剑宗' });
    await expect(
      dossier.getByRole('heading', { name: '宗门志 · 青云剑宗' }),
    ).toBeInViewport();
    await expect(dossier).toContainText('沈照云');
    await expect(dossier).toContainText('飞剑');
    await dossier.getByRole('button', { name: '关闭' }).click();
    // 天川主城保留十关入门战。
    await inspectAtlasNode(page, '天川主城');
    await expect(button(page, '进入天川主城')).toBeVisible();
    await expect(button(page, '内视')).toHaveCount(0);
  });
  test(`Boss守关、最终宝箱、扫荡5次和全部、刷新防重领 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let p = ready();
    p.mapProgress.realms.qingshilin.exploration = 29;
    p = addItem(p, 'map_token', 60).nextState;
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    expect((await saved(page)).mapProgress.currentMapNodeId).toBe('tianchuan_city');
    await button(page, '前往此处').click();
    await openExpedition(page);
    // 元婴远胜青石林守关 Boss，气势碾压免战，直接破关（无战报）。
    await button(page, '挑战守关 Boss · 1 精力').click();
    await expect.poll(async () => (await saved(page)).mapProgress.realms.qingshilin.bossDefeated).toBe(true);
    await expect(page.getByText('山路已通 · 白羽山')).toBeVisible();
    expect((await saved(page)).mapProgress.currentMapNodeId).toBe('qingshilin');
    await button(page, '领取100%宝箱').click();
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    // 三段已破：收起历练弹窗，回到舆图面板扫荡。
    await button(page, '返回山河舆图').click();
    await expect(page.locator('.expedition-dialog')).toHaveCount(0);
    const stamina = (await saved(page)).stamina.current;
    await expect(page.locator('.atlas-itinerary .atlas-bonus')).toBeVisible();
    await expect(page.locator('.atlas-itinerary .atlas-bonus')).toContainText('第 10 次');
    await button(page, '扫荡 ×5').click();
    const loot = page.getByRole('dialog', { name: '历练所得' });
    await expect(loot).toContainText('扫荡 5 次 · 消耗地图扫荡令 5 枚 · 精力 5 点');
    await expect(loot.locator('.sweep-loot-stones strong')).toHaveText(/^\+[\d,]+$/);
    await loot.getByRole('button', { name: '收入行囊' }).click();
    await expect(loot).toBeHidden();
    await button(page, '扫荡 · 全部').click();
    await expect(loot).toContainText('扫荡 45 次');
    // 同物合并：每个物品只出现一行，数量与存档一致。
    const names = await loot.locator('.sweep-loot-group li').allTextContents();
    expect(new Set(names.map((n) => n.replace(/×\d+$/, ''))).size).toBe(names.length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await loot.getByRole('button', { name: '收入行囊' }).click();
    const swept = await saved(page);
    expect(swept.stamina.current).toBe(stamina - 50);
    expect(countUnlockedItem(swept, 'map_token')).toBe(10);
    expect(swept.mapProgress.dailySweepsByRealm?.qingshilin).toBe(50);
    // 通关后只剩扫荡，不再显示开荒路口。
    await expect(page.getByRole('region', { name: '开荒' })).toHaveCount(0);
    if (width === 375) await page.getByRole('dialog',{name:'青石林 · 行程笺'}).getByRole('button',{name:'关闭'}).click();
    await button(page, '启程').click();
    await expect.poll(async () => (await saved(page)).mapProgress.currentMapNodeId).toBe('baiyushan');
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    expect((await saved(page)).mapProgress.realms.qingshilin.claimedMilestones).toEqual([30]);
  });
  test(`秘境二选一刷新保留、阶段宝箱与奖励入戒 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const base = ready();
    base.mapProgress.realms.qingshilin.exploration = 18;
    base.mapProgress.realms.qingshilin.chain = { step: 0, closed: true };
    const { state: p, index, label } = withKind(base, 'encounter');
    const expected = exploreSecretRealm(p, 'qingshilin', devSeed, index),
      pending = expected.nextState.mapProgress.pendingSecretEncounter!,
      enc = getSecretEncounter('qingshilin', pending.encounterId)!.encounter;
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    await button(page, label).click();
    await expect(page.getByRole('dialog', { name: enc.title })).toBeVisible();
    await page.getByRole('dialog',{name:enc.title}).getByRole('button',{name:'关闭',exact:true}).click();
    await expect(button(page, '迎战段末精英 · 1 精力')).toBeDisabled();
    await page.reload();
    await navigateTo(page,'大地图');
    await expect(page.getByRole('dialog', { name: enc.title })).toBeVisible();
    await page.getByRole('button',{name:new RegExp('^'+enc.choices[0].label)}).click();
    expect((await saved(page)).mapProgress.pendingSecretEncounter).toBeNull();
    if(!await page.locator(".expedition-dialog").isVisible())await inspectAtlasNode(page,"青石林");
    // 第 20 步为段末精英；元婴碾压免战，胜后解锁第二只宝箱。
    await expect(button(page, '领取67%宝箱')).toBeDisabled();
    await button(page, '迎战段末精英 · 1 精力').click();
    await expect.poll(async () => (await saved(page)).mapProgress.realms.qingshilin.exploration).toBe(20);
    await button(page, '领取67%宝箱').click();
    await expect(button(page, '领取67%宝箱')).toBeDisabled();
  });
  test(`叛门执法弟子截杀复用战报，额外声望与灵石真实保存 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const base = ready();
    base.sect.sectRelations.qingyun = 'hostile';
    const { state: p, label } = withKind(base, 'ambush');
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    await button(page, label).click();
    await expect(page.getByRole('dialog', { name: '执法弟子截杀' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: '执法弟子截杀' })).toContainText(
      '青云剑宗执法弟子',
    );
    await closeBattle(page);
    const after = await saved(page);
    expect(after.sect.reputation).toBe(p.sect.reputation + 5);
    expect(after.resources.spiritStone).toBeGreaterThan(p.resources.spiritStone);
    await page.reload();
    await expect.poll(async () => (await saved(page)).resources.spiritStone).toBe(after.resources.spiritStone);
  });
}

test('长卷始终铺满视口高度，滚轮不缩放，节点上拖动不误选，且可定位当前位置', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seed(page, ready());
  await openMap(page);
  await inspectAtlasNode(page, '青石林');
  await button(page, '定位当前').click();
  const world = page.locator('.atlas-world');
  const camera = () => world.evaluate((el) => getComputedStyle(el).transform);
  const city = page.getByRole('button', { name: '查看天川主城', exact: true });
  const bounds = (await city.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  const initial = await camera();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 110, y - 30, { steps: 6 });
  await page.mouse.up();
  await expect.poll(camera).not.toBe(initial);
  await expect(button(page,'查看青石林')).toHaveAttribute('aria-pressed','true');
  await expect(city).toHaveAttribute('aria-current', 'location');
  const panned = await camera();
  await page.mouse.wheel(0, -225);
  const transform = await camera();
  expect(transform).toBe(panned);
  await expect(button(page, '放大地图')).toHaveCount(0);
  await expect(button(page, '缩小地图')).toHaveCount(0);
  await expect(button(page, '全图')).toHaveCount(0);
  await expect(world.locator('[data-node-id="cuiweihantan"]')).toHaveCount(0);
  await expect(world.locator('.atlas-fog')).toBeVisible();
  const fillsViewport = () =>
    world.evaluate(
      (el) =>
        Math.abs(
          el.getBoundingClientRect().height -
            el.parentElement!.getBoundingClientRect().height,
        ) < 1,
    );
  await expect.poll(fillsViewport).toBe(true);
  await page.setViewportSize({ width: 1280, height: 660 });
  await expect.poll(fillsViewport).toBe(true);
  await button(page, '定位当前').click();
  await expect(city).toBeInViewport();
});

test('375px 触屏从节点起滑只平移长卷，行程笺仍保持原选中地点', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 375, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await seed(page, ready());
    await openMap(page);
    await inspectMapNode(page, '青石林');
    await page.getByRole('dialog',{name:/行程笺/}).getByRole('button',{name:'关闭',exact:true}).click();
    await button(page, '定位当前').click();
    const bounds = (await page.locator('[data-node-id="tianchuan_city"]').boundingBox())!;
    const x = Math.round(bounds.x + bounds.width / 2);
    const y = Math.round(bounds.y + bounds.height / 2);
    const world = page.locator('.atlas-world');
    const camera = () => world.evaluate((el) => getComputedStyle(el).transform);
    const initial = await camera();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x - 75, y: y - 12 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(camera).not.toBe(initial);
    await expect(button(page,'查看青石林')).toHaveAttribute('aria-pressed','true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  } finally {
    await context.close();
  }
});

for(const width of [375,1280])test('宗门节点拜师、本宗返回和客访不设坊市 '+width, async ({ page },info) => {
  await page.setViewportSize({ width, height: 800 });
  const closeItinerary=async()=>{
    const itinerary=page.getByRole('dialog',{name:/ · 行程笺$/});
    if(await itinerary.isVisible())await itinerary.getByRole('button',{name:'关闭',exact:true}).click();
  };
  const state = ready();
  state.sect.sectRelations.badao = 'hostile';
  await seed(page, state);
  await openMap(page);
  const badges = page.locator('.atlas-node[data-kind="sect"] img');
  await expect(badges).toHaveCount(6);
  await expect(page.locator('.atlas-node[data-node-id="qingyun"]')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await inspectAtlasNode(page, '青云剑宗');
  await expect(page.getByText('山门见闻', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('sect.png') });
  await button(page, '查看宗门详情').click();
  const dossier = page.getByRole('dialog', { name: '宗门志 · 青云剑宗' });
  await expect(dossier.getByRole('heading', { name: '宗门志 · 青云剑宗' })).toBeFocused();
  await expect(dossier).toContainText('镇派秘法');
  await expect(dossier).toContainText('传功长老');
  await expect(dossier.getByRole('button', { name: '关闭' })).toBeInViewport();
  await page.screenshot({ path: info.outputPath('dossier.png') });
  await page.keyboard.press('Escape');
  await button(page, '去拜入宗门').click();
  await expect(button(page, '回到宗门')).toBeVisible();
  expect((await saved(page)).sect.currentSectId).toBe('qingyun');
  await closeItinerary();
  await inspectAtlasNode(page, '霸刀门');
  await button(page, '前往拜访').click();
  const visit=page.getByRole('dialog',{name:'霸刀门 · 客访'});
  await expect(visit).toContainText('叛门敌视');
  await expect(visit).not.toContainText('坊市');
  await expect(visit.getByRole('button',{name:/购买/})).toHaveCount(0);
  await page.screenshot({path:info.outputPath('visit.png')});
  await button(page,'查阅宗门志').click();
  await expect(page.getByRole('dialog',{name:'宗门志 · 霸刀门'})).toBeVisible();
  await page.keyboard.press('Escape');
  await closeItinerary();
  await inspectAtlasNode(page,'御灵谷');
  await button(page, '前往拜访').click();
  const neutral=page.getByRole('dialog',{name:/御灵谷 · 客访/});
  await expect(neutral).toBeVisible();
  await expect(neutral).not.toContainText('坊市');
  await page.keyboard.press('Escape');
  await closeItinerary();
  await inspectAtlasNode(page, '青云剑宗');
  await button(page, '回到宗门').click();
  await expect(page.getByRole('heading', { name: '青云剑宗', exact: true })).toBeVisible();
});

test('当日剩余扫荡次数少于扫荡令时，扫荡全部只补到 50 次并保留余下扫荡令', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  let state = ready();
  state.mapProgress.currentMapNodeId = 'qingshilin';
  state.mapProgress.dailySweepsByRealm = { qingshilin: 48 };
  state.mapProgress.visitedRealmIds = ['qingshilin'];
  state.mapProgress.realms.qingshilin = {
    exploration: 30,
    bossDefeated: true,
    claimedMilestones: [],
  };
  state = addItem(state, 'map_token', 10).nextState;
  await seed(page, state);
  await openMap(page);
  const marker = page.locator('[data-node-id="qingshilin"]');
  await expect(marker).toContainText('历练 48/50');
  await inspectMapNode(page,'青石林');
  await expect(page.locator('.atlas-itinerary')).toContainText('今日 48 / 50 次');
  await expect(page.locator('.atlas-itinerary .atlas-bonus')).toContainText('第 50 次');
  await expect(page.locator('.atlas-summary')).toContainText('1/11');
  await expect(page.locator('.atlas-itinerary')).toContainText('地图扫荡令 10 枚');
  await expect(button(page, '扫荡 ×5')).toBeDisabled();
  await button(page, '扫荡 · 全部').click();
  await page.getByRole('dialog', { name: '历练所得' }).getByRole('button', { name: '收入行囊' }).click();
  await expect(marker).toContainText('历练 50/50');
  const after = await saved(page);
  expect(after.mapProgress.dailySweepsByRealm?.qingshilin).toBe(50);
  expect(countUnlockedItem(after, 'map_token')).toBe(8);
  for (const id of ['yaogu_1','yaodan_1'])
    expect(countUnlockedItem(after,id)).toBeGreaterThan(countUnlockedItem(state,id));
  expect(after.stamina.current).toBe(state.stamina.current - 2);
  await openMap(page);
  await inspectMapNode(page,'青石林');
  await expect(page.locator('.atlas-itinerary')).toContainText('今日 50 / 50 次');
});

for (const width of [375, 1280])
  test(`三段开荒面板：进度、状态、路口、段末关卡与回城 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.realm.realmId = 'qi';
    p.realm.periodIndex = 1;
    p.lifespan.base = getRealmConfig('qi').baseLifespan;
    p.mapProgress.currentMapNodeId = 'qingshilin';
    p.mapProgress.realms.qingshilin.exploration = 14;
    p.mapProgress.realms.qingshilin.claimedMilestones = [10];
    p.mapProgress.realms.qingshilin.restSteps = [15,24];
    p.mapProgress.realms.qingshilin.condition = { healthBp: 5200, spiritBp: 7300 };
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page,'青石林');
    const track = page.locator('.expedition-dialog').getByRole('group', { name: '三段开荒进度' });
    await expect(track).toContainText('外围已破');
    await expect(track).toContainText('腹地4/10');
    const panel = page.locator('.expedition-dialog');
    await expect(panel).toContainText('第 15 步');
    await expect(panel.getByRole('progressbar', { name: '气血' })).toHaveAttribute('aria-valuenow', '52');
    const cards = panel.getByRole('group', { name: '择路' }).getByRole('button');
    await expect(cards).toHaveCount(3);
    await expect(panel.getByRole('button',{name:'选择歇脚处'})).toBeVisible();
    for (const box of await cards.evaluateAll((els) => els.map((el) => ({ w: el.clientWidth, sw: el.scrollWidth }))))
      expect(box.sw).toBeLessThanOrEqual(box.w);
    const assertChestClear = async () => {
      const chestBottom = await panel.locator('.journey-milestones').evaluate(el => el.getBoundingClientRect().bottom);
      const tops = await cards.evaluateAll(els => els.map(el => el.getBoundingClientRect().top));
      expect(Math.min(...tops)).toBeGreaterThanOrEqual(chestBottom + 8);
    };
    await assertChestClear();
    if (width === 1280) {
      await page.setViewportSize({ width, height: 720 });
      await assertChestClear();
      await page.setViewportSize({ width, height: 900 });
    }
    for (const dark of [false, true]) {
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value), dark);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await panel.scrollIntoViewIfNeeded();
      await page.locator('.expedition-dialog').screenshot({
        path: `/private/tmp/claude-501/s/206394816381/scratchpad/e3-paths-${width}-${dark ? 'dark' : 'light'}.png`,
      });
    }
    await page.evaluate(() => document.documentElement.classList.toggle('dark', false));
    await panel.getByRole('button', { name: /本次收获/ }).click();
    const ledger = page.getByRole('dialog', { name: '本次历练 · 收获簿' });
    await expect(ledger).toContainText('行囊尚空');
    await ledger.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(panel).toBeVisible();
    // 歇脚后再回城：退回段首 10，状态回满，按钮消失。
    await panel.getByRole('button',{name:'选择歇脚处'}).click();
    await expect(panel.getByRole('button',{name:'选择歇脚处'})).toHaveCount(0);
    await expect(panel.getByRole('progressbar', { name: '气血' })).toHaveAttribute('aria-valuenow', '100');
    await button(page, '重新开始').click();
    await page.getByRole('dialog', {name: '重新开始本段？', exact: true}).getByRole('button', {name: '确认重新开始', exact: true}).click();
    expect((await saved(page)).mapProgress.realms.qingshilin).toMatchObject({ exploration: 10 });
    await expect(button(page, '重新开始')).toBeDisabled();
  });

for (const width of [375, 1280])
  test(`段末关卡卡片：精英与守关、残血提示 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.mapProgress.currentMapNodeId = 'qingshilin';
    p.mapProgress.realms.qingshilin.exploration = 19;
    p.mapProgress.realms.qingshilin.claimedMilestones = [10];
    p.mapProgress.realms.qingshilin.condition = { healthBp: 6400, spiritBp: 9000 };
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    const panel = page.locator('.expedition-dialog');
    await expect(panel).toContainText(`段末精英 · ${getExpeditionGuardian(p, 'qingshilin')!.leader.name}`);
    await expect(panel).toContainText('可重新开始本段恢复状态，但本段进度需重打');
    for (const dark of [false, true]) {
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value), dark);
      await panel.scrollIntoViewIfNeeded();
      await page.locator('.expedition-dialog').screenshot({
        path: `/private/tmp/claude-501/s/206394816381/scratchpad/e3-gate-${width}-${dark ? 'dark' : 'light'}.png`,
      });
    }
    // 元婴远胜青石林精英，触发气势碾压免战，直接破关（无战报）。
    await button(page, '迎战段末精英 · 1 精力').click();
    await expect(page.locator('.expedition-dialog').getByRole('group', { name: '三段开荒进度' })).toContainText('腹地已破');
    await expect(panel.getByRole('progressbar', { name: '气血' })).toHaveAttribute('aria-valuenow', '100');
  });

for (const width of [375, 1280])
  test(`奇遇链：续接路口、节次、代价标注与付不起禁用 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.mapProgress.currentMapNodeId = 'qingshilin';
    // 段末前最后一个路口必出未完成的本段奇遇链。
    p.mapProgress.realms.qingshilin.exploration = 18;
    p.mapProgress.realms.qingshilin.claimedMilestones = [10];
    p.mapProgress.realms.qingshilin.chain = { step: 1 };
    p.mapProgress.realms.qingshilin.condition = { healthBp: 1800, spiritBp: 9000 };
    const chain = getSecretRealmConfig('qingshilin')!.chain, node = chain.nodes[1];
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    const card = page.getByRole('region', { name: '开荒' }).getByRole('button', { name: '选择奇遇·续' });
    await expect(card).toBeVisible();
    await card.click();
    const dialog = page.getByRole('dialog', { name: node.title });
    await expect(dialog).toContainText(`奇遇链 · ${chain.title}`);
    await expect(dialog.getByRole('img', { name: '第 2 节，共 3 节' })).toBeVisible();
    const advance = dialog.getByRole('button', { name: new RegExp(`^${node.choices.find((c) => c.advance)!.label}`) });
    await expect(advance).toContainText('耗气血 20%');
    await expect(advance).toContainText('气血不足');
    await expect(advance).toBeDisabled();
    for (const dark of [false, true]) {
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value), dark);
      await dialog.screenshot({
        path: `/private/tmp/claude-501/s/206394816381/scratchpad/e4-chain-${width}-${dark ? 'dark' : 'light'}.png`,
      });
    }
    await page.evaluate(() => document.documentElement.classList.toggle('dark', false));
    await dialog.getByRole('button', { name: node.choices.find((c) => !c.advance)!.label, exact: true }).click();
    const end = page.getByRole('dialog', { name: '了结奇遇链' });
    await expect(end).toContainText('无法再续此链');
    await expect(end.getByRole('button', { name: '确认了结' })).toBeDisabled();
    await end.getByRole('button', { name: '确认了结' }).click();
    await expect(dialog).toBeHidden();
    expect((await saved(page)).mapProgress.realms.qingshilin.chain).toEqual({ step: 1, closed: true });
  });

for (const width of [375, 1280]) {
  test(`E5 完整开荒0→30、三段奇遇链、宝箱与刷新 ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const initial = ready();
    initial.mapProgress.currentMapNodeId = 'qingshilin';
    await seed(page, initial);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    for (let step = 1; step <= 30; step++) {
      const before = await saved(page);
      const paths = getExpeditionPaths(before, 'qingshilin');
      if (paths) {
        // 调息（歇脚处）只回复状态、不推进步数，开荒时不选。
        const path = (['encounter', 'herbSlope', 'stoneCreek', 'beastDen', 'lostCache', 'mistMarsh', 'sealedShrine', 'perilous', 'beastKing', 'swordArray'] as const).find(p => paths.includes(p))!;
        const due = path === 'encounter' && isExpeditionChainDue(before, 'qingshilin', step);
        await button(page, `选择${due ? '奇遇·续' : PATH_NAMES[path]}`).click();
      } else {
        await button(page, step === 30 ? '挑战守关 Boss · 1 精力' : '迎战段末精英 · 1 精力').click();
      }
      await expect.poll(async () => (await saved(page)).mapProgress.realms.qingshilin.exploration).toBe(step);
      if (await button(page, '跳过直达结算').count()) await closeBattle(page);
      const pending = (await saved(page)).mapProgress.pendingSecretEncounter;
      if (pending) {
        const found = getSecretEncounter(pending.realmId, pending.encounterId)!;
        const choice = found.encounter.choices.find(c => c.advance) ?? found.encounter.choices[0];
        const dialog = page.getByRole('dialog', { name: found.encounter.title });
        await dialog.getByRole('button', { name: new RegExp(`^${choice.label}`) }).click();
        await expect(dialog).toBeHidden();
      }
      const after = await saved(page);
      expect(after.stamina.current).toBe(before.stamina.current - 1);
      expect(after.mapProgress.dailyRunsByRealm.qingshilin).toBe(step);
      if ([10, 20, 30].includes(step)) {
        expect(after.mapProgress.realms.qingshilin.condition).toBeUndefined();
        const chest = button(page, `领取${Math.round(step / 30 * 100)}%宝箱`);
        await chest.click();
        await expect(chest).toBeDisabled();
        for (const dark of [false, true]) {
          await page.evaluate(d => document.documentElement.classList.toggle('dark', d), dark);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
          await page.screenshot({ path: `/private/tmp/expedition-e5/route-${step}-${width}-${dark ? 'dark' : 'light'}.png`, fullPage: true });
        }
        await page.reload();
        await navigateTo(page,'大地图');
        await inspectAtlasNode(page, '青石林');
        await expect(chest).toBeDisabled();
      }
    }
    const complete = await saved(page);
    expect(complete.mapProgress.realms.qingshilin).toMatchObject({
      exploration: 30, bossDefeated: true, claimedMilestones: [10, 20, 30], chain: { step: 3 },
    });
    await expect(page.getByRole('region', { name: '开荒' })).toHaveCount(0);
    await expect(button(page, '扫荡 · 全部')).toBeDisabled();
    // TODO(cloud-only): 原「模拟跨日」后一键历练 ×5 的断言依赖已删除的本地调试器，需服务端测试时钟后再恢复。
    expect(errors).toEqual([]);
  });
}

test('山中历练独立弹窗：Escape 与关闭只收起界面，不消耗精力或撤退', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const p = ready();
  p.mapProgress.currentMapNodeId = 'qingshilin';
  p.mapProgress.realms.qingshilin.exploration = 3;
  await seed(page, p);
  await openMap(page);
  await inspectAtlasNode(page, '青石林');
  const before = await saved(page);
  await expect(page.locator('.expedition-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.expedition-dialog')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '地图子页' })).toBeVisible();
  await openExpedition(page);
  await button(page, '收起历练').click();
  const after = await saved(page);
  expect(after.mapProgress).toEqual(before.mapProgress);
  expect(after.stamina).toEqual(before.stamina);
  await expect(page.getByRole('group', { name: '择路' })).toHaveCount(0);
});

test('副本地标区分当前所在、已通关与十一处独立绘景', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const p = ready();
  p.realm.realmId = 'yuanying';
  p.realm.periodIndex = 0;
  p.realm.layer = 10;
  p.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  for (const r of shared.SECRET_REALMS) p.mapProgress.realms[r.id] = { exploration: 30, bossDefeated: true, claimedMilestones: [] };
  p.mapProgress.currentMapNodeId = 'baiyushan';
  await seed(page, p);
  await openMap(page);
  const current = page.locator('.atlas-node[data-node-id="baiyushan"]');
  await expect(current).toHaveAttribute('aria-current', 'location');
  await expect(current).toContainText('当前所在');
  await expect(current).toContainText('已通关');
  await expect(page.locator('.atlas-cleared')).toHaveCount(11);
  const art = page.locator('.atlas-node .atlas-landmark');
  await expect(art).toHaveCount(11);
  const positions = await art.evaluateAll(els => els.map(el => getComputedStyle(el).backgroundPosition));
  expect(new Set(positions).size).toBe(11);
  expect((await page.request.get('/assets/ui/realm_landmarks_v1.png')).ok()).toBe(true);
  await page.screenshot({ path: '/private/tmp/atlas-landmarks-1280.png' });
});

for (const width of [375,1280]) test(`九路轮换素材与明暗布局 ${width}px`, async ({browser}) => {
  const p=ready();
  p.mapProgress.currentMapNodeId='qingshilin';
  p.mapProgress.realms.qingshilin.exploration=5;
  p.mapProgress.realms.qingshilin.chain={step:0,closed:true};
  const seen=new Set<string>();
  for(let n=0;n<200 && seen.size<9;n++) {
    p.mapProgress.actionNonce=n;
    const paths=getExpeditionPaths(p,'qingshilin')!;
    const fresh=paths.filter(x=>x!=='encounter' && !seen.has(x));
    if(!fresh.length) continue;
    const page = await browser.newPage({viewport:{width,height:900}});
    await seed(page,p); await openMap(page); await inspectAtlasNode(page,'青石林');
    const panel=page.locator('.expedition-dialog');
    for(const path of fresh) {
      const card=panel.getByRole('button',{name:`选择${PATH_NAMES[path]}`,exact:true});
      await expect(card).toBeVisible();
      expect(await card.evaluate(el=>getComputedStyle(el).backgroundImage)).toContain('expedition_routes_v2.png');
      seen.add(path);
    }
    for(const dark of [false,true]) {
      await page.evaluate(d=>document.documentElement.classList.toggle('dark',d),dark);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      await panel.screenshot({path:`/private/tmp/routes-v2-${width}-${n}-${dark?'dark':'light'}.png`});
    }
    expect((await page.request.get('/assets/ui/expedition_routes_v2.png')).status()).toBe(200);
    await page.close();
  }
  expect(seen.size).toBe(9);
});

for(const [width,height] of [[375,667],[390,844],[1280,720],[1920,1080]]) test(`历练弹窗单屏 ${width}x${height}`,async({browser})=>{
  for(const exploration of [3,9,29]) {
    const page=await browser.newPage({viewport:{width,height}});
    const p=ready();p.mapProgress.currentMapNodeId='qingshilin';
    p.mapProgress.realms.qingshilin.exploration=exploration;
    p.mapProgress.realms.qingshilin.chain={step:0,closed:true};
    await seed(page,p);await openMap(page);await inspectAtlasNode(page,'青石林');
    const dialog=page.locator('.expedition-dialog');
    const box=await dialog.evaluate(el=>({overflow:el.scrollHeight-el.clientHeight,inner:el.querySelector('.scroll-modal-page')!.scrollHeight-el.querySelector('.scroll-modal-page')!.clientHeight,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom}));
    expect(box.overflow).toBeLessThanOrEqual(1);expect(box.inner).toBeLessThanOrEqual(1);
    expect(box.top).toBeGreaterThanOrEqual(0);expect(box.bottom).toBeLessThanOrEqual(height);
    for(const target of await dialog.locator('.journey-footer button,.journey-close,.journey-gate button,.journey-choice').all()) await expect(target).toBeInViewport({ratio:1});
    for(const card of await dialog.locator('.journey-choice').all()) expect(await card.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
    await page.mouse.move(width/2,height/2);await page.mouse.wheel(0,500);
    expect(await dialog.evaluate(el=>el.scrollTop)).toBe(0);
    await dialog.screenshot({path:`/private/tmp/expedition-single-${width}-${exploration}.png`});
    await page.close();
  }
});

async function pauseBeforeSettlement(page: Page) {
  const report = page.locator('.battle-modal[open]');
  await report.getByRole('button', { name: '暂停回放' }).click();
  expect(await page.locator('.floating-text.is-action-notice').allTextContents()).not.toEqual(
    expect.arrayContaining([expect.stringMatching(/已破|奖励已收入|挑战未成|藏物入戒|声望|负伤|气势碾压|奇遇链圆满/)]),
  );
  await expect(report.locator('.battle-settlement, .xl-win, .battle-drops')).toHaveCount(0);
}

for (const width of [375,1280]) test(`秘境战报右侧显示实际已结算掉落，回放不改变余额 ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:width===375?667:720});
  const p=fighter();p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin.exploration=29;
  await seed(page,p);await openMap(page);await inspectAtlasNode(page,'青石林');
  await button(page,'挑战守关 Boss · 1 精力').click();
  const report=page.locator('.battle-modal[open]');
  await expect(report).toBeVisible();
  await pauseBeforeSettlement(page);
  await report.getByRole('button',{name:'跳过直达结算'}).click();
  await expect(report.locator('.battle-settlement')).toContainText('声望 +');
  await expect(report.locator('.xl-night')).toHaveAttribute('src','/assets/battle/scenes/map_qingshilin.webp');
  await expect(report.locator('[data-unit="player"] .xl-portrait img')).toHaveAttribute('src','/assets/npc/npc_youth_m1.webp');
  if(width===375) await report.getByRole('button',{name:/^掉落 ·/}).click();
  const drops=page.getByRole('region',{name:'本次掉落'});
  await expect(drops).toBeVisible();
  const reward=getSecretRealmConfig('qingshilin')!.bossReward;
  await expect(drops).toContainText(`+${reward.spiritStones}`);
  for(const item of reward.items) await expect(drops).toContainText(`×${item.quantity}`);
  const stage=await report.locator('.xl-stage').boundingBox(), box=await drops.boundingBox();
  if(width>=1024) expect(box!.x).toBeGreaterThan(stage!.x+stage!.width);
  expect(await report.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  await expect(drops).toBeInViewport({ratio:1});
  const before=(await saved(page)).resources.spiritStone;
  if(width===375){
    expect(stage!.height).toBeGreaterThan(page.viewportSize()!.height * 0.7);
    await expect(report.locator(".xl-stage")).toBeInViewport({ratio:1});
    await page.getByRole('dialog',{name:'本次掉落'}).getByRole('button',{name:'关闭',exact:true}).click();
  }
  await report.screenshot({path:`/private/tmp/battle-actual-drops-${width}.png`});
  await report.getByRole('button',{name:'关闭',exact:true}).click();
  expect((await saved(page)).resources.spiritStone).toBe(before);
});

for (const width of [375, 1280]) test(`川国图鉴扩池：新首领预告、战报头像与存档 ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 });
  const p = fighter();
  p.mapProgress.currentMapNodeId = 'qingshilin';
  p.mapProgress.realms.qingshilin.exploration = 29;
  p.mapProgress.realms.qingshilin.claimedMilestones = [10, 20];
  while (getExpeditionGuardian(p, 'qingshilin')!.leader.monsterId === 'CGM_048') p.mapProgress.actionNonce++;
  const expected = getExpeditionGuardian(p, 'qingshilin')!.leader;
  await seed(page, p);
  await openMap(page);
  await inspectAtlasNode(page, '青石林');
  await expect(page.locator('.expedition-dialog')).toContainText(`守关 · ${expected.name}`);
  await page.reload();
  await navigateTo(page, '大地图');
  await inspectAtlasNode(page, '青石林');
  await expect(page.locator('.expedition-dialog')).toContainText(`守关 · ${expected.name}`);
  await button(page, '挑战守关 Boss · 1 精力').click();
  // 云端回执战报以首领名为题（「某某战报」）。
  const report = page.locator('.battle-modal[open]');
  await expect(report).toBeVisible();
  await expect(report).toContainText(expected.name);
  const portraits = report.locator(`img[src$="/battle/${expected.monsterId}.webp"]`);
  await expect(portraits.first()).toBeVisible();
  await expect.poll(() => portraits.evaluateAll(images => images.every(img =>
    (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  await report.screenshot({ path: info.outputPath(`chuanguo-bestiary-${width}.png`) });
  await closeBattle(page);
  expect((await saved(page)).mapProgress.realms.qingshilin.bossDefeated).toBe(true);
  await page.reload();
  await expect.poll(async () => (await saved(page)).mapProgress.realms.qingshilin.bossDefeated).toBe(true);
});

for (const width of [375,1280]) test(`每日秘境云端战报只打开一次且逐层返回 ${width}`,async({page}, info)=>{
  await page.setViewportSize({width,height:900});
  await seed(page,ready());
  await openMap(page);
  await button(page,'进入秘境地图').press('Enter');
  await page.getByRole('button',{name:/冰凤岛/}).click();
  await button(page,'挑战第1层').click();
  const report = page.getByRole('dialog',{name:'秘境守关战报'});
  await expect(report.locator('.xl-night')).toHaveAttribute('src','/assets/secret-realms/ice.webp');
  await expect(page.locator('.battle-modal[open]')).toHaveCount(1);
  await pauseBeforeSettlement(page);
  await report.screenshot({path: info.outputPath('paused.png')});
  await report.getByRole('button',{name:width===375?'跳过直达结算':'继续回放'}).click();
  await expect(report.locator('.battle-settlement')).toContainText(/第1层已破|挑战未成/, {timeout: 20000});
  await report.screenshot({path: info.outputPath('settled.png')});
  await report.getByRole('button',{name:'关闭',exact:true}).click();
  const beforeReplay = (await saved(page)).inventory;
  await page.locator('.secret-report').click();
  await pauseBeforeSettlement(page);
  await report.getByRole('button',{name:'跳过直达结算'}).click();
  await expect(report.locator('.battle-settlement')).toHaveCount(1);
  await report.getByRole('button',{name:'关闭',exact:true}).click();
  expect((await saved(page)).inventory).toEqual(beforeReplay);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading',{name:'七境洞天'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page,'进入秘境地图')).toBeVisible();
});

test('地图扫荡全部按可用精力截断，先扣当日再扣储备，精力耗尽后保留剩余令牌', async ({page})=>{
  let p=ready();
  p.mapProgress.currentMapNodeId='qingshilin';
  p.mapProgress.visitedRealmIds=['qingshilin'];
  p.mapProgress.realms.qingshilin={exploration:30,bossDefeated:true,claimedMilestones:[]};
  p=addItem(p,'map_token',10).nextState;
  p.stamina.current=1;
  p.stamina.reserve=2;
  await seed(page,p);
  await openMap(page);
  await inspectMapNode(page,'青石林');
  await expect(button(page,'扫荡 ×5')).toBeDisabled();
  await button(page,'扫荡 · 全部').click();
  const loot=page.getByRole('dialog',{name:'历练所得'});
  await expect(loot).toContainText('扫荡 3 次 · 消耗地图扫荡令 3 枚 · 精力 3 点');
  await loot.getByRole('button',{name:'收入行囊'}).click();
  await expect(button(page,'扫荡 · 全部')).toBeDisabled();
  const after=await saved(page);
  expect(after.stamina).toMatchObject({current:0,reserve:0});
  expect(countUnlockedItem(after,'map_token')).toBe(7);
  expect(after.mapProgress.dailySweepsByRealm?.qingshilin).toBe(3);
});

test('每日秘境失利也要等回放结束才报结果，自动挑战不再续战', async ({page}) => {
  const p = ready();
  p.realm.realmId = 'foundation';
  p.realm.periodIndex = 2;
  p.lifespan.base = getRealmConfig('foundation').baseLifespan;
  p.dailyRealms = {...shared.dailyRealmState(p), cleared: {ice: 5}};
  await seed(page, p);
  await openMap(page);
  await button(page, '进入秘境地图').press('Enter');
  await page.getByRole('button', {name: /冰凤岛/}).click();
  await button(page, '自动挑战').click();
  await pauseBeforeSettlement(page);
  const report = page.getByRole('dialog', {name: '秘境守关战报'});
  await report.getByRole('button', {name: '跳过直达结算'}).click();
  await expect(report.locator('.battle-settlement')).toContainText('挑战未成');
  await report.getByRole('button', {name: '关闭', exact: true}).click();
  await expect(button(page, '挑战第6层')).toBeEnabled();
  expect((await saved(page)).dailyRealms?.cleared.ice).toBe(5);
});

test('普通地图守关响应丢失自动找回同一场，精力和声望只结算一次', async ({page}) => {
  const p = fighter();
  p.mapProgress.currentMapNodeId = 'qingshilin';
  p.mapProgress.realms.qingshilin.exploration = 29;
  await seed(page,p);
  await openMap(page);
  await inspectAtlasNode(page, '青石林');
  const before = await saved(page);
  const requests: string[] = [];
  await page.route('**/api/sync/**', async route => {
    const body = route.request().postDataJSON();
    if (body.actions.at(-1)?.command?.type !== 'explore') return route.continue();
    requests.push(body.qiRequestId);
    const response = await route.fetch();
    if (requests.length === 1) return route.abort();
    return route.fulfill({ response });
  });
  await button(page, '挑战守关 Boss · 1 精力').click();
  const battle = page.locator('.battle-modal[open]');
  await expect(battle).toHaveCount(1, {timeout: 9000});
  await pauseBeforeSettlement(page);
  await battle.getByRole('button', {name:'跳过直达结算'}).click();
  await expect(battle.locator('.battle-settlement')).toContainText('声望 +');
  expect(requests).toHaveLength(2);
  expect(requests[0]).toMatch(/^[0-9a-f]{32}$/);
  expect(requests[1]).toBe(requests[0]);
  const after = await saved(page);
  expect(after.stamina.current + after.stamina.reserve).toBe(before.stamina.current + before.stamina.reserve - 1);
  expect(after.reputation - before.reputation).toBe(shared.RENOWN.bosses[0]);
});
