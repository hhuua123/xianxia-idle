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
  unitsToMicros,
  CULTIVATION_MICROS_PER_POINT,
  expPerLayerMicro,
  SECTS,
  SECT_CONFIG,
} = shared;
function ready() {
  const player = createInitialPlayerState();
  player.realm.realmId = 'qi';
  player.lifespan.base = getRealmConfig('qi').baseLifespan;
  player.spiritRoots.fateRemark = '金骨天成';
  player.spiritRoots.affinity = ['metal'];
  for (const id of ['food', 'wood', 'iron', 'herb', 'spiritStone'] as const)
    player.resources[id] = unitsToMicros(id === 'spiritStone' ? 10000 : 100);
  return advanceSectDay(player, Math.floor(Date.now() / 1000));
}
async function seed(page: Page, player: PlayerState) {
  await page.addInitScript(
    ({ player, pills }) => {
      if (localStorage.getItem('p2-seeded')) return;
      localStorage.setItem('p2-seeded', '1');
      localStorage.setItem(
        'xianxia-local-save-v1',
        JSON.stringify({
          schemaVersion: 7,
          player,
          pills,
          savedAtMs: Date.now(),
          pendingMs: 0,
          devNonce: 1,
        }),
      );
    },
    { player, pills: getInventoryPillCounts(player) },
  );
}
async function saved(page: Page): Promise<PlayerState> {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player,
  );
}
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });

