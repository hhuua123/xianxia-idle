import { navigateTo, toggleTheme, saveOnline } from './lobbyHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
const shared = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const {
  createInitialPlayerState,
  addItem,
  joinSect,
  equipGear,
  unitsToMicros,
  getRealmConfig,
  craftPill,
  CRAFTING_CONFIG,
} = shared;
const main = (p: Page) =>
  p.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
const btn = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true }).filter({ visible: true });
async function saved(p: Page): Promise<PlayerState> {
  return p.evaluate(
    () => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player,
  );
}
async function nav(p: Page, name: string) {
  await navigateTo(p, name);
}
/** legacy：未迁入灵兽 V2 的旧档（已有旧伙伴），旧规则仍可喂丹、助战。 */
async function seed(page: Page, legacy = false) {
  let p = createInitialPlayerState();
  p.realm.realmId = 'foundation';
  p.lifespan.base = getRealmConfig('foundation').baseLifespan;
  p.natalArtifact.unlocked = true;
  p.spiritQi = 20000;
  for (const id of ['iron', 'herb', 'spiritStone'] as const)
    p.resources[id] = unitsToMicros(5000);
  p = joinSect(p, 'qingyun').nextState;
  p.sect.rank = 2;
  for (const [id, n] of [
    ['gift_saber', 1],
    ['lingcao_1', 30],
    ['longevity_mortal', 3],
  ] as const)
    p = addItem(p, id, n).nextState;
  p = equipGear(
    p,
    p.inventory.find((i) => i.itemId === 'gift_sword')!.instanceId,
  ).nextState;
  p.skills.learned.gf_common_origin.level = 2;
  for (let nonce = 0; nonce < 1000; nonce++) {
    p.craftingNonce = nonce;
    const r = craftPill(p, 'craft_healing_pill', true, {
      keyLow: 0x1a2b3c4d,
      keyHigh: 0x5e6f7081,
    });
    if (r.ok && r.detail.patterned) break;
  }
  if (legacy) {
    delete p.petSystemVersion;
    delete p.pets;
    // 旧版兽契已下架：旧档直接带着已契约的旧伙伴。
    p.companions = {
      owned: ['white_beast', 'jade_fox'].map((id) => ({ id, level: 1, experience: 0, friendship: 0 })),
      activeIds: [],
    };
  }
  await page.addInitScript((player) => {
    if (localStorage.getItem('growth-seeded')) return;
    localStorage.setItem('growth-seeded', '1');
    localStorage.setItem(
      'xianxia-local-save-v1',
      JSON.stringify({
        schemaVersion: 7,
        player,
        savedAtMs: Date.now(),
        pendingMs: 0,
        devNonce: 1,
      }),
    );
  }, p);
}
for (const width of [375, 1280]) {
  test(`丹器温养、提纯捐献、无损继承与刷新 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await nav(page, '宗门');
    await btn(page, '炼丹房').click();
    // 破境丹：一炉 20 颗、无丹纹品，不显示丹纹产物与丹纹率。
    await btn(page, '一品破境丹').click();
    const plan = page.locator('.growth-plan');
    await expect(plan).toContainText('每炉 20 颗');
    await expect(plan).toContainText('此丹无丹纹品');
    await expect(plan).not.toContainText('丹纹率');
    await expect(plan).not.toContainText('未知物品');
    await plan.screenshot({ path: `/private/tmp/xianxia-pojing-recipe-${width}.png` });
    await btn(page, '回春疗伤丹').click();
    await btn(page, '开炉炼丹').click();
    await expect(page.getByRole('status').filter({ hasText: '丹纹极品丹' })).toBeVisible();
    expect(
      (await saved(page)).inventory.some((i) => i.itemId === 'healing_pill:patterned'),
    ).toBe(true);
    await btn(page, '炼器房').click();
    await btn(page, '强化武器').click();
    expect((await saved(page)).equipmentSlots.weapon?.enhanceLevel).toBe(1);
    await page.getByText('换装无损继承预览', { exact: true }).click();
    await page.getByLabel('纳戒中的同部位替换装备').selectOption({ index: 1 });
    await expect(page.locator('.sect-inheritance')).toContainText('玄铁刀将以 +1 穿戴');
    expect((await saved(page)).equipmentSlots.weapon?.itemId).toBe('gift_sword');
    await btn(page, '宗门大殿').click();
    await page.getByRole('button', { name: /内务执事/ }).click();
    await btn(page, '灵材捐献').click();
    await btn(page, '捐献灵草一份').click();
    await btn(page, '确认捐献').click();
    expect((await saved(page)).sect.contribution).toBe(1);
    await btn(page, '炼器房').click();
    await btn(page, '+50').click();
    await btn(page, '复核温养').click();
    await btn(page, '确认温养').click();
    expect((await saved(page)).natalArtifact).toMatchObject({ level: 2, experience: 50 });
    for (const dark of [false, true]) {
      if (
        (await page.evaluate(() => document.documentElement.classList.contains('dark'))) !==
        dark
      ) {
        await btn(page, '返回大厅').click();
        await toggleTheme(page);
        await nav(page, '宗门');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({
        path: `/private/tmp/xianxia-t31-sect-${width}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
    }
    await nav(page, '洞府');
    await btn(page, '精炼工坊').click();
    await btn(page, '灵材提纯').click();
    await btn(page, '提纯玄铁一份').click();
    expect(
      (await saved(page)).inventory.find((i) => i.itemId === 'refined_iron')?.quantity,
    ).toBe(1);
    await nav(page, '内视');
    await btn(page, '管理武器').click();
    await page.getByRole('button', { name: /^比较玄铁刀 #/ }).click();
    await btn(page, '换上玄铁刀').click();
    expect((await saved(page)).equipmentSlots.weapon).toMatchObject({
      itemId: 'gift_saber',
      enhanceLevel: 1,
    });
    expect(
      (await saved(page)).inventory.find((i) => i.itemId === 'gift_sword')?.enhanceLevel,
    ).toBe(0);
    const before = await saved(page);
    await page.reload();
    await nav(page, '内视');
    expect((await saved(page)).equipmentSlots).toEqual(before.equipmentSlots);
    expect((await saved(page)).natalArtifact).toEqual(before.natalArtifact);
    await expect(btn(page, '管理武器')).toContainText('+1');
  });
  test(`未迁入旧档：旧伙伴喂丹、助战战报、满重道藏与锁定吞噬 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page, true);
    await page.goto('/');
    await nav(page, '内视');
    await btn(page, '灵兽').click();
    const beast = CRAFTING_CONFIG.companions.find((c) => c.id === 'white_beast')!;
    await btn(page, `喂丹 · ${beast.name}`).click();
    await btn(page, '喂食凡阶延寿丹').click();
    await btn(page, '关闭').click();
    expect((await saved(page)).companions.owned.find((c) => c.id === 'white_beast')).toMatchObject({
      experience: 10,
      friendship: 3,
    });
    await btn(page, `出战${beast.name}`).click();
    await navigateTo(page, '功法');
    await page.getByRole('button', {name:/引元养真经/}).first().click();
    await btn(page, '消耗灵气升层').click();
    await page.getByRole('dialog',{name:'确认修炼功法'}).getByRole('button',{name:'确认',exact:true}).click();
    await page.keyboard.press('Escape');
    expect((await saved(page)).daoCodex).toContain('gf_common_origin:white');
    await navigateTo(page, '内视');
    await btn(page, '道藏').click();
    await expect(page.getByText('已点亮 1 部', { exact: true })).toBeVisible();
    for (const dark of [false, true]) {
      if ((await page.evaluate(() => document.documentElement.classList.contains('dark'))) !== dark) {
        await btn(page, '返回大厅').click();
        await toggleTheme(page);
        await navigateTo(page, '内视');
        await btn(page, '道藏').click();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({
        path: `/private/tmp/xianxia-t31-companions-${width}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
    }
    await btn(page, '演武').click();
    await page.getByRole('radio', { name: /筑基木人/ }).check();
    await btn(page, '开始演武').click();
    await btn(page, '演武战报回放').click();
    await page.getByRole('dialog', { name: '演武战报' }).getByRole('button', { name: '跳过直达结算' }).click();
    await expect(page.locator('.log-companion')).not.toHaveCount(0);
    await btn(page, '关闭').click();
    await navigateTo(page, '纳戒');
    await btn(page, '查看玄铁刀').click();
    await btn(page, '锁定物品').click();
    await btn(page, '关闭详情').click();
    await navigateTo(page, '内视');
    await btn(page, '本命法宝').click();
    const locked = (await saved(page)).inventory.find((i) => i.itemId === 'gift_saber')!;
    await expect(page.getByRole('checkbox', {name:`吞噬选择玄铁刀实例${locked.instanceId}`})).toBeDisabled();
    const before = await saved(page);
    await page.reload();
    await nav(page, '内视');
    expect((await saved(page)).companions).toEqual(before.companions);
    expect((await saved(page)).daoCodex).toEqual(before.daoCodex);
  });
}
