import { chooseGameOption } from './gameSelect';
import { expect, test, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

test.use({ hasTouch: true, isMobile: true });
const g = ('default' in shared ? shared.default : shared) as typeof shared;

// 通过隔离服务进入真实大厅。填满背包，覆盖长数字、内滚动和弹窗里的操作。
function playerWithInventory(starter = true, weaponCount = 35) {
  let player = g.testSpiritRoots(g.createInitialPlayerState(), 7, 19).nextState;
  player.mapProgress.tianchuanCleared = g.TIANCHUAN.stages.length;
  player.realm.realmId = 'foundation';
  player.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  player = g.joinSect(player, 'qingyun').nextState;
  player.sect.rank = 3;
  player = g.migrateQiEconomyV2(g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(player, 0), 1), 2), 3, true);
  if (starter) {
    player = g.executePetAction(player, g.createPetAction(player, { type: 'starter', speciesId: 'wolf' }), {}, { keyLow: 4, keyHigh: 9 }).nextState;
  }
  player.alchemy = { ...g.freshAlchemy(), apprenticed: true, rank: 1, learnedRecipes: g.ALCHEMY.recipes.filter(r => r.rank === 1).map(r => r.id) };
  player.forging = { ...g.freshForging(), apprenticed: true, rank: 1, manualRanks: [1] };
  player.mapProgress.lessons = [...g.GUIDE_MODULES];
  player.mapProgress.currentMapNodeId = 'qingshilin';
  player.mapProgress.realms.qingshilin.exploration = 29;
  player.spiritArrayLevel = 25;
  player.spiritQi = g.getSpiritArrayLevel(25, 2).poolCapacity;
  player.resources.spiritStone = g.unitsToMicros(20000000);
  player = g.addItem(player, 'pet_marrow', 30).nextState;
  player = g.addItem(player, 'pet_blood_wolf_drop', 2).nextState;
  for (let i = 0; i < weaponCount; i++) player = g.addItem(player, 'baiyushan_blade').nextState;
  return player;
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function checkScreen(page: Page, name: string) {
  const problems = await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const dialog = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).at(-1);
    const root = dialog ?? document.querySelector('.lobby-subview') ?? document.body;
    const errors: string[] = [];
    if (document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1)
      errors.push('整页超出视口');
    if (dialog?.hasAttribute('data-phone-dialog') && dialog.clientHeight > innerHeight * 0.85)
      errors.push('弹窗过高');
    if (root.querySelector('.phone-turns,[data-phone-away]')) errors.push('仍有自动翻页');
    for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
      const r = el.getBoundingClientRect();
      if (!r.height || !r.width || el.matches('.sr-only, [aria-hidden=true]')) continue;
      const style = getComputedStyle(el);
      const dx = el.scrollWidth - el.clientWidth;
      const dy = el.scrollHeight - el.clientHeight;
      const id = el.classList[0] || el.tagName;
      const localScroll = el.closest('.phone-sheet,.ns-candidate-scroll,.inventory-list-scroll');
      if ((dy > 2 && !localScroll && /auto|scroll/.test(style.overflowY)) || (dx > 2 && /auto|scroll/.test(style.overflowX)))
        errors.push(id + ' 可滚动 ' + dx + '×' + dy);
      // 地图画布自身可平移，所有地点还可从同屏下拉框直达。
      if (el.matches('button, input, select, [role=tab]') && !el.closest('.atlas-viewport')
        && ((!localScroll && (r.bottom > innerHeight + 1 || r.top < -1)) || r.right > innerWidth + 1 || r.left < -1))
        errors.push(id + ' 超出屏幕 ' + el.textContent?.slice(0, 14));
    }
    return errors;
  });
  expect.soft(problems, name).toEqual([]);
}

