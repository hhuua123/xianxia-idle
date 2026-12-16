import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';
import { openPetSource } from './petHelpers';

const shared = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const {
  createInitialPlayerState, joinSect, addItem, getRealmConfig, unitsToMicros, getInventoryPillCounts,
  applyDailyStaminaReset, getMapDayKey, advanceSectDay,
} = shared;

/** 主人筑基初期、已入宗、未领宠，备 10 颗洗髓丹供洗练。 */
function foundationPlayer(): PlayerState {
  const now = Math.floor(Date.now() / 1000);
  let p = applyDailyStaminaReset(createInitialPlayerState(), getMapDayKey(now));
  p.realm = { ...p.realm, realmId: 'foundation', periodIndex: 0, layer: 1 };
  p.lifespan.base = getRealmConfig('foundation').baseLifespan;
  p.resources.spiritStone = unitsToMicros(10000);
  p.spiritQi = 20000;
  p = advanceSectDay(joinSect(p, 'qingyun').nextState, now);
  const r = addItem(p, 'pet_marrow', 10);
  if (!r.ok) throw new Error(r.reason);
  return r.nextState;
}

async function seed(page: Page, player: PlayerState) {
  if (player.qiV2) player.qiV2.rootTested = true;
  player.mapProgress.lessons = [...shared.GUIDE_MODULES];
  await enterWithPlayer(page, player);
}
const saved = (page: Page): Promise<PlayerState> => settledPlayer(page);

