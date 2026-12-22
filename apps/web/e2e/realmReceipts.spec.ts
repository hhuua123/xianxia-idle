import { expect, test, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, storePlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;

async function enter(page: Page, name: string, wood = 0, stones = 0) {
  const p = g.applyDailyStaminaReset(
    g.createInitialPlayerState(),
    g.getMapDayKey(Math.floor(Date.now() / 1000)),
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.resources.wood = g.unitsToMicros(wood);
  p.resources.spiritStone = g.unitsToMicros(stones);
  await enterWithPlayer(page, p, { autoFlush: false });
  await navigateTo(page, '大地图');
  await page.getByRole('button', { name: '进入秘境地图' }).press('Enter');
  await page.getByRole('button', { name: new RegExp(name) }).click();
}
test('每日秘境灵木不足不再以未知回执提示', async ({ page }) => {
  await enter(page, '煞海浮林');
  const challenge = page.locator('.secret-primary');
  if (await challenge.isEnabled()) await challenge.click();
  await expect(
    page
      .locator('.secret-screen, .action-notice-stack')
      .filter({ hasText: /灵木不足/ })
      .first(),
  ).toBeVisible();
  await expect(page.locator('.action-notice-stack')).not.toContainText('结果尚未确认');
  expect((await storePlayer(page)).dailyRealms?.serial ?? 0).toBe(0);
});
for (const mode of ['断线', '错号', '缺回执', '层数错误'])
  test('每日秘境' + mode + '自动核对原请求，只结算一场', async ({ page }) => {
    await enter(page, '冰凤岛');
    const ids: string[] = [];
    await page.route('**/api/sync/**', async (route) => {
      const q = route.request().postDataJSON();
      if (q.actions.at(-1)?.kind !== 'dailyRealm') return route.continue();
      ids.push(q.qiRequestId);
      const response = await route.fetch();
      if (ids.length === 1) {
        if (mode === '断线') return route.abort();
        const json = await response.json();
        if (mode === '错号') json.qiActionCommit.requestId = 'a'.repeat(32);
        else if (mode === '层数错误') json.actionResults.at(-1).floor = 2;
        else json.actionResults = [];
        return route.fulfill({ response, json });
      }
      return route.fulfill({ response });
    });
    await page.locator('.secret-primary').click();
    const report = page.getByRole('dialog', { name: '秘境守关战报' });
    await expect(report).toBeVisible({ timeout: 9000 });
    await expect(page.locator('.battle-modal[open]')).toHaveCount(1);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(ids[1]).toBe(ids[0]);
    expect((await storePlayer(page)).dailyRealms).toMatchObject({ serial: 1, cleared: { ice: 1 } });
  });
for (const [width, height] of [
  [375, 667],
  [1280, 720],
  [1280, 800],
  [1440, 900],
  [1024, 640],
]) {
  test(`煞海浮林和浮世山谷面板 ${width}x${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    for (const id of ['sha', 'fu']) {
      await page.goto('/?secretRealmsPreview=' + id);
      const panel = page.locator('.secret-realm-control');
      await expect(panel).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath(id + '.png') });
      const issues = await panel.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return Array.from(
          el.querySelectorAll(
            'button, .secret-entry-cost, .secret-progress, .secret-current-reward, .secret-rules, .secret-layer-heading',
          ),
        ).flatMap((child) => {
          const b = child.getBoundingClientRect();
          if (!b.height) return [];
          return b.bottom > box.bottom + 1 ||
            b.right > box.right + 1 ||
            b.left < box.left - 1 ||
            b.top < box.top - 1
            ? [child.className, Math.round(b.bottom - box.bottom)]
            : [];
        });
      });
      expect.soft(issues, id).toEqual([]);
      await expect(page.locator('.secret-report')).toBeInViewport({ ratio: 1 });
    }
  });
}

test('界面余额过期时，服务端明确拒绝应显示缺少的材料并停止自动挑战', async ({ page }) => {
  await enter(page, '煞海浮林');
  const auto = page.getByRole('button', { name: '自动挑战', exact: true });
  await expect(auto).toBeDisabled();
  await page.evaluate(async () => {
    const path = '/src/stores/gameStore.ts';
    const { useGameStore } = await import(path);
    const player = structuredClone(useGameStore.getState().player);
    player.resources.wood = 1e12;
    useGameStore.setState({ player });
  });
  await auto.click();
  await expect(page.locator('.action-notice-stack')).toContainText('洞府灵木不足');
  await expect(auto).toBeDisabled();
  expect((await storePlayer(page)).dailyRealms?.serial ?? 0).toBe(0);
});

test('重置和扫荡回执断线自动恢复，只扣费和发奖一次',async({page})=>{
  await enter(page,'冰凤岛',0,2000);
  await page.locator('.secret-primary').click();
  const battle=page.getByRole('dialog',{name:'秘境守关战报'});
  await battle.getByRole('button',{name:'跳过直达结算'}).click();
  await battle.getByRole('button',{name:'关闭',exact:true}).click();
  const ids:string[]=[],sweepIds:string[]=[];
  await page.route('**/api/sync/**',async route=>{
    const request=route.request().postDataJSON();
    const kind=request.actions.at(-1)?.command?.type;
    if(kind!=='reset'&&kind!=='sweep')return route.continue();
    const attempts=kind==='reset'?ids:sweepIds;
    attempts.push(request.qiRequestId);
    const response=await route.fetch();
    if(attempts.length===1)return route.abort();
    return route.fulfill({response});
  });
  await page.locator('.secret-reset').click();
  await page.getByRole('button',{name:'确认重置'}).click();
  await expect(page.locator('.secret-progress')).toContainText('0/6',{timeout:9000});
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
  const p=await storePlayer(page);
  expect(p.dailyRealms).toMatchObject({serial:2,resets:{ice:1},cleared:{ice:0}});
  expect(g.resourceUnits(p.resources.spiritStone)).toBe(150);
  await page.locator('.secret-sweep').click();
  await expect(page.getByRole('dialog',{name:'扫荡完成'})).toContainText('150',{timeout:9000});
  expect(sweepIds).toHaveLength(2);
  expect(sweepIds[0]).toBe(sweepIds[1]);
  expect(sweepIds[0]).not.toBe(ids[0]);
  const after=await storePlayer(page);
  expect(after.dailyRealms).toMatchObject({serial:3,cleared:{ice:1},receipt:{sweepFrom:1}});
  expect(g.resourceUnits(after.resources.spiritStone)).toBe(300);
});