for (const [width, height] of [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932]]) {
  test('手机各主界面不滚动 ' + width + '×' + height, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await enterWithPlayer(page, playerWithInventory());
    await checkScreen(page, '大厅');
    for (const name of ['灵兽', '内视', '图鉴', '灵根', '纳戒', '坊市', '洞府', '师门', '功法', '道友', '地图']) {
      await navigateTo(page, name);
      await expect(page.locator('.lobby-subview')).toBeVisible();
      await checkScreen(page, name);
    }
    if(width===375){
      const places=page.getByRole('combobox', { name: '选择地图地点', exact: true });
      await places.tap();
      await expect(places).toHaveAttribute('aria-expanded', 'true');
      await page.screenshot({path:test.info().outputPath('map-picker.png')});
      await page.keyboard.press('Escape');
      await expect(places).toBeVisible();
    }
    await chooseGameOption(page.getByRole('combobox', { name: '选择地图地点', exact: true }), 'wending');
    await expect(button(page, '进入问鼎碑')).toBeVisible();
    await checkScreen(page, '地图行程');
    await page.keyboard.press('Escape');
    await navigateTo(page, '修炼');
    await page.getByRole('button', { name: /^天机系统/ }).click();
    await page.getByRole('button', { name: '宗门援助' }).click();
    await expect(page.locator('.sys-card h4')).toHaveText('宗门援助');
    await checkScreen(page, '天机系统');
    for (const tab of ['天机抽奖', '系统回收']) {
      await page.getByRole('tab', { name: new RegExp(tab) }).click();
      await checkScreen(page, tab);
    }
  });
}

test('灵兽同屏比较、领养、修炼、嵌套确认与重新读档', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, playerWithInventory(false));
  await navigateTo(page, '灵兽');
  await expect(page.locator('.pet-starter-card:visible')).toHaveCount(3);
  await checkScreen(page, '三选一');
  await page.locator('.pet-starter-card').first().click();
  await button(page, '结为伙伴').click();
  await expect(page.locator('.pv-dock')).toBeVisible();
  await expect(page.locator('.pet-stats dd:visible')).toHaveCount(12);
  await expect(page.getByLabel('血脉进度')).toBeVisible();
  const initial = (await settledPlayer(page)).pets!.owned[0].v3!.node;
  for (const name of ['修炼', '洗练', '吸纳', '潜能', '进阶']) {
    await page.locator('.pv-dock').getByRole('button', { name, exact: true }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await checkScreen(page, '灵兽' + name);
    if (name === '修炼') {
      await button(page, '修炼一阶').click();
      await expect.poll(async () => (await settledPlayer(page)).pets!.owned[0].v3!.node).toBe(initial + 1);
    } else if (name === '洗练') {
      await button(page, '洗练十次').click();
      await expect.poll(async () => (await settledPlayer(page)).pets!.owned[0].v3!.refineCount).toBeGreaterThan(0);
      await expect(page.locator('dialog[open]')).toHaveCount(1);
      await checkScreen(page, '洗练完成');
    }
    await page.locator('dialog[open] .scroll-modal-close').click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  }
  await page.reload();
  await navigateTo(page, '灵兽');
  await expect(page.locator('.pet-hero')).toBeVisible();
  expect((await settledPlayer(page)).pets!.owned[0].v3!.node).toBe(initial + 1);
});

test('纳戒滚动后查看装备、保留位置和切换到桌面', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, playerWithInventory());
  await navigateTo(page, '纳戒');
  const list = page.locator('.inventory-rows .inventory-list-scroll');
  const rows = list.locator('.inventory-row');
  await expect(rows).toHaveCount(36);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeInViewport({ratio: 1});
  const position = await list.evaluate(el => el.scrollTop);
  expect(position).toBeGreaterThan(0);
  await checkScreen(page, '纳戒末尾');
  await page.locator('.inventory-row:visible').last().click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await checkScreen(page, '装备详情');
  await expect(button(page, '穿戴装备')).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: /^同部位比较/ }).click();
  await checkScreen(page, '同部位比较');
  await button(page, '查看全部属性').click();
  await checkScreen(page, '同部位全部属性');
  await page.keyboard.press('Escape');
  await expect(button(page, '穿戴装备')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await list.evaluate(el => el.scrollTop)).toBe(position);
  await page.setViewportSize({ width: 1280, height: 800 });
  await rows.first().scrollIntoViewIfNeeded();
  await expect(rows.first()).toBeInViewport();
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeInViewport();
  await checkScreen(page, '宽屏纳戒末尾');
  await navigateTo(page, '灵兽');
  await expect(page.locator('.pv-cultivation')).toBeVisible();
  await expect(page.locator('.pv-dock')).toHaveCount(0);
});

