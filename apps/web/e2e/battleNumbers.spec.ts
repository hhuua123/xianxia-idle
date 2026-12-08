import { expect, test } from '@playwright/test';

test('真实战报和演武以完整整数显示战斗数值，保留原始整数与回合语义', async ({ page }) => {
  await page.goto('/e2e/fixtures/battle-numbers.html');
  const arena = page.locator('.arena-status');
  await expect(arena.nth(0).getByRole('progressbar', { name: '神识' })).toHaveAttribute(
    'aria-valuetext',
    '1,000,000,000,000 / 1,000,000,000,000',
  );
  await expect(arena.nth(1).getByRole('progressbar', { name: '神识' })).toHaveAttribute(
    'aria-valuetext',
    '12,400 / 12,400',
  );
  await expect(arena.locator('[title="120,000"]')).toHaveText('120,000');
  await expect(arena.locator('.arena-hit [title="−149,880,000"]')).toHaveText('−149,880,000');
  const diagnosis = page.locator('.arena-diagnosis');
  await expect(
    diagnosis.getByText('总神识消耗').locator('..').locator('[title="15,000,000,000,000"]'),
  ).toHaveText('15,000,000,000,000');
  await diagnosis.getByText('详细演武记录').click();

  await page.getByRole('button', { name: '打开战报' }).click();
  const report = page.getByRole('dialog', { name: '战斗纪要' });
  await expect(report.locator('.xl-seal', { hasText: '试阵木人' })).toHaveAttribute(
    'aria-label',
    /神识 12,400 \/ 12,400/,
  );
  await expect(report.locator('.xl-seal', { hasText: '试阵修士' })).toHaveAttribute(
    'aria-label',
    /神识 [\d,]+ \/ 1,000,000,000,000/,
  );
  await report.getByRole('button', { name: '跳过直达结算' }).click();
  for (const list of [
    report.locator('.battle-logs'),
    diagnosis.locator('.arena-history'),
  ]) {
    await expect(list).toContainText('神识 +12,400');
    await expect(list).toContainText('护盾吸收 120,000');
    await expect(list).toContainText(/受创 \d{1,3}(,\d{3}){2,}/);
    await expect(list).toContainText(/生命恢复 \d{1,3}(,\d{3}){2,}/);
    await expect(list).toContainText(/回神 \+\d{1,3}(,\d{3}){2,}/);
    await expect(list).toContainText('2 回合');
    await expect(list).not.toContainText('12400.0');
  }
});
