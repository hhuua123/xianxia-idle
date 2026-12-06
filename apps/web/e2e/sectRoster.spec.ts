import { navigateTo, toggleTheme } from './lobbyHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
const shared = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const { createInitialPlayerState, advanceSectDay, joinSect, getRealmConfig, getInventoryPillCounts, getSectRoster, getSectRosterSummary } = shared;

function ready(): PlayerState {
  const player = createInitialPlayerState();
  player.realm.realmId = 'qi';
  player.lifespan.base = getRealmConfig('qi').baseLifespan;
  player.spiritRoots.fateRemark = '金骨天成';
  player.spiritRoots.affinity = ['metal'];
  return joinSect(advanceSectDay(player, Math.floor(Date.now() / 1000)), 'qingyun').nextState;
}
async function seed(page: Page, player: PlayerState) {
  await page.addInitScript(
    ({ player, pills }) => {
      if (localStorage.getItem('roster-seeded')) return;
      localStorage.setItem('roster-seeded', '1');
      localStorage.setItem(
        'xianxia-local-save-v1',
        JSON.stringify({ schemaVersion: 7, player, pills, savedAtMs: Date.now(), pendingMs: 0, devNonce: 1 }),
      );
    },
    { player, pills: getInventoryPillCounts(player) },
  );
}
async function openRoster(page: Page) {
  await page.goto('/');
  await navigateTo(page, '宗门');
  await page.getByRole('navigation', { name: '宗门建筑' }).getByRole('button', { name: '宗门大殿' }).click();
  await page.getByRole('complementary', { name: '在场人物' }).getByRole('button', { name: /内务/ }).click();
  await page.getByRole('button', { name: '同门名录', exact: true }).click();
  return page.getByRole('region', { name: '同门名录' });
}

test('内务执事的同门名录：筛选、搜索、续翻和弟子详情', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seed(page, ready());
  const book = await openRoster(page);
  const roster = getSectRoster('qingyun');
  const summary = getSectRosterSummary('qingyun');
  await expect(book.locator('[data-roster-total]')).toHaveText(String(summary.total));
  await expect(book.getByText(summary.tierName, { exact: true })).toBeVisible();
  const cards = book.locator('.sect-mingce-list > li');
  await expect(cards).toHaveCount(30);
  await expect(cards.first()).toContainText(roster[0].name);

  await book.getByRole('button', { name: /续翻名录/ }).click();
  await expect(cards).toHaveCount(60);

  await book.getByRole('group', { name: '按境界筛选' }).getByRole('button', { name: /^金丹/ }).click();
  await expect(cards).toHaveCount(Math.min(30, summary.counts.jindan));
  for (const text of await cards.locator('small').allTextContents()) expect(text).toMatch(/^金丹/);

  const target = roster.find((npc) => npc.realm.realmId === 'qi')!;
  await book.getByRole('group', { name: '按境界筛选' }).getByRole('button', { name: /^全部/ }).click();
  await book.getByRole('searchbox', { name: '查找同门姓名' }).fill(target.name);
  await expect(cards.filter({ hasText: target.name }).first()).toBeVisible();
  await cards.filter({ hasText: target.name }).first().getByRole('button').click();
  const dialog = page.getByRole('dialog', { name: target.name });
  await expect(dialog).toContainText(target.bio);
  await expect(dialog).toContainText(target.style.name);
  await dialog.getByRole('button', { name: '关闭' }).click();
  await expect(dialog).toBeHidden();

  await book.getByRole('searchbox', { name: '查找同门姓名' }).fill('查无此人的名字');
  await expect(book.getByText('名录中查无此人。')).toBeVisible();
});

test('同门名录在 375 竖屏不横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await seed(page, ready());
  const book = await openRoster(page);
  await expect(book.locator('.sect-mingce-list > li')).toHaveCount(30);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await book.locator('.sect-mingce-list > li').nth(1).boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
});
