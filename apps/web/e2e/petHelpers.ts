import { expect, type Page } from '@playwright/test';
import { navigateTo } from './lobbyHelpers';

type SourceAnchor = 'daily' | 'hunt' | 'milestone' | 'shop' | 'exchange' | 'potential' | 'adopt';

/**
 * 灵兽苑「材料与日常」分页已删除，各来源改为弹窗分区，从对应地点进入：
 * 灵兽商店走坊市里的「灵兽材料 · 限购与兑换」；其余分区沿用游戏内「前往灵兽苑」同一跳转（openPetYard）。
 */
export async function openPetSource(page: Page, anchor: SourceAnchor) {
  const sources = page.locator('.pet-sources-view');
  if (await sources.isVisible()) await page.keyboard.press('Escape');
  if (anchor === 'shop') {
    await navigateTo(page, '坊市');
    await page.getByRole('button', { name: '灵兽材料 · 限购与兑换', exact: true }).click();
  } else {
    await navigateTo(page, '修炼');
    await page.evaluate(async ({ target, path }) => {
      const links = (await import(/* @vite-ignore */ path)) as typeof import('../src/components/pet/PetEntryLinks');
      links.openPetYard('sources', target);
    }, { target: anchor, path: '/src/components/pet/PetEntryLinks.tsx' });
  }
  await expect(page.locator(`#pet-src-${anchor}`)).toBeVisible();
}
