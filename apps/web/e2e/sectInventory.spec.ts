import { enterWithPlayer, settledPlayer, syncNow } from './accountHelpers';
import { navigateTo, toggleTheme, saveOnline } from './lobbyHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
// Playwright Node侧按workspace包的CJS默认入口读取；浏览器仍通过Vite直接引用同一TS源码。
const shared = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const {
  createInitialPlayerState,
  advanceSectDay,
  joinSect,
  startSectDuty,
  addItem,
  getInventoryPillCounts,
  getRealmConfig,
  getItemConfig,
  unitsToMicros,
  SECTS,
  SECT_CONFIG,
} = shared;
function ready() {
  const player = createInitialPlayerState();
  player.realm.realmId = 'qi';
  player.lifespan.base = getRealmConfig('qi').baseLifespan;
  player.spiritRoots.fateRemark = '金骨天成';
  player.spiritRoots.affinity = ['metal'];
  player.spiritRoots.stages.fire = 6;
  for (const id of ['food', 'wood', 'iron', 'herb', 'spiritStone'] as const)
    player.resources[id] = unitsToMicros(id === 'spiritStone' ? 10000 : 100);
  return advanceSectDay(player, Math.floor(Date.now() / 1000));
}
/** 原调试器「快速升至练气初期 / 发放测试灵石」的等价存档：测过灵根、练气一层、追加测试灵石。 */
function qiStarter() {
  let player = createInitialPlayerState();
  if (player.qiV2 && !player.qiV2.rootTested) player = shared.testSpiritRoots(player, 1, 2).nextState;
  player.realm = { realmId: 'qi', periodIndex: 0, layer: 1, cultivationMicro: player.realm.cultivationMicro };
  player.lifespan.base = getRealmConfig('qi').baseLifespan;
  player.resources.spiritStone += unitsToMicros(SECT_CONFIG.debug.spiritStones);
  return player;
}
async function seed(page: Page, player: PlayerState) {
  if (player.qiV2) player.qiV2.rootTested = true;
  player.mapProgress.lessons = [...shared.GUIDE_MODULES];
  await enterWithPlayer(page, player);
}
async function saved(page: Page): Promise<PlayerState> {
  // 云端版要等回执落地才算结算完成。
  return settledPlayer(page);
}
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });
/** 藏书阁须先与守阁长老交谈，选「学习功法」才翻开藏书目录。 */
async function openLibrary(page: Page) {
  await button(page, '藏书阁').click();
  await button(page, '与其交流').click();
  await page.getByRole('button', { name: '学习功法', exact: true }).filter({ visible: true }).first().click();
}

// TODO(cloud-only): 依赖已删除的天道调试器「一键重置存档」与本地迁移备份 xianxia-local-save-v1-pre-*，纯云端下无对应入口。
test.fixme('天道调试器重置门派进度、会话选择和旧标签页存档', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const modern = shared.enableManualTribulation(shared.migrateCultivationRulesV2(shared.migrateCultivationV3(joinSect(ready(), 'qingyun').nextState, 1), 1));
  const player = startSectDuty(modern, 'qi_basic').nextState;
  player.sect.contribution = 100;
  player.sect.sectRelations.badao = 'hostile';
  await seed(page, player);
  await page.goto('/');
  await toggleTheme(page);
  await navigateTo(page, '宗门');
  await expect(page.getByRole('region', { name: '挂机差事' })).toContainText('巡山护阵');
  const buildings = page.getByRole('navigation', { name: '宗门建筑' });
  await buildings.getByRole('button', { name: '藏书阁' }).click();
  await button(page, '与其交流').click();
  await button(page, '学习功法').click();
  await expect(page.locator('.library-page-top')).toContainText('藏书阁');
  const migrationBackups = () => page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('xianxia-local-save-v1-pre-')),
  );
  expect(await migrationBackups()).toContain('xianxia-local-save-v1-pre-gongfa-slot');

  const staleTab = await context.newPage();
  await staleTab.goto('/');
  await expect(staleTab.locator('.sect-manor-banner')).toContainText('青云剑宗');
  await page.bringToFront();
  await button(page, '天道调试器').click();
  await button(page, '一键重置存档').click();
  await expect(page.getByRole('status').filter({ hasText: '本地存档已重置，已返回大厅。' })).toBeVisible();
  await expect(page.getByRole('main', { name: '云山大厅' })).toContainText('无门无派');

  await staleTab.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(staleTab.getByRole('main', { name: '云山大厅' })).toContainText('无门无派');
  await staleTab.close();
  await page.reload();
  await expect(page.getByRole('main', { name: '云山大厅' })).toContainText('无门无派');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  expect(await migrationBackups()).toEqual([]);
  const fresh = await saved(page);
  expect(fresh.realm.realmId).toBe('mortal');
  expect(fresh.sect).toMatchObject({
    currentSectId: null,
    rank: null,
    contribution: 0,
    activeDuty: null,
    dutyHistory: [],
    welcomeGiftClaimed: [],
    manuals: {},
    sectRelations: { qingyun: 'neutral', badao: 'neutral' },
  });
  expect(fresh.inventory).toEqual([]);
  expect(fresh.resources.spiritStone).toBe(0);

  await navigateTo(page, '宗门');
  await expect(button(page, '拜入青云剑宗')).toBeDisabled();
  await button(page, '天道调试器').click();
  await button(page, '快速升至练气初期 / 发放测试灵石').click();
  await button(page, '收起调试器').click();
  await button(page, '拜入青云剑宗').click();
  await expect(buildings.getByRole('button', { name: '宗门大殿' })).toHaveAttribute('aria-pressed', 'true');
  expect((await saved(page)).inventory).toMatchObject([{ itemId: 'gift_sword', quantity: 1 }]);
});

