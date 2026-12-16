import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo, inspectAtlasNode } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
const key = { keyLow: 12, keyHigh: 34 };
function fixture() {
  const now = Date.now();
  let p = g.migrateQiEconomyV2(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
    now,
    true,
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = 3500;
  p.qiV2!.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.joinSect(p, 'qingyun').nextState;
  p = g.applyDailyStaminaReset(p, g.getMapDayKey(Math.floor(now / 1000)));
  p.forging = { ...g.freshForging(), apprenticed: true };
  p.estate = { ...g.getEstate(p), puppet: g.getPuppet(p) };
  for (const row of p.estate.puppet!.stock) row.fill(2000);
  p.caveFacilityLevels.mine = p.caveFacilityLevels.garden = p.caveFacilityLevels.forest = 100;
  for (const id of ['iron', 'herb', 'wood', 'spiritStone'] as const)
    p.resources[id] = g.unitsToMicros(100000);
  p = g.buyWorkshopTool(p, 'alchemy', 'qingyang_furnace').nextState;
  p = g.buyWorkshopTool(p, 'forging', 'xuanhuo_cauldron').nextState;
  for (let i = 1; i <= 12; i++) {
    const r = g.challengeXuanlu(p, i, i, key);
    expect(r.detail?.won, r.reason).toBe(true);
    p = r.nextState;
  }
  expect(g.countUnlockedItem(p, g.foundry.heart)).toBeGreaterThanOrEqual(8);
  expect(g.validPlayerSaveState(p)).toBe(true);
  return g.enableManualTribulation(g.addItem(p, g.foundry.heart, 30).nextState);
}

for (const width of [375, 1280])
  for (const kind of ['alchemy', 'forging'] as const)
    test('炉藏 ' + kind + ' ' + width, async ({ page }, info) => {
      const a = kind === 'alchemy';
      await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
      const btn = (name: string) => page.getByRole('button', { name, exact: true });
      const click = (name: string) => btn(name).click({ timeout: 5500 });
      const snap = async (name: string) => {
        const panel = page.locator('.fd-shell');
        await panel
          .locator('img')
          .evaluateAll((imgs) => Promise.all(imgs.map((x) => (x as HTMLImageElement).decode())));
        await page.screenshot({ path: info.outputPath(name + '.png') });
        expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      };
      const player = fixture();
      player.foundry!.gifts = [];
      await enterWithPlayer(page, player);
      await navigateTo(page, '大地图');
      await inspectAtlasNode(page, '玄炉秘境');
      await click('进入玄炉秘境');
      await click('上古炉藏');
      if (!a) await click('铸天遗府');
      const frame = () =>
        page
          .locator('.fd-shell .fd-tabs,.fd-shell .fd-tiers,.fd-shell .fd-ledger > button')
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      await snap('vault');
      const vaultFrame = await frame();
      await page.getByRole('button', { name: /补领第9层首通礼/ }).click();
      await expect(page.locator('.fd-notice')).toContainText('已领取地火精魄');
      expect(await frame()).toEqual(vaultFrame);
      await click('第二重 · 元婴');
      await snap('vault4');
      expect(await frame()).toEqual(vaultFrame);
      await click('第一重 · 金丹');
      await click(a ? '挑战守炉丹灵' : '挑战镇鼎神将');
      await click('跳过直达结算');
      await page.locator('.battle-modal[open]').getByRole('button', { name: '关闭', exact: true }).click();
      await expect(page.locator('.fd-notice')).toBeEmpty();
      await expect(page.locator('.battle-modal[open]')).toHaveCount(0);
      expect(await frame()).toEqual(vaultFrame);
      await click('进入试炼');
      await snap('puzzle');
      if (a) {
        for (const i of [0, 5, 10, 15, 20]) for (const m of [1, 2, 5, 4]) await click('灵格' + (i + m));
      } else for (const n of [0, 0, 1, 1, 2, 4]) await page.locator('.fd-actions button').nth(n).click();
      await click('领取图纸');
      await expect(page.locator('.fd-notice')).toContainText('图纸已收入纳戒');
      await expect(btn('已在纳戒中')).toBeDisabled();
      const id = g.vesselPlan(kind, 0);
      await expect.poll(async () => g.countUnlockedItem(await settledPlayer(page), id)).toBe(1);
      await page.reload();
      await navigateTo(page, '纳戒');
      await page.getByRole('button', { name: /^图纸/ }).click();
      await click('查看' + g.getItemConfig(id)!.name);
      await click('学习图纸');
      await expect.poll(async () => (await settledPlayer(page)).foundry?.learned).toContain(id);
      await page.reload();
      await navigateTo(page, '宗门');
      await click('炼器房');
      await click('进入炼器房');
      await click('炉鼎重铸');
      if (a) await click('炼丹炉');
      await snap('recast');
      const recastFrame = await frame();
      await click('三阶升四阶 · 元婴');
      await snap('recast4');
      expect(await frame()).toEqual(recastFrame);
      await click('二阶升三阶 · 金丹');
      await click('重铸' + g.getItemConfig(g.vessels[kind][2])!.name);
      await click('确认重铸');
      await expect(page.locator('.fd-notice')).toContainText('地火已燃');
      expect(await frame()).toEqual(recastFrame);
      await expect.poll(async () => (await settledPlayer(page)).foundry?.job?.kind).toBe(kind);
    });

test('炉藏 离线重铸后取回原鼎', async ({ page }) => {
  const p = fixture(),
    id = g.vesselPlan('forging', 0);
  const old = p.inventory.find((i) => i.itemId === g.vessels.forging[1])!.instanceId;
  p.foundry = { serial: 2, gates: [id], learned: [id], gifts: [0, 1] };
  const r = g.replayAction(
    p,
    { kind: 'world', command: { type: 'foundry', kind: 'forging', stage: 0, op: 'start', serial: 3 } },
    key,
  );
  expect(r.ok, r.reason).toBe(true);
  await page.setViewportSize({ width: 375, height: 667 });
  await enterWithPlayer(page, r.nextState, { awayMs: 1805000 });
  await page.keyboard.press('Escape');
  await navigateTo(page, '宗门');
  for (const name of ['炼器房', '进入炼器房', '炉鼎取回', '取回离火镇岳鼎'])
    await page.getByRole('button', { name, exact: true }).click({ timeout: 6000 });
  await expect
    .poll(async () => (await settledPlayer(page)).inventory.find((i) => i.instanceId === old)?.itemId)
    .toBe(g.vessels.forging[2]);
  expect((await settledPlayer(page)).foundry?.job).toBeUndefined();
});
