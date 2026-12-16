import { chooseGameOption } from './gameSelect';
import { expect, test, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

test.use({ hasTouch: true, isMobile: true });
const g = ('default' in shared ? shared.default : shared) as typeof shared;

// 通过隔离服务进入真实大厅。给背包塞满几页，覆盖长数字、翻页和弹窗里的操作。
function playerWithPages(starter = true) {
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
  for (let i = 0; i < 35; i++) player = g.addItem(player, 'baiyushan_blade').nextState;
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
    for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
      const r = el.getBoundingClientRect();
      if (!r.height || !r.width || el.matches('.sr-only, [aria-hidden=true]')) continue;
      const style = getComputedStyle(el);
      const dx = el.scrollWidth - el.clientWidth;
      const dy = el.scrollHeight - el.clientHeight;
      const id = el.classList[0] || el.tagName;
      if ((dy > 2 && /auto|scroll/.test(style.overflowY)) || (dx > 2 && /auto|scroll/.test(style.overflowX)))
        errors.push(id + ' 可滚动 ' + dx + '×' + dy);
      // 地图画布自身可平移，所有地点还可从同屏下拉框直达。
      if (el.matches('button, input, select, [role=tab]') && !el.closest('.atlas-viewport')
        && (r.bottom > innerHeight + 1 || r.top < -1 || r.right > innerWidth + 1 || r.left < -1))
        errors.push(id + ' 超出屏幕 ' + el.textContent?.slice(0, 14));
    }
    return errors;
  });
  expect.soft(problems, name).toEqual([]);
}

for (const [width, height] of [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932]]) {
  test('手机各主界面不滚动 ' + width + '×' + height, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await enterWithPlayer(page, playerWithPages());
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
  await enterWithPlayer(page, playerWithPages(false));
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

test('纳戒翻页后查看装备、返回原页、跳页和切换到桌面', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, playerWithPages());
  await navigateTo(page, '纳戒');
  const turns = page.getByRole('navigation', { name: '纳戒翻页' });
  const jump = turns.getByRole('combobox');
  await expect(jump).toBeVisible();
  await jump.tap();
  await expect(jump).toHaveAttribute('aria-expanded', 'true');
  await page.screenshot({path:test.info().outputPath('page-picker.png')});
  const last = (await page.getByRole('option').count()) - 1;
  expect(last).toBeGreaterThan(2);
  await page.keyboard.press('Escape');
  await expect(jump).toHaveAttribute('data-value', '0');
  const seen = new Set<string>();
  for (let i = 0; i <= last; i++) {
    if (i) await turns.getByRole('button', { name: /下一页/ }).click();
    await expect(jump).toHaveAttribute('data-value', String(i));
    await checkScreen(page, '纳戒页 ' + i);
    for (const row of await page.locator('.inventory-row:visible').allTextContents()) seen.add(row);
  }
  expect(seen.size).toBe(36);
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
  await expect(jump).toHaveAttribute('data-value', String(last));
  await chooseGameOption(jump, '0');
  await expect(turns.getByRole('button', { name: /上一页/ })).toBeDisabled();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(turns).toHaveCount(0);
  await expect(page.locator('.inventory-row')).toHaveCount(36);
  await navigateTo(page, '灵兽');
  await expect(page.locator('.pv-cultivation')).toBeVisible();
  await expect(page.locator('.pv-dock')).toHaveCount(0);
});

test('同部位装备翻页、法宝材料展示和二次复核', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  let player=playerWithPages();
  player.realm.realmId='jindan';
  player.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  for(const id of g.ART.raw)player=g.addItem(player,id,3).nextState;
  await enterWithPlayer(page,player);
  await navigateTo(page, '内视');
  await button(page, '管理武器').click();
  await chooseGameOption(page.getByRole('combobox', { name: '候选装备跳页', exact: true }), '17');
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
  await enterWithPlayer(page, playerWithPages());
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

test('灵兽收服与坊市物资每一页都能点到', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterWithPlayer(page, playerWithPages());
  await navigateTo(page, '灵兽');
  await page.locator('.pet-roster-empty').first().click();
  for (const name of ['收服', '物资']) {
    if (name === '物资') {
      await navigateTo(page, '坊市');
      await page.getByRole('button', { name: /灵兽材料/ }).click();
    }
    const panel = page.getByRole('dialog', { name, exact: true });
    await expect(panel).toBeVisible();
    const next = panel.getByRole('button', { name: /下一页/ });
    await expect(next).toBeVisible();
    for (let i = 0; i < 20; i++) {
      await checkScreen(page, name + i);
      if (await next.isDisabled()) break;
      await next.click();
    }
    await expect(next).toBeDisabled();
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
  const player = playerWithPages();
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
