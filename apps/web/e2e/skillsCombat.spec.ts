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
  getSkillConfig,
  SKILL_CONFIG,
} = shared;
declare global {
  interface Window {
    battleTimerCount: () => number;
  }
}
const main = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });
async function saved(page: Page): Promise<PlayerState> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-v1')!).player);
}
async function seed(page: Page) {
  let p = createInitialPlayerState();
  p.realm.realmId = 'qi';
  p.lifespan.base = getRealmConfig('qi').baseLifespan;
  p.spiritQi = 3000;
  p = joinSect(p, 'qingyun').nextState;
  for (const id of ['focus', 'blaze', 'iron_body', 'clear_mind', 'keen_eye', 'swift_soul'])
    p = addItem(p, getSkillConfig(id)!.manualItemId).nextState;
  for (const gear of SKILL_CONFIG.gear.filter((g) => g.itemId.startsWith('plain_')))
    p = addItem(p, gear.itemId).nextState;
  await page.addInitScript((player) => {
    if (localStorage.getItem('skills-seeded')) return;
    localStorage.setItem('skills-seeded', '1');
    localStorage.setItem(
      'xianxia-local-save-v1',
      JSON.stringify({
        schemaVersion: 4,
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
    await page.getByRole('button', {name:/^比较白色飞剑 #/}).click();
    await button(page, '换上白色飞剑').click();
    expect((await saved(page)).equipmentSlots.weapon?.itemId).toBe('gift_sword');
    await navigateTo(page, '纳戒');
    await page
      .getByRole('button', { name: /^功法图纸/ })
      .filter({ visible: true })
      .click();
    for (const id of ['focus', 'blaze', 'iron_body', 'clear_mind', 'keen_eye', 'swift_soul']) {
      await button(page, `查看${getSkillConfig(id)!.name}秘籍`).click();
      await button(page, '研习秘籍').click();
    }
    await button(page, '前往功法查看所学').click();
    await expect(page.locator('.gongfa-skill-name')).toHaveText('游风诀');
    await button(page, '出战招式').click();
    for (const [index, name] of [[2,'凝神归一'],[3,'离火诀'],[1,'凝神归一'],[2,'离火诀']] as const) {
      const target = page.getByRole('button', { name: new RegExp(`^第 ${index} 槽 ·`) });
      const filled = !(await target.getAttribute('aria-label'))?.includes('配置招式');
      await target.click();
      if (filled) await button(page,'换位').click();
      await button(page,`装配${name}`).click();
    }
    expect((await saved(page)).skills.activeSkillIds).toEqual(['focus','blaze','cloud_strike']);
    await button(page, '识海秘法').click();
    for (const name of ['铁骨经','澄心诀','观微法','游风诀']) {
      await page.locator('.gongfa-book-select').filter({hasText:name}).click();
      await button(page,'装配').click();
    }
    await expect(page.getByRole('status')).toContainText('识海容量已满');
    expect((await saved(page)).skills.passiveSkillIds).toHaveLength(3);
    await button(page, '本源心法').click();
    await page.locator('.gongfa-book-select').filter({hasText:'归元吐纳诀'}).click();
    await button(page, '消耗灵气升重').click();
    await button(page, '确认升重').click();
    expect((await saved(page)).skills.learned.manual_breath.level).toBe(2);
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
    await expect(modal.getByRole('progressbar')).toHaveCount(4);
    await button(page, '暂停回放').click();
    const count = await page.locator('.battle-log').count();
    await page.waitForTimeout(800);
    expect(await page.locator('.battle-log').count()).toBe(count);
    await button(page, '2x').click();
    await expect(button(page, '2x')).toHaveAttribute('aria-pressed', 'true');
    await button(page, '继续回放').click();
    await expect.poll(() => page.locator('.battle-log').count()).toBeGreaterThan(count);
    await button(page, '跳过直达结算').click();
    await expect(page.locator('.battle-settlement')).toBeVisible();
    await expect(button(page, '跳过直达结算')).toBeDisabled();
    const last = await page
      .locator('.battle-logs')
      .evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 2);
    expect(last).toBe(true);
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
test('减少动态效果模式直接显示完整战报，无延时播放', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(page);
  await page.goto('/');
  await navigateTo(page, '内视');
  await button(page, '演武').click();
  await replayDummy(page, '锻体');
  await expect(page.locator('.battle-settlement')).toBeVisible();
  await expect(button(page, '暂停回放')).toBeDisabled();
});

test('关闭战报清理真实回放定时器，重新打开仅注册一个', async ({ page }) => {
  await page.addInitScript((interval) => {
    const pending = new Set<number>(),
      originalSet = window.setTimeout.bind(window),
      originalClear = window.clearTimeout.bind(window);
    window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      const tracked = timeout === interval || timeout === interval / 2;
      const id = originalSet(() => {
        pending.delete(id);
        if (typeof handler === 'function') handler(...args);
      }, timeout);
      if (tracked) pending.add(id);
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      if (id !== undefined) pending.delete(id);
      originalClear(id);
    }) as typeof window.clearTimeout;
    window.battleTimerCount = () => pending.size;
  }, SKILL_CONFIG.battle.replayIntervalMs);
  await seed(page);
  await page.goto('/');
  await navigateTo(page, '内视');
  await button(page, '演武').click();
  await replayDummy(page, '筑基');
  await expect.poll(() => page.evaluate(() => window.battleTimerCount())).toBe(1);
  await button(page, '关闭').click();
  expect(await page.evaluate(() => window.battleTimerCount())).toBe(0);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.battleTimerCount())).toBe(0);
  await replayDummy(page, '练气');
  expect(await page.evaluate(() => window.battleTimerCount())).toBe(1);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.battleTimerCount())).toBe(0);
});
