import { expect, type Page } from '@playwright/test';
import type { PlayerState } from '@xianxia/shared';

const TEST_API = process.env.E2E_API_URL ?? 'http://127.0.0.1:3184';

export type SeedRoll = { rate: number; success: boolean };
/** prologue：保留未看序章的状态（默认视为已看，免得开局剧情挡住其他用例）。 */
export type SeedOptions = { rolls?: SeedRoll[]; awayMs?: number; prologue?: boolean };
/** 在隔离测试服务上建一个已创角账号（可带指定存档），返回登录凭据。rolls：依次预置之后云端随机操作（渡劫等）的成败，替代旧的本地 devNonce；awayMs：云端离线时长。 */
export async function seedAccount(page: Page, player?: PlayerState, options: SeedRoll[] | SeedOptions = {}) {
  const { rolls, awayMs, prologue } = Array.isArray(options) ? { rolls: options, awayMs: undefined, prologue: undefined } : options;
  const response = await page.request.post(`${TEST_API}/__e2e/seed`, { data: { player, rolls, awayMs, prologue } });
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
export async function enterWithPlayer(page: Page, player?: PlayerState, options?: SeedRoll[] | SeedOptions) {
  const account = await seedAccount(page, player, options);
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

/** 读取前端内存中的当前玩家（含尚未同步的乐观结算），替代旧的本地存档读取。 */
export async function storePlayer(page: Page): Promise<PlayerState> {
  return page.evaluate(async () => {
    const path = '/src/stores/gameStore.ts';
    const { useGameStore } = (await import(path)) as typeof import('../src/stores/gameStore');
    return useGameStore.getState().player;
  });
}

/** 读取云端会话里服务端确认过的存档。 */
export async function cloudState(page: Page): Promise<PlayerState> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).state);
}