test('天道调试器重置门派进度、会话选择和旧标签页存档', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const player = startSectDuty(joinSect(ready(), 'qingyun').nextState, 'patrol').nextState;
  player.sect.contribution = 100;
  player.sect.sectRelations.badao = 'hostile';
  await seed(page, player);
  await page.goto('/');
  await toggleTheme(page);
  await navigateTo(page, '宗门');
  await expect(page.getByRole('region', { name: '挂机差事' })).toContainText('巡山护阵');
  const buildings = page.getByRole('navigation', { name: '宗门建筑' });
  await buildings.getByRole('button', { name: '藏书阁' }).click();
  await expect(buildings.getByRole('button', { name: '藏书阁' })).toHaveAttribute('aria-pressed', 'true');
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
  await expect(page.getByRole('main', { name: '四象大厅' })).toContainText('无门无派');

  await staleTab.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(staleTab.getByRole('main', { name: '四象大厅' })).toContainText('无门无派');
  await staleTab.close();
  await page.reload();
  await expect(page.getByRole('main', { name: '四象大厅' })).toContainText('无门无派');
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
    await page.goto('/');
    await navigateTo(page, '宗门');
    await expect(button(page, '拜入青云剑宗')).toBeDisabled();
    await button(page, '天道调试器').click();
    await button(page, '快速升至练气初期 / 发放测试灵石').click();
    await button(page, '收起调试器').click();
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
    await page.setViewportSize({ width, height: 900 });
    await seed(page, ready());
    await page.goto('/');
    await navigateTo(page, '宗门');
    await button(page, '拜入青云剑宗').click();
    await button(page, '领取每日俸禄 · 50 灵石').click();
    await page.getByRole('button', { name: /内务执事/ }).click();
    await button(page, '今日悬赏').click();
    await button(page, '完成采草济人').click();
    await button(page, '宗门坊市').click();
    await button(page, '购买回春疗伤丹').click();
    await button(page, '确认购入').click();
    await expect(page.locator('.sect-notice')).toContainText('交易完成');
    await page.reload();
    await button(page, '宗门大殿').click();
    await page.getByRole('button', { name: /掌门/ }).click();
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
    await button(page, '确认叛门').click();
    const betrayed = await saved(page);
    expect(betrayed.sect.currentSectId).toBe(null);
    expect(betrayed.sect.contribution).toBe(0);
    expect(betrayed.sect.manuals).toEqual({});
    await button(page, '查看青云剑宗坊市').click();
    const shop = page.getByRole('dialog', { name: '青云剑宗 · 坊市' });
    await expect(shop).toContainText('36 灵石');
    await expect(button(page, '购买筑基丹')).toBeDisabled();
    const before = await saved(page);
    await shop.getByRole('button', { name: '购买回春疗伤丹', exact: true }).click();
    expect((await saved(page)).resources.spiritStone).toBe(
      before.resources.spiritStone - unitsToMicros(36),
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
    await expect(shop).toContainText('20 灵石');
    await expect(button(page, '购买筑基丹')).toBeEnabled();
    await button(page, '购买筑基丹').click();
    await button(page, '关闭').click();
    await button(page, '拜入霸刀门').click();
    await expect(button(page, '今日俸禄已领')).toBeDisabled();
    await page.getByRole('button', { name: /内务执事/ }).click();
    await button(page, '今日悬赏').click();
    await expect(button(page, '今日已完成')).toBeDisabled();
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
    ['low_herb', 3],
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
test('晋升内门后可每日讲道，修为与领取记录真实入账', async ({ page }) => {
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
  await button(page, '聆听长老讲道').click();
  await expect(button(page, '今日已听讲道')).toBeDisabled();
  const after = await saved(page);
  const previousMicro = player.realm.cultivationMicro;
  const currentMicro = after.realm.cultivationMicro;
  if (typeof previousMicro !== 'number' || typeof currentMicro !== 'number')
    throw new Error('Legacy preach fixture must use numeric v2 balances');
  const gained =
    (after.realm.layer - player.realm.layer) * expPerLayerMicro(getRealmConfig('qi')) +
    currentMicro -
    previousMicro;
  expect(gained).toBeGreaterThanOrEqual(20 * CULTIVATION_MICROS_PER_POINT);
  await page.reload();
  await expect(button(page, '今日已听讲道')).toBeDisabled();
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
    if (sect.id === 'yuling') {
      await page.getByRole('button', { name: /^奇物信物/ }).click();
      await button(page, '查看白灵兽契约').click();
      // V2 存档：旧版兽契作为历史物品保留，不能再契约，也不可借此领取 V2 灵兽。
      await expect(page.getByText('旧版兽契：灵兽苑焕新后不能再契约', { exact: false })).toBeVisible();
      await expect(button(page, '契约灵兽')).toHaveCount(0);
      expect((await saved(page)).companions.owned).toHaveLength(0);
      await page.keyboard.press('Escape');
    } else {
      await button(page, `查看${sect.starterGiftDetail.name}`).click();
      await button(page, '出售此件').click();
      await button(page, '确认出售').click();
    }
    const proceeds = (await saved(page)).resources.spiritStone;
    expect(proceeds).toBe(unitsToMicros(sect.id === 'yuling' ? 0 : 5));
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
      await expect(page.locator('.sect-notice')).toContainText('已领取');
      const after = await saved(page);
      expect(after.resources.spiritStone).toBe(proceeds);
      // 御灵谷赠礼（旧版兽契）原样保留为历史物品，重入不再增发；其他宗门赠礼已出售。
      const gifts = after.inventory.filter((i) => i.itemId === 'gift_beast');
      expect(after.inventory.length - gifts.length).toBe(0);
      expect(gifts.reduce((n, i) => n + i.quantity, 0)).toBeLessThanOrEqual(sect.id === 'yuling' ? 1 : 0);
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
    await button(page, '藏书阁').click();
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
    await buildings.getByRole('button', { name: '藏书阁' }).click();
    const catalogue = page.getByRole('list', { name: '藏书目录' });
    await catalogue.getByRole('button', { name: /凌霄破罡诀/ }).click();
    await button(page, '兑换入纳戒').click();
    const purchased = await saved(page);
    expect(purchased.sect.contribution).toBe(76);
    expect(purchased.inventory.some((item) => item.itemId === 'book_gf_qingyun_attack_green')).toBe(true);
    await navigateTo(page, '纳戒');
    await page.getByRole('button', { name: /^功法图纸/ }).click();
    await page.getByRole('button', { name: /^查看凌霄破罡诀/ }).click();
    await button(page, '研习秘籍').click();
    expect((await saved(page)).skills.learned.gf_qingyun_attack_green?.level).toBe(1);
    await navigateTo(page, '宗门');
    await expect(catalogue.getByRole('button', { name: /凌霄破罡诀/ })).toContainText('已习得');
    await buildings.getByRole('button', { name: /宗门禁地/ }).click();
    await expect(page.locator('.sect-manor-npc img')).toHaveAttribute('src', /npc_spirit_/);
    await page.reload();
    await expect(buildings.getByRole('button', { name: /宗门禁地/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
}

test('接差事、排队更换与取消、轮末停下和执役记录', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.install({ time: new Date('2026-12-01T06:00:00Z') });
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
  await manage.getByRole('button', { name: '药圃照料' }).click();
  await manage.getByRole('button', { name: '本轮后更换' }).click();
  await expect(manage).toContainText('本轮后改做药圃照料');
  await manage.getByRole('button', { name: '取消排队指令' }).click();
  await expect(manage).not.toContainText('本轮后改做药圃照料');
  await manage.getByRole('button', { name: '本轮后更换' }).click();
  await manage.getByRole('button', { name: '关闭' }).click();
  await page.clock.fastForward(600_000);
  await expect(strip).toContainText('药圃照料');
  await button(page, '本轮后停下').click();
  await page.clock.fastForward(900_000);
  await expect(strip).toContainText('前往大殿找内务执事领取差事');
  await button(page, '执役记录').click();
  const ledger = page.getByRole('dialog', { name: '执役记录' });
  await expect(ledger).toContainText('巡山护阵');
  await expect(ledger).toContainText('药圃照料');
  await expect(ledger).toContainText('贡献 +18');
  await expect(page.locator('.sect-manor-rank')).toContainText('30');
});
