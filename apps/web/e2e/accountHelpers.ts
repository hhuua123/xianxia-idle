import { expect, type Page } from '@playwright/test';
import type { PlayerState } from '@xianxia/shared';

const TEST_API = process.env.E2E_API_URL ?? 'http://127.0.0.1:3184';

/** 在隔离测试服务上建一个已创角账号（可带指定存档），返回登录凭据。 */
export async function seedAccount(page: Page, player?: PlayerState, options: { prologue?: boolean } = {}) {
  const response = await page.request.post(`${TEST_API}/__e2e/seed`, { data: { player, prologue: options.prologue } });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { username: string; password: string };
}

/** 从登录页登入；账号已存在时不会弹出建号确认。 */
export async function loginAs(page: Page, username: string, password: string) {
  const form = page.getByRole('form', { name: '登入云籍' });
  await expect(form).toBeVisible();
  await form.getByLabel('账号', { exact: true }).fill(username);
  await form.getByLabel('密码', { exact: true }).fill(password);
  await form.getByRole('button', { name: '登入云籍', exact: true }).click();
  await expect(form).toBeHidden();
}

/** 建号并以指定存档进入大厅：替代旧的本地存档注入。 */
export async function enterWithPlayer(page: Page, player?: PlayerState) {
  const account = await seedAccount(page, player);
  await page.goto('/');
  await loginAs(page, account.username, account.password);
  await expect(page.getByRole('navigation', { name: /^(主导航|随身玉简)$/ }).first()).toBeVisible();
  return account;
}

/** 序章弹出后用「跳过 → 选第一项 → 跳过」最快走完。 */
export async function finishPrologue(page: Page) {
  const story = page.getByRole('dialog', { name: '序章 · 青石问道' });
  await expect(story).toBeVisible();
  for (let round = 0; round < 2; round++) {
    await story.getByRole('button', { name: '跳过', exact: true }).click();
    await story.getByRole('alertdialog').getByRole('button', { name: '跳过', exact: true }).click();
    if (round === 0) await story.getByRole('navigation', { name: '请选择' }).getByRole('button').first().click();
  }
  await expect(story).toBeHidden();
}
