import { enterWithPlayer } from './accountHelpers';
import { expect, test, type Page } from '@playwright/test';
import * as module from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const g = ('default' in module ? module.default : module) as typeof module;
const now = Date.parse('2026-12-02T12:00:00+08:00');
const balance = (9007199254740993n * BigInt(g.CULTIVATION_MICROS_PER_POINT) + 1n).toString();

function fixture(waiting: boolean): PlayerState {
  const legacy = g.createInitialPlayerState();
  const id = waiting ? 'qi' : 'yuanying';
  const config = g.getRealmConfig(id);
  legacy.realm = {
    realmId: id,
    periodIndex: config.periodNames.length - 1,
    layer: config.layersPerPeriod,
    cultivationMicro: 0,
  };
  legacy.lifespan.base = config.baseLifespan;
  legacy.spiritRoots.fateRemark = '金骨天成'; // 已测灵根才显示突破入口
  const player = g.migrateCultivationV3(legacy, 0);
  player.realm.cultivationMicro = balance;
  player.cultivationV3!.ledger.openingMicro = balance;
  if (waiting) {
    player.age = config.baseLifespan;
    player.injury = { active: true, healAtAge: player.age + 5 };
  }
  return player;
}

async function open(page: Page, player: PlayerState, width: number, height: number, awayMs = 0) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await enterWithPlayer(page, player, { awayMs });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function evidence(page: Page, suffix: string) {
  const dir = process.env.CULTIVATION_EVIDENCE_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${suffix}.png`), animations: 'disabled' });
}

for (const [width, height] of [[375, 812], [1280, 720]]) {
  for (const waiting of [false, true]) {
    test(`新版修为 ${waiting ? '大关待突破 + 双重压制' : '终点继续积存'} ${width}px`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('response', (response) => {
        if (response.status() === 404 && response.url().includes('/assets/')) errors.push(response.url());
      });
      const player = fixture(waiting);
      await open(page, player, width, height);
      // lobby-v2：精确修为在命笺修为数值的 title；修炼效率与渡劫/终点状态在「修炼操作」区。
      // 云端按服务端时间持续结算，终点档仍会继续积存，只核对量级与前缀。
      const info = page.locator('[data-stat=cultivation]');
      await expect(info.locator('strong')).toHaveAttribute('title', /^9,007,199,254,7\d\d,\d{3} 点/);
      await expect(info).not.toContainText(/蓄满|停产/);
      await expect(info).not.toContainText('0 / 0');
      const action = page.getByRole('region', { name: '修炼操作' });
      await expect(action.locator('b[title^="每轮修为"]')).toHaveAttribute('title', waiting ? /\b21\b/ : /20,631/);
      const primary = action.locator('.lv2-primary');
      if (waiting) {
        await expect(primary).toHaveText(/^渡劫/);
        await expect(primary).toBeInViewport();
        await expect(action).toContainText('道天雷');
      } else {
        await expect(primary).toHaveText('静心修炼中');
        await expect(action).toContainText('已至当前境界终点');
      }
      await expect(page.getByRole('button', { name: /^破境 ·/ })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(errors).toEqual([]);
      await evidence(page, `cultivation-${waiting ? 'waiting' : 'terminal'}-${width}x${height}`);
    });
  }
}

for (const [width, height] of [[375, 812], [1280, 720]]) {
  test(`36 小时出关分别展示修为与非修为计收益时间 ${width}px`, async ({ page }) => {
    await open(page, fixture(false), width, height, 36 * 3600 * 1000);
    const report = page.getByRole('dialog', { name: '出关纪要' });
    await expect(report).toBeVisible();
    await expect(report.getByText('修为结算时间', { exact: true }).locator('..')).toContainText('36 小时');
    await expect(report.getByText('其他资源计收益时间', { exact: true }).locator('..')).toContainText('24 小时');
    await expect(report.getByText('自然修为入账', { exact: true })).toBeVisible();
    await expect(report.getByText('晋升消耗', { exact: true })).toBeVisible();
    await expect(report.getByText('当前修为余额', { exact: true })).toBeVisible();
    await expect(report).not.toContainText('已达单次闭关上限');
    await evidence(page, `cultivation-offline-36h-${width}x${height}`);
    await report.getByRole('button', { name: '拂衣出关' }).click();
    await expect(report).not.toBeVisible();
  });
}
