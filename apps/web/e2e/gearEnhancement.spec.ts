import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;

function fixture() {
  const now = Date.now();
  let p = g.migrateQiEconomyV2(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
    now,
    true,
  );
  p.realm.realmId = 'yuanying';
  p.realm.periodIndex = 4;
  p.lifespan.base = 3500;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(now / 1000)));
  for (const slot of g.EQUIPMENT_SLOT_IDS) {
    p = g.addItem(p, 'commerce_yuanying_' + slot).nextState;
    p = g.equipGear(p, p.inventory.at(-1)!.instanceId).nextState;
    p.equipmentSlots[slot]!.enhanceLevel = slot === 'necklace' ? 19 : 20;
  }
  p.resources.spiritStone = g.unitsToMicros(100000);
  p.caveFacilityLevels.forest = 100;
  p.resources.wood = g.unitsToMicros(100000);
  p.enhancementPity = { necklace: 9 };
  p = g.enableManualTribulation(g.addItem(p, 'secret_rainbow_stone', 5).nextState);
  expect(g.validPlayerSaveState(p)).toBe(true);
  return p;
}
for (const [width, height] of [
  [375, 667],
  [1280, 720],
])
  test('最后一器突破与六器共鸣 ' + width, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height });
    const shot = async (name: string) => {
      await page.screenshot({ path: info.outputPath(name + '.png') });
    };
    await enterWithPlayer(page, fixture());
    await navigateTo(page, '内视');
    const entry = page.getByRole('button', { name: '装备强化', exact: true });
    await expect(entry).toBeInViewport();
    await shot('overview');
    await entry.click();
    const dialog = page.getByRole('dialog', { name: '六器共鸣', exact: true });
    await dialog.getByRole('button', { name: '项链 +19', exact: true }).click();
    await dialog
      .locator('img')
      .evaluateAll((imgs) => Promise.all(imgs.map((i) => (i as HTMLImageElement).decode())));
    await expect(dialog.locator('.res-summary')).toContainText('共鸣 +40%');
    await shot('panel');
    expect(
      await dialog.evaluate(
        (e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1,
      ),
    ).toBe(true);
    await dialog.getByRole('button', { name: '查看共鸣谱' }).click();
    await shot('guide');
    await page.getByRole('dialog', { name: '共鸣谱' }).getByRole('button', { name: '关闭' }).click();
    const button = dialog.locator('.res-action');
    const before = await button.boundingBox();
    await button.click();
    await expect(dialog.locator('[data-ceremony=breakthrough]')).toBeVisible();
    await page.waitForTimeout(825);
    await shot('bloom');
    await expect(dialog.locator('[data-ceremony=six]')).toBeVisible();
    await page.waitForTimeout(1150);
    await shot('six');
    await dialog.getByRole('button', { name: '跳过' }).click();
    await expect(button).toHaveText('强化圆满');
    await expect(dialog.locator('.res-summary')).toContainText('共鸣 +50%');
    await shot('complete');
    expect(await button.boundingBox()).toEqual(before);
    const p = await settledPlayer(page);
    expect(g.countUnlockedItem(p, 'secret_rainbow_stone')).toBe(4);
    expect(p.resonancePeak?.six).toBe(20);
    expect(p.enhancementSerial).toBe(1);
    expect(errors).toEqual([]);
  });

for (const [width, height] of [
  [375, 667],
  [1280, 720],
])
  test('秘境高阶自选 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    let p = fixture();
    for (const floor of [1, 2]) {
      const { day, serial } = g.dailyRealmState(p);
      const r = g.executeDailyRealm(
        p,
        { type: 'challenge', realmId: 'sha', floor, day, serial: serial + 1 },
        { keyLow: 1, keyHigh: 2 },
      );
      expect(r.detail?.won).toBe(true);
      p = r.nextState;
    }
    await enterWithPlayer(page, p);
    await navigateTo(page, '大地图');
    await page.getByRole('button', { name: '进入秘境地图' }).press('Enter');
    await page.getByRole('button', { name: /煞海浮林/ }).click();
    const pick = page.getByRole('button', { name: '五彩石', exact: true });
    await pick.click();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: info.outputPath('bonus.png') });
    await page.getByRole('button', { name: width === 375 ? '自动挑战' : '挑战第3层', exact: true }).click();
    await expect
      .poll(async () => g.countUnlockedItem(await settledPlayer(page), 'secret_rainbow_stone'))
      .toBe(6);
    expect(g.countUnlockedItem(await settledPlayer(page), 'secret_immortal_wood')).toBe(0);
  });
