import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;
for (const width of [375, 1280]) {
  test('称号完整单行，功法数值和上方配招 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    let p = g.createInitialPlayerState();
    p.realm.realmId = 'foundation';
    p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    if (p.qiV2) p.qiV2.rootTested = true;
    p = g.joinSect(p, 'qingyun').nextState;
    p.trials.arenaWins = { foundation: [...g.SECT_IDS] };
    p.unlockedTitleIds.push('川国筑基第一人');
    p.equippedTitleId = '川国筑基第一人';
    g.grantGongfa(p, 'gf_qingyun_origin_green');
    await enterWithPlayer(page, p);
    const title = page.locator('.lv2-eyebrow .lobby-title');
    await expect(title).toHaveText('川国筑基第一人');
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('title.png') });
    expect(
      await title.evaluate((el) => {
        const span = el.firstElementChild as HTMLElement;
        return (
          span.scrollWidth <= el.clientWidth + 1 &&
          span.offsetHeight <= parseFloat(getComputedStyle(span).lineHeight) + 1 &&
          parseFloat(getComputedStyle(span).fontSize) >= 10
        );
      }),
    ).toBe(true);
    await page.getByRole('button', {name:'打坐人物 · 进入内视'}).click();
    await expect(page.getByRole('navigation', {name:'内视分页'})).toBeVisible();
    await navigateTo(page, '功法');
    const click = (name: string) =>
      page.getByRole('button', { name, exact: true }).click({ timeout: 5500 });
    await click('本源心法');
    await page.locator('.gf-origin-switch').click();
    const row = page
      .locator('.gongfa-choice')
      .filter({ hasText: g.getGongfa('gf_common_origin')!.name });
    await row.getByRole('button', { name: '设为主修' }).click();
    await expect
      .poll(async () => (await settledPlayer(page)).skills.originSkillId)
      .toBe('gf_common_origin');
    for (const [tab, skill] of [
      ['本源心法', 'gf_qingyun_origin_green'],
      ['攻击功法', 'gf_qingyun_attack_white'],
      ['防御功法', 'gf_qingyun_defense_white'],
    ]) {
      await click(tab);
      await page
        .locator('.gongfa-book-select')
        .filter({ hasText: g.getGongfa(skill)!.name })
        .click();
      const dialog = page.getByRole('dialog', { name: g.getGongfa(skill)!.name, exact: true });
      await expect(dialog.locator('.gf-summary')).toBeVisible();
      await expect(dialog.locator('.gf-summary dd').first()).not.toHaveText(/\d\.\d/);
      await expect(dialog.locator('.gf-summary li').first()).toBeInViewport();
      await expect(
        dialog.getByRole('button', { name: /选择该槽|设为主修|装配|卸下|替换第/ }),
      ).toHaveCount(0);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath(skill + '.png') });
      await page.keyboard.press('Escape');
    }
  });
}
