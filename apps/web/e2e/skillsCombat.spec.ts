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
  getRealmConfig,
  getGongfa,
  SKILL_CONFIG,
} = shared;
const main = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });
async function saved(page: Page): Promise<PlayerState> {
  // 云端版要等回执落地才算结算完成。
  return settledPlayer(page);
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
  if (p.qiV2) p.qiV2.rootTested = true;
  p.mapProgress.lessons = [...shared.GUIDE_MODULES];
  await enterWithPlayer(page, p);
}
async function readBattleLines(page:Page) {
  const trigger=page.getByRole('dialog',{name:'演武战报'}).getByRole('button',{name:/^战报全文/});
  if(!await trigger.isVisible()) return page.locator('.battle-log').count();
  await trigger.click();
  const panel=page.getByRole('dialog',{name:'逐回合战报'});
  const count=await panel.locator('.battle-log').count();
  await panel.getByRole('button',{name:'关闭',exact:true}).click();
  return count;
}
async function replayDummy(page: Page, name: string) {
  await selectDummy(page, new RegExp(name + '木人'));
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
      .getByRole('button', { name: /^功法/ })
      .filter({ visible: true })
      .click();
    for (const id of ['gf_qingyun_attack_green', 'gf_qingyun_defense_green']) {
      await button(page, `查看${getGongfa(id)!.name}秘籍`).click();
      await button(page, '研习秘籍').click();
    }
    await button(page, '前往功法查看所学').click();
    await expect(page.getByRole('dialog',{name:'云篆定神障'})).toBeVisible();
    const clickBookAction = async (name: string) => {
      const dialog = page.getByRole('dialog').last();
      const action = dialog.getByRole('button', { name, exact: true });
      const next = dialog.getByRole('button', { name: /下一页/ });
      if (width === 375) {
        await expect(action.or(next).first()).toBeVisible();
        while (!(await action.isVisible()) && await next.isEnabled()) await next.click();
      }
      await action.click();
    };
    await expect(button(page, '装配')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await button(page, '第 2 槽 · 配置功法').click();
    await page.locator('.gongfa-choice').filter({hasText:'云篆定神障'}).getByRole('button').click();
    expect((await saved(page)).skills.passiveSkillIds).toHaveLength(2);
    await button(page, '攻击功法').click();
    await button(page, '第 2 槽 · 配置功法').click();
    await page.locator('.gongfa-choice').filter({hasText:'凌霄破罡诀'}).getByRole('button').click();
    await button(page, '前移 凌霄破罡诀').press('Enter');
    expect((await saved(page)).skills.activeSkillIds).toEqual(['gf_qingyun_attack_green','gf_qingyun_attack_white']);
    await button(page, '本源心法').click();
    await page.locator('.gongfa-book-select').filter({hasText:'引元养真经'}).click();
    // 升层改为详情弹窗里直接「升级」，不再二次确认（进阶紫阶才确认）。
    await clickBookAction('升级');
    await expect.poll(async () => (await saved(page)).skills.learned.gf_common_origin.level).toBe(2);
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
      await expect(weaponIcon).toHaveAttribute('src', shared.getItemConfig('gift_sword')!.icon);
      await expect(weaponIcon).toHaveCSS('opacity', '1');
      await expect(weaponIcon).toHaveCSS('filter', 'none');
      await expect(emptyArmorIcon).toHaveCSS('filter', dark ? 'invert(1) opacity(0.7)' : 'none');
    }
  });
  test(`战报逐条回放、倍速、暂停、跳过与重新打开 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/');
    await navigateTo(page, '功法');
    await button(page, '演武木人桩').click();
    const before = await saved(page);
    await replayDummy(page, '练气');
    const modal = page.getByRole('dialog', { name: '演武战报' });
    await expect(modal).toBeVisible();
    await expect(modal.locator('.xl-seal')).toHaveCount(2);
    await modal.getByRole('button', { name: '暂停回放', exact: true }).click();
    const count = await readBattleLines(page);
    await page.waitForTimeout(800);
    expect(await readBattleLines(page)).toBe(count);
    await modal.getByRole('button', { name: '2 倍速', exact: true }).click();
    await expect(modal.getByRole('button', { name: '2 倍速', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await modal.getByRole('button', { name: '继续回放', exact: true }).click();
    await expect.poll(() => readBattleLines(page)).toBeGreaterThan(count);
    await modal.getByRole('button', { name: '跳过直达结算', exact: true }).click();
    await expect(page.locator('.battle-settlement')).toBeVisible();
    await expect(modal.locator('button[aria-label="跳过直达结算"]')).toBeDisabled();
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
  // 演武场移到功法页「演武木人桩」。
  await navigateTo(page, '功法');
  await button(page, '演武木人桩').click();
  await replayDummy(page, '锻体');
  const modal = page.getByRole('dialog', { name: '演武战报' });
  await expect(modal.locator('.xl-stage')).toHaveAttribute('data-reduced', 'true');
  await expect(modal.getByRole('button', { name: '暂停回放', exact: true })).toBeEnabled();
  const start = await readBattleLines(page);
  for (let i = 0; i < 8; i++) {
    await expect(modal.locator('.xl-fx-on')).toHaveCount(0);
    await page.waitForTimeout(150);
  }
  await expect.poll(() => readBattleLines(page)).toBeGreaterThan(start);
  await modal.getByRole('button', { name: '跳过直达结算', exact: true }).click();
  await expect(page.locator('.battle-settlement')).toBeVisible();
});

test('关闭战报卸载回放时钟，重新打开从头播放且不残留结算', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  // 演武场移到功法页「演武木人桩」。
  await navigateTo(page, '功法');
  await button(page, '演武木人桩').click();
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

async function selectDummy(page: import('@playwright/test').Page, name: RegExp) {
  const options=page.getByRole('button',{name:/^选择木人 ·/});
  if(await options.isVisible()) await options.click();
  await page.getByRole('radio',{name}).check();
  const targets=page.getByRole('dialog',{name:'演武目标'});
  if(await targets.isVisible())await targets.getByRole('button',{name:'关闭',exact:true}).click();
}