for (const width of [375, 1280]) {
  test(`拜师与新手纳戒锁定、出售、刷新闭环 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page, qiStarter());
    await navigateTo(page, '宗门');
    await button(page, '拜入青云剑宗').click();
    await expect(
      page.getByText('外门弟子', { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await navigateTo(page, '纳戒');
    await button(page, '查看飞剑').click();
    await button(page, '锁定物品').click();
    await button(page, '关闭详情').click();
    await expect(button(page, '批量出售装备')).toBeDisabled();
    await page.reload();
    await button(page, '查看飞剑').click();
    await expect(button(page, '解锁物品')).toBeVisible();
    await button(page, '解锁物品').click();
    await button(page, '出售此件').click();
    await expect(page.getByRole('dialog', { name: '出售装备 · 请核对' })).toContainText(
      '共 1 件',
    );
    await button(page, '确认出售').click();
    expect((await saved(page)).inventory).toHaveLength(0);
    await page.reload();
    await expect(button(page, '查看飞剑')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
  test(`叛门确认、1.8倍交易、核心禁售、洗白、跨派防重领 ${width}px`, async ({ page }) => {
    async function showDelivery() {
      if (width !== 375) return;
      const next = page.getByRole('navigation', {name: '今日悬赏翻页'}).getByRole('button', {name: /下一页/});
      await expect(next).toBeVisible();
      while (!await button(page, '交付丹堂济急·练气').isVisible() && await next.isEnabled()) await next.click();
    }
    await page.setViewportSize({ width, height: 900 });
    await seed(page, addItem(ready(), 'pojing_pill_1', 3).nextState);
    await page.goto('/');
    await navigateTo(page, '宗门');
    await button(page, '拜入青云剑宗').click();
    await button(page, '领取每日俸禄 · 50 灵石').click();
    await page.getByRole('button', { name: /内务执事/ }).click();
    if(await button(page,'结束会面').isVisible())await button(page,'结束会面').click();
    await button(page, '今日悬赏').click();
    await showDelivery();
    await button(page, '交付丹堂济急·练气').click();
    await button(page, '确认交付').click();
    await button(page, '宗门坊市').click();
    await button(page, '与其交流').click();
    await button(page, '购买物资').click();
    await button(page, '购买青萝冠').click();
    await expect(button(page, '确认购入')).toHaveCount(0);
    // 云端版提示只到「已提交」，以存档为准核对购入。
    expect((await saved(page)).inventory.some((i) => getItemConfig(i.itemId)?.name === '青萝冠')).toBe(true);
    await page.reload();
    await navigateTo(page, '宗门');
    await button(page, '宗门大殿').click();
    await page.getByRole('button', { name: /掌门/ }).click();
    if(await button(page,'结束会面').isVisible())await button(page,'结束会面').click();
    await button(page, '请安领俸').click();
    await expect(button(page, '今日俸禄已领')).toBeDisabled();
    await button(page, '门规与去留').click();
    await button(page, '叛离青云剑宗').click();
    await button(page, '关闭').click();
    expect((await saved(page)).sect.currentSectId).toBe('qingyun');
    await button(page, '叛离青云剑宗').click();
    await expect(page.getByRole('dialog', { name: '叛门 · 一念断承' }).locator('.grade-text')).toHaveAttribute('data-realm-grade','4');
    await expect(page.getByRole('dialog', { name: '叛门 · 一念断承' })).toContainText(
      '进度将立即清除',
    );
    await expect(button(page, '确认叛门')).toBeDisabled();
    await expect(button(page, '确认叛门')).toContainText('5 秒');
    await button(page, '确认叛门').click();
    const betrayed = await saved(page);
    expect(betrayed.sect.currentSectId).toBe(null);
    expect(betrayed.sect.contribution).toBe(0);
    expect(betrayed.sect.manuals).toEqual({});
    expect(betrayed.sect.sectRelations.qingyun).toBe('hostile');
    await button(page, '拜入霸刀门').click();
    await page.getByRole('button', {name:/掌门/}).click();
    if(await button(page,'结束会面').isVisible())await button(page,'结束会面').click();
    await button(page, '六派往来').click();
    await button(page, '查看青云剑宗坊市').click();
    const shop = page.getByRole('dialog', { name: '青云剑宗 · 坊市' });
    await expect(shop).toContainText('1,800 灵石');
    await expect(shop.getByRole('button', { name: /^购买.*(筑基丹|破境丹)$/ })).toHaveCount(0);
    const before = await saved(page);
    await shop.getByRole('button', { name: '购买青萝冠', exact: true }).click();
    expect((await saved(page)).resources.spiritStone).toBe(
      before.resources.spiritStone - unitsToMicros(1800),
    );
    await button(page, '关闭').click();
    const row = page.locator('.sect-relations > li').filter({ hasText: '青云剑宗' });
    await row
      .getByRole('button', {
        name: `赔罪 · ${SECT_CONFIG.appeasementSpiritStones.toLocaleString('zh-CN')} 灵石`,
        exact: true,
      })
      .click();
    expect((await saved(page)).sect.sectRelations.qingyun).toBe('neutral');
    await button(page, '查看青云剑宗坊市').click();
    await expect(shop).toContainText('1,000 灵石');
    await expect(shop.getByRole('button', { name: '购买青萝冠', exact: true })).toBeEnabled();
    await shop.getByRole('button', { name: '购买青萝冠', exact: true }).click();
    await button(page, '关闭').click();
    await button(page, '请安领俸').click();
    await expect(button(page, '今日俸禄已领')).toBeDisabled();
    await page.getByRole('button', { name: /内务执事/ }).click();
    if(await button(page,'结束会面').isVisible())await button(page,'结束会面').click();
    await button(page, '今日悬赏').click();
    await showDelivery();
    await expect(button(page, '交付丹堂济急·练气')).toBeDisabled();
    for (const dark of [true, false]) {
      if (
        (await page.evaluate(() => document.documentElement.classList.contains('dark'))) !==
        dark
      ) {
        await button(page, '返回大厅').click();
        await toggleTheme(page);
        await navigateTo(page, '宗门');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await page.reload();
    expect((await saved(page)).sect.currentSectId).toBe('badao');
  });
}
test('纳戒五分页与五品质筛选，明确出售装备保留锁定物品和其他四类', async ({ page }) => {
  let player = ready();
  for (const [id, n] of [
    ['gift_sword', 2],
    ['healing_pill', 3],
    ['book_gf_common_origin', 2],
    ['lingcao_1', 3],
    ['old_charm', 1],
    ['spirit_marrow', 1],
    ['book_gf_qingyun_origin_blue', 1],
  ] as const)
    player = addItem(player, id, n).nextState;
  player.inventory[0].locked = true;
  await seed(page, player);
  await page.goto('/');
  await navigateTo(page, '纳戒');
  for (const name of ['装备法宝', '丹药', '功法图纸', '材料原石', '奇物信物']) {
    await page
      .getByRole('button', { name: new RegExp(`^${name}`) })
      .filter({ visible: true })
      .click();
    await expect(page.locator('.inventory-row').first()).toBeVisible();
  }
  await page.getByRole('button', { name: /^装备法宝/ }).click();
  await button(page, '筛选').click();
  const filters = page.getByRole('dialog', { name: '筛选藏物' });
  for (const quality of ['普通', '精良', '上乘', '珍稀', '灵珍'])
    await filters.getByRole('checkbox', { name: quality }).check();
  await filters.getByRole('button', { name: '应用筛选' }).click();
  await button(page, '批量出售装备').click();
  await button(page, '选中全部可售 1 件').click();
  await button(page, '复核出售').click();
  await expect(page.getByRole('dialog', { name: '出售装备 · 请核对' })).toContainText('共 1 件');
  await button(page, '确认出售').click();
  const after = await saved(page);
  expect(after.inventory).toEqual(player.inventory.filter((i) => i.instanceId !== 2));
  expect(after.inventory[0].locked).toBe(true);
  expect(after.resources.spiritStone - player.resources.spiritStone).toBe(unitsToMicros(5));
  await page.reload();
  expect((await saved(page)).inventory).toEqual(after.inventory);
});
test('晋升内门后练功房仅有闭关，练气境界不可闭关', async ({ page }) => {
  let player = ready();
  player.realm.periodIndex = 2;
  player = joinSect(player, 'qingyun').nextState;
  player.sect.contribution = 100;
  await seed(page, player);
  await page.goto('/');
  await navigateTo(page, '宗门');
  await button(page, '考核晋升').click();
  await button(page, '申请考核').click();
  await expect(
    page.getByText('内门弟子', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await button(page, '练功房').click();
  await expect(button(page, '聆听长老讲道')).toHaveCount(0);
  await expect(page.getByRole('region', {name:'宗门闭关',exact:true})).toContainText('筑基后可入室闭关');
  await expect(button(page, '确认闭关')).toBeDisabled();
  expect((await saved(page)).sect.preachDay).toBe(player.sect.preachDay);
  await page.reload();
  await expect(button(page, '确认闭关')).toBeDisabled();
});

for (const sect of SECTS) {
  test(`${sect.name}赠礼终身一次：使用赠礼、免费消仇、刷新后重入`, async ({ page }) => {
    const player = ready();
    player.realm.realmId = 'yuanying';
    player.lifespan.base = getRealmConfig('yuanying').baseLifespan;
    player.resources.spiritStone = 0;
    await seed(page, player);
    await page.goto('/');
    await navigateTo(page, '宗门');
    await button(page, `拜入${sect.name}`).click();
    await navigateTo(page, '纳戒');
    await button(page, `查看${sect.starterGiftDetail.name}`).click();
    await button(page, '出售此件').click();
    await button(page, '确认出售').click();
    const proceeds = (await saved(page)).resources.spiritStone;
    expect(proceeds).toBe(unitsToMicros(5));
    await navigateTo(page, '宗门');
    for (let cycle = 0; cycle < 2; cycle++) {
      await button(page, '门规与去留').click();
      await button(page, `叛离${sect.name}`).click();
      await button(page, '确认叛门').click();
      const relation = page.locator('.sect-relations > li').filter({ hasText: sect.name });
      await relation
        .getByRole('button', {
          name: `${getRealmConfig(SECT_CONFIG.intimidationRealm).name}威慑`,
          exact: true,
        })
        .click();
      await page.reload();
      await expect(
        page
          .getByText('（已领取，重入不再发放）', { exact: false })
          .filter({ visible: true }),
      ).toBeVisible();
      await button(page, `拜入${sect.name}`).click();
      const after = await saved(page);
      expect(after.resources.spiritStone).toBe(proceeds);
      // 赠礼已出售，重入不再增发。
      expect(after.inventory).toHaveLength(0);
      expect(after.companions.owned).toHaveLength(0);
      expect(after.sect.welcomeGiftClaimed).toEqual([sect.id]);
      expect(after.sect.manuals[sect.exclusiveManualId]).toEqual({
        sectId: sect.id,
        level: 1,
        cultivationMicro: 0,
      });
    }
  });
}

for (const width of [375, 1280]) {
  test(`宗门师承心法直接跳转功法配招 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page, joinSect(ready(), 'qingyun').nextState);
    await page.goto('/');
    await navigateTo(page, '宗门');
    await expect(
      page.getByText('出战与修炼编排待后续开放。', { exact: false }),
    ).toHaveCount(0);
    await openLibrary(page);
    if(width===375)await page.getByRole('list',{name:'藏书目录'}).getByRole('button',{name:/青冥御炁经/}).click();
    await button(page, '前往功法配招').click();
    await expect(
      page.getByRole('dialog', { name: '青冥御炁经' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(page, '功法配招')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: '修行总览', exact: true })).toBeVisible();
  });
}

