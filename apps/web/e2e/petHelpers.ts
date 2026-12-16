import { expect, type Page } from '@playwright/test';
import { navigateTo } from './lobbyHelpers';

type SourceTab = '收服' | '物资' | '旧物';

/**
 * 灵兽 V3 的来源是灵兽苑里的弹窗（收服 / 物资 / 旧物）。
 */
export async function openPetSource(page: Page, tab: SourceTab) {
  {
    await navigateTo(page, '修炼');
    await page.evaluate(async ({ anchor, path }) => {
      const links = (await import(/* @vite-ignore */ path)) as typeof import('../src/components/pet/PetEntryLinks');
      links.openPetYard('sources', anchor);
    }, { anchor: (tab === '收服' ? 'adopt' : tab==='物资'?'shop':'exchange') as 'adopt' | 'shop' | 'exchange', path: '/src/components/pet/PetEntryLinks.tsx' });
  }
  const dialog = page.getByRole('dialog', { name: tab, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}
