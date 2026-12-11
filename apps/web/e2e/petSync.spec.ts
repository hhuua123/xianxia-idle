/**
 * 灵兽事务待核对闭环：连接真实隔离 Fastify（tests/browserServer.ts），
 * 只在浏览器网络层修改或丢弃服务器真实响应，不 mock 页面 hook。
 */
import { test, expect, type Page, type Route } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const EVIDENCE = '/private/tmp/pet-v21-web-evidence';
// 联网用例含多次登录与等待登录限流，放宽单测超时。
test.describe.configure({ timeout: 120_000 });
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

interface Snapshot { version: number; pending: number; petReceiptVersion?: number | null; serial: number; coupon: number; stones: number;
  pet?: { petId: number; speciesId: string; bloodStage: number } }
const session = (page: Page): Promise<Snapshot> => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('xianxia-online-session-v1')!);
  const inv = s.state.inventory as { itemId: string; quantity: number }[];
  const pet = s.state.pets?.owned?.[0];
  return {
    version: s.version, pending: s.pendingActions.length, petReceiptVersion: s.petReceiptVersion,
    serial: s.state.pets?.actionSerial ?? 0,
    coupon: inv.filter((i) => i.itemId === 'pet_coupon').reduce((n, i) => n + i.quantity, 0),
    stones: s.state.resources.spiritStone,
    pet: pet && { petId: pet.petId, speciesId: pet.speciesId, bloodStage: pet.bloodStage },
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

const banner = (page: Page) => page.locator('.pet-status-line .pet-banner').first();
const couponRow = (page: Page) => page.locator('#pet-src-shop li', { hasText: '兽元丹兑换券' });
const checkButton = (page: Page) => page.getByRole('button', { name: '同步核对', exact: true });

async function openShop(page: Page) {
  await navigateTo(page, '灵兽');
  await page.getByRole('tab', { name: /材料与日常/ }).click();
  await expect(couponRow(page)).toBeVisible();
}

const save = (name: string, data: unknown) => writeFileSync(`${EVIDENCE}/${name}.json`, JSON.stringify(data, null, 2));

for (const [width, theme] of [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']] as const) {
  const account = `buy_${theme === 'dark' ? 'dark' : ''}${width}`;
  test(`购买：已成交但回执为空→待核对→刷新/切页恢复→就地核对只结算一次 ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await login(page, `browser_pet_${account}`);
    if (theme === 'dark') await toggleTheme(page);
    const net = injector(page);
    await net.attach();
    await openShop(page);
    const before = await session(page);

    // 服务器真实成交，但浏览器只看到 actionResults=[]；连续点击只能产生一笔原业务消费。
    net.stick('empty-results');
    await couponRow(page).getByRole('button', { name: '购买 1' }).dblclick();
    await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
    await expect(banner(page)).toContainText('可能已经执行扣费与发放');
    await expect(banner(page)).not.toContainText('未扣除');
    await expect(checkButton(page)).toBeEnabled();
    await expect(couponRow(page).getByRole('button')).toBeDisabled();
    const held = await session(page);
    expect(held).toMatchObject({ version: before.version, pending: 1, coupon: before.coupon, stones: before.stones });
    expect(held.petReceiptVersion).toBeGreaterThan(before.version);
    await page.screenshot({ path: `${EVIDENCE}/sync-unconfirmed-${width}-${theme}.png`, fullPage: true });

    // 错误回执（actionId / 报价 / 价格版本）都不能被当作成功。
    for (const fault of ['wrong-action', 'wrong-quote', 'wrong-price'] as const) {
      net.stick(fault);
      await checkButton(page).click();
      await expect(checkButton(page)).toBeEnabled();
      await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
      expect(await session(page)).toMatchObject({ pending: 1, coupon: before.coupon });
    }

    // 刷新与切页重入都从持久同步状态恢复，且没有伪造的提交前快照。
    net.stick('empty-results');
    await page.reload();
    await navigateTo(page, '灵兽');
    await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
    await expect(banner(page)).toContainText('暂无可比较数据');
    // 刷新后首个同步被待核对挡住：不拿本机新角色冒充云端余额与灵兽。
    await expect(page.locator('[data-state="authority-missing"]')).toBeVisible();
    await expect(page.getByRole('definition').filter({ hasText: /^0$/ })).toHaveCount(0);
    await expect(couponRow(page)).toHaveCount(0);
    await page.getByRole('button', { name: '返回大厅' }).click();
    await page.keyboard.press('Escape');
    await navigateTo(page, '灵兽');
    await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
    await expect(checkButton(page)).toBeEnabled();
    await page.screenshot({ path: `${EVIDENCE}/sync-restored-${width}-${theme}.png`, fullPage: true });

    // 去掉故障后就地核对：恢复原回执，扣费/发放/序号各一次，锁解除。
    net.stick(null);
    await checkButton(page).dblclick();
    await expect(page.locator('.action-notice-stack')).toContainText(/已核对确认|成功/);
    await expect(page.locator('.action-notice-stack')).toContainText('已核对确认');
    await expect(page.locator('.action-notice-stack')).toContainText('灵石');
    await page.getByRole('tab', { name: /材料与日常/ }).click();
    const after = await session(page);
    expect(after).toMatchObject({ pending: 0, coupon: before.coupon + 1, serial: before.serial + 1, version: before.version + 1 });
    expect(after.petReceiptVersion).toBeUndefined();
    expect(after.stones).toBeLessThan(before.stones);
    await expect(couponRow(page).getByRole('button', { name: '购买 1' })).toBeEnabled();
    await expect(couponRow(page)).toContainText('今日 1/');
    await page.screenshot({ path: `${EVIDENCE}/sync-confirmed-${width}-${theme}.png`, fullPage: true });

    const petRequests = net.log.filter((e) => e.pet);
    expect(new Set(petRequests.map((e) => e.pet!.actionId)).size).toBe(1);
    expect(new Set(petRequests.map((e) => e.requestId)).size).toBe(1);
    expect(new Set(petRequests.map((e) => e.baseVersion)).size).toBe(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    save(`sync-buy-${width}-${theme}`, { before, held, after, stoneDeltaMicros: before.stones - after.stones, requests: net.log });
    expect(errors).toEqual([]);
  });
}

test('响应丢失/网络错误保留原请求；未确认后 409/422/503/401 不写成零扣费', async ({ page }) => {
  await page.goto('/');
  await login(page, 'browser_pet_buy_codes');
  const net = injector(page);
  await net.attach();
  await openShop(page);
  const before = await session(page);

  // 服务器已提交但连接被重置：尚未观察到版本，以 null 持久保留未知结果并核对原请求。
  net.stick('drop-after-commit');
  await couponRow(page).getByRole('button', { name: '购买 1' }).click();
  await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
  await expect(checkButton(page)).toBeEnabled();
  expect((await session(page)).petReceiptVersion).toBeNull();
  await expect(couponRow(page).getByRole('button')).toBeDisabled();
  expect(await session(page)).toMatchObject({ pending: 1, coupon: before.coupon });
  await page.screenshot({ path: `${EVIDENCE}/sync-dropped-375.png`, fullPage: true });

  // 恢复时服务器回执为空 → 待核对；随后的 409/422/503 都不能把它变成“未结算”。
  net.stick('empty-results');
  await checkButton(page).click();
  await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
  for (const fault of ['status-409', 'status-422', 'status-503'] as const) {
    net.stick(fault);
    await checkButton(page).click();
    await expect(checkButton(page)).toBeEnabled();
    await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
    await expect(banner(page)).not.toContainText('未扣除');
    expect(await session(page)).toMatchObject({ pending: 1, coupon: before.coupon });
  }

  // 401：登录失效，队列与待核对提示保留，按钮说明需重新登录。
  net.stick('status-401');
  await checkButton(page).click();
  await expect(banner(page)).toContainText('重新登录');
  expect(await session(page)).toMatchObject({ pending: 1 });
  await page.screenshot({ path: `${EVIDENCE}/sync-reauth-375.png`, fullPage: true });
  // 重新登录同一账号：持久待核对记录与原请求恢复，再去掉故障就地核对。
  net.stick('empty-results');
  // 纯云端：登录失效即退回登录页，同一账号重新登入后队列保留。
  const form = page.getByRole('form', { name: '登入云籍' });
  await expect(form).toBeVisible();
  await form.getByLabel('密码', { exact: true }).fill('browser-pet-password');
  await form.getByRole('button', { name: '登入云籍', exact: true }).click();
  await expect(form).toBeHidden();
  await navigateTo(page, '灵兽');
  await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
  net.stick(null);
  await checkButton(page).click();
  await expect(page.locator('.action-notice-stack')).toContainText(/已核对确认|成功/);
  const after = await session(page);
  expect(after).toMatchObject({ pending: 0, coupon: before.coupon + 1, serial: before.serial + 1, version: before.version + 1 });
  save('sync-codes', { before, after, requests: net.log });
});


test('首响应仍挂起时刷新：null 版本保留原请求，冲突不解除待核对，恢复只结算一次', async ({ page }) => {
  await page.goto('/');
  await login(page, 'browser_pet_buy_busy');
  const net = injector(page);
  await net.attach();
  await openShop(page);
  const before = await session(page);
  net.stick('hold-response');
  try {
    await couponRow(page).getByRole('button', { name: '购买 1' }).click();
    await expect.poll(() => net.log.filter((entry) => entry.pet && entry.responseVersion === before.version + 1).length).toBe(1);
    expect(await session(page)).toMatchObject({ pending: 1, petReceiptVersion: null, version: before.version });
    net.stick('status-409');
    await page.reload();
    net.release();
    await navigateTo(page, '灵兽');
    await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
    await expect(banner(page)).toContainText('暂无可比较数据');
    await expect(page.locator('[data-state="authority-missing"]')).toBeVisible();
    await expect(checkButton(page)).toBeEnabled();
    expect(await session(page)).toMatchObject({ pending: 1, petReceiptVersion: null, version: before.version });
    net.stick('status-422');
    await checkButton(page).click();
    await expect(checkButton(page)).toBeEnabled();
    await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
    await expect(banner(page)).not.toContainText('未扣除');
    net.stick(null);
    await checkButton(page).click();
    await expect(page.locator('.action-notice-stack')).toContainText(/已核对确认|成功/);
    const after = await session(page);
    expect(after).toMatchObject({ pending: 0, coupon: before.coupon + 1, serial: before.serial + 1, version: before.version + 1 });
    expect(after.petReceiptVersion).toBeUndefined();
    const requests = net.log.filter((entry) => entry.pet);
    expect(new Set(requests.map((entry) => entry.requestId)).size).toBe(1);
    expect(new Set(requests.map((entry) => entry.pet!.actionId)).size).toBe(1);
    expect(new Set(requests.map((entry) => entry.baseVersion)).size).toBe(1);
    save('sync-held-refresh', { before, after, requests });
  } finally {
    net.release();
  }
});

test('切换账号与迟到响应：旧账号回执迟到不影响新账号的事务、资产、提示或动画', async ({ page }) => {
  await page.goto('/');
  await login(page, 'browser_pet_buy_switch');
  const net = injector(page);
  await net.attach();
  await openShop(page);
  const first = await session(page);

  // 第一账号的购买请求在途（服务器真实处理，响应被拖延）；期间切到另一账号。
  net.setDelay(3000);
  net.faults.push('delay');
  await couponRow(page).getByRole('button', { name: '购买 1' }).click();
  await expect(banner(page)).toHaveAttribute('data-state', 'pending');
  await page.getByRole('button', { name: '返回大厅' }).click();
  await login(page, 'browser_pet_buy_other');
  await page.waitForTimeout(4000);
  await openShop(page);
  await expect(page.locator('.pet-status-line .pet-banner')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: /进化成功/ })).toHaveCount(0);
  await expect(couponRow(page).getByRole('button', { name: '购买 1' })).toBeEnabled();
  await expect(couponRow(page)).toContainText('今日 0/');
  const other = await session(page);
  expect(other).toMatchObject({ pending: 0, coupon: 0, serial: 0 });
  await page.screenshot({ path: `${EVIDENCE}/sync-switched-375.png`, fullPage: true });

  // 回到第一账号：以服务器权威存档为准（原请求已在服务器结算一次），不残留另一账号状态。
  await page.getByRole('button', { name: '返回大厅' }).click();
  await login(page, 'browser_pet_buy_switch');
  await openShop(page);
  const back = await session(page);
  expect(back).toMatchObject({ pending: 0, coupon: first.coupon + 1, serial: first.serial + 1 });
  save('sync-switch', { first, other, back, requests: net.log });
});

for (const width of [375, 1280]) {
  test(`突破：回执缺失不提前换形态→核对后同一实例换名换图 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await page.goto('/');
    await login(page, `browser_pet_evolve_${width}`);
    const net = injector(page);
    await net.attach();
    await navigateTo(page, '灵兽');
    const heroName = page.locator('#pet-hero-name');
    await expect(heroName).toHaveText('青狼');
    const before = await session(page);

    net.stick('empty-results');
    await page.getByRole('button', { name: '血脉突破 · 化为逐风灵狼' }).click();
    await page.getByRole('dialog', { name: '血脉突破' }).getByRole('button', { name: '确认突破' }).click();
    await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
    await expect(page.getByRole('dialog', { name: '血脉突破' })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /进化成功/ })).toHaveCount(0);
    await expect(heroName).toHaveText('青狼');
    await expect(page.locator('.pet-hero-portrait img')).toHaveAttribute('src', /pet_wolf_01\.webp$/);
    await page.screenshot({ path: `${EVIDENCE}/sync-evolve-unconfirmed-${width}.png`, fullPage: true });

    if (width === 375) {
      // 刷新后核对：回执归原动作，但不在新页面实例里补播动画。
      await page.reload();
      await navigateTo(page, '灵兽');
      await expect(banner(page)).toHaveAttribute('data-state', 'unconfirmed');
      await expect(heroName).toHaveCount(0);
      net.stick(null);
      await checkButton(page).click();
      await expect(page.locator('.action-notice-stack')).toContainText(/已核对确认|成功/);
      await expect(page.getByRole('dialog', { name: /进化成功/ })).toHaveCount(0);
    } else {
      // 同一页面实例里核对成功：按真实回执播放可跳过的进化揭示。
      net.stick(null);
      await checkButton(page).click();
      const reveal = page.getByRole('dialog', { name: '进化成功：逐风灵狼' });
      await expect(reveal).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(reveal).toBeHidden();
    }
    await expect(heroName).toHaveText('逐风灵狼');
    await expect(page.locator('.pet-hero-portrait img')).toHaveAttribute('src', /pet_wolf_02\.webp$/);
    const after = await session(page);
    expect(after).toMatchObject({ pending: 0, serial: before.serial + 1, version: before.version + 1,
      pet: { petId: 1, speciesId: 'wolf', bloodStage: 2 } });
    await page.screenshot({ path: `${EVIDENCE}/sync-evolve-confirmed-${width}.png`, fullPage: true });
    save(`sync-evolve-${width}`, { before, after, requests: net.log });
  });
}
