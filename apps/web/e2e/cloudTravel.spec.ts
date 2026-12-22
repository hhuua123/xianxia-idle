import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
function body() {
  const p = g.testSpiritRoots(g.createInitialPlayerState(), 7, 19).nextState;
  p.realm.realmId = 'body';
  p.lifespan.base = g.getRealmConfig('body').baseLifespan;
  p.mapProgress.lessons = g.availableLessons(p);
  return p;
}
for (const width of [375, 1280])
  test('设置练习与云游 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 840 });
    await enterWithPlayer(page, body(), { autoFlush: false });
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    const shot = async (name: string) => {
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
    };
    const initial = await settledPlayer(page);
    await shot('lobby');
    await btn('设置').click();
    await page.locator('.ct-account img').evaluate((img: HTMLImageElement) => img.decode());
    await shot('settings');
    await page.locator('.ct-banner').click();
    await page.locator('.ct-preload').evaluate((img: HTMLImageElement) => img.decode());
    await shot('practice');
    for (const game of [0, 2, 3, 4, 5, 6]) {
      await btn(g.TRAVEL.games[game].name).click();
      await page.locator('.ct-primary').click();
      await expect(page.locator('.ct-board')).toBeVisible();
      await shot('game-' + game);
      await btn('玩法说明').click();
      await btn('知道了').click();
      // 画面内文字较小，实际点击范围在上下各多出 7px。
      await expect.poll(() => btn('结束练习').evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [-4, rect.height + 4].every(y =>
          el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + y))
        );
      })).toBe(true);
      await btn('结束练习').click();
    }
    await btn('聚灵归一').click();
    await page.locator('.ct-tiers button').last().click();
    await page.locator('.ct-primary').click();
    await shot('board');
    const board = page.locator('.ct-board');
    expect((await board.boundingBox())!.width).toBeLessThan(width);
    await expect(board.locator('button')).toHaveCount(25);
    const numbers = await board.locator('button').allTextContents();
    const i = numbers.findIndex((v, k) => (k % 5 !== 4 && v === numbers[k + 1]) || v === numbers[k + 5]);
    await board.locator('button').nth(i).click();
    await expect(page.locator('.ct-play p')).toContainText(/本手合成|免费重排/);
    await btn('结束练习').click();
    await page.getByRole('dialog', { name: '小游戏练习' }).getByLabel('关闭').click();
    await page.getByRole('dialog', { name: '系统设置' }).getByLabel('关闭').click();
    const after = await settledPlayer(page);
    expect(after.travel).toEqual(initial.travel);
    expect(after.immortalFate).toEqual(initial.immortalFate);
    expect(after.stamina).toEqual(initial.stamina);
    await expect(page.locator('.lv2-quick .ct-entry')).toHaveCount(0);
    await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: /地图/ }).click();
    const shortcuts = page.locator('.atlas-summary .atlas-location');
    await expect(shortcuts).toContainText('当前所在');
    await expect(shortcuts.locator('.ct-entry')).toBeInViewport({ ratio: 1 });
    await shot('map');
    await expect(page.getByRole('region', { name: '修炼操作' }).locator('.ct-entry')).toHaveCount(0);
    await shortcuts.getByRole('button', { name: '云游四方' }).click();
    await shot('travel');
    await page.locator('.ct-primary').click();
    await expect(page.locator('.ct-travel h3').first()).toContainText('第 1 段');
    await shot('event');
    const started = await settledPlayer(page);
    expect(started.stamina.current).toBe(initial.stamina.current - 3);
    await page.getByRole('dialog', { name: '云游四方' }).getByLabel('关闭').click();
    await expect(shortcuts.getByRole('button', { name: '继续游历' })).toHaveText('续游');
    await shortcuts.getByRole('button', { name: '继续游历' }).click();
    await btn('放弃本趟').click();
    const leave = page.getByRole('dialog', { name: '提前回程' });
    await expect(leave).toContainText('精力不退还');
    await expect(leave.getByRole('button', { name: '确认回程' })).toBeDisabled();
    await leave.getByRole('button', { name: '确认回程' }).click();
    await expect(page.locator('.ct-primary')).toContainText('出发');
    expect((await settledPlayer(page)).travel?.recent).toHaveLength(1);
    await page.getByRole('dialog', { name: '云游四方' }).getByLabel('关闭').click();
    await expect(shortcuts.getByRole('button', {name:'云游四方'})).toBeVisible();
  });