test('同部位装备滚动、法宝材料展示和二次复核', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  let player=playerWithInventory();
  player.realm.realmId='jindan';
  player.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  for(const id of g.ART.raw)player=g.addItem(player,id,3).nextState;
  await enterWithPlayer(page,player);
  await navigateTo(page, '内视');
  await button(page, '管理武器').click();
  await expect(page.locator('[data-candidate]')).toHaveCount(36);
  await page.locator('[data-candidate]').last().click();
  await expect(page.getByRole('button', { name: /^换上/ })).toBeInViewport({ ratio: 1 });
  await checkScreen(page, '换装比较');
  await page.keyboard.press('Escape');
  await button(page, '本命法宝').click();
  await button(page,'炼制').click();
  await expect(page.locator('.fb-materials > div')).toHaveCount(4);
  await checkScreen(page, '开炉前核对');
  await button(page,'炼制 · 3,000 灵石').click();
  await expect(button(page, '确认炼制')).toBeInViewport({ ratio: 1 });
  await checkScreen(page, '确认炼制');
});

test('功法配招、演武和战报回放', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, playerWithInventory());
  await navigateTo(page, '功法');
  await button(page, '攻击功法').click();
  await checkScreen(page, '攻击功法');
  await button(page, '演武木人桩').click();
  await button(page, '开始演武').click();
  await checkScreen(page, '演武中');
  await button(page, '跳过直达结算').click();
  await expect(button(page, '实战诊断')).toBeInViewport({ ratio: 1 });
  await checkScreen(page, '演武结束');
  await button(page, '实战诊断').click();
  await checkScreen(page, '实战诊断');
  await page.keyboard.press('Escape');
  await button(page, '演武战报回放').click();
  await expect(page.getByRole('dialog', { name: '演武战报' })).toBeVisible();
  await checkScreen(page, '战报回放');
});

test('灵兽收服与坊市物资能滚到末尾', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterWithPlayer(page, playerWithInventory());
  await navigateTo(page, '灵兽');
  await page.locator('.pet-roster-empty').first().click();
  for (const name of ['收服', '炼气器铺']) {
    if (name === '炼气器铺') {
      await navigateTo(page, '坊市');
      const shelf = page.getByRole('button', { name: /^炼气器铺/ });
      await shelf.scrollIntoViewIfNeeded();
      await shelf.click();
    }
    const panel = page.getByRole('dialog', { name, exact: true });
    await expect(panel).toBeVisible();
    const body = panel.locator('.phone-sheet').first();
    await body.evaluate(el => el.scrollTop = el.scrollHeight);
    expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await checkScreen(page, name);
    await panel.getByRole('button', { name: '关闭', exact: true }).click();
  }
});

test('登录线路设置的无效地址在当前弹窗提示', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  await button(page, '线路设置').click();
  const panel = page.getByRole('dialog', { name: '线路设置' });
  await panel.getByLabel('后端服务器地址').fill('http://');
  await panel.getByRole('button', { name: '保存线路' }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await checkScreen(page, '线路错误');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('秘境通关后，扫荡与自动历练在行程首页，收起后返回地图', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const player = playerWithInventory(true, 30); // 给扫荡令留出一格。
  player.mapProgress.realms.qingshilin = { exploration: g.MAP_CONFIG.explorationMax, bossDefeated: true, claimedMilestones: [] };
  await enterWithPlayer(page, g.addItem(player, 'map_token', 12).nextState);
  await navigateTo(page, '地图');
  await button(page, '青石林 · 行程').click();
  for (const [width, height] of [[375,667], [320,568]]) {
    await page.setViewportSize({ width, height });
    await checkScreen(page, '已通关行程 ' + width);
    await expect(button(page, '扫荡 ×5')).toBeInViewport({ ratio: 1 });
    await expect(button(page, '开启自动历练')).toBeInViewport({ ratio: 1 });
    await expect(button(page, '扫荡 ×5')).toBeEnabled();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox', { name: '选择地图地点', exact: true })).toBeInViewport({ ratio: 1 });
});

for (const [width, height] of [[375, 667], [768, 1024], [1024, 768], [1280, 720], [1440, 900]]) {
  test('主界面一屏可用，切换页签不移动公共区域 ' + width + '×' + height, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height });
    await enterWithPlayer(page, playerWithInventory());
    const sections = [
      ['洞府', '.cave-views', '.cave-header,.cave-main,.cave-command'],
      ['师门', '.sect-manor-buildings', '.sect-manor-buildings,.sect-manor-service,.sect-manor-npc'],
      ['坊市', '.commerce-locations', '.commerce-top,.commerce-locations,.commerce-work'],
      ['纳戒', '.inventory-categories', '.inventory-toolbar,.inventory-refinements,.inventory-batch'],
      ['内视', '.ns-tabs', '.ns-tabs,.ns-main'],
      ['灵根', '.re-scene', '.re-growth-head,.re-growth-foot,.re-array-head'],
      ['灵兽', '.pet-views', '.pet-header,.pet-main'],
      ['图鉴', '.bestiary-filter-group', '.bestiary-filters,.bestiary-collection,.bestiary-pagination'],
      ['功法', '.gongfa-track-tabs', '.gongfa-header,.gongfa-track-tabs,.gongfa-config,.gongfa-summary'],
      ['道友', 'nav[aria-label="道友分类"]', '.lobby-subview-header,nav[aria-label="道友分类"]'],
    ];
    for (const [name, nav, anchors] of sections) {
      await navigateTo(page, name);
      await checkScreen(page, name);
      const measure = () => page.locator(anchors).evaluateAll(nodes => nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      }));
      const baseline = await measure();
      expect(baseline.length, name).toBeGreaterThan(0);
      const tabs = page.locator(nav).locator('button:visible:is([aria-pressed],[aria-selected],[role=tab])');
      const count = await tabs.count();
      expect(count, name).toBeGreaterThan(1);
      for (let i = 0; i < count; i++) {
        const tab = tabs.nth(i);
        if (await tab.isDisabled()) continue;
        const text = (await tab.textContent())?.trim();
        if (name === '内视' && text === '图鉴') continue; // 另一个全屏界面，单独检查。
        await tab.click();
        await checkScreen(page, name + '/' + text);
        expect.soft(await measure(), name + '/' + text).toEqual(baseline);
        if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
      }
    }
  });
}

