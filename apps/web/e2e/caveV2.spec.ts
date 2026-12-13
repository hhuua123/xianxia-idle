import { cloudActionSeed, E2E_RNG_SEED, enterWithPlayer, settledPlayer, storePlayer } from './accountHelpers';
import { test, expect, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;

async function seed(page: Page, player: shared.PlayerState, dark: boolean, rngSeed?: string) {
  const time = new Date('2026-11-30T08:00:00Z');
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  await page.addInitScript((dark) => {
    if (!localStorage.getItem('xianxia-ui-prefs'))
      localStorage.setItem(
        'xianxia-ui-prefs',
        JSON.stringify({ state: { isDark: dark, activeTab: 'cultivate' }, version: 0 }),
      );
  }, dark);
  await enterWithPlayer(page, player, rngSeed ? { rngSeed } : {});
  await navigateTo(page, '洞府');
}

async function savedAssignments(page: Page) {
  return storePlayer(page).then((p) => p.caveServants);
}

for (const width of [375, 1280]) {
  test(`洞府全景热点、满员调度预览与工坊定位 ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    const player = g.applyCavePreset(g.createInitialPlayerState(), 'balanced').nextState;
    player.resources.food = g.unitsToMicros(12400);
    await seed(page, player, width === 375);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(page.locator('.cave-header .game-back')).toHaveText('返回大厅');
    await expect(page.getByRole('heading', { name: '凡人修行路 · 洞府' })).toBeVisible();
    // 灵粮随服务端时间产出，只核对不少于预置的 12,400。
    const food = page.locator('.cave-resource-food dd [title]').first();
    await expect(food).toHaveText(/^1[2-9],\d{3}$/);
    expect(Number((await food.getAttribute('title'))!.replace(/,/g, ''))).toBeGreaterThanOrEqual(12400);
    const hotspots = page.locator('.cave-landmark');
    await expect(hotspots).toHaveCount(6);
    const spotBounds = await Promise.all(
      (await hotspots.all()).map((item) => item.boundingBox()),
    );
    for (const [index, a] of spotBounds.entries()) {
      expect(a).not.toBeNull();
      for (const b of spotBounds.slice(index + 1))
        expect(
          a!.x + a!.width <= b!.x ||
            b!.x + b!.width <= a!.x ||
            a!.y + a!.height <= b!.y ||
            b!.y + b!.height <= a!.y,
          `Hotspots must not overlap: ${JSON.stringify(a)} / ${JSON.stringify(b)}`,
        ).toBe(true);
    }
    const mine = (await button('矿场').boundingBox())!;
    const vein = (await button('灵脉').boundingBox())!;
    expect(mine.x).toBeGreaterThan(vein.x);
    expect(mine.y).toBeLessThan(vein.y);
    await expect(button('灵田')).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({
      path: info.outputPath('cave-estate.png'),
      animations: 'disabled',
    });
    await button('前往矿场').click();
    await expect(button('矿场')).toBeFocused();
    const panel = page.getByRole('region', { name: '矿场详情' });
    await expect(panel.getByText('满负荷耗粮')).toBeVisible();
    await panel.getByRole('button', { name: '矿场灵仆-1' }).click();
    expect(await savedAssignments(page)).toEqual(player.caveServants);
    await panel.getByRole('button', { name: '确认派遣' }).click();
    expect(await savedAssignments(page)).toMatchObject({ mine: 1 });

    const dispatch = button('灵仆调度');
    const modal = page.getByRole('dialog', { name: '灵仆调度' });
    await dispatch.click();
    await button('均衡发展').click();
    await expect(modal.getByRole('row', { name: /待命灵仆/ })).toContainText('1 人');
    await expect(modal.getByRole('row', { name: /待命灵仆/ })).toContainText('0 人');
    await page.keyboard.press('Escape');
    await expect(modal).not.toBeVisible();
    await expect(dispatch).toBeFocused();
    expect(await savedAssignments(page)).toMatchObject({ mine: 1 });
    await dispatch.click();
    await button('均衡发展').click();
    await button('应用调配方案').click();
    expect(await savedAssignments(page)).toEqual(player.caveServants);
    await expect(page.locator('.cave-workforce')).toContainText('待命 0');
    await expect(dispatch).toBeEnabled();

    await dispatch.click();
    await button('全速采药').click();
    await button('还原本次调整').click();
    await expect(button('应用调配方案')).toBeDisabled();
    await modal.getByRole('button', { name: '矿场灵仆-1', exact: true }).click();
    await modal.getByRole('button', { name: '林场灵仆+1', exact: true }).click();
    expect(await savedAssignments(page)).toEqual(player.caveServants);
    await expect(modal.getByRole('row', { name: /灵木/ })).toContainText('360 / 时');
    await expect(modal.getByRole('row', { name: /玄铁/ })).toContainText('120 / 时');
    await page.screenshot({
      path: info.outputPath('cave-dispatch.png'),
      animations: 'disabled',
    });
    await button('应用调配方案').click();
    expect(await savedAssignments(page)).toMatchObject({ forest: 3, mine: 1 });
    await expect(dispatch).toBeFocused();

    await button('进入精炼工坊').click();
    const workshopArt = page.getByRole('img', { name: /水墨工坊/ });
    await expect(workshopArt).toBeVisible();
    await workshopArt.evaluate((img: HTMLImageElement) => img.decode());
    await expect(button('精炼工坊')).toHaveAttribute('aria-pressed', 'true');
    await expect(button('前往灵脉派遣')).toBeVisible();
    await page.screenshot({
      path: info.outputPath('cave-workshop.png'),
      animations: 'disabled',
    });
    await button('前往灵脉派遣').click();
    await expect(button('灵脉')).toBeFocused();
    await expect(button('灵脉')).toHaveAttribute('aria-pressed', 'true');
    const footer = page.locator('.cave-command');
    await page
      .locator('.cave-main')
      .evaluate((node) => node.scrollTo(0, node.scrollHeight));
    expect(
      await page.locator('.cave-main').evaluate((node) => node.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const footerBox = (await footer.boundingBox())!;
    if (width === 375) expect(footerBox.y + footerBox.height).toBeCloseTo(667);
    await expect(dispatch).toBeInViewport();
  });
}

test('原石精炼使用真实种子结算与灵髓高光', async ({ page }) => {
  const player = g.testSpiritRoots(g.createInitialPlayerState(), 7, 19).nextState;
  player.mapProgress.lessons = [...g.GUIDE_MODULES];
  player.resources.rawOre = g.unitsToMicros(40);
  // 云端按存档种子派生第 1 个动作的种子（服务端以 counter 0 精炼）；固定 E2E_RNG_SEED 以便提前推算。
  const actionSeed = cloudActionSeed({ rngSeed: E2E_RNG_SEED, nonce: '0' }, 1);
  const expected = g.refineRawOre(player, 40, actionSeed.keyLow, actionSeed.keyHigh, 0);
  expect(expected.detail!.marrowCount).toBeGreaterThan(0);
  await seed(page, player, false, E2E_RNG_SEED);
  await page.getByRole('button', { name: '精炼工坊', exact: true }).click();
  await page.getByRole('button', { name: '一键全部精炼' }).click();
  const confirm = page.getByRole('dialog', { name: '整批精炼原石' });
  await expect(confirm).toContainText('40 颗原石');
  await expect(confirm.getByRole('button', { name: '确认精炼' })).toBeDisabled();
  for (let i = 0; i < 3; i++) await page.clock.runFor(1000);
  await confirm.getByRole('button', { name: '确认精炼' }).click();
  const receipt = page.getByRole('dialog', { name: '石中藏玉 · 极品灵髓' });
  await expect(receipt).toContainText(`获得灵石 ${expected.detail!.spiritStonesGained}`);
  await expect(receipt).toContainText(`极品灵髓 ×${expected.detail!.marrowCount}`);
  await expect(receipt.locator('.cave-receipt-gold')).toBeVisible();
  const saved = await settledPlayer(page).then((p) => p.resources);
  expect(saved).toEqual(expected.nextState.resources);
});

for (const width of [375,1280]) for (const retry of [false, true]) {
  test(`在线洞府调配整组即时同步${retry ? '，503 后重试' : ''} ${width}`, async ({ page }) => {
    await page.setViewportSize({width,height:900});
    const player = g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
    player.mapProgress.lessons=[...g.GUIDE_MODULES];
    await enterWithPlayer(page, player, {autoFlush:false});
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const strip = page.getByLabel('云端同步状态');
    await expect(strip).toContainText('已同步');
    const session = () =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('xianxia-online-session-v1')!) as {
            version: number;
            pendingActions: shared.ClientAction[];
            state: shared.PlayerState;
          },
      );
    const before = await session();
    const requests: { baseVersion: number; actions: shared.ClientAction[] }[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/sync/gongfa-v1')) requests.push(request.postDataJSON());
    });
    let release!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let syncCalls = 0;
    await page.route('**/api/sync/gongfa-v1', async (route) => {
      if (++syncCalls === 1) {
        await responseGate;
        if (retry) return route.fulfill({ status: 503 });
      }
      await route.continue();
    });
    await navigateTo(page, '洞府');
    const dispatch = button('灵仆调度');
    await expect(dispatch).toBeVisible();
    const bounds = () => Promise.all([page.locator('.cave-main'),page.locator('.cave-command'),dispatch].map(el=>el.boundingBox()));
    const initialBounds = await bounds();
    const modal = page.getByRole('dialog', { name: '灵仆调度' });
    await dispatch.click();
    await modal.getByRole('button', { name: '全速采药' }).click();
    expect((await session()).pendingActions).toEqual([]);
    await modal.getByRole('button', { name: '取消' }).click();
    expect((await session()).state.caveServants).toEqual(before.state.caveServants);
    await dispatch.click();
    await modal.getByRole('button', { name: '全速采药' }).click();
    await page.keyboard.press('Escape');
    expect((await session()).pendingActions).toEqual([]);
    expect((await session()).version).toBe(before.version);
    expect(requests).toEqual([]);

    await dispatch.click();
    await modal.getByRole('button', { name: '全速采药' }).click();
    const apply = modal.getByRole('button', { name: '应用调配方案' });
    if (!await apply.isVisible()) await modal.getByRole('button', { name: /下一页/ }).click();
    await apply.click();
    await expect(dispatch).toBeDisabled();
    await expect(page.getByText(/灵仆调配中|处理中|正在调配/)).toHaveCount(0);
    await expect(page.locator('.cave-dispatch-sync')).toHaveCount(0);
    const pending = await session();
    expect(pending.version).toBe(before.version);
    // 只提交与当前编制不同的设施（现行初始编制下为灵田、药园两组）。
    const target = g.applyCavePreset(before.state, 'herb_focus').nextState.caveServants;
    const changed = Object.keys(target).filter((key) =>
      target[key as keyof typeof target] !== before.state.caveServants[key as keyof typeof target]);
    expect(pending.pendingActions).toHaveLength(changed.length);
    expect(pending.pendingActions.every((action) => action.kind === 'assign')).toBe(true);
    // 只核对业务内容；客户端规则版本字段随版本演进，不在此写死。
    const payload = expect.objectContaining({ baseVersion: before.version, actions: pending.pendingActions });
    await expect.poll(() => requests).toEqual([payload]);
    release();

    if (retry) {
      await expect(page.getByText(/灵仆调配待同步.*队列已保留/)).toBeVisible();
      expect((await session()).version).toBe(before.version);
      expect((await session()).pendingActions).toEqual(pending.pendingActions);
      expect(requests).toEqual([payload]);
      await expect.poll(bounds).toEqual(initialBounds);
      await page.screenshot({path:test.info().outputPath('cave.png')});
      await button('重试调度同步').click();
      await expect(page.locator('.cave-dispatch-sync')).toHaveCount(0);
      await expect.poll(bounds).toEqual(initialBounds);
    }
    await expect.poll(async () => (await session()).version).toBe(before.version + 1);
    expect(requests).toEqual(retry ? [payload, payload] : [payload]);
    const expected = g.applyCavePreset(before.state, 'herb_focus').nextState.caveServants;
    expect((await session()).state.caveServants).toEqual(expected);
    expect((await session()).version).toBe(before.version + 1);
    expect((await session()).pendingActions).toEqual([]);
    // 待命人数随灵仆总数而定（现行总数下全速采药后仍有余员），刷新前后须一致。
    const workforce = (await page.locator('.cave-workforce').textContent())!;
    expect(workforce).toMatch(/待命 \d+ · 已派遣 \d+/);
    await button('返回大厅').click();
    await page.reload();
    await expect(strip).toContainText('已同步');
    await navigateTo(page, '洞府');
    await expect(page.locator('.cave-workforce')).toHaveText(workforce);
    expect((await session()).state.caveServants).toEqual(expected);
  });
}

test('一键配平可在人数已配平时预览复产，取消保留停产', async ({ page }) => {
  const player = g.applyCavePreset(g.createInitialPlayerState(), 'balanced').nextState;
  player.caveServants = { ...player.caveServants, farm: 3 };
  player.caveHalted = true;
  expect(g.autoBalanceFood(player).nextState.caveServants).toEqual(player.caveServants);
  await seed(page, player, true);
  const dispatch = page.getByRole('button', { name: '灵仆调度', exact: true });
  const modal = page.getByRole('dialog', { name: '灵仆调度' });
  const balance = modal.getByRole('button', { name: '一键配平灵粮' });
  await dispatch.click();
  await balance.click();
  await expect(modal.getByRole('row', { name: /灵木/ })).toContainText('240 / 时');
  await page.keyboard.press('Escape');
  await expect(page.locator('.cave-supply')).toContainText('缺粮停产');
  await dispatch.click();
  await balance.click();
  await modal.getByRole('button', { name: '应用调配方案' }).click();
  await expect(page.locator('.cave-supply')).toContainText('供粮稳定');
  expect(await savedAssignments(page)).toEqual(player.caveServants);
});
