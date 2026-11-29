import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
const shared = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const {
  createInitialPlayerState,
  getRealmConfig,
  applyDailyStaminaReset,
  getMapDayKey,
  getDailyWanderer,
  getMudRoomConfig,
  exploreSecretRealm,
  getSecretRealmConfig,
  unitsToMicros,
  clonePlayerState,
} = shared;
const devSeed = { keyLow: 0x1a2b3c4d, keyHigh: 0x5e6f7081 };
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });
const main = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).filter({ visible: true });
async function saved(page: Page): Promise<PlayerState> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-v1')!).player);
}
function ready() {
  const p = applyDailyStaminaReset(
    createInitialPlayerState(),
    getMapDayKey(Math.floor(Date.now() / 1000)),
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  p.resources.spiritStone = unitsToMicros(10000);
  return p;
}
function withKind(p: PlayerState, kind: string) {
  for (let nonce = 0; nonce < 100; nonce++) {
    const next = clonePlayerState(p);
    next.mapProgress.actionNonce = nonce;
    const r = exploreSecretRealm(next, 'qingshilin', devSeed);
    if (r.ok && r.detail.kind === kind) return next;
  }
  throw new Error('kind missing');
}
async function seed(page: Page, p: PlayerState) {
  await page.addInitScript((player) => {
    if (localStorage.getItem('map-seeded')) return;
    localStorage.setItem('map-seeded', '1');
    localStorage.setItem(
      'xianxia-local-save-v1',
      JSON.stringify({
        schemaVersion: 5,
        player,
        savedAtMs: Date.now(),
        pendingMs: 0,
        devNonce: 1,
      }),
    );
  }, p);
}
async function openMap(page: Page) {
  await page.goto('/');
  await main(page).getByRole('button', { name: '大地图', exact: true }).click();
}
async function closeBattle(page: Page) {
  await button(page, '跳过直达结算').click();
  await expect(page.locator('.battle-settlement')).toBeVisible();
  await button(page, '关闭').click();
}
for (const width of [375, 1280]) {
  test(`舆图坐标、锁态、MUD相邻移动、坊市、赔罪、散修与跨日 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.realm.realmId = 'mortal';
    p.lifespan.base = 80;
    p.sect.sectRelations.qingyun = 'hostile';
    await seed(page, p);
    await openMap(page);
    await expect(page.locator('.map-node')).toHaveCount(14);
    await expect(button(page, '前往青石林 · 未解锁')).toBeDisabled();
    const overlaps = await page.locator('.map-canvas').evaluate((canvas) => {
      const boxes = [...canvas.querySelectorAll('.map-node,.map-hud-overlay')].map((e) => ({
        name: e.textContent,
        rect: e.getBoundingClientRect(),
      }));
      return boxes.flatMap((a, i) =>
        boxes
          .slice(i + 1)
          .filter(
            (b) =>
              Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left) > 1 &&
              Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > 1,
          )
          .map((b) => [a.name, b.name]),
      );
    });
    expect(overlaps).toEqual([]);
    for (const dark of [false, true]) {
      if (
        (await page.evaluate(() => document.documentElement.classList.contains('dark'))) !==
        dark
      )
        await button(page, '切换昼夜主题').click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (dark)
        await expect(page.locator('.map-ink-image')).toHaveCSS('filter', 'brightness(0.9)');
      await page.screenshot({
        path: `/private/tmp/xianxia-t23-atlas-${width}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
    }
    await button(page, '前往问鼎碑').click();
    await expect(
      page.getByRole('heading', { name: '问鼎碑', exact: true }).last(),
    ).toBeVisible();
    await button(page, '返回舆图').click();
    await button(page, '前往青云剑宗').click();
    await expect(page.getByRole('heading', { name: '川国六派', exact: true })).toBeVisible();
    await main(page).getByRole('button', { name: '大地图', exact: true }).click();
    await button(page, '前往天川主城').click();
    const cross = page.getByRole('navigation', { name: '天川十字街区' });
    await cross.getByRole('button', { name: '前往百宝坊市', exact: true }).click();
    await expect(
      cross.getByRole('button', { name: '前往古传送阵遗址', exact: true }),
    ).toBeDisabled();
    await button(page, '与百宝掌柜交谈').click();
    await button(page, '购买回春疗伤丹').click();
    await expect(page.getByRole('dialog', { name: '百宝坊市' })).toContainText('钱货两讫');
    expect((await saved(page)).inventory.some((i) => i.itemId === 'healing_pill')).toBe(true);
    await button(page, '关闭').click();
    await page.reload();
    await button(page, '前往天川主城').click();
    expect((await saved(page)).mapProgress.currentRoomId).toBe('market');
    await cross.getByRole('button', { name: '前往商盟大门', exact: true }).click();
    await button(page, '与商盟掌柜交谈').click();
    await button(page, '赔罪青云剑宗').click();
    expect((await saved(page)).sect.sectRelations.qingyun).toBe('neutral');
    await button(page, '关闭').click();
    const guest = getDailyWanderer(await saved(page))!;
    if (guest.roomId !== 'gate')
      await cross
        .getByRole('button', {
          name: `前往${getMudRoomConfig(guest.roomId)!.name}`,
          exact: true,
        })
        .click();
    await button(page, '交换今日见闻').click();
    await expect(button(page, '今日见闻已叙')).toBeDisabled();
    await page.screenshot({
      path: `/private/tmp/xianxia-t23-city-${width}.png`,
      fullPage: true,
    });
    const old = await saved(page);
    await button(page, '天道调试器').click();
    await page
      .getByRole('button', { name: /^模拟跨日/ })
      .filter({ visible: true })
      .click();
    await button(page, '收起调试器').click();
    const after = await saved(page);
    expect(after.stamina.reserve).toBe(14);
    expect(after.stamina.lastResetDayKey).toBe(old.stamina.lastResetDayKey + 1);
    await page.reload();
    expect((await saved(page)).stamina).toEqual(after.stamina);
  });
  test(`Boss守关、最终宝箱、一键历练5次和全部、刷新防重领 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const p = ready();
    p.mapProgress.realms.qingshilin.exploration = 49;
    await seed(page, p);
    await openMap(page);
    await button(page, '前往青石林').click();
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    await button(page, '探索一次 · 1 精力').click();
    await expect(page.getByRole('dialog', { name: '守关 Boss' })).toBeVisible();
    await closeBattle(page);
    expect((await saved(page)).mapProgress.realms.qingshilin.bossDefeated).toBe(true);
    await button(page, '领取100%宝箱').click();
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    await button(page, '一键历练 ×5').click();
    expect((await saved(page)).stamina.current).toBe(14);
    await button(page, '一键历练 · 全部').click();
    expect((await saved(page)).stamina.current).toBe(0);
    await expect(button(page, '探索一次 · 1 精力')).toBeDisabled();
    await page.screenshot({
      path: `/private/tmp/xianxia-t23-secret-${width}.png`,
      fullPage: true,
    });
    await page.reload();
    await button(page, '前往青石林').click();
    await expect(button(page, '领取100%宝箱')).toBeDisabled();
    expect((await saved(page)).mapProgress.realms.qingshilin.claimedMilestones).toEqual([50]);
  });
  test(`秘境二选一刷新保留、阶段宝箱与奖励入戒 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let p = ready();
    p.mapProgress.realms.qingshilin.exploration = 14;
    p = withKind(p, 'encounter');
    const expected = exploreSecretRealm(p, 'qingshilin', devSeed),
      pending = expected.nextState.mapProgress.pendingSecretEncounter!,
      enc = getSecretRealmConfig('qingshilin')!.encounters.find(
        (e) => e.id === pending.encounterId,
      )!;
    await seed(page, p);
    await openMap(page);
    await button(page, '前往青石林').click();
    await button(page, '探索一次 · 1 精力').click();
    await expect(page.getByRole('dialog', { name: enc.title })).toBeVisible();
    await button(page, '关闭').click();
    await expect(button(page, '探索一次 · 1 精力')).toBeDisabled();
    await page.reload();
    await expect(page.getByRole('dialog', { name: enc.title })).toBeVisible();
    await button(page, enc.choices[0].label).click();
    expect((await saved(page)).mapProgress.pendingSecretEncounter).toBeNull();
    await button(page, '领取30%宝箱').click();
    await expect(button(page, '领取30%宝箱')).toBeDisabled();
    expect((await saved(page)).mapProgress.realms.qingshilin.exploration).toBe(15);
  });
  test(`叛门执法弟子截杀复用战报，额外声望与灵石真实保存 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let p = ready();
    p.sect.sectRelations.qingyun = 'hostile';
    p = withKind(p, 'ambush');
    await seed(page, p);
    await openMap(page);
    await button(page, '前往青石林').click();
    await button(page, '探索一次 · 1 精力').click();
    await expect(page.getByRole('dialog', { name: '执法弟子截杀' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: '执法弟子截杀' })).toContainText(
      '青云剑宗执法弟子',
    );
    await closeBattle(page);
    const after = await saved(page);
    expect(after.sect.reputation).toBe(p.sect.reputation + 5);
    expect(after.resources.spiritStone).toBeGreaterThan(p.resources.spiritStone);
    await page.reload();
    expect((await saved(page)).resources.spiritStone).toBe(after.resources.spiritStone);
  });
}