test('云端洞府完成一局，刷新后不重复结算', async ({ page }, info) => {
  const p = body();
  p.travel = g.travelState(p, 0);
  p.travel.active = {
    zone: 0,
    path: [8],
    loot: [],
    result: '',
    line: '洞府',
    turn: 0,
    next: null,
    game: 4,
    puzzle: null,
  };
  await enterWithPlayer(page, p, { autoFlush: false });
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: /地图/ }).click();
  await page.locator('.atlas-location .ct-entry').click();
  await page.locator('.ct-primary').click();
  const start = await settledPlayer(page);
  for (let i = 0; i < 5; i++) {
    const q = (await settledPlayer(page)).travel!.active!.puzzle!;
    expect(q.step).toBe(i);
    await page
      .locator('.ct-board button')
      .nth((q.board[0] + 4) % 5)
      .click();
  }
  await expect(page.locator('.ct-loot')).toContainText(/仙缘 ×5|1小时闭关令 ×1/);
  const win = page.getByRole('dialog', { name: '破解成功' });
  await expect(win.getByLabel('本局收获')).toContainText(/仙缘 ×5|1小时闭关令 ×1/);
  await expect(win.locator('.ct-time')).toContainText('新纪录');
  await win.getByRole('button', { name: '知道了' }).click();
  await page.reload();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: /地图/ }).click();
  await page.locator('.atlas-location .ct-entry').click();
  await expect(page.locator('.ct-loot')).toContainText(/仙缘 ×5|1小时闭关令 ×1/);
  await expect(win).toHaveCount(0);
  const time = (await settledPlayer(page)).travel!.records!.best[12];
  expect(time).toBeGreaterThan(0);
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 780 });
    await page.getByRole('button', { name: '小游戏纪录', exact: true }).click();
    const board = page.getByRole('region', { name: '小游戏纪录' });
    await expect(board.locator('.ct-record').nth(4)).toContainText(/五行破阵.*最长 1.*初识 .*秒/);
    await page.screenshot({ path: info.outputPath('records-' + width + '.png') });
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.screenshot({ path: info.outputPath('travel-' + width + '.png') });
  }
  const loaded=await settledPlayer(page);
  const tokens=g.countUnlockedItem(loaded,'retreat_1h')-g.countUnlockedItem(start,'retreat_1h');
  expect([tokens,loaded.immortalFate-start.immortalFate]).toEqual(tokens?[1,0]:[0,5]);
});
test('练气从地图开启高难，普通额度用完仍发高难奖励', async ({ page }) => {
  const p = body();
  p.realm.realmId = 'qi';
  p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  p.mapProgress.lessons = g.availableLessons(p);
  const now = Date.now();
  p.travel = g.travelState(p, g.getMapDayKey(Math.floor(now / 1000)));
  p.travel.normal = 20;
  p.travel.wins[0] = 3;
  const puzzle = g.createPuzzle(0, 1, now, () => 0.123);
  puzzle.board = Array.from({ length: 25 }, (_, i) => (i === 0 ? 13 : 1 + (i % 6)));
  p.travel.active = {
    zone: 1,
    path: [8],
    loot: [],
    result: '',
    line: '洞府',
    turn: 0,
    next: null,
    game: 0,
    puzzle,
  };
  await enterWithPlayer(page, p, { autoFlush: false });
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: /地图/ }).click();
  await page.locator('.atlas-masthead .ct-entry').click();
  await page.locator('.ct-board button').first().click();
  await expect(page.locator('.ct-board[data-stage=increment] button').first()).toHaveText('14');
  await expect(page.locator('.ct-loot')).toContainText(/仙缘 ×10|1小时闭关令 ×1/);
  await expect(page.getByRole('dialog',{name:'破解成功'})).toContainText(/仙缘 ×10|1小时闭关令 ×1/);
  const after = await settledPlayer(page);
  expect(after.travel?.normal).toBe(20);
  const tokens=g.countUnlockedItem(after,'retreat_1h')-g.countUnlockedItem(p,'retreat_1h');
  expect([tokens,after.travel?.hard]).toEqual(tokens?[1,0]:[0,10]);
});

