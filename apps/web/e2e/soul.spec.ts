import { enterWithPlayer, settledPlayer, cloudState } from './accountHelpers';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
function player() {
  const now = 1800000000000;
  const p = g.enableManualTribulation(
    g.migrateQiEconomyV2(
      g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
      now,
      true,
    ),
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.spiritArrayLevel = 50;
  return p;
}
function prepare(p: shared.PlayerState) {
  const s = g.freshSoul();
  const stock = g.getPuppet(p);
  stock.stock[0][0] = 12;
  p.estate = { ...g.getEstate(p), soul: s, puppet: stock };
  return s;
}
function kit(page: Page, info: TestInfo, width: number) {
  const panel = page.locator('.soul-dialog[open]');
  const click = (name: string) =>
    panel.getByRole('button', { name, exact: true }).click({ timeout: 5000 });
  const snap = async (name: string, selector = '.soul-dialog') => {
    const target = page.locator(selector);
    await expect(target).toBeVisible();
    await expect(page.locator('.wl-toast')).toHaveCount(0, { timeout: 9000 });
    await page.evaluate(async () => document.fonts.ready);
    await target
      .locator('img')
      .evaluateAll((nodes) => Promise.all(nodes.map((n) => (n as HTMLImageElement).decode())));
    await page.screenshot({
      path: info.outputPath(width + '-' + name + '.png'),
      animations: 'disabled',
    });
    expect(await target.evaluate((el) => el.scrollWidth <= el.clientWidth + 2)).toBe(true);
    if (selector === '.soul-dialog') {
      expect(
        await panel.locator('.wl-paper').evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
      ).toBe(true);
      await expect(panel.locator('nav')).toBeInViewport();
    }
  };
  return { click, panel, snap };
}
for (const width of [375, 1280]) {
  const height = width === 375 ? 667 : 800;
  test('万里仙踪 · 择路归来 ' + width, async ({ page }, info) => {
    test.setTimeout(65000);
    const p = player(),
      s = prepare(p);
    const a = s.archives[0];
    a.visits = 5;
    a.dates.fill(p.age);
    s.visits = 5;
    s.report = ['初次下山 · 缺口青瓷碗', '翠微寒潭 · 故人赠「两岸长明灯」'];
    const { panel, snap, click } = kit(page, info, width);
    await page.setViewportSize({ width, height });
    await enterWithPlayer(page, p);
    await navigateTo(page, '内视');
    await snap('内视', '.ns-overview');
    await page.locator('.wl-visit').click({ timeout: 5000 });
    await snap('游历');
    await click('传书');
    await snap('传书');
    await click('教她听汛');
    await page.getByRole('button', { name: '寄出回信', exact: true }).click();
    await expect(panel.getByText('千家灯', { exact: true }).first()).toBeVisible();
    await snap('结局');
    await click('展开画卷');
    await snap('横卷', '.wl-full');
    await page.keyboard.press('Escape');
    await click('仙鉴');
    await click('两岸长明灯');
    await snap('仙鉴');
    await click('元婴');
    await click('仅大境界');
    await expect(panel.getByRole('button', { name: '仅大境界' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await snap('元婴');
    await click('关闭');
    await navigateTo(page, '洞府');
    await snap('洞府', '.wl-home');
    await page.locator('.wl-home').click({ timeout: 5000 });
    await click('安放 · 两岸长明灯');
    await page.getByRole('button', { name: '确认陈列', exact: true }).click();
    await expect(panel.getByText('已陈列', { exact: true })).toBeVisible();
    await snap('陈列');
    await click('游历');
    await panel.locator('.wl-route').click();
    await snap('择路');
    await panel.getByRole('button', { name: /^白羽山/ }).click();
    await panel.getByRole('button', { name: /^桂花糕/ }).click({ timeout: 5000 });
    await click('送行 · 24 小时');
    await expect(panel.locator('.wl-count')).toBeVisible();
    await snap('在途');
    const before = (await settledPlayer(page)).estate!;
    expect(before.soul?.plan.wish).toBe(1);
    expect(before.puppet?.stock[0][0]).toBe(6);
    await click('提前召回');
    await page.getByRole('button', { name: '唤回化身', exact: true }).click();
    await expect(panel.locator('.wl-count')).toHaveCount(0);
    const after = (await cloudState(page)).estate!;
    expect(after.soul?.slots[0]?.volume).toBe(0);
    expect(after.soul?.policy).toBe('realm');
    expect(after.soul?.archives[0].choice).toBe(0);
    expect(after.soul?.trip).toBe(null);
    expect(after.puppet?.stock[0][0]).toBe(11);
  });
  test('万里仙踪 · 初次下山 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await enterWithPlayer(page, player());
    await navigateTo(page, '内视');
    const { panel, snap, click } = kit(page, info, width);
    await page.locator('.wl-visit').click({ timeout: 5000 });
    await snap('初访');
    await click('分念下山 · 十分钟');
    await expect(panel.locator('.wl-count')).toBeVisible();
    const state = await settledPlayer(page);
    expect(state.estate?.soul?.trip?.kind).toBe('intro');
  });
}
test('万里仙踪 · 云端离线到期只入藏一次', async ({ page }) => {
  const p = player();
  prepare(p);
  g.runSoul(p, { op: 'intro' });
  await enterWithPlayer(page, p, { awayMs: 48 * g.HOUR });
  const s = (await settledPlayer(page)).estate!.soul!;
  expect(s.trip).toBe(null);
  expect(g.soulCount(s)).toBe(1);
  expect(s.visits).toBe(0);
  await page.reload();
  await navigateTo(page, '内视');
  expect((await cloudState(page)).estate?.soul).toEqual(s);
});

for (const width of [375, 1280]) {
  test('元婴遁 · 雷劫结束后保住修为 ' + width, async ({ page }, info) => {
    test.setTimeout(45000);
    const p = player(),
      plan = g.getTribulationPlan(p)!;
    p.realm.cultivationMicro = plan.costMicro;
    p.cultivationV3!.ledger.openingMicro = plan.costMicro;
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await enterWithPlayer(page, p, [
      { rate: plan.successRate, success: false, tribulation: { pillCount: 0, demonPillCount: 0 } },
    ]);
    await page.getByRole('button', { name: '渡劫晋层', exact: true }).click({ timeout: 6000 });
    await expect(page.getByText('元婴遁 · 护劫一次', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '确认渡劫', exact: true }).click();
    await expect(page.locator('.tribulation-verse')).toBeVisible();
    await expect(page.locator('.escape-apparition')).toHaveCount(0);
    await expect(page.locator('.escape-apparition')).toBeVisible({ timeout: 26000 });
    await expect(page.getByRole('button', { name: '收归紫府' })).toBeInViewport();
    await kit(page, info, width).snap('元婴遁', '.tribulation-overlay');
    const after = await settledPlayer(page);
    expect(after.tribulation).toMatchObject({ escaped: true, weaknessRemainingMs: 0 });
    expect(after.breakthroughFailCount).toBe(1);
    expect(BigInt(after.realm.cultivationMicro)).toBeGreaterThanOrEqual(BigInt(plan.costMicro));
    await page.getByRole('button', { name: '收归紫府' }).click();
    await page.getByRole('button', { name: '渡劫晋层', exact: true }).click();
    await expect(page.locator('.tribulation-risk')).toContainText('20%');
  });
}
test('万里仙踪 · 在途到点从服务器取回行囊', async ({ page }) => {
  const p = player(),
    s = prepare(p);
  s.archives[0].dates[0] = p.age;
  g.runSoul(p, { op: 'start', wish: 0, food: false, petId: null, steps: 1 });
  s.trip!.elapsed = g.SOUL_RULES.visitMs - 5200;
  await enterWithPlayer(page, p, { autoFlush: false });
  await navigateTo(page, '内视');
  await page.locator('.wl-visit').click({ timeout: 4000 });
  await expect(page.locator('.wl-count')).toBeVisible();
  await expect(page.locator('.wl-report')).toBeVisible({ timeout: 12000 });
  const after = await settledPlayer(page);
  expect(after.estate?.soul?.visits).toBe(1);
  expect(after.estate?.soul?.trip).toBeNull();
  expect(after.estate?.soul).toEqual((await cloudState(page)).estate?.soul);
});
for (const width of [375, 1280]) {
  test('万里仙踪 · 总卷与重游 ' + width, async ({ page }, info) => {
    const p = player(),
      s = prepare(p);
    s.visits = 60;
    s.archives.forEach((v, i) => {
      v.dates.fill(p.age);
      v.choice = 0;
      v.alternate = i !== 0;
      v.visits = 5;
    });
    s.slots = [
      { volume: 0, lock: 0 },
      { volume: 11, lock: 0 },
      { volume: 7, lock: 0 },
    ];
    p.estate = { ...p.estate!, rank: 2, paid: 2250, placedAt: p.age, planted: true };
    const { panel, click, snap } = kit(page, info, width);
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await enterWithPlayer(page, p);
    await navigateTo(page, '洞府');
    await expect(page.locator('.cave-estate-art > img')).toHaveAttribute(
      'src',
      '/assets/soul/cave-night.webp',
    );
    await snap('满藏洞府', '.cave-estate-art');
    await page.locator('.wl-home').click();
    await expect(page.locator('.wl-link')).toBeVisible();
    await snap('旧物相认');
    await click('游历');
    await expect(panel.getByText('总卷 · 第七个渡客')).toBeVisible();
    await click('寻另一段留影');
    await click('重游 · 四小时');
    await expect(panel.getByText('寻另一重留影')).toBeVisible();
    const trip = (await settledPlayer(page)).estate?.soul?.trip;
    expect(trip).toMatchObject({ kind: 'revisit', food: false, target: 0, steps: 1 });
  });
}
test('万里仙踪 · 全部风物与结局原画可展开，元婴与藏品图透明', async ({ page }) => {
  await page.goto('/');
  const srcs = g.SOUL_BOOK.volumes.flatMap((v, i) => [
    g.soulArt(i),
    g.soulArt(i, 0),
    g.soulArt(i, 1),
    ...v.items.map((x) => g.relicArt(x.no)),
  ]);
  srcs.push('/assets/soul/escape.png', '/assets/soul/cave-night.webp');
  expect(new Set(srcs).size).toBe(98);
  const errors = await page.evaluate(async (urls) => {
    const bad: string[] = [];
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 40;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const seen = new Set<string>();
    for (const src of urls) {
      const img = new Image();
      img.src = src;
      try {
        await img.decode();
      } catch {
        bad.push(src);
        continue;
      }
      const icon = src.endsWith('.png');
      if (img.naturalWidth < (icon ? 400 : 1500)) bad.push(src);
      ctx.clearRect(0, 0, 40, 40);
      ctx.drawImage(img, 0, 0, 40, 40);
      const pixels = ctx.getImageData(0, 0, 40, 40).data;
      if (
        icon &&
        (!pixels.some((v, i) => i % 4 === 3 && v === 0) ||
          !pixels.some((v, i) => i % 4 === 3 && v > 128))
      )
        bad.push(src);
      const key = canvas.toDataURL();
      if (seen.has(key)) bad.push(src);
      seen.add(key);
    }
    return bad;
  }, srcs);
  expect(errors).toEqual([]);
});
