import { chooseGameOption } from './gameSelect';
import { enterWithPlayer, settledPlayer, loginAs } from './accountHelpers';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const shared = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const { addItem, createInitialPlayerState, equipGear, getItemConfig, getRealmConfig, unitsToMicros } = shared;
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const workspace = (page: Page) => page.getByRole('region', { name: '纳戒藏物' });
const compare = (page: Page) => page.getByRole('region', { name: '同部位比较' });
const review = (page: Page) => page.getByRole('dialog', { name: '出售装备 · 请核对' });
const rows = (page: Page) => page.locator('.inventory-list li');
const category = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '纳戒分类' }).getByRole('button', { name: new RegExp(`^${name}`) });
const show = (page: Page, itemId: string) => btn(page, `查看${getItemConfig(itemId)!.name}`);
async function capture(page: Page, name: string) {
  const dir = process.env.INV_P0_EVIDENCE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.locator('[data-inventory-art]').evaluateAll(async (images) => {
    await Promise.allSettled(images.map((image) => (image as HTMLImageElement).decode()));
  });
  await page.screenshot({ path: join(dir, `${name}.png`), animations: 'disabled' });
}
function stock() {
  let state = createInitialPlayerState();
  state.realm.realmId = 'qi';
  state.lifespan.base = getRealmConfig('qi').baseLifespan;
  state.resources.spiritStone = unitsToMicros(124550);
  for (const [id, quantity] of [
    ['plain_armor', 1], ['gift_armor', 1], ['gift_sword', 2], ['gift_saber', 1],
    ['baiyushan_blade', 1], ['zixiaodi_blade', 1], ['moyingu_blade', 1], ['jieyuan_blade', 1],
    ['plain_helm', 1], ['plain_ring', 1], ['gift_boots', 1], ['plain_necklace', 1],
    ['longevity_qi', 2], ['healing_pill', 2], ['book_gf_qingyun_defense_green', 1], ['lingcao_1', 800],
    ['longevity_yuanying:patterned', 1],
    ['yaogu_1', 79], ['dajin_token', 1],
  ] as const) {
    const result = addItem(state, id, quantity);
    if (!result.ok) throw new Error(result.reason);
    state = result.nextState;
  }
  state = equipGear(state, 1).nextState;
  state.equipmentSlots.armor!.enhanceLevel = 2;
  state.sect.welcomeGiftClaimed.push('qingyun');
  state = shared.joinSect(state, 'qingyun').nextState;
  state.inventory.find((entry) => entry.instanceId === 4)!.locked = true;
  state.inventory.find((entry) => entry.itemId === 'zixiaodi_blade')!.enhanceLevel = 2;
  return state;
}
async function seed(page: Page, player: PlayerState) {
  player = shared.testSpiritRoots(player, 7, 19).nextState;
  player.mapProgress.lessons = [...shared.GUIDE_MODULES];
  await enterWithPlayer(page, player);
}
async function saved(page: Page): Promise<PlayerState> {
  // 云端版要等回执落地才算结算完成。
  return settledPlayer(page);
}

