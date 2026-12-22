import { test, expect, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;

function hero(realmId: 'body' | 'qi') {
  const p = g.testSpiritRoots(g.createInitialPlayerState(), 7, 19).nextState;
  p.realm.realmId = realmId;
  p.lifespan.base = g.getRealmConfig(realmId).baseLifespan;
  p.mapProgress.lessons = g.availableLessons(p);
  return p;
}
async function toStream(page: Page, phone: boolean) {
  await navigateTo(page, '地图');
  await page.locator('[data-node-id="lingxi"]').click();
  await page.getByRole('button', { name: '进入灵溪', exact: true }).click();
  if (phone) await page.waitForTimeout(400);
}
/** 像玩家一样看着界面操作：浮漂沉下才提竿，之后按拉力收放。 */
async function reel(page: Page, input: 'mouse' | 'space') {
  const button = page.locator('.fishing-action'), box = (await button.boundingBox())!;
  const down = () => input === 'mouse' ? page.mouse.down() : page.keyboard.down('Space');
  const up = () => input === 'mouse' ? page.mouse.up() : page.keyboard.up('Space');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.fishing-rings[data-splash="hard"]')).toBeVisible({ timeout: 12000 });
  await down();
  let held = true, last = 50;
  for (;;) {
    const s = await page.evaluate(() => {
      const arc = document.querySelector<SVGElement>('.fishing-arc');
      if (document.querySelector('.fishing-result') || document.querySelector<HTMLButtonElement>('.fishing-action')?.disabled !== false) return null;
      return arc ? { hook: Number(arc.dataset.hook), fish: Number(arc.dataset.fish) } : { hook: 50, fish: 60 };
    });
    if (!s) break;
    if (s.hook + (s.hook - last) * 4 < s.fish !== held) { held = !held; await (held ? down() : up()); }
    last = s.hook;
    await page.waitForTimeout(30);
  }
  if (held) await up();
}

for (const [width, height] of [[375, 667], [1280, 720]]) test(`地图进入、钓上一尾、鱼谱记录 ${width}`, async ({ page }, info) => {
  test.setTimeout(90000);
  const phone = width === 375, errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height });
  await enterWithPlayer(page, hero('qi'));
  const before = await settledPlayer(page);
  await navigateTo(page, '地图');
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('map.png') });
  await page.getByRole('button', { name: '返回大厅' }).click();
  await toStream(page, phone);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(name + '.png') });
  await expect(page.getByRole('heading', { name: '灵溪浅滩' })).toBeVisible();
  await page.waitForTimeout(500);
  await shot('idle');
  await page.getByRole('button', { name: '抛竿', exact: true }).click();
  await expect(page.getByRole('button', { name: '提竿' })).toBeEnabled();
  await shot('waiting');
  const fight = page.waitForFunction(() => Number(document.querySelector('.fishing-arc')?.getAttribute('aria-valuenow')) > 60)
    .then(() => shot('fight'));
  await reel(page, phone ? 'mouse' : 'space');
  await fight;
  // 收场瞬间继续连按，不会误抛下一竿。
  await page.locator('.fishing-result').waitFor();
  await page.locator('.fishing-action').click();
  const card = page.getByRole('status', { name: '本竿结果' });
  await expect(card).toContainText('首次钓到');
  await page.waitForTimeout(400);
  await shot('result');
  const button = (await page.locator('.fishing-action').boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(height);
  expect(await page.locator('.fishing').evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
  const after = await settledPlayer(page);
  expect(after.fishing).toMatchObject({ landed: 1, used: 1, session: null });
  expect(after.fishing!.receipt!.stones).toBe(90);
  expect(after.stamina.current).toBe(before.stamina.current);
  await page.getByRole('button', { name: /^鱼谱/ }).click();
  await expect(page.locator('.fish-grid [data-known="true"]')).toHaveCount(1);
  await page.waitForTimeout(300);
  await shot('book');
  expect(errors).toEqual([]);
});

test('刷新后上一竿按离开结算并给保底，返回再进可继续', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await enterWithPlayer(page, hero('qi'));
  await toStream(page, false);
  await page.getByRole('button', { name: '抛竿', exact: true }).click();
  await expect(page.getByRole('button', { name: '提竿' })).toBeEnabled();
  await page.reload();
  await toStream(page, false);
  await expect(page.getByRole('status', { name: '本竿结果' })).toContainText('收竿离开');
  expect((await settledPlayer(page)).fishing).toMatchObject({ used: 1, landed: 0, session: null, receipt: { stones: 10 } });
  await page.waitForTimeout(750);
  await page.getByRole('button', { name: '再抛' }).click();
  await expect(page.getByRole('button', { name: '提竿' })).toBeEnabled();
  await page.getByRole('button', { name: '返回山河图' }).click();
  await expect.poll(async () => (await settledPlayer(page)).fishing!.session).toBeNull();
});