for (const [width, height] of [[375, 667], [1280, 720]]) {
  test('批售复核滚动可达，合计和确认按钮保持原位 ' + width, async ({page}) => {
    await page.setViewportSize({ width, height });
    await enterWithPlayer(page, playerWithInventory());
    await navigateTo(page, '纳戒');
    await button(page, '批量出售装备').click();
    await page.getByRole('button', { name: /^选中全部可售/ }).click();
    await button(page, '复核出售').click();
    const dialog = page.getByRole('dialog', { name: '出售装备 · 请核对' });
    const controls = dialog.locator('.inventory-dialog-actions');
    const rows = dialog.locator('.inventory-review-list li');
    expect(await rows.count()).toBeGreaterThan(30);
    const frame = await controls.boundingBox();
    for (const row of [rows.first(),rows.last(),rows.first()]) {
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeInViewport({ratio: 1});
      await checkScreen(page, '批售复核');
      await expect(controls).toBeInViewport({ratio: 1});
      expect(await controls.boundingBox()).toEqual(frame);
    }
  });
}

test('小屏登录页和竖屏平板的九道雷印均完整可见', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await expect(button(page, '线路设置')).toBeVisible();
  await checkScreen(page, '小屏登录');
  await expect(page.locator('.gate-footnote')).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/?tribulationPreview=1&thunder=9');
  const marks = page.locator('.tribulation-marks b');
  await expect(marks).toHaveCount(9);
  await expect(marks.last()).toBeInViewport({ ratio: 1 });
  const overflow = await page.locator('.tribulation-content').evaluate(el => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

for (const width of [1280, 1440]) {
  test('子系统与地图简介独立滚动 ' + width, async ({ page }) => {
    await page.setViewportSize({width, height: 720});
    await enterWithPlayer(page, playerWithInventory());
    for (const [body, fixed] of [['.sys-cat-body .phone-sheet','.sys-tabs'], ['.atlas-itinerary .phone-sheet','.atlas-viewport']]) {
      if (body.startsWith('.sys')) await page.getByRole('button', {name:/^天机系统/}).click();
      else await navigateTo(page, '地图');
      const area = page.locator(body).first();
      await expect(area).toBeVisible();
      const anchor = page.locator(fixed).first();
      await expect(anchor).toBeVisible();
      const bounds = await anchor.boundingBox();
      await area.hover();
      await page.mouse.wheel(0, 1400);
      await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await checkScreen(page, body);
      expect(await anchor.boundingBox()).toEqual(bounds);
      expect(await page.locator('.lobby-subview').evaluate(el => el.scrollTop)).toBe(0);
      await page.mouse.wheel(0, -1400);
      await expect.poll(() => area.evaluate(el => el.scrollTop)).toBe(0);
      if (body.startsWith('.sys')) await navigateTo(page, '修炼');
    }
  });
}
