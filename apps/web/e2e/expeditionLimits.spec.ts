import {test, expect, type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type {PlayerState, SecretRealmId} from '@xianxia/shared';
import {navigateTo} from './lobbyHelpers';
const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;

function ready(period: number, id: SecretRealmId, exploration: number) {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'foundation'; p.realm.periodIndex = period;
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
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
