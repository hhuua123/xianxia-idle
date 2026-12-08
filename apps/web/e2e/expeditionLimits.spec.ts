import {test, expect, type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type {PlayerState, SecretRealmId, RealmId} from '@xianxia/shared';
import {navigateTo, toggleTheme} from './lobbyHelpers';
const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;

function ready(period: number, id: SecretRealmId, exploration: number, realm: RealmId = 'foundation') {
  let p = g.createInitialPlayerState();
  p.realm.realmId = realm; p.realm.periodIndex = period;
  p.lifespan.base = g.getRealmConfig(realm).baseLifespan;
  p = g.migrateCultivationRulesV2(g.migrateCultivationV3(p, 1), 1);
  for (const cfg of g.SECRET_REALMS.filter(r => r.order < g.getSecretRealmConfig(id)!.order))
    p.mapProgress.realms[cfg.id] = {exploration: 30, bossDefeated: true, claimedMilestones: []};
  p.mapProgress.currentMapNodeId = id;
  p.mapProgress.realms[id].exploration = exploration;
  return p;
}
async function open(page: Page, p: PlayerState) {
  await page.addInitScript(player => {
    if (localStorage.getItem('expedition-limits-seeded')) return;
    localStorage.setItem('expedition-limits-seeded', 'yes');
    localStorage.setItem('xianxia-local-save-v1', JSON.stringify({schemaVersion: 8, player, savedAtMs: Date.now(), pendingMs: 0, devNonce: 1}));
  }, p);
  await page.goto('/'); await navigateTo(page, '大地图');
  await page.getByRole('button', {name: '继续山中历练', exact: true}).click();
}
for (const width of [375, 1280]) {
  for (const dark of [false, true]) test(`重新开始需确认，取消与Escape不丢进度 ${width}px ${dark}`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const p = ready(2, 'qingshilin', 15);
    p.mapProgress.realms.qingshilin.claimedMilestones = [10];
    p.mapProgress.realms.qingshilin.condition = {healthBp: 4600, spiritBp: 3000};
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 1, 0];
    await open(page, p);
    if (dark) {
      await page.getByRole('button', {name: '收起历练', exact: true}).click();
      await navigateTo(page, '修炼'); await toggleTheme(page);
      await navigateTo(page, '大地图');
      await page.getByRole('button', {name: '继续山中历练', exact: true}).click();
    }
    expect(await page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(dark);
    const snapshot = () => page.evaluate(() => {
      const player = JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player;
      return {progress: player.mapProgress, stamina: player.stamina, inventory: player.inventory};
    });
    const before = await snapshot();
    const restart = page.getByRole('button', {name: '重新开始', exact: true});
    const confirmation = page.getByRole('dialog', {name: '重新开始本段？', exact: true});
    await restart.click();
    await expect(confirmation).toContainText('15/30'); await expect(confirmation).toContainText('10/30');
    await expect(confirmation).toContainText('本段已推进的轮数需要重打');
    await expect(confirmation.getByRole('button', {name: '取消重新开始', exact: true})).toBeFocused();
    expect(await snapshot()).toEqual(before);
    await page.screenshot({path: `/private/tmp/expedition-restart-${width}-${dark}.png`});
    await page.keyboard.press('Escape'); await expect(confirmation).toBeHidden();
    await expect(page.locator('.expedition-dialog')).toBeVisible(); await expect(restart).toBeFocused();
    expect(await snapshot()).toEqual(before);
    await restart.click(); await confirmation.getByRole('button', {name: '继续历练', exact: true}).click();
    await expect(confirmation).toBeHidden(); expect(await snapshot()).toEqual(before);
    await restart.click(); await confirmation.getByRole('button', {name: '确认重新开始', exact: true}).click();
    await expect(confirmation).toBeHidden(); await expect(restart).toBeDisabled();
    const after = await snapshot();
    expect(after.progress.realms.qingshilin).toEqual({...before.progress.realms.qingshilin, exploration: 10, condition: undefined, seenEncounters: undefined});
    expect(after.progress.actionNonce).toBe(before.progress.actionNonce);
    expect(after.progress.dailyRunsByRealm).toEqual(before.progress.dailyRunsByRealm);
    expect(after.stamina).toEqual(before.stamina); expect(after.inventory).toEqual(before.inventory);
  });
  test(`灵草坡必须真实战斗，不能直接采集推进 ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const p = ready(0, 'qingshilin', 5, 'qi');
    p.realm.layer = 10;
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 0, 0];
    while (!g.getExpeditionPaths(p, 'qingshilin')!.includes('herbSlope')) p.mapProgress.actionNonce++;
    await open(page, p);
    const panel = page.locator('.expedition-dialog');
    const choice = panel.getByRole('button', {name: '选择灵草坡', exact: true});
    await expect(choice).toContainText('必战');
    await expect(choice).toContainText('战胜后采集');
    expect(await choice.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({path: `/private/tmp/expedition-mandatory-${width}.png`});
    await choice.click();
    await expect(page.locator('.battle-modal[open]')).toBeVisible();
    await expect(page.getByRole('button', {name: '跳过直达结算', exact: true})).toBeVisible();
  });
  test(`调息只恢复状态，不推进到下一轮 ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const p = ready(0, 'qingshilin', 5, 'qi');
    p.mapProgress.realms.qingshilin.condition = {healthBp: 3000, spiritBp: 7000};
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 0, 0];
    await open(page, p);
    const panel = page.locator('.expedition-dialog');
    const choice = panel.getByRole('button', {name: '选择歇脚处', exact: true});
    await expect(choice).toContainText('不推进');
    await choice.click();
    await expect(panel.getByRole('progressbar', {name: '气血', exact: true})).toHaveAttribute('aria-valuenow', '80');
    await expect(panel.locator('.journey-route')).toContainText('第 6 步');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player.mapProgress.realms.qingshilin.exploration)).toBe(5);
  });
  for (const [period, id, dominate] of [[2, 'zixiaodi', false], [0, 'baiyushan', false], [0, 'qingshilin', true]] as const) {
    test(`实际结算 筑基分期${period} → ${id}，碾压${dominate} ${width}px`, async ({page}) => {
      await page.setViewportSize({width, height: 900});
      await open(page, ready(period, id, 9));
      const expedition = page.getByRole('dialog', {name: `${g.getSecretRealmConfig(id)!.name} · 山中历练`, exact: true});
      await expect(expedition).toBeVisible();
      await expedition.getByRole('button', {name: '迎战段末精英 · 1 精力', exact: true}).click();
      if (dominate) {
        await expect(page.getByRole('dialog', {name: '段末精英', exact: true})).toHaveCount(0);
        await expect(expedition).toContainText('第 11 步');
      } else {
        await expect(page.getByRole('dialog', {name: '段末精英', exact: true})).toBeVisible();
      }
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player.mapProgress.currentMapNodeId)).toBe(id);
    });
  }
  test(`本段机缘用尽后，连续推进与刷新均无机缘入口 ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const p = ready(2, 'qingshilin', 2);
    p.mapProgress.realms.qingshilin.encountersByStage = [2, 0, 0];
    await open(page, p);
    const choices = page.getByRole('group', {name: '择路', exact: true});
    for (let step = 3; step <= 6; step++) {
      await expect(choices.getByRole('button', {name: /选择奇遇/})).toHaveCount(0);
      await choices.getByRole('button').first().click();
      await expect(page.locator('.journey-route')).toContainText(`第 ${step + 1} 步`);
    }
    await page.reload(); await navigateTo(page, '大地图');
    await page.getByRole('button', {name: '继续山中历练', exact: true}).click();
    await expect(choices.getByRole('button', {name: /选择奇遇/})).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player.mapProgress.realms.qingshilin.encountersByStage)).toEqual([2, 0, 0]);
  });
}
