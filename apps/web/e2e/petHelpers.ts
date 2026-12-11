import { expect, type Page } from '@playwright/test';
import { navigateTo } from './lobbyHelpers';

type SourceTab = '收服' | '物资' | '旧物';

/**
 * 灵兽 V3 的来源是灵兽苑里的弹窗（收服 / 物资 / 旧物）。
 * 物资走坊市里的「灵兽材料 · 限购与兑换」；其余沿用游戏内「前往灵兽苑」同一跳转（openPetYard）。
 */
export async function openPetSource(page: Page, tab: SourceTab) {
  if (tab === '物资') {
    await navigateTo(page, '坊市');
    await page.getByRole('button', { name: '灵兽材料 · 限购与兑换', exact: true }).click();
  } else {
    await navigateTo(page, '修炼');
    await page.evaluate(async ({ anchor, path }) => {
      const links = (await import(/* @vite-ignore */ path)) as typeof import('../src/components/pet/PetEntryLinks');
      links.openPetYard('sources', anchor);
    }, { anchor: (tab === '收服' ? 'adopt' : 'exchange') as 'adopt' | 'exchange', path: '/src/components/pet/PetEntryLinks.tsx' });
  }
  const dialog = page.getByRole('dialog', { name: tab, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}
