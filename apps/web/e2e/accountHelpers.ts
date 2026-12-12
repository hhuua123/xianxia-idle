import { expect, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import type { PlayerState } from '@xianxia/shared';

const TEST_API = process.env.E2E_API_URL ?? 'http://127.0.0.1:3184';

/** tribulation：按真实渡劫（含大境界心魔战）整体判定成败，pillCount/demonPillCount 与界面所选一致。 */
export type SeedRoll = { rate: number; success: boolean; tribulation?: { pillCount: number; demonPillCount: number } };
export type SeededAccount = { username: string; password: string; rngSeed: string; nonce: string };
/** e2e 固定使用的存档随机种子；新建存档的 nonce 从 0 起。 */
export const E2E_RNG_SEED = 'e2e0'.repeat(16);
/** 与服务端 privateActionSeed 相同：建号后第 k 个云端动作（k 从 1 起）使用的随机种子。 */
export function cloudActionSeed(account: Pick<SeededAccount, 'rngSeed' | 'nonce'>, k = 1) {
  const b = createHmac('sha256', account.rngSeed).update(`action:${BigInt(account.nonce) + BigInt(k)}`).digest();
  return { keyLow: b.readUInt32LE(0), keyHigh: b.readUInt32LE(4) };
}
/** prologue：保留未看序章的状态（默认视为已看，免得开局剧情挡住其他用例）。 */
/** rngSeed：指定存档随机种子（64 位十六进制），配合 cloudActionSeed 在建号前推算云端随机结果。 */
export type SeedOptions = { rolls?: SeedRoll[]; awayMs?: number; autoFlush?: boolean; prologue?: boolean; rngSeed?: string };
/** 在隔离测试服务上建一个已创角账号（可带指定存档），返回登录凭据。rolls：依次预置之后云端随机操作（渡劫等）的成败，替代旧的本地 devNonce；awayMs：云端离线时长。 */
export async function seedAccount(page: Page, player?: PlayerState, options: SeedRoll[] | SeedOptions = {}) {
  const { rolls, awayMs, prologue, rngSeed } = Array.isArray(options) ? { rolls: options, awayMs: undefined, prologue: undefined, rngSeed: undefined } : options;
  const response = await page.request.post(`${TEST_API}/__e2e/seed`, { data: { player, rolls, awayMs, prologue, rngSeed } });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as SeededAccount;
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
  if (Array.isArray(options) || options?.autoFlush !== false) await installAutoFlush(page);
  await page.goto('/');
  await loginAs(page, account.username, account.password);
  await expect(page.getByLabel('云山大厅')).toBeVisible();
  return account;
}

/** 测灵完成后依次阅读新手指引，保留真实解锁与联网保存路径。 */
export async function readFirstLessons(page: Page) {
  const guide = page.locator('.guide-sheet');
  for (const name of ['灵根','功法','内视','纳戒','洞府','坊市','地图']) {
    await expect(guide.locator('h2')).toHaveText(name);
    await guide.locator('.guide-next').click();
  }
  await expect(guide).toBeHidden();
  await settledPlayer(page);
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

/**
 * 云端模式下地图移动等操作先进待同步队列，自动同步约 6 分钟一次，期间不少界面会禁用按钮。
 * 旧本地模式没有这层等待，测试里把积压约 1.5s 的待同步动作推给隔离测试服，模拟“及时落定”。
 * 需要观察断网排队、待确认状态的测试传 autoFlush:false。
 */
export async function installAutoFlush(page: Page) {
  await page.addInitScript(() => {
    // 待同步持续约 1.5s 才推送，让界面自身的即时 syncNow 先完成，避免与之抢回执。
    let wait = 0, since = 0;
    window.setInterval(() => {
      if (wait > 0) { wait--; return; }
      const path = '/src/services/syncClient.ts';
      void import(/* @vite-ignore */ path).then(({ syncClient }) => {
        const s = syncClient.getSnapshot();
        if (!s.authenticated || s.busy || s.pending <= 0) { since = 0; return; }
        if (!since) since = Date.now();
        if (Date.now() - since < 1500) return;
        since = 0;
        return syncClient.syncNow().catch(() => { wait = 10; });
      }).catch(() => undefined);
    }, 300);
  });
}

/** 读取前端内存中的当前玩家（含尚未同步的乐观结算），替代旧的本地存档读取。 */
export async function storePlayer(page: Page): Promise<PlayerState> {
  return page.evaluate(async () => {
    const path = '/src/stores/gameStore.ts';
    const { useGameStore } = (await import(path)) as typeof import('../src/stores/gameStore');
    return useGameStore.getState().player;
  });
}

/** 立即与服务端同步一次（任何页面可用）：用于让服务端按真实时间结算。 */
export async function syncNow(page: Page) {
  await page.evaluate(async () => {
    const path = '/src/services/syncClient.ts';
    const { syncClient } = (await import(/* @vite-ignore */ path)) as typeof import('../src/services/syncClient');
    await syncClient.syncNow();
  });
}

/** 等云端队列清空、无请求在途后再读存档：云端版的操作要等回执落地才算结算完成。 */
export async function settledPlayer(page: Page, timeout = 15000): Promise<PlayerState> {
  await expect.poll(() => page.evaluate(async () => {
    const path = '/src/services/syncClient.ts';
    const { syncClient } = (await import(/* @vite-ignore */ path)) as typeof import('../src/services/syncClient');
    const s = syncClient.getSnapshot();
    return s.authenticated && !s.busy && s.pending === 0;
  }), { timeout }).toBe(true);
  return storePlayer(page);
}

/** 读取云端会话里服务端确认过的存档。 */
export async function cloudState(page: Page): Promise<PlayerState> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).state);
}