for (const width of [375, 1280]) {
  test(`八建筑紧凑布局、NPC 头像和会话选择 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const player = joinSect(ready(), 'qingyun').nextState;
    player.sect.contribution = 100;
    await seed(page, player);
    await page.goto('/');
    await navigateTo(page, '宗门');
    const buildings = page.getByRole('navigation', { name: '宗门建筑' });
    await expect(buildings.getByRole('button')).toHaveCount(8);
    await expect(page.locator('.sect-manor-npc img')).toHaveAttribute('src', /npc_elder_/);
    const sizes = await page.locator('.sect-manor').evaluate((el) => ({
      height: innerHeight,
      banner: el.querySelector('.sect-manor-banner')!.getBoundingClientRect().height,
      strip: el.querySelector('.sect-duty-strip')!.getBoundingClientRect().height,
      token: el.querySelector('.sect-manor-buildings button')!.getBoundingClientRect()
        .height,
      icon: el.querySelector('.sect-manor-buildings img')!.getBoundingClientRect().height,
      core: el.querySelector('.sect-manor-core')!.getBoundingClientRect().height,
      scrollWidth: document.documentElement.scrollWidth,
      tokenScroll:
        el.querySelector('.sect-manor-buildings')!.scrollWidth >
        el.querySelector('.sect-manor-buildings')!.clientWidth,
    }));
    expect(sizes.banner).toBeGreaterThanOrEqual(116);
    expect(sizes.banner).toBeLessThanOrEqual(132);
    expect(sizes.strip).toBeLessThanOrEqual(44);
    expect(sizes.token).toBeGreaterThanOrEqual(54);
    expect(sizes.token).toBeLessThanOrEqual(62);
    expect(sizes.icon).toBeGreaterThanOrEqual(24);
    expect(sizes.icon).toBeLessThanOrEqual(28);
    expect(sizes.scrollWidth).toBe(width);
    if (width === 1280) expect(sizes.core / sizes.height).toBeGreaterThanOrEqual(0.6);
    else expect(sizes.tokenScroll).toBe(true);
    await page.screenshot({ path: `/private/tmp/xianxia-t410-sect-${width}.png` });
    await openLibrary(page);
    const catalogue = page.getByRole('list', { name: '藏书目录' });
    await catalogue.getByRole('button', { name: /凌霄破罡诀/ }).click();
    await button(page, '兑换入纳戒').click();
    await page.getByRole('dialog',{name:'确认兑换',exact:true}).getByRole('button',{name:'确认兑换',exact:true}).click();
    const purchased = await saved(page);
    expect(purchased.sect.contribution).toBe(76);
    expect(purchased.inventory.some((item) => item.itemId === 'book_gf_qingyun_attack_green')).toBe(true);
    await navigateTo(page, '纳戒');
    await page.getByRole('button', { name: /^功法图纸/ }).click();
    await page.getByRole('button', { name: /^查看凌霄破罡诀/ }).click();
    await button(page, '研习秘籍').click();
    expect((await saved(page)).skills.learned.gf_qingyun_attack_green?.level).toBe(1);
    await navigateTo(page, '宗门');
    await openLibrary(page);
    await expect(catalogue.getByRole('button', { name: /凌霄破罡诀/ })).toContainText('已习得');
    await button(page,'返回宗门').click();
    await buildings.getByRole('button', { name: /宗门禁地/ }).click();
    await expect(page.locator('.sect-manor-npc img')).toHaveAttribute('src', /npc_spirit_/);
    await page.reload();
    await expect(buildings.getByRole('button', { name: /宗门禁地/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
}

test('接差事、排队更换与取消', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seed(page, joinSect(ready(), 'qingyun').nextState);
  await page.goto('/');
  await navigateTo(page, '宗门');
  const strip = page.getByRole('region', { name: '挂机差事' });
  await button(page, '领取差事').click();
  await expect(page.locator('.sect-manor-npc h3')).toContainText('内务执事');
  await button(page, '开始差事').click();
  await expect(strip).toContainText('巡山护阵');
  await expect(strip.getByRole('progressbar')).toBeVisible();
  await button(page, '管理差事').click();
  const manage = page.getByRole('dialog', { name: '管理差事' });
  await manage.getByRole('button', { name: '丹火执薪' }).click();
  await manage.getByRole('button', { name: '本轮后更换' }).click();
  await expect(manage).toContainText('本轮后改做丹火执薪');
  await manage.getByRole('button', { name: '立即停止' }).click();
  const stop = page.getByRole('dialog', { name: '立即停止差事' });
  await expect(stop).toContainText('本轮贡献不结算');
  await expect(stop.getByRole('button', { name: '确认停止' })).toBeDisabled();
  await stop.getByRole('button', { name: '取消' }).click();
  await expect(manage).toContainText('本轮后改做丹火执薪');
  await manage.getByRole('button', { name: '取消排队指令' }).click();
  await expect(manage).not.toContainText('本轮后改做丹火执薪');
  await manage.getByRole('button', { name: '本轮后更换' }).click();
  await manage.getByRole('button', { name: '关闭' }).click();
  await expect(strip).toContainText('已排队');
  const queued = await saved(page);
  expect(queued.sect.activeDuty).toMatchObject({ dutyId: 'qi_basic', pendingAction: { type: 'switch', nextDutyId: 'qi_fire' } });
});

/** 差事轮次按服务端时间结算：夹具让本轮只剩几秒，等真实时间过去后同步一次。 */
async function nearRoundEnd(page: Page, dutyId: 'qi_basic' | 'qi_fire', pendingAction: { type: 'switch'; nextDutyId: 'qi_fire' } | { type: 'stop' }, logs: { dutyId: string; rounds: number; contribution: number }[] = []) {
  let p = joinSect(ready(), 'qingyun').nextState;
  p = startSectDuty(p, dutyId).nextState;
  Object.assign(p.sect.activeDuty!, { elapsedSec: 600 - 4, pendingAction, logs });
  p.sect.contribution = logs.reduce((n, l) => n + l.contribution, 0);
  await seed(page, p);
  await page.goto('/');
  await navigateTo(page, '宗门');
  await page.waitForTimeout(5000);
  await syncNow(page);
}
test('差事轮末更换与停下按服务端时间结算，执役记录累计贡献', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const strip = page.getByRole('region', { name: '挂机差事' });
  await nearRoundEnd(page, 'qi_basic', { type: 'switch', nextDutyId: 'qi_fire' });
  await expect(strip).toContainText('丹火执薪');
  const switched = await saved(page);
  expect(switched.sect.activeDuty).toMatchObject({ dutyId: 'qi_fire', pendingAction: null });
  expect(switched.sect.contribution).toBe(12);
  await button(page, '本轮后停下').click();
  expect((await saved(page)).sect.activeDuty?.pendingAction).toEqual({ type: 'stop' });
  // 第二轮同样只剩几秒（另起一个账号与浏览器上下文），轮末按排队指令停下。
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const second = await context.newPage();
  await nearRoundEnd(second, 'qi_fire', { type: 'stop' }, [{ dutyId: 'qi_basic', rounds: 1, contribution: 12 }]);
  await expect(second.getByRole('region', { name: '挂机差事' })).toContainText('前往大殿找内务执事领取差事');
  await button(second, '执役记录').click();
  const ledger = second.getByRole('dialog', { name: '执役记录' });
  await expect(ledger).toContainText('巡山护阵');
  await expect(ledger).toContainText('丹火执薪');
  await expect(ledger).toContainText('贡献 +18');
  await expect(second.locator('.sect-manor-rank')).toContainText('30');
  await context.close();
});