for (const [width, height] of [[375, 812], [1280, 800], [1366, 768], [1920, 1080]]) {
  test(`纳戒 ${width}×${height} 实屏布局、对比与按实例筛选复核`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await seed(page, stock());
    await page.goto('/');
    const mobile = width === 375;
    if (width === 1280) {
      await navigateTo(page, '内视');
      await expect(page.getByRole('navigation', {name:'修行快捷入口'})).toHaveCount(0);
    }
    await navigateTo(page, '纳戒');
    await expect(btn(page, '内视')).toHaveCount(0);
    await expect(workspace(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const foundationWeapon = show(page, 'zixiaodi_blade').locator('strong .grade-text');
    await expect(foundationWeapon).toHaveAttribute('data-realm-grade','2');
    await expect(foundationWeapon).toHaveCSS('color', 'rgb(46, 112, 73)');
    const lockedSword = page.locator('[data-instance-id="4"]');
    await expect(lockedSword.locator('.inventory-name-line .inventory-lock')).toBeVisible();
    await expect(lockedSword).not.toContainText('已锁定');
    await expect(lockedSword.locator('button')).toHaveAccessibleDescription('已锁定');
    const firstRow = (await rows(page).first().boundingBox())!;
    expect(firstRow.height).toBeGreaterThanOrEqual(48);
    expect(firstRow.height).toBeLessThanOrEqual(52);
    expect((await rows(page).first().locator('img').boundingBox())?.width).toBe(40);
    await show(page, 'gift_armor').click();
    if (mobile) await page.getByRole('button', { name: /^同部位比较/ }).click();
    await expect(compare(page)).toContainText('素制护甲 +2');
    await expect(compare(page)).toContainText('旧装归为 +0');
    if (mobile) await page.getByRole('dialog', { name: '同部位比较' }).getByRole('button',{name:'关闭',exact:true}).click();
    await expect(page.locator('[data-inventory-art]')).toHaveCount(1);
    await expect(page.locator('[data-inventory-art]')).toHaveAttribute('src', getItemConfig('gift_armor')!.icon);
    const image = (await page.locator('[data-inventory-art]').boundingBox())!;
    expect(image.x).toBeGreaterThanOrEqual(0);
    expect(image.x + image.width).toBeLessThanOrEqual(width);
    if (mobile) {
      await expect(page.getByRole('dialog', { name: '护体甲' })).toBeVisible();
      await capture(page, '375-light-compare');
      await page.keyboard.press('Escape');
      await expect(show(page, 'gift_armor')).toBeFocused();
      await capture(page, '375-light-list');
    } else {
      await expect(page.locator('.inventory-dock .inventory-detail')).toBeVisible();
      await capture(page, `${width}-light-compare`);
    }
    if (width === 375 || width === 1366) {
      if (mobile) await btn(page,'返回大厅').click();
      await toggleTheme(page);
      if (mobile) await navigateTo(page,'纳戒');
      await expect(page.locator('html')).toHaveClass(/dark/);
      if (mobile) {
        await capture(page, '375-dark-list');
        await show(page, 'gift_armor').click();
      }
      await capture(page, `${width}-dark-compare`);
      if (mobile) await btn(page, '关闭详情').click();
    }
    if (mobile) {
      await category(page, '丹药').click();
      await show(page, 'longevity_yuanying:patterned').click();
      await expect(page.getByRole('dialog', { name: '丹纹极品元婴阶延寿丹' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await btn(page, '关闭详情').click();
      await category(page, '装备').click();
    }

    await btn(page, '批量出售装备').click();
    await page.getByRole('checkbox', { name: '勾选 飞剑 #3' }).check();
    await expect(page.getByRole('checkbox', { name: '勾选 飞剑 #4' })).toBeDisabled();
    await chooseGameOption(page.getByRole('combobox', { name: '排序', exact: true }), 'price');
    await chooseGameOption(page.getByRole('combobox', { name: '排序', exact: true }), 'grade');
    await expect(page.getByRole('checkbox', { name: '勾选 飞剑 #3' })).toBeChecked();
    await btn(page, '筛选').click();
    const filter = page.getByRole('dialog', { name: '筛选藏物' });
    await chooseGameOption(filter.getByRole('combobox', { name: '部位' }), 'weapon');
    await filter.getByRole('checkbox', { name: '普通' }).check();
    await filter.getByRole('checkbox', { name: '未锁定' }).check();
    await expect(filter.getByText(/符合条件/)).toContainText('2 条');
    if (width === 1366) await capture(page, '1366-dark-filter');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('checkbox', { name: '勾选 飞剑 #3' })).toBeChecked();
    await btn(page, '筛选').click();
    await chooseGameOption(filter.getByRole('combobox', { name: '部位' }), 'weapon');
    await filter.getByRole('checkbox', { name: '普通' }).check();
    await filter.getByRole('button', { name: '应用筛选' }).click();
    await expect(btn(page, '复核出售')).toBeDisabled();
    await expect(page.getByRole('status').filter({hasText:'条件已更新'})).toBeVisible();
    await btn(page, '选中全部可售 2 件').click();
    await btn(page, '复核出售').click();
    await expect(review(page)).toContainText('共 2 件');
    await expect(review(page).getByRole('heading')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(review(page)).toBeVisible();
    if (width === 1366 || mobile) await capture(page, `${width}-dark-review`);
    await page.keyboard.press('Escape');
    await expect(btn(page, '复核出售')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(btn(page, '批量出售装备')).toBeVisible();
    await page.getByRole('searchbox', { name: '名称搜索' }).fill('不存在的藏物');
    await btn(page, '搜索').click();
    await expect(workspace(page)).toContainText('当前条件下没有藏物');
    if (width === 1366) await capture(page, '1366-dark-empty-result');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('main', { name: '云山大厅' })).toBeVisible();
  });
}

test('纳戒分区真实服丹、研习、已下架兽契读档清理、材料锁定，以及空分类/全部强化保护', async ({ page }) => {
  await page.setViewportSize({ width:1280, height:800 });
  // 删物品之前写下的老存档：纳戒里还躺着一枚已下架的白灵兽契约。
  const old = stock();
  // 云篆定神障的研习门槛为筑基。
  old.realm.realmId = 'foundation';
  old.lifespan.base = getRealmConfig('foundation').baseLifespan;
  old.inventory.find((i) => i.itemId === 'longevity_qi')!.itemId = 'longevity_foundation';
  old.inventory.push({ instanceId: old.inventoryNextId++, itemId: 'gift_beast', quantity: 1, enhanceLevel: 0, locked: false });
  await seed(page, old);
  await page.goto('/');
  await navigateTo(page, '纳戒');
  await category(page, '丹药').click();
  await show(page, 'healing_pill').click();
  await btn(page, '服用丹药').click();
  // 云端版由服务端判定：无伤服疗伤丹被拒，丹药不消耗。
  expect((await saved(page)).inventory.find((entry) => entry.itemId === 'healing_pill')?.quantity).toBe(2);
  await show(page, 'longevity_foundation').click();
  await btn(page, '服用丹药').click();
  expect((await saved(page)).lifespan.bonusYears).toBeGreaterThan(0);
  await category(page, '功法').click();
  await show(page, 'book_gf_qingyun_defense_green').click();
  await btn(page, '研习秘籍').click();
  expect((await saved(page)).skills.learned.gf_qingyun_defense_green?.level).toBe(1);
  await expect(workspace(page)).toContainText('此类尚无藏物');
  await category(page, '材料').click();
  await show(page, 'lingcao_1').click();
  await btn(page, '锁定物品').click();
  expect((await saved(page)).inventory.find((entry) => entry.itemId === 'lingcao_1')).toMatchObject({locked:true,quantity:800});
  await category(page, '道具').click();
  // 已下架的兽契在读档时清掉：纳戒不显示，存档里也不再有。
  await expect(btn(page, '查看白灵兽契约')).toHaveCount(0);
  await expect(show(page, 'dajin_token')).toBeVisible();
  expect((await saved(page)).inventory.some((entry) => entry.itemId === 'gift_beast')).toBe(false);
  await category(page, '装备').click();
  await btn(page, '筛选').click();
  await page.getByRole('checkbox', { name:'已强化' }).check();
  await btn(page, '应用筛选').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(btn(page, '批量出售装备')).toBeDisabled();
  await expect(workspace(page)).toContainText('受保护 1 件');
});

test('旧档超容500条按完整结果全选，复核移出单件，新掉落及变更不会扩大旧批次', async ({ page }) => {
  await page.setViewportSize({ width:1280, height:800 });
  const initial = createInitialPlayerState();
  initial.inventory=Array.from({length:500},(_,i)=>({instanceId:i+1,itemId:'gift_sword',locked:false,quantity:1,enhanceLevel:0}));
  initial.inventoryNextId=501;
  await seed(page, initial);
  await page.goto('/');
  await navigateTo(page, '纳戒');
  await expect(rows(page)).toHaveCount(500);
  await expect(workspace(page)).toContainText('500 / 48 格');
  await btn(page, '批量出售装备').click();
  await btn(page, '选中全部可售 500 件').click();
  await btn(page, '复核出售').click();
  await expect(review(page)).toContainText('共 500 件');
  await expect(btn(page, '确认出售')).toContainText('2 秒');
  await review(page).getByRole('button', {name:'移出 飞剑 #1', exact:true}).click();
  await expect(review(page)).toContainText('共 499 件');
  await expect(btn(page, '确认出售')).toContainText('3 秒');
  await expect(btn(page, '确认出售')).toBeDisabled();

  // Load the same dev module as Vite, so this simulates an intervening engine update
  // without writing a browser-only state setter into the production application.
  await page.evaluate(() => {
    const path = '/src/stores/gameStore.ts';
    return import(path).then(({ useGameStore }) => {
      const player: PlayerState = useGameStore.getState().player;
      const updated = structuredClone(player);
      updated.inventory = updated.inventory.filter((entry) => entry.instanceId !== 1);
      updated.inventory.push({instanceId:501,itemId:'gift_sword',quantity:1,locked:false,enhanceLevel:0});
      updated.inventoryNextId = 502;
      useGameStore.setState({player:updated});
    });
  });
  await expect(review(page)).toContainText('共 499 件');
  await expect(review(page).getByText('#501')).toHaveCount(0);
  await expect(btn(page, '确认出售')).toBeEnabled();
  await page.evaluate(() => {
    const path = '/src/stores/gameStore.ts';
    return import(path).then(({ useGameStore }) => {
      const player: PlayerState = useGameStore.getState().player;
      const updated = structuredClone(player);
      updated.inventory.find((item) => item.instanceId === 500)!.locked = true;
      useGameStore.setState({player:updated});
    });
  });
  await expect(review(page)).toContainText('本次确认已失效');
  await expect(btn(page,'确认出售')).toBeDisabled();
  await btn(page,'返回调整').click();
  await expect(btn(page,'复核出售')).toBeDisabled();
  await expect(btn(page, '有 1 条新入藏 · 刷新清单')).toBeVisible();
  await expect(page.locator('[data-instance-id="501"]')).toHaveCount(0);
  await btn(page,'有 1 条新入藏 · 刷新清单').click();
  await expect(page.locator('[data-instance-id="501"]')).toHaveCount(1);
});

test('合法换装回包，锁定新装备仍可穿戴，并保留继承级别', async ({ page }) => {
  await page.setViewportSize({width:1280,height:800});
  let state = stock();
  state.inventory.find((entry) => entry.itemId === 'gift_armor')!.locked = true;
  state = equipGear(state, 3).nextState;
  state.equipmentSlots.weapon!.enhanceLevel = 1;
  await seed(page, state);
  await page.goto('/');
  await navigateTo(page, '纳戒');
  await show(page, 'plain_helm').click();
  await expect(compare(page).getByRole('row', { name: /抗暴/ })).toContainText('+0.4%');
  await btn(page, '关闭详情').click();
  await show(page, 'zixiaodi_blade').click();
  await expect(compare(page)).toContainText('新旧装备均已强化');
  await expect(btn(page, '穿戴装备')).toBeDisabled();
  await btn(page, '关闭详情').click();
  await show(page,'gift_armor').click();
  await expect(compare(page)).toContainText('新装继承 +2 强化');
  await btn(page,'穿戴装备').click();
  state = await saved(page);
  expect(state.equipmentSlots.armor).toMatchObject({ itemId:'gift_armor', enhanceLevel: 2, locked:true });
  expect(state.inventory.find((item) => item.itemId === 'plain_armor')).toMatchObject({ enhanceLevel:0 });
});

async function logIn(page: Page, account: string) {
  await page.goto('/');
  await loginAs(page, account, 'browser-inventory-password');
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
  await navigateTo(page,'纳戒');
  await expect(rows(page)).toHaveCount(2);
}
async function onlineSession(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-online-session-v1')!)) as Promise<{
    version:number; pendingActions:unknown[]; state:PlayerState;
  }>;
}
for (const mode of ['retry','lost'] as const) {
  test(`在线出售 ${mode}：保留队列与余额，刷新恢复后只结算一次`, async ({ page }) => {
    await page.setViewportSize({ width:1366, height:768 });
    await logIn(page, 'browser_inventory_' + mode);
    const before = await onlineSession(page);
    const payloads: unknown[] = [];
    let failing = true;
    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/api/sync/gongfa-v1', async (route) => {
      const payload = route.request().postDataJSON();
      if (!payload.actions.some((action: {kind:string}) => action.kind === 'sellEquipmentInstances')) return route.continue();
      payloads.push(payload);
      if (!failing) return route.continue();
      await wait;
      if (mode === 'lost') {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        expect((await response.json()).actionResults).toEqual([{
          kind:'equipment-sale', instanceIds:[2], soldCount:1, spiritStoneMicro:unitsToMicros(5),
        }]);
        return route.abort();
      }
      return route.fulfill({status:503, body:'busy'});
    });
    await show(page,'gift_sword').nth(1).click();
    await btn(page,'出售此件').click();
    await btn(page,'确认出售').click();
    await expect(page.locator('.action-status-stack').getByRole('status')).toContainText('正在确认出售');
    await expect(rows(page)).toHaveCount(2);
    await expect(btn(page,'批量出售装备')).toBeDisabled();
    expect((await onlineSession(page)).state.resources.spiritStone).toBe(before.state.resources.spiritStone);
    expect((await onlineSession(page)).version).toBe(before.version);
    expect(payloads).toHaveLength(1);
    if (mode === 'retry') await capture(page,'1366-light-pending');
    release();
    await expect(btn(page,'重试同步')).toHaveCount(0);
    expect((await onlineSession(page)).pendingActions).toEqual([{kind:'sellEquipmentInstances',instanceIds:[2]}]);
    if (mode === 'retry') await capture(page,'1366-light-503-retry');
    failing = false;
    await page.reload();
    await navigateTo(page,'纳戒');
    await expect(page.locator('.action-notice-stack')).toContainText(mode === 'retry' ? '已售出 1 件' : '权威库存已刷新，请核对');
    await expect(rows(page)).toHaveCount(1);
    const after = await onlineSession(page);
    expect(payloads).toHaveLength(2);
    expect(payloads[0]).toEqual(payloads[1]);
    expect(after.pendingActions).toEqual([]);
    expect(after.version).toBe(before.version + 1);
    expect(after.state.inventory.map((item) => item.instanceId)).toEqual([1,3]);
    expect(after.state.resources.spiritStone).toBe(before.state.resources.spiritStone + unitsToMicros(5));
    if (mode === 'lost') {
      await expect(workspace(page).getByText(/已售出/)).toHaveCount(0);
      await capture(page,'1366-light-lost-response');
    }
  });
}

for (const width of [375, 1280]) test('出售秘籍核对损失与到账 ' + width, async ({page}) => {
  await page.setViewportSize({width, height:812});
  const book = 'book_gf_qingyun_defense_green';
  const initial = stock();
  await seed(page, initial);
  await navigateTo(page, '纳戒');
  await category(page, '功法').click();
  await show(page, book).click();
  await btn(page, '出售一本').click();
  const dialog = page.getByRole('dialog', {name: '出售秘籍'});
  const confirm = dialog.getByRole('button', {name: '确认出售一本'});
  await expect(dialog).toContainText('无法赎回');
  await expect(confirm).toBeDisabled();
  await expect(confirm).toBeInViewport({ratio:1});
  await confirm.click();
  const after = await saved(page);
  expect(shared.countUnlockedItem(after, book)).toBe(0);
  expect(after.resources.spiritStone).toBe(initial.resources.spiritStone + unitsToMicros(getItemConfig(book)!.sellPrice));
});
