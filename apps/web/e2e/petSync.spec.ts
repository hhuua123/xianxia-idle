/**
 * 灵兽 V3 事务待核对闭环：连接真实隔离 Fastify（tests/browserServer.ts），
 * 只在浏览器网络层修改或丢弃服务器真实响应，不 mock 页面 hook。
 */
import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openPetSource } from './petHelpers';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const EVIDENCE = '/private/tmp/pet-v3-sync-evidence';
// 联网用例含多次登录与等待登录限流，放宽单测超时。
test.describe.configure({ timeout: 60_000 });
mkdirSync(EVIDENCE, { recursive: true });

type Fault = 'empty-results' | 'wrong-action' | 'wrong-quote' | 'wrong-price' | 'drop-after-commit'
  | 'hold-response' | 'status-409' | 'status-422' | 'status-401' | 'status-503' | 'delay';
interface LogEntry {
  at: number; fault: Fault | 'pass'; status: number; baseVersion?: number; requestId?: string;
  pet?: { actionId: number; priceVersion: unknown; petQuote: unknown; command: string };
  responseVersion?: number; actionResults?: number;
}

/** 记录每次同步请求（不含 Token），并按队列注入故障。 */
function injector(page: Page) {
  const faults: Fault[] = [];
  const log: LogEntry[] = [];
  let delayMs = 0;
  /** 持续故障：在清除前对每个灵兽请求生效（同步层会按退避自动重试原请求）。 */
  let sticky: Fault | null = null;
  let releaseHeld: (() => void) | undefined;
  const handler = async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    const petAction = (body.actions ?? []).find((a: { kind: string }) => a.kind === 'pet');
    const entry: LogEntry = {
      at: Date.now(), fault: 'pass', status: 0, baseVersion: body.baseVersion, requestId: body.qiRequestId,
      pet: petAction && { actionId: petAction.actionId, priceVersion: petAction.priceVersion, petQuote: petAction.petQuote,
        command: petAction.command.type },
    };
    log.push(entry);
    const fault = petAction ? faults.shift() ?? sticky ?? undefined : undefined;
    if (fault === 'delay') await new Promise((r) => setTimeout(r, delayMs));
    let response;
    try { response = await route.fetch(); } catch { return route.abort(); }
    const data = await response.json().catch(() => null);
    entry.responseVersion = data?.version;
    entry.actionResults = Array.isArray(data?.actionResults) ? data.actionResults.length : undefined;
    entry.status = response.status();
    if (fault === 'hold-response') {
      await new Promise<void>((resolve) => { releaseHeld = resolve; });
      return route.abort('failed').catch(() => {});
    }
    if (!fault || fault === 'delay') return route.fulfill({ response, json: data ?? undefined });
    entry.fault = fault;
    if (fault === 'drop-after-commit') { entry.status = -1; return route.abort('connectionreset'); }
    const patched = structuredClone(data);
    if (fault === 'empty-results') patched.actionResults = [];
    if (fault === 'wrong-action' && patched.actionResults?.[0]) patched.actionResults[0].actionId += 99;
    if (fault === 'wrong-quote' && patched.actionResults?.[0]) patched.actionResults[0].petQuote = 'forged-quote';
    if (fault === 'wrong-price' && patched.actionResults?.[0]) patched.actionResults[0].priceVersion = 999;
    const status = fault.startsWith('status-') ? Number(fault.slice(7)) : 200;
    entry.status = status;
    if (status === 401 || status === 503) return route.fulfill({ status, json: { message: status === 401 ? 'unauthorized' : 'busy' } });
    return route.fulfill({ status, json: patched });
  };
  return {
    faults, log,
    release: () => releaseHeld?.(),
    setDelay: (ms: number) => { delayMs = ms; },
    stick: (fault: Fault | null) => { sticky = fault; },
    attach: () => page.route('**/api/sync/gongfa-v1', handler),
  };
}

interface Snapshot { version: number; pending: number; serial: number; marrow: number; bought: number; stones: number }
const session = (page: Page): Promise<Snapshot> => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('xianxia-online-session-v1')!);
  const inv = s.state.inventory as { itemId: string; quantity: number }[];
  return {
    version: s.version, pending: s.pendingActions.length,
    serial: s.state.pets?.actionSerial ?? 0,
    marrow: inv.filter((i) => i.itemId === 'pet_marrow').reduce((n, i) => n + i.quantity, 0),
    bought: s.state.pets?.shopV3?.pet_marrow ?? 0,
    stones: s.state.resources.spiritStone,
  };
});