test('V3 灵兽真实流程：领宠→出战→修炼一阶→洗练一次→结果以云端存档为准', async ({ page }) => {
  await seed(page, foundationPlayer());
  await page.goto('/');
  await navigateTo(page, '灵兽');

  // 入宗免费三选一（V3 领养带随机资质，由服务端种子决定）
  await page.getByRole('radiogroup', { name: '选择初始灵兽' }).getByRole('button').first().click();
  const adopt = page.getByRole('dialog', { name: '确认领养' });
  await expect(adopt).toContainText('一次免费领养机会');
  await expect(adopt.getByRole('button', { name: '结为伙伴' })).toBeDisabled();
  await adopt.getByRole('button', { name: '结为伙伴' }).click();
  const heroName = page.locator('#pet-hero-name');
  await expect(heroName).toHaveText('青狼');
  await expect.poll(async () => (await saved(page)).pets!.owned.map((pet) => pet.speciesId)).toEqual(['wolf']);
  await page.getByRole('button', { name: '设为出战' }).click();
  await expect(page.getByRole('button', { name: '撤下休整' })).toBeVisible();
  await expect.poll(async () => (await saved(page)).pets!.activePetId).toBe(1);

  // 修炼一阶：境界节点 +1，消耗灵气
  await page.getByRole('button', { name: '修炼', exact: true }).click();
  const node = (await saved(page)).pets!.owned[0].v3!.node;
  await page.getByRole('button', { name: '修炼一阶', exact: true }).click();
  await expect.poll(async () => (await saved(page)).pets!.owned[0].v3!.node).toBe(node + 1);

  await page.keyboard.press('Escape');
  // 洗练一次：消耗洗髓丹
  await page.getByRole('button', { name: '洗练', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '灵兽洗练' })).toBeVisible();
  const marrow = (state: PlayerState) => state.inventory.filter((i) => i.itemId === 'pet_marrow').reduce((n, i) => n + i.quantity, 0);
  const before = marrow(await saved(page));
  await page.getByRole('button', { name: '洗练一次', exact: true }).click();
  await expect(page.getByRole('button', {name: '确认执行'})).toHaveCount(0);
  await expect.poll(async () => marrow(await saved(page))).toBeLessThan(before);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('桌面 1280：灵兽袋、伙伴、养成三栏同屏', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seed(page, foundationPlayer());
  await page.goto('/');
  await navigateTo(page, '灵兽');
  await page.getByRole('radiogroup', { name: '选择初始灵兽' }).getByRole('button').nth(1).click();
  await page.getByRole('dialog', { name: '确认领养' }).getByRole('button', { name: '结为伙伴' }).click();
  await expect(page.locator('#pet-hero-name')).toHaveText('灵蛇');
  for (const selector of ['.pet-roster', '.pet-center', '.pet-growth']) {
    const box = await page.locator(selector).first().boundingBox();
    expect(box, selector).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
    expect(box!.y).toBeLessThan(800);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

/** 未迁入的旧档：三只旧伙伴中两只助战，另有一枚已下架的锁定兽契（读档时应被清掉）。 */
function legacyPlayer(): PlayerState {
  let p = foundationPlayer();
  delete p.petSystemVersion;
  delete p.pets;
  p.inventory = p.inventory.filter((i) => i.itemId !== 'pet_fragment');
  p.companions = {
    owned: [
      { id: 'white_beast', level: 3, experience: 70, friendship: 12 },
      { id: 'jade_fox', level: 2, experience: 30, friendship: 6 },
      { id: 'stone_puppet', level: 1, experience: 10, friendship: 3 },
    ],
    activeIds: ['white_beast', 'jade_fox'],
  };
  p.inventory = [...p.inventory, { instanceId: p.inventoryNextId++, itemId: 'contract_cloud_crane', quantity: 1, enhanceLevel: 0, locked: true }];
  return p;
}

for (const width of [375, 1280]) {
  test(`旧伙伴 ${width}px：迁入前按旧规则调整助战→一次迁入 V3→旧物里只读档案→已下架兽契已清理`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await seed(page, legacyPlayer());
    await page.goto('/');
    await navigateTo(page, '灵兽');

    const before = page.getByRole('table', { name: '迁入前旧伙伴档案' });
    await expect(before).toContainText('white_beast');
    await expect(before).toContainText('70 /');
    await expect(before).toContainText('助战 · 第 2 位');
    await expect(page.getByRole('table', { name: '兽契资产记录' })).toHaveCount(0);
    await page.screenshot({ path: `/private/tmp/pet-v21-web-evidence/legacy-before-${width}.png`, fullPage: true });
    for (const sel of ['.pet-legacy-layout .growth-companions button', '.pet-legacy-layout .pet-onboard']) {
      const box = await page.locator(sel).last().boundingBox();
      expect(box!.x + box!.width, sel).toBeLessThanOrEqual(width);
    }

    // 迁入前仍按旧规则使用原伙伴
    await page.getByRole('button', { name: '收回青玉狐', exact: true }).click();
    await expect.poll(async () => (await saved(page)).companions.activeIds).toEqual(['white_beast']);
    await page.getByRole('button', { name: '出战青玉狐', exact: true }).click();
    await expect.poll(async () => (await saved(page)).companions.activeIds).toEqual(['white_beast', 'jade_fox']);

    // 迁入后直接进入灵兽 V3：旧伙伴档案只读保存在「旧物」里。
    await page.getByRole('button', { name: '确认迁入' }).click();
    await page.getByRole('button', { name: '确认永久迁入' }).click();
    await expect(page.getByRole('button', { name: '确认迁入' })).toHaveCount(0);
    await expect.poll(async () => (await saved(page)).pets?.legacy?.companions.owned.length).toBe(3);
    const state = await saved(page);
    expect(state.pets!.rulesVersion).toBe(3);
    expect(state.pets!.legacy!.companions.activeIds).toEqual(['white_beast', 'jade_fox']);
    expect(state.pets!.legacy!.contracts).toEqual([]);
    expect(state.inventory.some((i) => i.itemId === 'contract_cloud_crane')).toBe(false);

    await page.reload();
    const legacy = await openPetSource(page, '旧物');
    await legacy.locator('summary', { hasText: '旧伙伴档案' }).click();
    const archive = legacy.getByRole('table', { name: '旧伙伴档案' });
    await expect(archive).toContainText('stone_puppet');
    await expect(archive).toContainText('12 /');
    await expect(archive.getByRole('button')).toHaveCount(0);
    expect((await saved(page)).pets!.legacy).toEqual(state.pets!.legacy);
    await page.screenshot({ path: `/private/tmp/pet-v21-web-evidence/legacy-archive-${width}.png`, fullPage: true });
    await page.keyboard.press('Escape');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await navigateTo(page, '纳戒');
    await page.getByRole('navigation', { name: '纳戒分类' }).getByRole('button', { name: /^灵兽/ }).click();
    await expect(page.getByRole('button', { name: '查看流云鹤契约', exact: true })).toHaveCount(0);
  });
}
