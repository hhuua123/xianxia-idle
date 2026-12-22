import { expect, test, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { seedAccount, loginAs } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const game = ('default' in shared ? shared.default : shared) as typeof shared;
type Probe = { loops: { duration: number; offset: number }[]; state?: AudioContextState };
declare global {
  interface Window {
    musicProbe: Probe;
  }
}

// 保留真实音频、Worker 和浏览器播放策略，仅记录最终开始循环的音轨。
async function listen(page: Page) {
  await page.addInitScript(() => {
    const probe = (window.musicProbe = { loops: [] } as Probe);
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (this.loop && this.buffer) {
        probe.loops.push({ duration: this.buffer.duration, offset: args[1] ?? 0 });
        Object.defineProperty(probe, 'state', {
          configurable: true,
          enumerable: true,
          get: () => this.context.state,
        });
      }
    };
  });
}
const music = (page: Page) => page.evaluate(() => window.musicProbe);
const durations = (page: Page) =>
  expect.poll(async () => (await music(page)).loops.map((s) => s.duration), { timeout: 12000 });
const state = (page: Page) => expect.poll(async () => (await music(page)).state);

for (const width of [375, 1280]) {
  test(`音乐 · 音量与静音、切后台、游历和演武后续播 ${width}`, async ({ page }, info) => {
    test.setTimeout(55000);
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    await listen(page);
    const player = game.testSpiritRoots(game.createInitialPlayerState(), 7, 19).nextState;
    player.realm.realmId = 'foundation';
    player.lifespan.base = game.getRealmConfig('foundation').baseLifespan;
    player.mapProgress.lessons = [...game.GUIDE_MODULES];
    const account = await seedAccount(page, player);
    await page.goto('/');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(button('全部静音')).toBeVisible();
    await page.screenshot({ path: info.outputPath('login.png') });
    expect((await music(page)).loops).toEqual([]);
    await button('全部静音').click();
    await loginAs(page, account.username, account.password);
    await button('设置').click();
    const settings = page.getByRole('dialog', { name: '系统设置' });
    const slider = settings.getByRole('slider', { name: '背景音乐' });
    await expect(slider).toBeDisabled();
    await button('全部静音').click();
    await durations(page).toEqual([80]);
    await state(page).toBe('running');
    await expect(slider).toBeInViewport({ ratio: 1 });
    await expect(slider).toHaveValue('30');
    expect(await settings.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath('settings.png') });
    await slider.press('Home');
    await state(page).toBe('suspended');
    await slider.press('ArrowRight');
    await state(page).toBe('running');
    await button('全部静音').click();
    await state(page).toBe('suspended');
    await page.reload();
    await button('设置').click();
    await expect(slider).toHaveValue('1');
    await expect(button('全部静音')).toHaveAttribute('aria-pressed', 'true');
    await button('全部静音').click();
    await durations(page).toEqual([80]);
    await settings.getByLabel('关闭', { exact: true }).click();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await state(page).toBe('suspended');
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await state(page).toBe('running');
    await navigateTo(page, '大地图');
    await durations(page).toEqual([80, 60]);
    await navigateTo(page, '功法');
    await durations(page).toEqual([80, 60, 80]);
    expect((await music(page)).loops.at(-1)?.offset).toBeGreaterThan(0);
    await button('演武木人桩').click();
    await button('开始演武').click();
    await button('暂停回放').click();
    await durations(page).toEqual([80, 60, 80, 48]);
    await button('跳过直达结算').click();
    await durations(page).toEqual([80, 60, 80, 48, 80]);
  });
}

test('秘境连战切换战报时沿用同一首战曲，退出后恢复原曲', async ({ page }) => {
  await listen(page);
  await page.goto('/?secretRealmsPreview=ice');
  await page.keyboard.press('Shift');
  await durations(page).toEqual([80]);
  await page.getByRole('button', { name: '自动挑战', exact: true }).click();
  const battle = page.getByRole('dialog', { name: '秘境守关战报', exact: true });
  await expect(battle).toBeVisible();
  await durations(page).toEqual([80, 48]);
  await battle.getByRole('button', { name: '跳过直达结算' }).click();
  await expect(battle.locator('.scroll-modal-title')).toContainText('第2层', { timeout: 10000 });
  await battle.getByRole('button', { name: '停止自动挑战并关闭' }).click();
  await durations(page).toEqual([80, 48, 80]);
});