for (const game of [0, 1]) {
  test(g.TRAVEL.games[game].name + '先合并再落子', async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const p = body();
    const now = Date.now();
    p.travel = g.travelState(p, g.getMapDayKey(Math.floor(now / 1000)));
    const puzzle = g.createPuzzle(game, 0, now, () => 0.1);
    // L-shaped cluster. The upgraded digit also has to fall one row.
    puzzle.board = [1, 2, 3, 4, 5, 2, 3, 4, 5, 6, 3, 4, 5, 6, 1, 4, 2, 4, 1, 2, 3, 2, 3, 6, 5];
    puzzle.board[15] = game ? 6 : 11;
    puzzle.board[20] = puzzle.board[21] = game ? 6 : 12;
    p.travel.active = {
      zone: 0,
      path: [8],
      loot: [],
      result: '',
      line: '洞府',
      turn: 0,
      next: null,
      game,
      puzzle,
    };
    await enterWithPlayer(page, p, { autoFlush: false });
    await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: /地图/ }).click();
  await page.locator('.atlas-location .ct-entry').click();
    const grid = page.locator('.ct-board');
    const buttons = grid.locator('button');
    await buttons.nth(15).click();
    await expect(grid).toHaveAttribute('data-stage', game ? 'roll' : 'gather');
    await expect(buttons.nth(15)).toHaveAttribute('aria-disabled', 'true');
    const path = await buttons
      .nth(21)
      .evaluate((b) =>
        (b.getAnimations()[0].effect as KeyframeEffect).getKeyframes().map((k) => k.transform),
      );
    expect(path).toHaveLength(3);
    expect(String(path[1]).includes('rotate')).toBe(game === 1);
    await page.screenshot({ path: info.outputPath('merge.png') });
    await expect(grid).toHaveAttribute('data-stage', 'fall');
    await expect(buttons.nth(20)).toHaveText(game ? '7' : '13');
    const fall = await buttons.nth(20).evaluate((b) => b.getAnimations()[0].effect!.getTiming().duration);
    expect(Number(fall)).toBeGreaterThanOrEqual(500);
    await expect(page.locator('.ct-loot')).toContainText(/仙缘 ×5|1小时闭关令 ×1/, { timeout: 15000 });
  });
}

test('阵纹翻牌和藏珠换位', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, body(), { autoFlush: false });
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.locator('.ct-banner').click();
  const grid = page.locator('.ct-board');
  const buttons = grid.locator('button');
  await page.getByRole('button', { name: '阵纹记忆' }).click();
  await page.locator('.ct-primary').click();
  await expect(grid.locator('[data-face=true]')).toHaveCount(9);
  expect(new Set(await grid.locator('.ct-face').allTextContents()).size).toBe(9);
  await expect(grid).toHaveAttribute('data-stage', 'hide');
  await expect(grid.locator('[data-face=true]')).toHaveCount(0);
  await expect(grid.locator('[data-lit=true]')).toHaveCount(1);
  const first = await buttons.evaluateAll((bs) => bs.findIndex((b) => b.dataset.lit === 'true'));
  await page.screenshot({ path: info.outputPath('light.png') });
  await expect(grid).toHaveAttribute('data-stage', 'ready');
  await buttons.nth(first).click();
  await expect(buttons.nth(first)).toHaveAttribute('data-face', 'true');
  await expect(grid).toHaveAttribute('data-stage', 'ready');
  await expect(grid.locator('[data-face=true]')).toHaveCount(0);
  await expect(page.locator('.ct-play p')).toContainText('1 / 4');
  await page.getByRole('button', { name: '结束练习' }).click();
  await page.getByRole('button', { name: '老道藏珠' }).click();
  await page.locator('.ct-primary').click();
  await expect(grid.locator('.ct-pearl')).toBeVisible();
  await page.waitForFunction(
    () => {
      const dy = [...document.querySelectorAll('.ct-game-6 button')].map(
        (b) => new DOMMatrix(getComputedStyle(b).transform).m42,
      );
      return Math.max(...dy) > 38 && Math.min(...dy) < -38;
    },
    undefined,
    { timeout: 4000 },
  );
  await page.screenshot({ path: info.outputPath('swap.png') });
  await expect(grid).toHaveAttribute('data-stage', 'ready');
  await expect(buttons).toHaveText(['一', '二', '三'], { useInnerText: true });
});

