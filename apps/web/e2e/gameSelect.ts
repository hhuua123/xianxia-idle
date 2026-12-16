import { expect, type Locator } from '@playwright/test';

/** 直接点开题签与选项，覆盖浮层定位和焦点恢复。 */
export async function chooseGameOption(trigger: Locator, value: string) {
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await trigger
    .page()
    .getByRole('listbox')
    .locator('[role="option"][data-value="' + value + '"]')
    .click();
  await expect(trigger.page().getByRole('listbox')).toHaveCount(0);
}
