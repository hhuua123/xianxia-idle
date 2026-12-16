import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
function fixture() {
  const now = Date.now();
  let p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'foundation';
  p.lifespan.base = 600;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(now / 1000)));
  p = g.executePetAction(
    p,
    g.createPetAction(p, { type: 'starter', speciesId: 'wolf' }),
    {},
    { keyLow: 4, keyHigh: 9 },
  ).nextState;
  p.pets!.activePetId = null;
  p.resources.spiritStone = g.unitsToMicros(5000);
  p.resources.wood = g.unitsToMicros(240);
  p.estate = { ...g.getEstate(p), puppet: g.getPuppet(p) };
  for (const row of p.estate.puppet!.stock) row[0] = 2000;
  expect(g.validPlayerSaveState(p)).toBe(true);
  return p;
}
for (const width of [375, 1280])
  test('图谱到营造与出战 ' + width, async ({ page }, info) => {
    test.setTimeout(60000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    const p = fixture();
    await enterWithPlayer(page, p);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 8500 });
    const snap = async (name: string) => {
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll('.pu-friends,.pu-book,.pu-vault-grid,.purify')].every(
              (el) => el.scrollWidth <= el.clientWidth + 1,
            ),
        ),
      ).toBe(true);
      await page
        .locator('.pu-friends img, .pu-vault-grid img, .auc-object, .game-options img')
        .evaluateAll((els) => Promise.all(els.map((el) => (el as HTMLImageElement).decode())));
      await page.screenshot({ path: info.outputPath(name + '.png') });
    };
    await navigateTo(page, '道友');
    await snap('intro');
    await click('修真道徒');
    await click('宇内道友');
    await click('营造傀儡');
    await click('筹备一号傀儡');
    await click('前往拍卖会');
    await click('查看今日拍单');
    await page.getByRole('button', { name: /^傀儡设计图/ }).click({ timeout: 5000 });
    await snap('lot');
    await click('一口价拍得 1,500');
    await click('确认拍得');
    await expect(page.locator('.pu-book')).toContainText('设计图已收入纳戒');
    await expect(page.getByRole('button', { name: '铸造营造傀儡模具' })).toHaveCount(0);
    await click('前往纳戒');
    await expect(page.getByRole('button', { name: '学习图纸' })).toBeVisible();
    await snap('drawing');
    await click('学习图纸');
    await expect.poll(async () => g.getPuppet(await settledPlayer(page)).drawing).toBe('learned');
    await click('返回道友');
    await click('筹备一号傀儡');
    await click('铸造营造傀儡模具');
    await expect(page.locator('.pu-parts')).toBeVisible();
    await snap('mold');
    const partGrid = page.locator('.pu-parts');
    const beforeCast = await partGrid.boundingBox();
    for (const name of g.puppetRules.parts) {
      await page
        .locator('.pu-parts')
        .getByRole('button', { name: new RegExp('^' + name) })
        .click();
      await click('升级' + name + ' ＋1');
    }
    expect(await partGrid.boundingBox()).toEqual(beforeCast);
    const spirit = page.getByRole('combobox', { name: '融灵灵兽' });
    await spirit.click();
    await expect(page.getByRole('option').last().locator('img')).toBeVisible();
    await expect(page.locator('.floating-text.is-action-notice')).toHaveCount(0, { timeout: 8000 });
    await snap('spirits');
    await page.keyboard.press('Escape');
    await expect(spirit).toBeFocused();
    await expect(page.getByRole('button', { name: '融灵激活' })).toBeDisabled();
    await spirit.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await click('融灵激活');
    await snap('fusion');
    await click('确认融灵');
    await expect(page.locator('.pu-stage')).toContainText('筑基初期');
    expect(await partGrid.boundingBox()).toEqual(beforeCast);
    await click('差遣');
    await click('洞府营造');
    await snap('jobs');
    for (const name of ['林场', '矿场', '药园', '灵田']) await click(name + ' 1级');
    await page.getByLabel('林场增加等级').fill('3');
    await expect(page.getByRole('button', { name: '灵脉 1级' })).toBeDisabled();
    await click('确认驻守');
    await expect(page.locator('.pu-book')).toContainText('林场 1/4');
    await snap('build');
    await click('工坊精炼');
    await click('确认驻守');
    await expect(page.locator('.pu-stage')).toContainText('工坊精炼');
    await click('聚灵阵');
    await click('确认驻守');
    await expect(page.locator('.pu-stage')).toContainText('聚灵阵');
    await click('灵根');
    await click('确认驻守');
    await expect(page.locator('.pu-stage')).toContainText('灵根');
    await click('随行出战');
    await click('上阵');
    await expect(page.locator('.pu-stage')).toContainText('随行出战');
    await click('部件');
    await snap('active');
    await click('灵材提纯 ›');
    await click('灵木');
    await click('千年玄木');
    await click('提纯');
    await expect(page.locator('.purify')).toContainText('已提纯');
    await page.keyboard.press('Escape');
    await navigateTo(page, '纳戒');
    await click('灵材藏阁');
    await click('千年玄木 × 1');
    await snap('vault');
    const end = await settledPlayer(page);
    expect(g.getPuppet(end).units[0].duty.kind).toBe('battle');
    expect(end.pets?.owned).toHaveLength(0);
    expect(end.inventory.length).toBe(p.inventory.length);
    await page.reload();
    await navigateTo(page, '道友');
    await expect(page.locator('.pu-roster')).toContainText('随行出战');
    await expect(page.locator('.pu-new')).toHaveCount(0);
    await click('一号傀儡详情');
    await expect(page.locator('.pu-stage')).toContainText('随行出战');
    expect(errors).toEqual([]);
  });