async function login(page: Page, username: string) {
  const dialog = page.getByRole('form', { name: '登入云籍' });
  if (!(await dialog.isVisible())) {
    // 已在游戏中：经设置「切换账号 → 登录其他账号」回到空白登录页。
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const settings = page.getByRole('dialog', { name: '系统设置' });
    await settings.getByRole('button', { name: '切换账号', exact: true }).click();
    await settings.getByRole('button', { name: '登录其他账号', exact: true }).click();
  }
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('账号', { exact: true }).fill(username);
  await dialog.getByLabel('密码', { exact: true }).fill('browser-pet-password');
  for (let attempt = 0; attempt < 3; attempt++) {
    await dialog.getByRole('button', { name: '登入云籍', exact: true }).click();
    // 服务器登录限流是既有规则：按提示等待后重试，不放宽限流。
    const limited = dialog.getByRole('alert').filter({ hasText: /Rate limit exceeded, retry in (\d+) seconds/ });
    const result = await Promise.race([
      dialog.waitFor({ state: 'hidden' }).then(() => 'ok' as const),
      limited.waitFor().then(() => 'limited' as const),
    ]);
    if (result === 'ok') break;
    const seconds = Number((await limited.textContent())?.match(/retry in (\d+)/)?.[1] ?? 30);
    await page.waitForTimeout((seconds + 1) * 1000);
  }
  await expect(dialog).not.toBeVisible();
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
}

const banner = (page: Page) => page.locator('.pet-banner[role=status]').filter({ hasText: /结算回执|待核对/ });
const checkButton = (page: Page) => page.getByRole('button', { name: '同步核对', exact: true });
/** 物资弹窗里「灵兽洗髓丹」一行（每颗 150 灵石，每日限购 40）。 */
const marrowRow = (supplies: Locator) => supplies.locator('div').filter({ has: supplies.page().getByRole('heading', { name: '灵兽洗髓丹', exact: true }) }).last();
const save = (name: string, data: unknown) => writeFileSync(`${EVIDENCE}/${name}.json`, JSON.stringify(data, null, 2));

