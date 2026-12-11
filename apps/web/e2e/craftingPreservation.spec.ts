import { enterWithPlayer, settledPlayer } from './accountHelpers';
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
  return settledPlayer(p);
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
  await enterWithPlayer(page, p);
}
for (const width of [375, 1280]) {
  test(`丹器温养、捐献入口下架、灵材提纯与刷新 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await nav(page, '宗门');
    await btn(page, '炼丹房').click();
    await expect(btn(page, '延寿与疗伤')).toHaveCount(0);
    // 炼器房已改为计时锻造（「强化武器」与换装继承预览随旧工坊移除），本命法宝温养移到内视。
    await btn(page, '宗门大殿').click();
    await page.getByRole('button', { name: /内务执事/ }).click();
    if (await btn(page, '结束会面').isVisible()) await btn(page, '结束会面').click();
    await expect(btn(page, '灵材捐献')).toHaveCount(0);
    expect((await saved(page)).sect.contribution).toBe(0);

    await nav(page, '内视');
    await btn(page, '本命法宝').click();
    await btn(page, '+50').click();
    await btn(page, '复核温养').click();
    await btn(page, '确认温养').click();
    await expect.poll(async () => (await saved(page)).natalArtifact).toMatchObject({ level: 2, experience: 50 });
    for (const dark of [false, true]) {
      if ((await page.evaluate(() => document.documentElement.classList.contains('dark'))) !== dark) {
        // 回大厅切换昼夜，再回到本命法宝。
        await page.keyboard.press('Escape');
        await nav(page, '纳戒');
        await btn(page, '返回大厅').click();
        await toggleTheme(page);
        await nav(page, '内视');
        await btn(page, '本命法宝').click();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({
        path: `/private/tmp/xianxia-t31-artifact-${width}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
    }
    await page.keyboard.press('Escape');

    await nav(page, '洞府');
    await btn(page, '精炼工坊').click();
    await btn(page, '灵材提纯').click();
    await btn(page, '提纯玄铁一份').click();
    await expect
      .poll(async () => (await saved(page)).inventory.find((i) => i.itemId === 'refined_iron')?.quantity)
      .toBe(1);
    const before = await saved(page);
    await page.reload();
    await nav(page, '内视');
    expect((await saved(page)).equipmentSlots).toEqual(before.equipmentSlots);
    expect((await saved(page)).natalArtifact).toEqual(before.natalArtifact);
  });
  test(`未迁入旧档：旧伙伴喂丹与出战、满重道藏、锁定装备不可吞噬 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page, true);
    await page.goto('/');
    // 未迁入的旧档在灵兽苑仍按旧规则使用旧伙伴（内视不再有「灵兽」分页）。
    await nav(page, '灵兽');
    const beast = CRAFTING_CONFIG.companions.find((c) => c.id === 'white_beast')!;
    await btn(page, `喂丹 · ${beast.name}`).click();
    await btn(page, `喂食${shared.getItemConfig('longevity_mortal')!.name}`).click();
    await btn(page, '关闭').click();
    await expect
      .poll(async () => (await saved(page)).companions.owned.find((c) => c.id === 'white_beast'))
      .toMatchObject({ experience: 10, friendship: 3 });
    await btn(page, `出战${beast.name}`).click();
    await expect.poll(async () => (await saved(page)).companions.activeIds).toEqual(['white_beast']);

    // 功法满重点亮道藏：引元养真经 2 → 3 重（白阶满重）。
    await navigateTo(page, '功法');
    await page.getByRole('button', { name: /引元养真经/ }).first().click();
    await page.getByRole('dialog', { name: '引元养真经' }).getByRole('button', { name: '升级', exact: true }).click();
    await expect.poll(async () => (await saved(page)).daoCodex).toContain('gf_common_origin:white');
    await page.keyboard.press('Escape');
    await navigateTo(page, '内视');
    await page.getByRole('navigation', { name: '内视分页' }).getByRole('button', { name: '道藏' }).click();
    await expect(page.getByText('已点亮 1 部', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: `/private/tmp/xianxia-t31-codex-${width}.png`, fullPage: true });
    // 演武木人桩只推演玩家本人（不带助战单位），旧「助战战报」断言移除。

    await navigateTo(page, '纳戒');
    await btn(page, '查看玄铁刀').click();
    await btn(page, '锁定物品').click();
    await btn(page, '关闭详情').click();
    await expect.poll(async () => (await saved(page)).inventory.find((i) => i.itemId === 'gift_saber')?.locked).toBe(true);
    await navigateTo(page, '内视');
    await btn(page, '本命法宝').click();
    const locked = (await saved(page)).inventory.find((i) => i.itemId === 'gift_saber')!;
    await expect(page.getByRole('checkbox', { name: `吞噬选择玄铁刀实例${locked.instanceId}` })).toBeDisabled();
    const before = await saved(page);
    await page.reload();
    await nav(page, '内视');
    expect((await saved(page)).companions).toEqual(before.companions);
    expect((await saved(page)).daoCodex).toEqual(before.daoCodex);
  });
}