test('离线两天仅精炼首日溢出，纪要与纳戒一致', async ({ page }, info) => {
  const p = fixture(),
    s = g.getPuppet(p);
  s.drawing = 'learned';
  s.units.push({ grade: 1, parts: Array(9).fill(10), duty: { kind: 'refine' } });
  for (const { id } of g.puppetRules.resources) p.resources[id] = g.caveV2Capacity(p, id);
  const expected = g.getPuppet(g.applyCultivationTime(p, g.TIME.maxOfflineSeconds * 1000).nextState);
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, p, { awayMs: g.TIME.maxOfflineSeconds * 2000 });
  await page
    .getByRole('navigation', { name: '出关纪要翻页' })
    .getByRole('button', { name: /下一页/ })
    .click();
  await expect(page.getByText('傀儡 · 百年玄木')).toBeVisible();
  await page.screenshot({ path: info.outputPath('offline.png') });
  await page.keyboard.press('Escape');
  const q = await settledPlayer(page);
  expect(g.getPuppet(q).stock).toEqual(expected.stock);
});
for (const width of [375, 1280])
  test('元婴三具独立培养和差遣 ' + width, async ({ page }, info) => {
    const p = fixture(),
      s = g.getPuppet(p);
    p.realm.realmId = 'yuanying';
    p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
    s.drawing = 'learned';
    s.units.push(
      { grade: 3, parts: [30, 40, 30, 38, 40, 31, 38, 40, 30], duty: { kind: 'battle' } },
      { grade: 2, parts: [21, 20, 30, 24, 30, 20, 30, 30, 30], duty: { kind: 'refine' } },
    );
    expect(g.validPlayerSaveState(p)).toBe(true);
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await enterWithPlayer(page, p);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 5500 });
    const snap = async (name: string) => {
      await page
        .locator('.pu-friends img')
        .evaluateAll((els) => Promise.all(els.map((el) => (el as HTMLImageElement).decode())));
      expect(
        await page
          .locator('.pu-friends, .pu-card, .pu-detail-nav, .pu-book')
          .evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
      ).toBe(true);
      await page.screenshot({ path: info.outputPath(name + '.png') });
    };
    await navigateTo(page, '道友');
    await expect(page.locator('.pu-roster')).toContainText('2 / 3');
    await snap('roster');
    await click('筹备三号傀儡');
    await click('铸造营造傀儡模具');
    await click('升级头部 ＋1');
    await expect(page.locator('.pu-foot')).toContainText('头部已升至 1 级');
    await click('切换至一号');
    await expect(page.locator('.pu-stage')).toContainText('随行出战');
    await click('差遣');
    await click('工坊精炼');
    await expect(page.locator('.pu-book')).toContainText('二号傀儡驻守');
    await expect(page.getByRole('button', { name: '确认驻守' })).toBeDisabled();
    await click('切换至二号');
    await click('差遣');
    await click('灵根');
    await click('确认驻守');
    await expect(page.locator('.pu-stage')).toContainText('灵根');
    await snap('second');
    await click('‹ 返回列表');
    await expect(page.locator('.pu-roster')).toContainText('3 / 3');
    await expect(page.locator('.pu-new')).toHaveCount(0);
    await snap('full');
    await page.reload();
    await navigateTo(page, '道友');
    await click('三号傀儡详情');
    await expect(page.locator('.pu-parts [aria-pressed="true"]')).toContainText('1 级');
    const saved = g.getPuppet(await settledPlayer(page));
    expect(saved.units.map((u) => u.duty.kind)).toEqual(['battle', 'root', 'idle']);
    expect(saved.units.map((u) => u.parts[1])).toEqual([40, 20, 1]);
    expect(saved.stock.map((r) => r[0])).toEqual([1948, 1948, 1949, 1949]);
  });

