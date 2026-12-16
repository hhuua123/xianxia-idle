import { chooseGameOption } from './gameSelect';
import { expect, test, type Locator } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;

async function reachable(controls: Locator) {
  await expect(controls.first()).toBeVisible();
  const issues = await controls.evaluateAll((elements) =>
    elements
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return (
          r.left < 0 ||
          r.right > innerWidth + 1 ||
          r.bottom > innerHeight + 1 ||
          r.top < 0 ||
          !hit ||
          !el.contains(hit)
        );
      })
      .map((el) => el.outerHTML.slice(0, 110)),
  );
  expect(issues).toEqual([]);
}
for (const [width, height] of [
  [320, 568],
  [375, 667],
  [1280, 800],
]) {
  test.describe('通用控件 ' + width, () => {
    test.use({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768 });
    test('搜索与排序保留完整点击区，下拉可切换并退出', async ({ page }, info) => {
      let p = g.createInitialPlayerState();
      p = g.testSpiritRoots(p, 7, 19).nextState;
      p.mapProgress.lessons = [...g.GUIDE_MODULES];
      p = g.addItem(p, 'gift_sword', 2).nextState;
      await enterWithPlayer(page, p);
      await navigateTo(page, '纳戒');
      const search = page.getByRole('searchbox', { name: '名称搜索' });
      const sort = page.getByRole('combobox', { name: '排序' });
      await reachable(page.locator('.inventory-toolbar :is(button,input),.inventory-refinements .game-select'));
      expect((await search.boundingBox())!.width).toBeGreaterThanOrEqual(116);
      await page.screenshot({ path: info.outputPath('inventory-' + width + '.png') });
      await sort.click();
      // 选项触发器应按面板剩余空间弹出，短标签也要给完整选项留足宽度。
      await expect(sort).toHaveAttribute('aria-expanded', 'true');
      const options = page.getByRole('option');
      await expect.poll(() => options.first().evaluate((el) => el.clientWidth)).toBeGreaterThan(130);
      expect(
        await options.evaluateAll((els) =>
          els.every((el) => {
            const rect = el.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= innerWidth + 1 && rect.height <= 48;
          }),
        ),
      ).toBe(true);
      await page.screenshot({ path: info.outputPath('picker-' + width + '.png') });
      const saved = await sort.getAttribute('data-value');
      await page.keyboard.press('End');
      await expect(options.last()).toHaveAttribute('data-cursor', 'true');
      await page.keyboard.press('Escape');
      await expect(sort).toHaveAttribute('data-value', saved!);
      await expect(sort).toBeFocused();
      await sort.click();
      await search.click();
      await expect(sort).toHaveAttribute('aria-expanded', 'false');
      await chooseGameOption(sort, 'grade');
      await expect(sort).toHaveAttribute('data-value', 'grade');
      await search.fill('飞剑');
      await search.press('Enter');
      await expect(page.locator('.inventory-list')).toContainText('飞剑');
      await navigateTo(page, '图鉴');
      await reachable(page.locator('.bestiary-header .game-select,.bestiary-toolbar :is(.game-select,input)'));
      await page.screenshot({ path: info.outputPath('bestiary-' + width + '.png') });
    });
    test('赠礼加减、手输数量和确认互不遮挡', async ({ page }, info) => {
      let p = g.createInitialPlayerState();
      p.realm.realmId = 'foundation';
      p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
      p = g.joinSect(p, 'qingyun').nextState;
      p.mapProgress.lessons = [...g.GUIDE_MODULES];
      p = g.addItem(p, 'lingcao_1', 7).nextState;
      await enterWithPlayer(page, p);
      await navigateTo(page, '宗门');
      const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
      for (const name of ['炼丹房', '与其交流', '送礼']) await click(name);
      const dialog = page.locator('.sect-conversation-gift-view');
      const label = g.getItemConfig('lingcao_1')!.name + '赠礼数量';
      await dialog.getByRole('checkbox', { name: /一品灵草/ }).check();
      const field = dialog.getByRole('spinbutton', { name: label });
      await expect(field).toHaveValue('1');
      await expect(dialog.getByRole('button', { name: '减少' + label })).toBeDisabled();
      await click('增加' + label);
      await expect(field).toHaveValue('2');
      await field.fill('7');
      await expect(dialog.getByRole('button', { name: '增加' + label })).toBeDisabled();
      await click('减少' + label);
      await expect(field).toHaveValue('6');
      await reachable(
        dialog.locator('.sect-conversation-quantity :is(button,input),.sect-conversation-offer button'),
      );
      await page.screenshot({ path: info.outputPath('gift-' + width + '.png') });
    });
  });
}