test('换装入口激活三器，筑基后期限级，强化后再开不重复播放', async ({ page }, info) => {
  const p = fixture();
  p.realm.realmId = 'foundation';
  p.realm.periodIndex = 2;
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  for (const [i, id] of g.EQUIPMENT_SLOT_IDS.entries()) {
    const item = p.equipmentSlots[id]!;
    item.itemId = 'commerce_foundation_' + id;
    item.enhanceLevel = [4, 5, 5, 0, 0, 0][i];
  }
  p.enhancementPity = { weapon: 3 };
  const state = g.addItem(p, 'secret_sha_pearl', 19).nextState;
  await page.setViewportSize({ width: 1280, height: 720 });
  await enterWithPlayer(page, state);
  await navigateTo(page, '内视');
  await page.getByRole('button', { name: '管理武器' }).click();
  await page.screenshot({ path: info.outputPath('compare.png') });
  await page.getByRole('button', { name: '强化此器' }).click();
  await page.screenshot({ path: info.outputPath('early.png') });
  await page.locator('.res-action').click();
  await page.locator('[data-ceremony=breakthrough] .res-skip').click();
  await expect(page.locator('[data-ceremony=three]')).toBeVisible();
  await page.waitForTimeout(965);
  await page.screenshot({ path: info.outputPath('three.png') });
  await page.locator('.res-skip').click();
  await expect(page.locator('.res-action')).toHaveText('已达本期上限');
  await expect(page.locator('.res-action')).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '装备强化', exact: true }).click();
  await expect(page.locator('.res-summary')).toContainText('共鸣 +5%');
  await expect(page.locator('.res-effect')).toHaveCount(0);
});
test('装备强化未开启可查看规则，空位不可强化', async ({ page }) => {
  const p = fixture();
  p.realm.realmId = 'foundation';
  p.realm.periodIndex = 1;
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  for (const id of g.EQUIPMENT_SLOT_IDS) p.equipmentSlots[id] = null;
  await page.setViewportSize({ width: 375, height: 812 });
  await enterWithPlayer(page, g.equipGear(g.addItem(p, 'gift_sword').nextState, p.inventoryNextId).nextState);
  await navigateTo(page, '内视');
  await page.getByRole('button', { name: '装备强化', exact: true }).click();
  await expect(page.locator('.res-action')).toHaveText('筑基后期开启');
  await expect(page.locator('.res-action')).toBeDisabled();
  await page.getByRole('button', { name: '项链 未穿戴' }).click();
  await expect(page.locator('.res-action')).toBeDisabled();
  await expect(page.locator('.res-action')).toHaveText('请选择已穿戴的装备');
});

test('失败一次不掉级，保底重试扣两份，连续点击不重复提交', async ({ page }, info) => {
  const p = fixture();
  p.enhancementPity = { necklace: 8 };
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // 隔离测试账号第一轮抽取 93.30%，高于 +20 八次连败后的 90%。
  await enterWithPlayer(page, p, { rngSeed: '47'.repeat(32) });
  await navigateTo(page, '内视');
  await page.getByRole('button', { name: '装备强化', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '六器共鸣', exact: true });
  await dialog.getByRole('button', { name: '项链 +19', exact: true }).click();
  const action = dialog.locator('.res-action');
  await expect(dialog.locator('.res-fees')).toContainText('成功率 90%');
  await action.dblclick();
  await expect(dialog.locator('.res-notice')).toContainText('下次成功率 100%');
  await expect(action).toBeEnabled();
  await page.screenshot({ path: info.outputPath('failure.png') });
  const fail = await settledPlayer(page);
  expect(fail.equipmentSlots.necklace?.enhanceLevel).toBe(19);
  expect(fail.enhancementPity?.necklace).toBe(9);
  expect(g.countUnlockedItem(fail, 'secret_rainbow_stone')).toBe(4);
  expect(fail.resources.spiritStone).toBe(g.unitsToMicros(92000));
  await action.click();
  await expect(dialog.locator('.res-summary')).toContainText('共鸣 +50%');
  const final = await settledPlayer(page);
  expect(g.countUnlockedItem(final, 'secret_rainbow_stone')).toBe(3);
  expect(final.enhancementPity?.necklace).toBe(0);
  expect(final.enhancementSerial).toBe(2);
  expect(final.resources.spiritStone).toBe(g.unitsToMicros(84000));
});
