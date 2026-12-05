import { expect, test, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const savedPlayer = (page: Page) => page.evaluate(
  () => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player as PlayerState,
);

test('V3机缘修为与资源选项均可领取，旧修为入口保持暂停', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const now = new Date('2026-12-02T08:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  let legacy = g.createInitialPlayerState();
  legacy.realm.realmId = 'foundation';
  legacy.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  legacy.resources.herb = g.unitsToMicros(5000);
  legacy.resources.spiritStone = g.unitsToMicros(10000);
  legacy = g.joinSect(legacy, 'qingyun').nextState;
  legacy.sect.rank = 2;
  legacy = g.addItem(legacy, 'insight_pill', 2).nextState;
  legacy = g.addItem(legacy, 'insight_pill:patterned', 2).nextState;
  legacy.commerce = {
    unlockedFloor: 2,
    bribedGate: false,
    defeatedGolems: g.COMMERCE_CONFIG.floors.slice(0, 2).map((floor) => floor.guard.id),
  };
  legacy.encounter = g.advanceEncounters(legacy, g.ENCOUNTERS.intervalSeconds * 2).encounter;
  const player = g.migrateCultivationV3(legacy, now.getTime());
  await page.addInitScript((state) => {
    localStorage.setItem('xianxia-local-save-v1', JSON.stringify({
      schemaVersion: 8, player: state, savedAtMs: Date.now(), pendingMs: 0, devNonce: 1,
    }));
  }, player);
  await page.goto('/');

  await page.getByRole('button', { name: /查看机缘/ }).click();
  const star = page.getByRole('dialog', { name: '夜观星河' });
  await expect(star).toBeVisible();
  // 机缘选项现已全部开放：修为类选择按下一层所需的 1% 入账。
  await expect(button(page, '推演星轨')).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('encounter-cultivation.png') });
  await button(page, '推演星轨').click();
  await expect(page.getByRole('status').filter({ hasText: /修为 \+[\d,]+/ })).toBeVisible();
  await button(page, '查看下一条机缘').click();
  await expect(button(page, '循声运气')).toBeEnabled();
  await button(page, '采下檐草').click();
  await expect(page.getByRole('status').filter({ hasText: /灵草 \+2/ })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();

  await navigateTo(page, '宗门');
  await button(page, '练功房').click();
  await expect(page.getByText('讲道的修为收益调整中', { exact: false })).toBeVisible();
  await expect(button(page, '聆听长老讲道')).toHaveCount(0);
  await button(page, '炼丹房').click();
  await button(page, '澄心悟道丹').click();
  await expect(page.getByText('悟道丹用途调整中，暂不可炼制。已备材料仍保留。')).toBeVisible();
  await expect(button(page, '开炉炼丹')).toHaveCount(0);
  await button(page, '回春疗伤丹').click();
  await expect(button(page, '开炉炼丹')).toBeVisible();

  await navigateTo(page, '坊市');
  await button(page, '万宝主阁').click();
  await page.getByRole('button', { name: /二层 · 金丹阁/ }).click();
  await expect(button(page, '购入澄心悟道丹')).toBeDisabled();
  await expect(button(page, '购入金丹阶延寿丹')).toBeEnabled();

  await navigateTo(page, '纳戒');
  await page.getByRole('navigation', { name: '纳戒分类' }).getByRole('button', { name: /^丹药/ }).click();
  await button(page, '查看澄心悟道丹').click();
  await expect(page.getByText('悟道丹用途调整中，暂不可服用。已持有的丹药仍保留。')).toBeVisible();
  await expect(button(page, '服用丹药')).toHaveCount(0);
  const after = await savedPlayer(page);
  expect(after.encounter.pending).toHaveLength(0);
  expect(BigInt(after.realm.cultivationMicro)).toBeGreaterThan(BigInt(player.realm.cultivationMicro));
  expect(after.resources.herb).toBe(player.resources.herb + g.unitsToMicros(2));
  expect(after.resources.spiritStone).toBe(player.resources.spiritStone);
  expect(after.sect.preachDay).toBe(player.sect.preachDay);
  expect(after.inventory).toEqual(player.inventory);
});