test('点化最后一步失败，只展示本局所得', async ({ page }, info) => {
  await page.setViewportSize({width:375,height:667});
  const p = body();
  p.travel = g.travelState(p, 0);
  const puzzle = g.createPuzzle(0, 0, Date.now(), () => 0.15);
  puzzle.energy = 1;
  puzzle.board = Array.from({length:25}, (_,i) => 1 + (i % 6));
  p.travel.active = {zone:0, path:[2,8], line:'洞府', turn:0, next:null, game:0,
    loot:['灵石 ×50'], result:'', puzzle};
  await enterWithPlayer(page, p, {autoFlush:false});
  await page.getByRole('navigation', {name:'主导航'}).getByRole('button',{name:/地图/}).click();
  await page.locator('.atlas-location .ct-entry').click();
  await page.locator('.ct-board button').first().click();
  const loss = page.getByRole('dialog',{name:'破解失败'});
  await expect(loss).toContainText('灵石 ×8');
  await expect(loss).not.toContainText('灵石 ×50');
  await page.screenshot({path:info.outputPath('loss.png')});
  await loss.getByRole('button',{name:'知道了'}).click();
  await expect(page.locator('.ct-loot')).toContainText('灵石 ×50、灵石 ×8');
});

for (const zone of [0,1]) test('游历遭遇和战斗使用同一头像 ' + zone, async ({page}, info) => {
  const p = body();
  p.realm.realmId = 'qi';
  p.lifespan.base = g.getRealmConfig('qi').baseLifespan;
  p.mapProgress.lessons = g.availableLessons(p);
  p.travel = g.travelState(p, 0);
  const config = g.TRAVEL.zones[zone];
  p.travel.active = {zone,path:[0],line:g.TRAVEL.events[0].lines[zone][0],turn:0,next:null,
    game:null,loot:[],result:'',puzzle:null};
  await page.setViewportSize({width:375,height:667});
  await enterWithPlayer(page,p,{autoFlush:false});
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:/地图/}).click();
  await page.locator('.atlas-location .ct-entry').click();
  await page.getByAltText(config.enemy).evaluate((i:HTMLImageElement) => i.decode());
  await page.screenshot({path:info.outputPath('foe.png')});
  await page.getByRole('button',{name:'迎战',exact:true}).click();
  const enemy = page.locator('.xl-portrait img[src="'+config.portrait+'"]').first();
  await expect(enemy).toBeVisible();
  await enemy.evaluate((i:HTMLImageElement) => i.decode());
});

test('练习通关留下本机纪录，不写入存档', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, body(), { autoFlush: false });
  const open = async () => {
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.locator('.ct-banner').click();
    await page.getByRole('button', { name: '五行破阵' }).click();
  };
  await open();
  await expect(page.locator('.ct-best')).toContainText('暂无');
  await page.locator('.ct-primary').click();
  const elements = g.elements;
  for (let i = 0; i < 5; i++) {
    await expect(page.locator('.ct-play p')).toContainText('第 ' + (i + 1) + ' 道');
    const now = elements.indexOf((await page.locator('.ct-rune').textContent())!);
    await page.locator('.ct-board button').nth((now + 4) % 5).click();
  }
  const win = page.getByRole('dialog', { name: '破解成功' });
  await expect(win).toContainText('新纪录');
  await page.screenshot({ path: info.outputPath('practice-win.png') });
  await win.getByRole('button', { name: '知道了' }).click();
  await expect(page.locator('.ct-best')).toContainText(/最快 [\d.]+ 秒.*最长连胜 1/);
  await page.screenshot({ path: info.outputPath('practice-best.png') });
  await page.reload();
  await open();
  await expect(page.locator('.ct-best')).toContainText(/最快 [\d.]+ 秒/);
  expect((await settledPlayer(page)).travel).toBeUndefined();
});