/** 关掉物资弹窗，露出灵兽苑顶部的待核对横幅。 */
async function closeSupplies(page: Page) {
  const dialog = page.getByRole('dialog', { name: '物资', exact: true });
  if (await dialog.isVisible()) await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

for (const [width, theme] of [[375, 'light'], [1280, 'dark']] as const) {
  test(`V3 物资购买：回执为空→待核对→错误回执不放行→刷新后重新连接→只结算一次 ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await login(page, `browser_pet_buy_${width}`);
    if (theme === 'dark') await toggleTheme(page);
    test.setTimeout(65000);
    const net = injector(page);
    await net.attach();
    let supplies = await openPetSource(page, '物资');
    const before = await session(page);
    expect(before.pending).toBe(0);

    // 服务器真实成交，但浏览器只看到 actionResults=[]；连点也只产生一笔原业务消费。
    net.stick('empty-results');
    await marrowRow(supplies).getByRole('button', { name: '购买灵兽洗髓丹' }).dblclick();
    await closeSupplies(page);
    await expect(banner(page)).toContainText('结果待核对');
    await expect(banner(page)).toContainText('勿重复购买');
    await expect(checkButton(page)).toHaveCount(0);
    const held = await session(page);
    expect(held).toMatchObject({ version: before.version, pending: 1, marrow: before.marrow, bought: before.bought, stones: before.stones });
    await page.screenshot({ path: `${EVIDENCE}/sync-unconfirmed-${width}-${theme}.png`, fullPage: true });

    // 错误回执（actionId / 报价 / 价格版本）都不能被当作成功。
    for (const fault of ['wrong-action', 'wrong-quote', 'wrong-price'] as const) {
      net.stick(fault);
      await expect.poll(() => net.log.some(e => e.fault === fault), {timeout: 36000}).toBe(true);
      await expect(checkButton(page)).toHaveCount(0);
      await expect(banner(page)).toContainText('结果待核对');
      expect(await session(page)).toMatchObject({ pending: 1, marrow: before.marrow });
    }

    // 刷新：有未确认回执时停在读档页，不拿本机快照冒充云端；去掉故障后「重新连接」重放原请求。
    await page.reload();
    const reconnect = page.getByRole('button', { name: '重新连接', exact: true });
    await expect(reconnect).toBeVisible();
    expect(await session(page)).toMatchObject({ pending: 1, marrow: before.marrow });
    net.stick(null);
    await reconnect.click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
    await expect.poll(async () => (await session(page)).pending).toBe(0);
    supplies = await openPetSource(page, '物资');
    const after = await session(page);
    expect(after).toMatchObject({ marrow: before.marrow + 1, bought: before.bought + 1, serial: before.serial + 1, version: before.version + 1 });
    // 灵石同时按服务端时间结算产出，差额不定；只结算一次以洗髓丹、今日已购、动作序号各 +1 为准。
    await expect(marrowRow(supplies)).toContainText(`今日已购 ${before.bought + 1}`);
    await expect(marrowRow(supplies).getByRole('button', { name: '购买灵兽洗髓丹' })).toBeEnabled();
    await page.screenshot({ path: `${EVIDENCE}/sync-confirmed-${width}-${theme}.png`, fullPage: true });

    const petRequests = net.log.filter((e) => e.pet);
    expect(new Set(petRequests.map((e) => e.pet!.actionId)).size).toBe(1);
    expect(new Set(petRequests.map((e) => e.baseVersion)).size).toBe(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    save(`sync-buy-${width}-${theme}`, { before, held, after, requests: net.log });
    expect(errors).toEqual([]);
  });
}

test('V3 响应丢失/网络错误保留原请求；409/422/503 不写成零扣费，就地核对只结算一次', async ({ page }) => {
  await page.goto('/');
  test.setTimeout(110000);
  await login(page, 'browser_pet_buy_codes');
  const net = injector(page);
  await net.attach();
  const supplies = await openPetSource(page, '物资');
  const before = await session(page);

  // 服务器已提交但连接被重置：原请求持久保留，不能再发新购买。
  net.stick('drop-after-commit');
  await marrowRow(supplies).getByRole('button', { name: '购买灵兽洗髓丹' }).click();
  await expect(marrowRow(supplies).getByRole('button', { name: '购买灵兽洗髓丹' })).toBeDisabled();
  await expect(supplies).toBeHidden();
  await expect(banner(page)).toBeVisible();
  await expect(checkButton(page)).toHaveCount(0);
  expect(await session(page)).toMatchObject({ pending: 1, marrow: before.marrow });

  for (const fault of ['empty-results', 'status-409', 'status-422', 'status-503'] as const) {
    net.stick(fault);
    await expect.poll(() => net.log.some(e => e.fault === fault), {timeout: 36000}).toBe(true);
    await expect(checkButton(page)).toHaveCount(0);
    await expect(banner(page)).toBeVisible();
    expect(await session(page)).toMatchObject({ pending: 1, marrow: before.marrow, stones: before.stones });
  }

  net.stick(null);
  // 自动重试在飞行中也会收起待确认文案，应以持久化队列真正结清为准。
  await expect.poll(async () => (await session(page)).pending, {timeout: 68000}).toBe(0);
  await expect(banner(page)).toHaveCount(0);
  const after = await session(page);
  expect(after).toMatchObject({ pending: 0, marrow: before.marrow + 1, serial: before.serial + 1, version: before.version + 1 });
  // 灵石同时按服务端时间结算产出，差额不定；只结算一次以洗髓丹、今日已购、动作序号各 +1 为准。
  expect(new Set(net.log.filter((e) => e.pet).map((e) => e.pet!.actionId)).size).toBe(1);
  save('sync-codes', { before, after, requests: net.log });
});

test('V3 登录失效（401）：退回登录页，同一账号重新登入后原请求保留并只结算一次', async ({ page }) => {
  await page.goto('/');
  await login(page, 'browser_pet_buy_auth');
  const net = injector(page);
  await net.attach();
  const supplies = await openPetSource(page, '物资');
  const before = await session(page);
  net.stick('status-401');
  await marrowRow(supplies).getByRole('button', { name: '购买灵兽洗髓丹' }).click();
  // 纯云端：登录失效即退回登录页，待同步队列保留在本机。
  const form = page.getByRole('form', { name: '登入云籍' });
  await expect(form).toBeVisible();
  expect(await session(page).catch(() => null)).toMatchObject({ pending: 1 });
  net.stick(null);
  await form.getByLabel('密码', { exact: true }).fill('browser-pet-password');
  await form.getByRole('button', { name: '登入云籍', exact: true }).click();
  await expect(form).toBeHidden();
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
  await expect.poll(async () => (await session(page)).pending).toBe(0);
  const after = await session(page);
  expect(after).toMatchObject({ marrow: before.marrow + 1, serial: before.serial + 1 });
  // 灵石同时按服务端时间结算产出，差额不定；只结算一次以洗髓丹、今日已购、动作序号各 +1 为准。
});