for (const width of [375, 1280])
  test('傀儡九级后期、十级备料突破，重载保留战力 ' + width, async ({ page }, info) => {
    const p = fixture();
    p.realm.realmId = 'jindan';
    p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
    const workshop = g.getPuppet(p);
    workshop.drawing = 'learned';
    workshop.units.push({ grade: 1, parts: [10, 9, 10, 10, 10, 10, 10, 10, 10], duty: { kind: 'battle' } });
    workshop.stock.forEach((row, i) => {
      row[1] = i < 2 ? 10 : 5;
    });
    p.estate!.puppet = workshop;
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await enterWithPlayer(page, p);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 5500 });
    await navigateTo(page, '道友');
    await expect(page.locator('.pu-roster')).toContainText('筑基后期');
    await click('一号傀儡详情');
    await expect(page.locator('.pu-stage')).toContainText('筑基后期');
    const grid = page.locator('.pu-parts');
    const initial = await grid.boundingBox();
    await click('升级头部 ＋1');
    const bill = page.locator('.pu-cost');
    await expect(bill).toContainText('千年灵谷');
    expect(await grid.boundingBox()).toEqual(initial);
    await expect(bill).toContainText('千年玄木');
    await expect(bill).toContainText('千年玄铁');
    await expect(bill).toContainText('千年灵草');
    const button = page.getByRole('button', { name: '突破至蓝色 · 金丹' });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('advance.png') });
    await button.click();
    await expect(page.locator('.pu-stage')).toContainText('金丹初期');
    expect(await grid.boundingBox()).toEqual(initial);
    const q = await settledPlayer(page);
    expect(g.getPuppet(q).stock.map((row) => row[1])).toEqual([0, 0, 0, 0]);
    expect(g.createPlayerTeam(q)[1].stats).toEqual(
      g.getRealmBaseAttributes({ realmId: 'jindan', periodIndex: 0, layer: 1 }),
    );
    await page.reload();
    await navigateTo(page, '道友');
    await expect(page.locator('.pu-roster')).toContainText('金丹初期');
  });

