import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';

const shared = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const {
  createInitialPlayerState, joinSect, addItem, getRealmConfig, unitsToMicros, getInventoryPillCounts,
  applyDailyStaminaReset, getMapDayKey, advanceSectDay,
} = shared;

/** 主人筑基初期、已入宗、未领宠。仅额外放入 2 枚兽印碎片，替代当日巡猎胜负的不确定性。 */
function foundationPlayer(): PlayerState {
  const now = Math.floor(Date.now() / 1000);
  let p = applyDailyStaminaReset(createInitialPlayerState(), getMapDayKey(now));
  p.realm = { ...p.realm, realmId: 'foundation', periodIndex: 0, layer: 1 };
  p.lifespan.base = getRealmConfig('foundation').baseLifespan;
  p.resources.spiritStone = unitsToMicros(10000);
  p.spiritQi = 20000;
  p = advanceSectDay(joinSect(p, 'qingyun').nextState, now);
  const r = addItem(p, 'pet_fragment', 2);
  if (!r.ok) throw new Error(r.reason);
  return r.nextState;
}

async function seed(page: Page, player: PlayerState) {
  await page.addInitScript(({ player, pills }) => {
    if (localStorage.getItem('pet-seeded')) return;
    localStorage.setItem('pet-seeded', '1');
    localStorage.setItem('xianxia-local-save-v1', JSON.stringify({
      schemaVersion: 7, player, pills, savedAtMs: Date.now(), pendingMs: 0, devNonce: 1,
    }));
  }, { player, pills: getInventoryPillCounts(player) });
}
const saved = (page: Page): Promise<PlayerState> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);

test('灵兽真实流程：领宠→出战→培养→瓶颈→查看缺项→突破→同一实例换名换图→战斗可见', async ({ page }) => {
  await seed(page, foundationPlayer());
  await page.goto('/');
  await navigateTo(page, '灵兽');

  // 免费三选一
  await page.getByRole('radiogroup', { name: '选择初始灵兽' }).getByRole('button').first().click();
  await page.getByRole('dialog', { name: '确认领养' }).getByRole('button', { name: '结为伙伴' }).click();
  const heroName = page.locator('#pet-hero-name');
  await expect(heroName).toHaveText('青狼');
  await page.getByRole('button', { name: '设为出战' }).click();
  await expect(page.getByRole('button', { name: '撤下休整' })).toBeVisible();

  // 宗门日供 + 首次筑基里程碑
  await page.getByRole('tab', { name: /材料与日常/ }).click();
  await page.locator('#pet-src-daily').getByRole('button', { name: '领取' }).click();
  await expect(page.locator('#pet-src-daily')).toContainText('今日已领');
  const foundationRow = page.locator('#pet-src-milestone li', { hasText: '首次筑基' });
  await foundationRow.getByRole('button', { name: '领取' }).click();
  await expect(foundationRow).toContainText('已领取');

  // 培养直到血脉瓶颈
  await page.getByRole('tab', { name: '伙伴' }).click();
  const guide = page.locator('.pet-guide');
  for (let i = 0; i < 4 && !(await guide.textContent())?.includes('血脉瓶颈'); i++) {
    await page.getByRole('radio', { name: /^尽量/ }).click();
    const exchange = page.getByRole('button', { name: /^用 \d+ 张兑换券换/ });
    if (await exchange.isVisible()) await exchange.click();
    await page.getByRole('radio', { name: /^尽量/ }).click();
    await page.getByRole('button', { name: /^培养 ×\d+/ }).click();
  }
  await expect(guide).toContainText('血脉瓶颈');
  const checklist = page.getByRole('list', { name: '突破条件' });
  await expect(checklist).toContainText('未满足：血脉 100（当前 0）');
  await expect(checklist).toContainText('已满足：主人达到 筑基');
  await expect(page.getByRole('button', { name: '条件未齐' })).toBeDisabled();

  // 满足条件 → 一次突破
  await page.getByRole('button', { name: /（至满）/ }).click();
  await expect(guide).toContainText('条件已齐');
  await page.getByRole('button', { name: '血脉突破 · 化为逐风灵狼' }).click();
  await page.getByRole('dialog', { name: '血脉突破' }).getByRole('button', { name: '确认突破' }).click();
  const reveal = page.getByRole('dialog', { name: '进化成功：逐风灵狼' });
  await expect(reveal).toBeVisible();
  await reveal.getByRole('button', { name: '跳过' }).click();
  await expect(reveal).toBeHidden();

  await expect(heroName).toHaveText('逐风灵狼');
  await expect(page.locator('.pet-hero-portrait img')).toHaveAttribute('src', /pet_wolf_02\.webp$/);
  await expect(page.locator('.pet-roster-item[aria-pressed="true"]')).toContainText('#1');
  const state = await saved(page);
  expect(state.pets!.owned).toHaveLength(1);
  expect(state.pets!.owned[0]).toMatchObject({ petId: 1, bloodStage: 2, periodIndex: 0, progress: 0, blood: 0 });
  expect(state.pets!.activePetId).toBe(1);

  // 战斗中看到新形态
  await page.getByRole('tab', { name: /材料与日常/ }).click();
  await page.getByRole('button', { name: '出发巡猎（1 精力）' }).click();
  const report = page.getByRole('dialog', { name: '巡猎战报' });
  await report.getByRole('button', { name: '跳过直达结算' }).click();
  await expect(report).toContainText('逐风灵狼');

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
  for (const selector of ['.pet-roster', '.pet-hero', '.pet-growth']) {
    const box = await page.locator(selector).boundingBox();
    expect(box, selector).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
    expect(box!.y).toBeLessThan(800);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
