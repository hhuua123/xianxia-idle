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
  getRealmConfig,
  getGongfa,
  SKILL_CONFIG,
} = shared;
const main = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });
async function saved(page: Page): Promise<PlayerState> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);
}
async function seed(page: Page) {
  let p = createInitialPlayerState();
  p.realm.realmId = 'foundation';
  p.lifespan.base = getRealmConfig('foundation').baseLifespan;
  p.spiritQi = 3000;
  p = joinSect(p, 'qingyun').nextState;
  for (const id of ['gf_qingyun_attack_green', 'gf_qingyun_defense_green'])
    p = addItem(p, getGongfa(id)!.manualItemId).nextState;
  for (const gear of SKILL_CONFIG.gear.filter((g) => g.itemId.startsWith('plain_')))
    p = addItem(p, gear.itemId).nextState;
  await page.addInitScript((player) => {
    if (localStorage.getItem('skills-seeded')) return;
    localStorage.setItem('skills-seeded', '1');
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
async function replayDummy(page: Page, name: string) {
  await page.getByRole('radio', { name: new RegExp(name + '木人') }).check();
  await page.locator('.arena-buttons').getByRole('button', { name: /开始演武|再演一次/ }).click();
  await button(page, '演武战报回放').click();
}
for (const width of [375, 1280]) {
  test(`内视装备、研习、配招排序、容量与刷新闭环 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await navigateTo(page, '内视');
    await expect(page.locator('[data-ns-stat]')).toHaveCount(11);
    await button(page, '管理武器').click();
    await page.getByRole('button', {name:/^比较飞剑 #/}).click();
    await button(page, '换上飞剑').click();
    expect((await saved(page)).equipmentSlots.weapon?.itemId).toBe('gift_sword');
    await navigateTo(page, '纳戒');
    await page
      .getByRole('button', { name: /^功法图纸/ })
      .filter({ visible: true })
      .click();
    for (const id of ['gf_qingyun_attack_green', 'gf_qingyun_defense_green']) {
      await button(page, `查看${getGongfa(id)!.name}秘籍`).click();
      await button(page, '研习秘籍').click();
    }
    await button(page, '前往功法查看所学').click();
    await expect(page.getByRole('dialog',{name:'云篆定神障'})).toBeVisible();
    await button(page, '装配').click();
    await page.keyboard.press('Escape');
    expect((await saved(page)).skills.passiveSkillIds).toHaveLength(2);
    await button(page, '攻击功法').click();
    await button(page, '第 2 槽 · + 配置招式').click();
    await page.locator('.gongfa-choice').filter({hasText:'凌霄破罡诀'}).getByRole('button').click();
    await button(page, '前移 凌霄破罡诀').press('Enter');
    expect((await saved(page)).skills.activeSkillIds).toEqual(['gf_qingyun_attack_green','gf_qingyun_attack_white']);
    await button(page, '本源心法').click();
    await page.locator('.gongfa-book-select').filter({hasText:'引元养真经'}).click();
    await button(page, '消耗灵气升层').click();
    await page.getByRole('dialog',{name:'确认修炼功法'}).getByRole('button',{name:'确认',exact:true}).click();
    await page.keyboard.press('Escape');
    expect((await saved(page)).skills.learned.gf_common_origin.level).toBe(2);
    await page.screenshot({
      path: `/private/tmp/xianxia-t22-skills-${width}.png`,
      fullPage: true,
    });
    const before = await saved(page);
    await page.reload();
    await navigateTo(page, '内视');
    await expect(page.locator('[data-ns-stat]')).toHaveCount(11);
    const after = await saved(page);
    expect(after.skills).toEqual(before.skills);
    expect(after.equipmentSlots).toEqual(before.equipmentSlots);
    for (const dark of [true, false]) {
      if ((await page.evaluate(() => document.documentElement.classList.contains('dark'))) !== dark) {
        await button(page, '返回大厅').click();
        await toggleTheme(page);
        await navigateTo(page, '内视');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({
        path: `/private/tmp/xianxia-t22-neishi-${width}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
      const weaponIcon = button(page, '管理武器').locator('img');
      const emptyArmorIcon = page.locator('.ns-slot img[src$="/slot_armor.png"]');
      await expect(weaponIcon).toHaveAttribute('src', '/assets/inventory/qinglan_sword.webp');
      await expect(weaponIcon).toHaveCSS('opacity', '1');
      await expect(weaponIcon).toHaveCSS('filter', 'none');
      await expect(emptyArmorIcon).toHaveCSS('filter', dark ? 'invert(1) opacity(0.7)' : 'none');
    }
  });
  test(`战报逐条回放、倍速、暂停、跳过与重新打开 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await navigateTo(page, '内视');
    await button(page, '演武').click();
    const before = await saved(page);
    await replayDummy(page, '练气');
    const modal = page.getByRole('dialog', { name: '演武战报' });
    await expect(modal).toBeVisible();
    await expect(modal.locator('.xl-seal')).toHaveCount(2);
    await modal.getByRole('button', { name: '暂停回放', exact: true }).click();
    const count = await page.locator('.battle-log').count();
    await page.waitForTimeout(800);
    expect(await page.locator('.battle-log').count()).toBe(count);
    await modal.getByRole('button', { name: '2 倍速', exact: true }).click();
    await expect(modal.getByRole('button', { name: '2 倍速', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await modal.getByRole('button', { name: '继续回放', exact: true }).click();
    await expect.poll(() => page.locator('.battle-log').count()).toBeGreaterThan(count);
    await modal.getByRole('button', { name: '跳过直达结算', exact: true }).click();
    await expect(page.locator('.battle-settlement')).toBeVisible();
    await expect(modal.getByRole('button', { name: '跳过直达结算', exact: true })).toBeDisabled();
    await expect(modal.locator('.xl-win')).toBeVisible();
    await page.screenshot({
      path: `/private/tmp/xianxia-t22-report-${width}.png`,
    });
    await button(page, '关闭').click();
    await expect(page.locator('.battle-report')).toHaveCount(0);
    const after = await saved(page);
    expect(after.skills).toEqual(before.skills);
    expect(after.inventory).toEqual(before.inventory);
    expect(after.resources).toEqual(before.resources);
    await replayDummy(page, '筑基');
    await expect(page.locator('.battle-settlement')).toHaveCount(0);
    expect(await page.locator('.battle-log').count()).toBeLessThan(5);
    await page.keyboard.press('Escape');
    await expect(page.locator('.battle-report')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
test('减少动态效果模式照常逐招回放，但不做突进飞行', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(page);
  await page.goto('/');
  await navigateTo(page, '内视');
  await button(page, '演武').click();
  await replayDummy(page, '锻体');
  const modal = page.getByRole('dialog', { name: '演武战报' });
  await expect(modal.locator('.xl-stage')).toHaveAttribute('data-reduced', 'true');
  await expect(modal.getByRole('button', { name: '暂停回放', exact: true })).toBeEnabled();
  const start = await modal.locator('.battle-log').count();
  for (let i = 0; i < 8; i++) {
    await expect(modal.locator('.xl-fx-on')).toHaveCount(0);
    await page.waitForTimeout(150);
  }
  await expect.poll(() => modal.locator('.battle-log').count()).toBeGreaterThan(start);
  await modal.getByRole('button', { name: '跳过直达结算', exact: true }).click();
  await expect(page.locator('.battle-settlement')).toBeVisible();
});

test('关闭战报卸载回放时钟，重新打开从头播放且不残留结算', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await navigateTo(page, '内视');
  await button(page, '演武').click();
  await replayDummy(page, '筑基');
  const modal = page.getByRole('dialog', { name: '演武战报' });
  await modal.getByRole('button', { name: '跳过直达结算', exact: true }).click();
  await expect(page.locator('.battle-settlement')).toBeVisible();
  await button(page, '关闭').click();
  await expect(page.locator('.battle-report .xl-stage')).toHaveCount(0);
  await replayDummy(page, '练气');
  await expect(page.locator('.battle-settlement')).toHaveCount(0);
  await expect(page.locator('.battle-report .xl-stage')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.battle-report .xl-stage')).toHaveCount(0);
});
