import { expect, test, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, storePlayer } from './accountHelpers';
import { inspectAtlasNode, navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;

async function openMap(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  const p = g.applyDailyStaminaReset(
    g.createInitialPlayerState(),
    g.getMapDayKey(Math.floor(Date.now() / 1000)),
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.mapProgress.currentMapNodeId = 'qingshilin';
  p.mapProgress.realms.qingshilin.exploration = g.MAP_CONFIG.explorationMax;
  p.mapProgress.realms.qingshilin.bossDefeated = true;
  p.stamina.current = 3;
  p.stamina.reserve = 0;
  p.dailyRealms = { ...g.dailyRealmState(p), cleared: { ice: 4 } };
  await enterWithPlayer(page, p);
  await navigateTo(page, '大地图');
  await page.evaluate(async () => {
    const path = '/src/components/battle/battlePrefs.ts';
    (await import(path)).setBattleRate(4);
  });
}

// 无头浏览器不会因为窗口遮挡停止绘制。冻结动画帧，保留真实计时器和网络。
async function hide(page: Page) {
  await page.evaluate(() => {
    const request = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    const pending = new Map<number, FrameRequestCallback>();
    let id = 0;
    window.requestAnimationFrame = (cb) => {
      pending.set(--id, cb);
      return id;
    };
    window.cancelAnimationFrame = (key) => {
      if (key < 0) pending.delete(key);
      else cancel(key);
    };
    Object.defineProperties(document, {
      hidden: { configurable: true, value: true },
      visibilityState: { configurable: true, value: 'hidden' },
    });
    document.dispatchEvent(new Event('visibilitychange'));
    window.addEventListener(
      'test:foreground',
      () => {
        Reflect.deleteProperty(document, 'hidden');
        Reflect.deleteProperty(document, 'visibilityState');
        window.requestAnimationFrame = request;
        window.cancelAnimationFrame = cancel;
        document.dispatchEvent(new Event('visibilitychange'));
        pending.forEach((callback) => request(callback));
      },
      { once: true },
    );
  });
}

const show = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new Event('test:foreground'));
  });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('普通地图自动历练在后台用完三点精力，切回不重复开战', async ({ page }) => {
  await openMap(page, 1280);
  await inspectAtlasNode(page, '青石林');
  await button(page, '开启自动历练').click();
  await expect(button(page, '暂停回放')).toBeVisible();
  await hide(page);
  const count = page.locator('.auto-expedition [role=status]');
  await expect(count).toContainText('已历练 3 场', { timeout: 12000 });
  await expect(count).toContainText('精力不足', { timeout: 6000 });
  const state = await storePlayer(page);
  expect(state.stamina.current + state.stamina.reserve).toBe(0);
  await show(page);
  await expect(button(page, '开启自动历练')).toBeDisabled();
  await expect(page.locator('.battle-modal[open]')).toHaveCount(1);
  expect((await storePlayer(page)).mapProgress.actionNonce).toBe(state.mapProgress.actionNonce);
});

test('自动历练请求发出后切后台，仍接手该场回执，回到前台可以停止', async ({ page }) => {
  await openMap(page, 375);
  await inspectAtlasNode(page, '青石林');
  let requests = 0;
  await page.route('**/api/sync/**', async (route) => {
    if (route.request().postDataJSON().actions.at(-1)?.command?.type === 'autoRun' && ++requests === 1)
      await hide(page);
    await route.continue();
  });
  await button(page, '开启自动历练').click();
  await expect(page.locator('.auto-expedition [role=status]')).toContainText('已历练 2 场', {
    timeout: 8000,
  });
  await show(page);
  await button(page, '停止自动历练并关闭').click();
  await page.waitForTimeout(2700);
  expect(requests).toBe(2);
  expect((await storePlayer(page)).stamina.current).toBe(1);
});

test('每日秘境自动挑战切后台仍按顺序打完，最多六层', async ({ page }) => {
  await openMap(page, 375);
  await button(page, '进入秘境地图').press('Enter');
  await page.getByRole('button', { name: /冰凤岛/ }).click();
  const floors: number[] = [];
  await page.route('**/api/sync/**', async (route) => {
    const action = route.request().postDataJSON().actions.at(-1);
    if (action?.kind === 'dailyRealm') {
      floors.push(action.command.floor);
      if (floors.length === 1) await hide(page);
    }
    await route.continue();
  });
  await button(page, '自动挑战').click();
  await expect(page.locator('.secret-progress')).toContainText('6/6', { timeout: 12000 });
  await expect(page.locator('.battle-settlement')).toContainText('第6层已破', { timeout: 7000 });
  await show(page);
  await button(page, '关闭').click();
  await expect(button(page, '今日已通关')).toBeDisabled();
  expect(floors).toEqual([5, 6]);
});

for (const action of ['暂停回放', '查看详情'] as const) {
  test(`自动历练${action}时切后台，不继续扣精力`, async ({ page }) => {
    await openMap(page, 1280);
    await inspectAtlasNode(page, '青石林');
    await button(page, '开启自动历练').click();
    const battle = page.locator('.battle-modal[open]');
    if (action === '暂停回放') await button(page, '暂停回放').click();
    else
      await battle
        .getByRole('button', { name: /我方，气血/ })
        .first()
        .click();
    await hide(page);
    await page.waitForTimeout(3200);
    expect((await storePlayer(page)).stamina.current).toBe(2);
    await expect(battle.locator('.battle-settlement, .xl-win')).toHaveCount(0);
    await show(page);
    if (action === '暂停回放') await button(page, '继续回放').click();
    else await page.keyboard.press('Escape');
    await expect(page.locator('.auto-expedition [role=status]')).toContainText('已历练 2 场', {
      timeout: 8000,
    });
    await button(page, '停止自动历练并关闭').click();
  });
}

test('手动挑战切后台保持原进度，回前台再播放并结算', async ({ page }) => {
  await openMap(page, 1280);
  await button(page, '进入秘境地图').press('Enter');
  await page.getByRole('button', { name: /冰凤岛/ }).click();
  await button(page, '挑战第5层').click();
  await expect(button(page, '暂停回放')).toBeVisible();
  await hide(page);
  await page.waitForTimeout(3200);
  await expect(page.locator('.battle-settlement, .xl-win')).toHaveCount(0);
  await show(page);
  await expect(page.locator('.battle-settlement')).toContainText('第5层已破');
  expect((await storePlayer(page)).dailyRealms?.cleared.ice).toBe(5);
});
