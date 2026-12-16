import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;
for (const width of [375, 1280]) {
  test('万宝主阁绿品灵兽购买 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    let p = g.createInitialPlayerState();
    p.realm.realmId = 'foundation';
    p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    if (p.qiV2) p.qiV2.rootTested = true;
    p = g.joinSect(p, 'qingyun').nextState;
    p.commerce.unlockedFloor = 1;
    p.commerce.bribedGate = true;
    p.resources.spiritStone = g.unitsToMicros(30000);
    await enterWithPlayer(page, p);
    await navigateTo(page, '坊市');
    await page.getByRole('button', { name: '万宝主阁', exact: true }).click();
    await page.screenshot({ path: info.outputPath('floor.png') });
    await page.getByRole('button', { name: /绿品灵兽/ }).click();
    const modal = page.getByRole('dialog', { name: /绿品灵兽/ });
    const buy = modal.getByRole('button', { name: /购买.*3,000/ });
    await expect(buy).toBeEnabled();
    await expect
      .poll(() =>
        modal
          .locator('img')
          .evaluateAll((images) => images.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length),
      )
      .toBe(6);
    await page.screenshot({ path: info.outputPath('choices.png') });
    const before = (await settledPlayer(page)).resources.spiritStone;
    for (let n = 1; n <= 5; n++) {
      await buy.click();
      await expect(modal).toContainText('今日可购 ' + (5 - n) + '/5');
      await expect
        .poll(async () => (await settledPlayer(page)).resources.spiritStone)
        .toBe(before - g.unitsToMicros(n * 3000));
    }
    await expect(buy).toBeDisabled();
    expect((await settledPlayer(page)).pets!.owned.filter((x) => x.bloodStage === 1)).toHaveLength(5);
  });
}
