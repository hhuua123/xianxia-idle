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
  await page.addInitScript(({ player, awayMs }) => {
    localStorage.setItem('xianxia-local-save-v1', JSON.stringify({
      schemaVersion: 8, player, savedAtMs: Date.now() - awayMs, pendingMs: 0, devNonce: 1,
    }));
  }, { player, awayMs });
  await page.goto('/');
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
      const info = page.locator('[data-stat=cultivation]');
      await expect(info).toHaveAttribute('title',
        `9,007,199,254,740,993 点 + 1 微修为${waiting ? ' / 181,440' : ''}`);
      await expect(info).toContainText(waiting ? '9,007.19兆 / 18.14万' : '9,007.19兆');
      await expect(info).toContainText(waiting ? '大境界待突破' : '已至川国之巅');
      await expect(info).not.toContainText(/蓄满|停产/);
      await expect(info).not.toContainText('0 / 0');
      await expect(page.locator('.cultivation-base-rate')).toContainText(
        waiting ? '基础 +168 / 轮' : '基础 +2.06万 / 轮',
      );
      const round = page.getByRole('progressbar', { name: '修炼中 · 5秒一轮' });
      await expect(round).toHaveAttribute(
        'aria-valuetext', waiting ? '有效 +21 / 轮' : '有效 +2.06万 / 轮',
      );
      const button = page.getByRole('button', { name: /^渡劫 ·/ });
      if (waiting) await expect(button).toBeInViewport();
      else await expect(button).toHaveCount(0);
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