for (const [width, height] of [[375, 667], [1280, 720]]) test(`大厅直达垂钓，返回仍在大厅 ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height });
  const p = hero('qi');
  p.realm.periodIndex = 2;
  await enterWithPlayer(page, p);
  const entry = page.getByRole('navigation', { name: '随身玉简' }).getByRole('button', { name: '垂钓 今日有奖还剩 5 竿' });
  await expect(entry).toBeVisible();
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('lobby.png') });
  const box = (await entry.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  await entry.click();
  await expect(page.getByRole('heading', { name: '灵溪浅滩' })).toBeVisible();
  await page.getByRole('button', { name: '返回大厅' }).click();
  await expect(entry).toBeVisible();
  // 之后从地图进来，返回的仍是地图。
  await navigateTo(page, '地图');
  await expect(page.locator('[data-node-id="lingxi"]')).toContainText('有奖 5 竿');
  await page.locator('[data-node-id="lingxi"]').click();
  await expect(page.locator('.fishing-itinerary')).toContainText('鱼王大奖还剩 2 次');
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('node.png') });
  await page.getByRole('button', { name: '进入灵溪', exact: true }).click();
  await page.getByRole('button', { name: '返回山河图' }).click();
  await expect(page.locator('[data-node-id="lingxi"]')).toBeVisible();
});

test('断网时收竿，恢复后按原结果补交', async ({ page, context }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await enterWithPlayer(page, hero('qi'));
  await toStream(page, false);
  await page.getByRole('button', { name: '抛竿', exact: true }).click();
  await expect(page.getByRole('button', { name: '提竿' })).toBeEnabled();
  await context.setOffline(true);
  await reel(page, 'space');
  await page.waitForTimeout(1500);
  await context.setOffline(false);
  await expect(page.getByRole('status', { name: '本竿结果' })).toContainText('首次钓到', { timeout: 40000 });
  expect((await settledPlayer(page)).fishing).toMatchObject({ landed: 1, session: null });
});

test('练气前只提示境界，不进入', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await enterWithPlayer(page, hero('body'));
  await navigateTo(page, '地图');
  await page.locator('[data-node-id="lingxi"]').click();
  await page.getByRole('button', { name: '进入灵溪', exact: true }).click();
  await expect(page.getByText(/请修炼至练气初期后再来/)).toBeVisible();
  await expect(page.locator('.fishing')).toHaveCount(0);
});

for (const [width, height] of [[375, 667], [1280, 720]]) test(`翠微钓台与鱼王 ${width}`, async ({ page }, info) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width, height });
  await page.goto('/?fishingPreview=dusk&king');
  const shot = (name: string) => page.screenshot({ path: info.outputPath(name + '.png') });
  await page.getByRole('button', { name: '翠微钓台' }).click();
  await expect(page.getByRole('heading', { name: '翠微钓台' })).toBeVisible();
  await page.locator('.fishing-bg').evaluate((img: HTMLImageElement) => img.decode());
  await expect(page.locator('.fishing-news')).toContainText('今日鱼讯');
  await shot('idle');
  // 鱼王较难，脱钩后仍然保底，再试即可。
  const card = page.getByRole('status', { name: '本竿结果' });
  for (let tries = 0; tries < 3; tries++) {
    await page.locator('.fishing-action').click();
    await expect(page.getByRole('button', { name: '提竿' })).toBeEnabled();
    const flow = tries ? null : page.waitForFunction(() => document.querySelector('.arc-flow[data-on]')).then(() => shot('flow')).catch(() => undefined);
    await reel(page, 'mouse');
    await card.waitFor();
    if (await card.getByText('鱼王').count()) { void flow; break; }
    await page.waitForTimeout(800);
  }
  await expect(card).toContainText('鱼王大奖');
  await expect(card).toContainText('洗髓丹 +2');
  await expect(page.locator('.fishing-prize')).toContainText('今日还剩 1 次');
  await card.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  await page.waitForTimeout(400);
  await shot('king');
  expect(await page.locator('.fishing').evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
  await page.getByRole('button', { name: /^鱼谱/ }).click();
  await expect(page.locator('.fish-grid .king-seal')).toHaveCount(1);
  await page.locator('.fish-grid img').last().evaluate((img: HTMLImageElement) => img.decode());
  await page.waitForTimeout(600);
  await shot('book');
  const king = page.locator('.fish-grid [data-king]'), id = await king.getAttribute('data-fish');
  await king.getByRole('button').click();
  const detail = page.locator('.fish-detail');
  await expect(detail).toContainText('1 尾');
  await detail.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  await page.waitForTimeout(400);
  await shot('detail');
  expect(await detail.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole('button', { name: '返回列表' }).click();
  await expect(page.locator(`[data-fish="${id}"] button`)).toBeFocused();
  await expect(page.locator('.fish-grid').getByText(/今日鱼讯/)).toHaveCount(1);
  await page.locator('.fish-grid [data-known="false"] button').first().click();
  await expect(detail).toContainText('钓到后方知');
  await shot('unknown');
  await page.getByRole('button', { name: '返回列表' }).click();
  await page.getByRole('button', { name: '灵溪浅滩', exact: true }).last().click();
  await expect(page.locator('.fish-grid [data-known="true"]')).toHaveCount(1);
});

test('练气初期不能去翠微钓台', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, hero('qi'));
  await toStream(page, true);
  await expect(page.getByRole('button', { name: /翠微钓台.*练气后期开放/ })).toBeDisabled();
});
