import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { enterWithPlayer } from './accountHelpers';

const out = '/private/tmp/page-transition'; mkdirSync(out, { recursive: true });

async function enter(page: Page) {
  const mod = await import('@xianxia/shared');
  const g = ('default' in mod ? mod.default : mod) as typeof mod;
  const now = Date.now();
  const player = g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now), now, true));
  player.realm = { realmId: 'foundation', periodIndex: 2, layer: 1, cultivationMicro: '0' };
  player.lifespan.base = 230; player.qiV2!.rootTested = true;
  player.mapProgress.lessons = [...g.GUIDE_MODULES];
  await enterWithPlayer(page, player);
}
const go = (page: Page, tab: string) => page.evaluate(async (id) => {
  const path = '/src/stores/gameStore.ts';
  const { useGameStore } = (await import(/* @vite-ignore */ path)) as typeof import('../src/stores/gameStore');
  useGameStore.getState().setActiveTab(id as 'map');
}, tab);
/** 切页后立刻读出正在播放的动画。 */
const playing = (page: Page) => page.evaluate(() => {
  const list = [...document.querySelectorAll('.page-mist, .page-mist > i, .lobby-subview, .lobby-v2')]
    .flatMap((el) => el.getAnimations().filter((a) => !(a instanceof CSSAnimation)));
  return { count: list.length, longest: Math.max(0, ...list.map((a) => Number(a.effect!.getTiming().duration))) };
});

for (const [width, height] of [[375, 812], [1280, 800]]) for (const dark of [false, true])
  test(`切页云雾短促且不挡操作 ${width} ${dark ? 'dark' : 'light'}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    if (dark) await page.addInitScript(() => localStorage.setItem('xianxia-theme', 'dark'));
    await enter(page);
    if (dark) await page.evaluate(() => document.documentElement.classList.add('dark'));
    expect((await playing(page)).count).toBe(0);
    // 冻结在动画中段截图，确认云雾确实可见。
    await page.evaluate(() => {
      const play = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        const a = play.apply(this, args);
        if (this.closest('.page-mist, .lobby-subview, .lobby-v2')) { a.pause(); a.currentTime = (window as unknown as { at?: number }).at ?? 90; }
        return a;
      };
    });
    for (const [tab, name] of [['cave', 'in'], ['cultivate', 'out']]) for (const at of [30, 120, 220]) {
      await page.evaluate((ms) => { (window as unknown as { at: number }).at = ms; }, at);
      await go(page, tab);
      const now = await playing(page);
      expect(now.count).toBe(4);
      expect(now.longest).toBeLessThanOrEqual(400);
      await expect(page.locator('.page-mist')).toHaveCSS('pointer-events', 'none');
      await page.screenshot({ path: `${out}/${width}-${dark ? 'dark' : 'light'}-${name}-${at}.png` });
      if (at < 220) await go(page, tab === 'cave' ? 'cultivate' : 'cave');
    }
  });

test('切页播完即收起，地图内进出秘境同样有过场', async ({ page }) => {
  await enter(page);
  await go(page, 'map');
  await expect.poll(async () => (await playing(page)).count).toBe(0);
  await expect(page.locator('.page-mist')).toHaveCSS('visibility', 'hidden');
  // 记录此后播放过的云雾次数：进出地图里的秘境不换大厅页签，也要各播一次。
  await page.evaluate(() => {
    const w = window as unknown as { mist: number }; w.mist = 0;
    const play = Element.prototype.animate;
    Element.prototype.animate = function (...args) { if (this.classList.contains('page-mist')) w.mist++; return play.apply(this, args); };
  });
  const played = () => page.evaluate(() => (window as unknown as { mist: number }).mist);
  await page.getByRole('button', { name: /四秘境|每日秘境|秘境寻宝|神隐秘境/ }).first().click();
  await expect.poll(played).toBe(1);
  await page.locator('.secret-back, .game-back').first().click();
  await expect.poll(played).toBe(2);
});

test('减弱动态时只保留淡入', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await go(page, 'cave');
  expect((await playing(page)).count).toBeLessThanOrEqual(1);
  await expect(page.locator('.page-mist')).toHaveCSS('visibility', 'hidden');
});
