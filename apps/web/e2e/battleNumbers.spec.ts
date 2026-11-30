import { expect, test } from '@playwright/test';

test('真实战报和演武以万、亿、兆显示战斗数值，保留原始整数与回合语义', async ({ page }) => {
  await page.goto('/e2e/fixtures/battle-numbers.html');
  const arena = page.locator('.arena-status');
  await expect(arena.nth(0).getByRole('progressbar', { name: '神识' })).toHaveAttribute(
    'aria-valuetext',
    '1兆 / 1兆',
  );
  await expect(arena.nth(1).getByRole('progressbar', { name: '神识' })).toHaveAttribute(
    'aria-valuetext',
    '1.24万 / 1.24万',
  );
  await expect(arena.locator('[title="120,000"]')).toHaveText('12万');
  await expect(arena.locator('.arena-hit [title="−149,880,000"]')).toHaveText('−1.49亿');
  const diagnosis = page.locator('.arena-diagnosis');
  await expect(
    diagnosis.getByText('总神识消耗').locator('..').locator('[title="15,000,000,000,000"]'),
  ).toHaveText('15兆');
  await diagnosis.getByText('详细演武记录').click();

  await page.getByRole('button', { name: '打开战报' }).click();
  const report = page.getByRole('dialog', { name: '战斗纪要' });
  await expect(report.getByRole('progressbar', { name: '试阵木人神识' })).toHaveAttribute(
    'aria-valuetext',
    '1.24万 / 1.24万',
  );
  await expect(report.getByRole('progressbar', { name: '试阵修士神识' })).toHaveAttribute(
    'title',
    '1,000,000,000,000 / 1,000,000,000,000',
  );
  await expect(report.locator('.battle-buffs [title="120,000"]')).toHaveText('12万');
  await report.getByRole('button', { name: '跳过直达结算' }).click();
  for (const list of [
    report.locator('.battle-logs'),
    diagnosis.locator('.arena-history'),
  ]) {
    await expect(list).toContainText('神识 +1.24万');
    await expect(list).toContainText('护盾吸收 12万');
    await expect(list).toContainText(/受创 \d+(\.\d+)?亿/);
    await expect(list).toContainText(/生命恢复 \d+(\.\d+)?亿/);
    await expect(list).toContainText(/回神 \+\d+(\.\d+)?亿/);
    await expect(list).toContainText('2 回合');
    await expect(list).not.toContainText('12400.0');
  }
});
