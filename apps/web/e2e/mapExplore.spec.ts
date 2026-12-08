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
} = shared;
const devSeed = { keyLow: 0x1a2b3c4d, keyHigh: 0x5e6f7081 };
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).last();
const main = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
async function openExpedition(page: Page) {
  const entry = page.getByRole('button', { name: /^(进入|继续)山中历练$/ });
  if (await entry.count()) await entry.click();
}
async function inspectAtlasNode(page: Page, name: string, locked = false) {
  await inspectMapNode(page, name, locked);
  await openExpedition(page);
}
async function saved(page: Page): Promise<PlayerState> {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player,
  );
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
  await page.addInitScript((player) => {
    if (localStorage.getItem('map-seeded')) return;
    localStorage.setItem('map-seeded', '1');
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
async function openMap(page: Page) {
  await page.goto('/');
  await navigateTo(page, '大地图');
}
async function closeBattle(page: Page) {
  await button(page, '跳过直达结算').click();
  await expect(page.locator('.battle-settlement')).toBeVisible();
  await button(page, '关闭').click();
  const done = button(page, '返回山河舆图');
  if (await done.count()) await done.click();
}
for (const width of [375, 1280]) {
  test(`舆图坐标、锁态、MUD相邻移动、坊市、赔罪、散修与跨日 ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.realm.realmId = 'mortal';
    p.lifespan.base = 80;
    p.sect.sectRelations.qingyun = 'hostile';
    await seed(page, p);
    await openMap(page);
    await expect(page.locator('.atlas-node')).toHaveCount(11);
    expect(await page.locator('.atlas-segment').count()).toBe(3);
    await inspectAtlasNode(page, '青石林', true);
    await expect(page.getByRole('heading', { name: '青石林', exact: true })).toBeVisible();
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
    await expect(
      page.getByRole('heading', { name: '问鼎碑', exact: true }).last(),
    ).toBeVisible();
    await button(page, '返回舆图').click();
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
    await inspectAtlasNode(page, '天川主城');
    await button(page, '进入天川主城').click();
    const cross = page.getByRole('navigation', { name: '天川十字街区' });
    await cross.getByRole('button', { name: '前往百宝坊市', exact: true }).click();
    await expect(
      cross.getByRole('button', { name: '前往古传送阵遗址', exact: true }),
    ).toBeDisabled();
    await button(page, '与百宝掌柜交谈').click();
    await expect(button(page, '购买回春疗伤丹')).toHaveCount(0);
    await button(page, '购买素制头冠').click();
    await expect(page.getByRole('dialog', { name: '百宝坊市' })).toContainText('钱货两讫');
    expect((await saved(page)).inventory.some((i) => i.itemId === 'plain_helm')).toBe(
      true,
    );
    await button(page, '关闭').click();
    await page.reload();
    await inspectAtlasNode(page, '天川主城');
    await button(page, '进入天川主城').click();
    expect((await saved(page)).mapProgress.currentRoomId).toBe('market');
    await cross.getByRole('button', { name: '前往商盟大门', exact: true }).click();
    await button(page, '与商盟掌柜交谈').click();
    await button(page, '赔罪青云剑宗').click();
    expect((await saved(page)).sect.sectRelations.qingyun).toBe('neutral');
    await button(page, '关闭').click();
    const guest = getDailyWanderer(await saved(page))!;
    if (guest.roomId !== 'gate')
      await cross
        .getByRole('button', {
          name: `前往${getMudRoomConfig(guest.roomId)!.name}`,
          exact: true,
        })
        .click();
    await button(page, '交换今日见闻').click();
    await expect(button(page, '今日见闻已叙')).toBeDisabled();
    await page.screenshot({
      path: `/private/tmp/xianxia-t23-city-${width}.png`,
      fullPage: true,
    });
    const old = await saved(page);
    await button(page, '天道调试器').click();
    await page
      .getByRole('button', { name: /^模拟跨日/ })
      .filter({ visible: true })
      .click();
    await button(page, '收起调试器').click();
    const after = await saved(page);
    expect(after.stamina.reserve).toBe(70);
    expect(after.stamina.lastResetDayKey).toBe(old.stamina.lastResetDayKey + 1);
    await page.reload();
    expect((await saved(page)).stamina).toEqual(after.stamina);
    await inspectAtlasNode(page, '天川主城');
    await button(page, '进入天川主城').click();
    if (guest.roomId !== 'gate')
      await cross.getByRole('button', { name: '前往商盟大门', exact: true }).click();
    await cross.getByRole('button', { name: '前往鉴宝阁', exact: true }).click();
    await button(page, '与鉴宝师交谈').click();
    await expect(page.getByRole('region', { name: '纳戒藏物' })).toBeVisible();
    await expect(button(page, '内视')).toHaveCount(0);
  });
  test(`Boss守关、最终宝箱、一键历练5次和全部、刷新防重领 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.mapProgress.realms.qingshilin.exploration = 49;
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    expect((await saved(page)).mapProgress.currentMapNodeId).toBe('tianchuan_city');
    await button(page, '前往此处').click();
    await openExpedition(page);
    await button(page, '挑战守关 Boss · 1 精力').click();
    await expect(page.getByRole('dialog', { name: '守关 Boss' })).toBeVisible();
    await closeBattle(page);
    expect((await saved(page)).mapProgress.realms.qingshilin.bossDefeated).toBe(true);
    await expect(page.getByText('山路已通 · 白羽山')).toBeVisible();
    expect((await saved(page)).mapProgress.currentMapNodeId).toBe('qingshilin');
    await button(page, '领取100%宝箱').click();
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    await button(page, '一键历练 ×5').click();
    const loot = page.getByRole('dialog', { name: '历练所得' });
    await expect(loot).toContainText('历练 5 次 · 耗精力 5');
    await expect(loot.locator('.sweep-loot-stones strong')).toHaveText(/^\+[\d,]+$/);
    expect((await saved(page)).stamina.current).toBe(94);
    await loot.getByRole('button', { name: '收入行囊' }).click();
    await expect(loot).toBeHidden();
    await button(page, '一键历练 · 全部').click();
    await expect(loot).toContainText('历练 44 次');
    // 同物合并：每个物品只出现一行，数量与存档一致。
    const names = await loot.locator('.sweep-loot-group li').allTextContents();
    expect(new Set(names.map((n) => n.replace(/×\d+$/, ''))).size).toBe(names.length);
    await expect(loot.getByRole('region', { name: /^炼丹材料/ })).toBeVisible();
    await page.screenshot({ path: `/private/tmp/xianxia-d5-sweep-${width}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await loot.getByRole('button', { name: '收入行囊' }).click();
    expect((await saved(page)).stamina.current).toBe(50);
    // 通关后只剩一键历练，不再显示开荒路口。
    await expect(page.getByRole('region', { name: '开荒' })).toHaveCount(0);
    await page.screenshot({
      path: `/private/tmp/xianxia-t23-secret-${width}.png`,
      fullPage: true,
    });
    await button(page, '启程').click();
    expect((await saved(page)).mapProgress.currentMapNodeId).toBe('baiyushan');
    await page.reload();
    await inspectAtlasNode(page, '青石林');
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    expect((await saved(page)).mapProgress.realms.qingshilin.claimedMilestones).toEqual([
      50,
    ]);
  });
  test(`秘境二选一刷新保留、阶段宝箱与奖励入戒 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const base = ready();
    base.mapProgress.realms.qingshilin.exploration = 13;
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
    await button(page, '关闭').click();
    await expect(button(page, '迎战段末精英 · 1 精力')).toBeDisabled();
    await page.reload();
    await expect(page.getByRole('dialog', { name: enc.title })).toBeVisible();
    await button(page, enc.choices[0].label).click();
    expect((await saved(page)).mapProgress.pendingSecretEncounter).toBeNull();
    await openExpedition(page);
    // 第 15 步为段末精英，胜后解锁第一只宝箱。
    await expect(button(page, '领取30%宝箱')).toBeDisabled();
    await button(page, '迎战段末精英 · 1 精力').click();
    await expect(page.getByRole('dialog', { name: '段末精英' })).toBeVisible();
    await closeBattle(page);
    await button(page, '领取30%宝箱').click();
    await expect(button(page, '领取30%宝箱')).toBeDisabled();
    expect((await saved(page)).mapProgress.realms.qingshilin.exploration).toBe(15);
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
    expect((await saved(page)).resources.spiritStone).toBe(after.resources.spiritStone);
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
  await expect(page.getByRole('heading', { name: '青石林', exact: true })).toBeVisible();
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
    await inspectAtlasNode(page, '青石林');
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
    await expect(page.getByRole('heading', { name: '青石林', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  } finally {
    await context.close();
  }
});

test('宗门节点透底徽章、在地图拜师、本宗返回和敌对客访真实坊市', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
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
  await page.screenshot({ path: '/private/tmp/xianxia-t49-sect-1440.png' });
  await button(page, '查看宗门详情').click();
  const dossier = page.getByRole('dialog', { name: '宗门志 · 青云剑宗' });
  await expect(dossier.getByRole('heading', { name: '宗门志 · 青云剑宗' })).toBeFocused();
  await expect(dossier).toContainText('镇派秘法');
  await expect(dossier).toContainText('传功长老');
  await expect(dossier.getByRole('button', { name: '关闭' })).toBeInViewport();
  await page.screenshot({ path: '/private/tmp/xianxia-t49-dossier-1440.png' });
  await page.keyboard.press('Escape');
  await button(page, '去拜入宗门').click();
  await expect(button(page, '回到宗门')).toBeVisible();
  expect((await saved(page)).sect.currentSectId).toBe('qingyun');
  await inspectAtlasNode(page, '霸刀门');
  await button(page, '前往拜访').click();
  await expect(page.getByRole('dialog', { name: '霸刀门 · 客访' })).toContainText(
    '原价 ×1.8',
  );
  await button(page, '访问他派坊市').click();
  await expect(page.getByRole('dialog', { name: '霸刀门 · 坊市' })).toContainText(
    '1,800 灵石',
  );
  // 破境丹只出自炼丹，宗门坊市不再售卖突破丹。
  await expect(page.getByRole('button', { name: /^购买.*(筑基丹|破境丹)$/ })).toHaveCount(0);
  await expect(button(page, '购买回春疗伤丹')).toHaveCount(0);
  await button(page, '购买青萝冠').click();
  expect((await saved(page)).resources.spiritStone).toBe(
    state.resources.spiritStone - unitsToMicros(1800),
  );
  await button(page, '关闭').click();
  await inspectAtlasNode(page, '青云剑宗');
  await button(page, '回到宗门').click();
  await expect(page.getByRole('heading', { name: '青云剑宗', exact: true })).toBeVisible();
});

test('当日剩余次数少于精力时，扫荡全部只补到 50 次并保留余下精力', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const state = ready();
  state.mapProgress.currentMapNodeId = 'qingshilin';
  state.mapProgress.dailyRunsByRealm = { qingshilin: 48 };
  state.mapProgress.visitedRealmIds = ['qingshilin'];
  state.mapProgress.realms.qingshilin = {
    exploration: 50,
    bossDefeated: true,
    claimedMilestones: [],
  };
  await seed(page, state);
  await openMap(page);
  const marker = page.locator('[data-node-id="qingshilin"]');
  await expect(marker).toContainText('今日 48/50');
  await expect(page.locator('.atlas-itinerary')).toContainText('今日 48 / 50 次');
  await expect(page.locator('.atlas-summary')).toContainText('1/11');
  await expect(button(page, '一键历练 ×5')).toBeDisabled();
  await button(page, '一键历练 · 全部').click();
  await page.getByRole('dialog', { name: '历练所得' }).getByRole('button', { name: '收入行囊' }).click();
  await expect(marker).toContainText('今日 50/50');
  await expect(page.getByRole('region', { name: '开荒' })).toHaveCount(0);
  expect((await saved(page)).stamina.current).toBe(98);
  await page.reload();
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
    p.mapProgress.realms.qingshilin.exploration = 22;
    p.mapProgress.realms.qingshilin.claimedMilestones = [15];
    p.mapProgress.realms.qingshilin.condition = { healthBp: 5200, spiritBp: 7300 };
    await seed(page, p);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    const track = page.locator('.expedition-dialog').getByRole('group', { name: '三段开荒进度' });
    await expect(track).toContainText('外围已破');
    await expect(track).toContainText('腹地7/15');
    const panel = page.locator('.expedition-dialog');
    await expect(panel).toContainText('第 23 步');
    await expect(panel.getByRole('progressbar', { name: '气血' })).toHaveAttribute('aria-valuenow', '52');
    const cards = panel.getByRole('group', { name: '择路' }).getByRole('button');
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(2)).toHaveAccessibleName('选择歇脚处');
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
    // 歇脚后再回城：退回段首 15，状态回满，按钮消失。
    await cards.nth(2).click();
    await expect(panel.getByRole('progressbar', { name: '气血' })).toHaveAttribute('aria-valuenow', '100');
    await button(page, '重新开始').click();
    await page.getByRole('dialog', {name: '重新开始本段？', exact: true}).getByRole('button', {name: '确认重新开始', exact: true}).click();
    expect((await saved(page)).mapProgress.realms.qingshilin).toMatchObject({ exploration: 15 });
    await expect(button(page, '重新开始')).toBeDisabled();
  });

for (const width of [375, 1280])
  test(`段末关卡卡片：精英与守关、残血提示 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.mapProgress.currentMapNodeId = 'qingshilin';
    p.mapProgress.realms.qingshilin.exploration = 29;
    p.mapProgress.realms.qingshilin.claimedMilestones = [15];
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
    await button(page, '迎战段末精英 · 1 精力').click();
    await closeBattle(page);
    await expect(page.locator('.expedition-dialog').getByRole('group', { name: '三段开荒进度' })).toContainText('腹地已破');
    await expect(panel.getByRole('progressbar', { name: '气血' })).toHaveAttribute('aria-valuenow', '100');
  });

for (const width of [375, 1280])
  test(`奇遇链：续接路口、节次、代价标注与付不起禁用 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.mapProgress.currentMapNodeId = 'qingshilin';
    p.mapProgress.realms.qingshilin.exploration = 20;
    p.mapProgress.realms.qingshilin.claimedMilestones = [15];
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
    await expect(dialog).toBeHidden();
    expect((await saved(page)).mapProgress.realms.qingshilin.chain).toEqual({ step: 1, closed: true });
  });

for (const width of [375, 1280]) {
  test(`E5 完整开荒0→50、三段奇遇链、宝箱、刷新与次日扫荡 ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const initial = ready();
    initial.mapProgress.currentMapNodeId = 'qingshilin';
    await seed(page, initial);
    await openMap(page);
    await inspectAtlasNode(page, '青石林');
    for (let step = 1; step <= 50; step++) {
      const before = await saved(page);
      const paths = getExpeditionPaths(before, 'qingshilin');
      if (paths) {
        const path = (['rest', 'encounter', 'herbSlope', 'stoneCreek', 'beastDen', 'lostCache', 'mistMarsh', 'sealedShrine', 'perilous', 'beastKing', 'swordArray'] as const).find(p => paths.includes(p))!;
        const due = path === 'encounter' && isExpeditionChainDue(before, 'qingshilin', step);
        await button(page, `选择${due ? '奇遇·续' : PATH_NAMES[path]}`).click();
      } else {
        await button(page, step === 50 ? '挑战守关 Boss · 1 精力' : '迎战段末精英 · 1 精力').click();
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
      if ([15, 30, 50].includes(step)) {
        expect(after.mapProgress.realms.qingshilin.condition).toBeUndefined();
        const chest = button(page, `领取${step === 15 ? 30 : step === 30 ? 60 : 100}%宝箱`);
        await chest.click();
        await expect(chest).toBeDisabled();
        for (const dark of [false, true]) {
          await page.evaluate(d => document.documentElement.classList.toggle('dark', d), dark);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
          await page.screenshot({ path: `/private/tmp/expedition-e5/route-${step}-${width}-${dark ? 'dark' : 'light'}.png`, fullPage: true });
        }
        await page.reload();
        await inspectAtlasNode(page, '青石林');
        await expect(chest).toBeDisabled();
      }
    }
    const complete = await saved(page);
    expect(complete.mapProgress.realms.qingshilin).toMatchObject({
      exploration: 50, bossDefeated: true, claimedMilestones: [15, 30, 50], chain: { step: 3 },
    });
    await expect(page.getByRole('region', { name: '开荒' })).toHaveCount(0);
    await expect(button(page, '一键历练 · 全部')).toBeDisabled();
    await page.getByRole('button', { name: '天道调试器', exact: true }).click();
    await page.getByRole('button', { name: /^模拟跨日/ }).click();
    await button(page, '收起调试器').click();
    await button(page, '一键历练 ×5').click();
    const loot = page.getByRole('dialog', { name: '历练所得' });
    await expect(loot).toContainText('历练 5 次');
    await loot.getByRole('button', { name: '收入行囊' }).click();
    expect((await saved(page)).mapProgress.dailyRunsByRealm.qingshilin).toBe(5);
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
  for (const r of shared.SECRET_REALMS) p.mapProgress.realms[r.id] = { exploration: 50, bossDefeated: true, claimedMilestones: [] };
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
  for(const exploration of [5,14,49]) {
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

for (const width of [375,1280]) test(`秘境战报右侧显示实际已结算掉落，回放不改变余额 ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:width===375?667:720});
  const p=ready();p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin.exploration=49;
  await seed(page,p);await openMap(page);await inspectAtlasNode(page,'青石林');
  await button(page,'挑战守关 Boss · 1 精力').click();
  const report=page.locator('.battle-modal[open]');
  await expect(report).toBeVisible();
  await report.getByRole('button',{name:'跳过直达结算'}).click();
  const drops=report.getByRole('region',{name:'本次掉落'});
  await expect(drops).toBeVisible();
  const reward=getSecretRealmConfig('qingshilin')!.bossReward;
  await expect(drops).toContainText(`+${reward.spiritStones}`);
  for(const item of reward.items) await expect(drops).toContainText(`×${item.quantity}`);
  const stage=await report.locator('.xl-stage').boundingBox(), box=await drops.boundingBox();
  if(width>=1024) expect(box!.x).toBeGreaterThan(stage!.x+stage!.width);
  expect(await report.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  await expect(drops).toBeInViewport({ratio:1});
  const before=(await saved(page)).resources.spiritStone;
  await report.screenshot({path:`/private/tmp/battle-actual-drops-${width}.png`});
  await report.getByRole('button',{name:'关闭',exact:true}).click();
  expect((await saved(page)).resources.spiritStone).toBe(before);
});

for (const width of [375, 1280]) test(`川国图鉴扩池：新首领预告、战报头像与存档 ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 });
  const p = ready();
  p.mapProgress.currentMapNodeId = 'qingshilin';
  p.mapProgress.realms.qingshilin.exploration = 49;
  p.mapProgress.realms.qingshilin.claimedMilestones = [15, 30];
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
  const report = page.getByRole('dialog', { name: '守关 Boss', exact: true });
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
  expect((await saved(page)).mapProgress.realms.qingshilin.bossDefeated).toBe(true);
});
