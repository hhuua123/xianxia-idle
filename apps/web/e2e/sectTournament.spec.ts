import { enterWithPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
const shared = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const { createInitialPlayerState, advanceSectDay, joinSect, getRealmConfig, getInventoryPillCounts, runSectTournament, createRosterNpcCombatUnit, getSectTrackPool } = shared;

const SHOTS = process.env.SHOT_DIR;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(1500); // 等入场动画结束再截图
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

function ready(): PlayerState {
  const player = shared.testSpiritRoots(createInitialPlayerState(),7,19).nextState;
  player.mapProgress.lessons = [...shared.GUIDE_MODULES];
  player.realm.realmId = 'qi';
  player.lifespan.base = getRealmConfig('qi').baseLifespan;
  player.spiritRoots.fateRemark = '金骨天成';
  player.spiritRoots.affinity = ['metal'];
  return joinSect(advanceSectDay(player, Math.floor(Date.now() / 1000)), 'qingyun').nextState;
}
async function seed(page: Page, player: PlayerState) {
  await enterWithPlayer(page, player);
}
async function openDesk(page: Page) {
  await page.goto('/');
  await navigateTo(page, '宗门');
  const enforce = page.getByRole('navigation', { name: '宗门建筑' }).getByRole('button', { name: '执法堂' });
  await expect(enforce).toHaveAttribute('aria-description', '有每日事务');
  await enforce.click();
  await expect(page.getByRole('heading', { name: '宗门大比' })).toBeVisible();
}
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

async function checkPrizes(page: Page, width: number) {
  const entry = page.getByRole('button', { name: '查看名次奖励' });
  if (width === 375 && !await entry.isVisible()) {
    await page.getByRole('navigation', { name: '执法堂翻页' }).getByRole('button', { name: /下一页/ }).click();
  }
  await shot(page, 'desk-prize-' + width);
  await entry.click();
  const sheet = page.getByRole('dialog', { name: '名次奖励' });
  await expect(sheet.locator('tbody tr')).toHaveCount(13);
  await expect(sheet).toContainText('练气破境丹');
  await expect(sheet).toContainText('半小时');
  await expect(sheet.locator('tbody tr').last()).toContainText('33–64');
  await sheet.locator('img').evaluateAll(nodes => Promise.all(nodes.map(i => (i as HTMLImageElement).decode())));
  expect(await sheet.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await shot(page, 'prizes-' + width);
  await sheet.getByRole('button', { name: '关闭' }).click();
}

test('执法堂报名内部大比：抽签、登台、揭晓、颁奖、榜单 1280px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await seed(page, ready());
  await openDesk(page);
  await expect(page.getByText('未报名')).toBeVisible();
  await expect(page.getByText('练气场', { exact: true })).toBeVisible();
  await shot(page, 'desk-1280');
  await checkPrizes(page, 1280);

  await page.getByRole('button', { name: '击鼓报名' }).click();
  const stage = page.getByRole('dialog', { name: '宗门大比 · 练气场' });
  await expect(stage).toBeVisible();
  await expect(stage.getByText(/你抽得第 \d+ 签/)).toBeVisible();
  await shot(page, 'draw-1280');
  await stage.getByRole('button', { name: '跳过' }).click();

  await expect(stage.getByLabel('对阵图')).toBeVisible();
  await expect(stage.locator('.tb-seat.is-player')).toHaveCount(1);
  await expect(stage.locator('.tb-match')).toHaveCount(64);
  await shot(page, 'bracket-1280');

  await stage.getByRole('button', { name: '登台' }).click();
  const battle = page.getByRole('dialog', { name: /宗门大比 · 64 强/ });
  await expect(battle).toBeVisible();
  await shot(page, 'battle-1280');
  await battle.getByRole('button', { name: '关闭' }).click();

  // 首轮揭晓：玩家盖印，全部 32 场揭晓
  await expect(stage.locator('.ts-seal')).toBeVisible();
  await expect(stage.locator('[data-round="0"] .tb-match.is-done')).toHaveCount(32);
  await shot(page, 'round1-1280');

  await stage.getByRole('button', { name: '跳过至颁奖' }).click();
  const awards = stage.getByRole('region', { name: '颁奖' });
  await expect(awards).toBeVisible();
  await expect(awards.getByText(/你：第 \d+ 名/)).toBeVisible();
  await expect(awards.getByLabel('第四至第十名').locator('li')).toHaveCount(7);
  await expect(awards.getByLabel('本场所得')).toContainText('灵石 ×');
  await shot(page, 'awards-1280');
  await awards.getByRole('button', { name: '离开擂台' }).click();
  await expect(stage).toBeHidden();

  await expect(page.getByRole('button', { name: '重看本场' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '宗门建筑' }).getByRole('button', { name: '执法堂' }))
    .not.toHaveAttribute('aria-description', '有每日事务');
  await page.getByRole('button', { name: '上届榜单' }).click();
  await expect(page.getByRole('region', { name: '宗门大比榜单' }).locator('li')).toHaveCount(10);
  await shot(page, 'board-1280');

  // 刷新后记录与观看进度都在
  await page.reload();
  await navigateTo(page, '宗门');
  await page.getByRole('navigation', { name: '宗门建筑' }).getByRole('button', { name: '执法堂' }).click();
  await page.getByRole('button', { name: '重看本场' }).click();
  await expect(page.getByRole('region', { name: '颁奖' })).toBeVisible();
});

test('大比舞台在 375 竖屏：轮次页签、全图与颁奖不横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await seed(page, ready());
  await openDesk(page);
  await checkPrizes(page, 375);
  await noOverflow(page);
  await page.getByRole('button', { name: '击鼓报名' }).click();
  const stage = page.getByRole('dialog', { name: '宗门大比 · 练气场' });
  await stage.getByRole('button', { name: '跳过' }).click();
  const tabs = stage.getByRole('navigation', { name: '轮次' });
  await expect(tabs.getByRole('button', { name: '64 强' })).toHaveAttribute('aria-pressed', 'true');
  await expect(stage.getByRole('button',{name:'登台',exact:true})).toBeInViewport({ratio:1});
  await expect(stage.locator('.ts-roundlist .tb-match')).toHaveCount(32);
  await expect(stage.locator('.ts-roundlist .tb-match').first().locator('.is-player')).toHaveCount(1);
  await noOverflow(page);
  const rounds = stage.getByRole('navigation', { name: '64 强翻页' });
  await expect(rounds).toBeVisible();
  await expect.poll(() => stage.locator('.ts-main .phone-sheet').evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await rounds.getByRole('button', { name: /下一页/ }).click();
  await expect(rounds).toContainText('2 /');
  await expect.poll(() => stage.locator('.ts-main .phone-sheet').evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await rounds.getByRole('button', { name: /上一页/ }).click();
  await shot(page, 'stage-375');

  await tabs.getByRole('button', { name: '全图' }).click();
  await expect(stage.getByLabel('对阵图')).toBeVisible();
  await noOverflow(page);
  await shot(page, 'map-375');
  await stage.getByRole('button', { name: '收起全图' }).click();

  await stage.getByRole('button', { name: '跳过至颁奖' }).click();
  await expect(stage.getByRole('region', { name: '颁奖' })).toBeVisible();
  await noOverflow(page);
  await shot(page, 'awards-375');
});

test('内部大比前八：颁奖页资格卡直达川国报名，川国大比整场播放', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const player = ready();
  // 用本宗最强练气弟子的属性造一份当日已进前八的内部大比记录
  const playerUnit = { ...createRosterNpcCombatUnit(getSectTrackPool('qingyun', 'qi')[0].id, 'player')!, name: '玩家' };
  let record;
  for (let i = 0; i < 200 && !record?.qualifiesChuanguo; i++)
    record = runSectTournament({ scope: 'sect', track: 'qi', sectId: 'qingyun', seed: [i, 5], dayKey: player.sect.dayIndex, playerUnit });
  expect(record!.qualifiesChuanguo).toBe(true);
  player.sect.tournaments = { sect: JSON.parse(JSON.stringify(record)) };
  await seed(page, player);
  await page.goto('/');
  await navigateTo(page, '宗门');
  await page.getByRole('navigation', { name: '宗门建筑' }).getByRole('button', { name: '执法堂' }).click();
  // 有资格未参赛时默认落在川国页签
  await expect(page.getByRole('button', { name: '川国大比' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '内部大比' }).click();
  await page.getByRole('button', { name: '继续观看' }).click();
  const stage = page.getByRole('dialog', { name: '宗门大比 · 练气场' });
  await stage.getByRole('button', { name: '跳过' }).click();
  await stage.getByRole('button', { name: '跳过至颁奖' }).click();
  await expect(stage.getByText('川国大比 · 已获资格')).toBeVisible();
  await shot(page, 'qualify-1280');
  await stage.getByRole('button', { name: '即刻报名' }).click();
  await expect(stage).toBeHidden();
  await expect(page.getByRole('button', { name: '川国大比' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('未报名')).toBeVisible();

  await page.getByRole('button', { name: '击鼓报名' }).click();
  const chuanguo = page.getByRole('dialog', { name: '川国大比 · 练气场' });
  await expect(chuanguo).toBeVisible();
  await chuanguo.getByRole('button', { name: '跳过' }).click();
  // 川国大比：六派同场
  const sects = await chuanguo.locator('.tb-seat[title]').evaluateAll((seats) =>
    new Set(seats.map((seat) => seat.getAttribute('title')!.split(' · ')[1])).size);
  expect(sects).toBeGreaterThan(1);
  await shot(page, 'chuanguo-1280');
  await chuanguo.getByRole('button', { name: '跳过至颁奖' }).click();
  await expect(chuanguo.getByLabel('本场所得')).toContainText('已发放');
  await expect(chuanguo.getByText(/川国大比 · 练气场魁首/)).toBeVisible();
  await expect(chuanguo.getByText('川国大比 · 已获资格')).toHaveCount(0);
});

test('金丹无需内部选拔，执法堂提示并直接开放川国场', async ({page}) => {
  await page.setViewportSize({width:375, height:812});
  const player = ready();
  player.realm.realmId = 'jindan';
  player.lifespan.base = getRealmConfig('jindan').baseLifespan;
  await seed(page, player);
  await openDesk(page);
  await expect(page.getByRole('button', {name:'川国大比'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button', {name:'击鼓报名'}).click();
  const battle = page.getByRole('dialog', {name:'川国大比 · 金丹场'});
  await expect(battle).toBeVisible();
  await noOverflow(page);
  await battle.getByRole('button', {name:'跳过', exact:true}).click();
  await battle.getByRole('button', {name:'跳过至颁奖'}).click();
  await expect(battle.getByLabel('本场所得')).toContainText('已发放');
});