for (const [width, height] of [
  [375, 667],
  [1280, 800],
  [1440, 900],
]) {
  test('部件与差遣操作区不跳动 ' + width, async ({ page }, info) => {
    const p = fixture();
    const workshop = g.getPuppet(p);
    workshop.stock[0][0] = 1234567;
    workshop.drawing = 'learned';
    workshop.units.push({ grade: 1, parts: [10, 1, 1, 1, 1, 1, 1, 1, 1], duty: { kind: 'idle' } });
    p.estate!.puppet = workshop;
    await page.setViewportSize({ width, height });
    await enterWithPlayer(page, p);
    await navigateTo(page, '道友');
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('一号傀儡详情');
    await page.evaluate(() => document.fonts.ready);
    if (width === 1440) await page.evaluate(() => document.documentElement.classList.add('dark'));
    const boxes = (selector: string) =>
      page.locator(selector).evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return [x, y, width, height];
        }),
      );
    const frame = '.pu-stage, .pu-stage img, .pu-tabs button, .pu-command .game-btn--primary, .pu-foot';
    const parts = '.pu-parts button, .pu-cost img';
    const jobs = '.pu-jobs button';
    const buildings = '.pu-build button, .pu-build input';
    const base = await boxes(frame);
    const slots = await boxes(parts);
    const sameFrame = async () => {
      expect(await boxes(frame)).toEqual(base);
      await expect(page.locator('.pu-command')).toBeInViewport({ ratio: 1 });
      expect(
        await page
          .locator('.pu-work *, .pu-console, .pu-stage')
          .evaluateAll((nodes) =>
            nodes
              .filter(
                (el) =>
                  el.clientWidth &&
                  (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1),
              )
              .map((el) => el.className),
          ),
      ).toEqual([]);
    };
    await click('左手 10 级');
    await expect(page.locator('.pu-command .game-btn--primary')).toBeDisabled();
    await sameFrame();
    expect(await boxes(parts)).toEqual(slots);
    await page.screenshot({ path: info.outputPath('capped.png') });
    await click('头部 1 级');
    await click('升至 10 级');
    await click('升级头部 ＋9');
    await expect(page.locator('.pu-foot')).toContainText('头部已升至 10 级');
    await sameFrame();
    expect(await boxes(parts)).toEqual(slots);
    await click('差遣');
    const orders = await boxes(jobs);
    for (const job of ['随行出战', '工坊精炼', '照料药圃', '聚灵阵', '灵根', '待命', '洞府营造']) {
      await click(job);
      await sameFrame();
      expect(await boxes(jobs)).toEqual(orders);
    }
    const cells = await boxes(buildings);
    for (const name of ['灵田', '矿场', '药园', '林场']) {
      await click(name + ' 1级');
      expect(await boxes(buildings)).toEqual(cells);
    }
    await page.getByLabel('林场增加等级').fill('3');
    await sameFrame();
    await page.screenshot({ path: info.outputPath('orders.png') });
    await click('确认驻守');
    await expect(page.locator('.pu-current')).toContainText('林场 1/4');
    await sameFrame();
    expect(await boxes(buildings)).toEqual(cells);
    await click('灵根');
    await click('确认驻守');
    await expect(page.locator('.pu-current')).toContainText('灵根');
    expect(await boxes(jobs)).toEqual(orders);
    await sameFrame();
    await click('部件');
    expect(await boxes(parts)).toEqual(slots);
  });
}

for (const width of [375,1280]) test('全根改名 ' + width,async({page},info)=>{
  const p=fixture();
  const s=g.getPuppet(p);
  s.drawing='learned';
  s.units.push({grade:1,parts:Array(9).fill(1),duty:{kind:'idle'}});
  await page.setViewportSize({width,height:width===375?667:800});
  await enterWithPlayer(page,p);
  await navigateTo(page,'道友');
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await btn('一号傀儡详情').click();
  await btn('改名').click();
  const name=page.getByLabel('傀儡新名');
  await name.fill('管理员');
  await expect(btn('确认改名')).toBeDisabled();
  await name.fill('天枢');
  await page.screenshot({path:info.outputPath('rename.png')});
  await btn('确认改名').click();
  await expect(page.locator('.pu-stage')).toContainText('天枢');
  await btn('差遣').click();
  await btn('灵根').click();
  await btn('全部灵根').click();
  await btn('确认驻守').click();
  await expect(page.locator('.pu-current')).toContainText('全部灵根');
  await page.screenshot({path:info.outputPath('roots.png')});
  const after=await settledPlayer(page);
  expect(after.resources.spiritStone).toBe(g.unitsToMicros(3000));
  expect(g.getPuppet(after).units[0]).toMatchObject({name:'天枢',duty:{kind:'root',element:'all'}});
});
