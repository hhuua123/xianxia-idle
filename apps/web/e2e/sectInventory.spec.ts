import { test, expect, type Page } from "@playwright/test";
import * as sharedModule from "@xianxia/shared";
import type { PlayerState } from "@xianxia/shared";
// Playwright Node侧按workspace包的CJS默认入口读取；浏览器仍通过Vite直接引用同一TS源码。
const shared = (
  "default" in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const {
  createInitialPlayerState,
  advanceSectDay,
  joinSect,
  addItem,
  getInventoryPillCounts,
  getRealmConfig,
  unitsToMicros,
  CULTIVATION_MICROS_PER_POINT,
  expPerLayerMicro,
  SECTS,
  SECT_CONFIG,
} = shared;
function ready() {
  const player = createInitialPlayerState();
  player.realm.realmId = "qi";
  player.lifespan.base = getRealmConfig("qi").baseLifespan;
  player.spiritRoots.fateRemark = "金骨天成";
  player.spiritRoots.affinity = ["metal"];
  for (const id of ["food", "wood", "iron", "herb", "spiritStone"] as const)
    player.resources[id] = unitsToMicros(id === "spiritStone" ? 10000 : 100);
  return advanceSectDay(player, Math.floor(Date.now() / 1000));
}
async function seed(page: Page, player: PlayerState) {
  await page.addInitScript(
    ({ player, pills }) => {
      if (localStorage.getItem("p2-seeded")) return;
      localStorage.setItem("p2-seeded", "1");
      localStorage.setItem(
        "xianxia-local-save-v1",
        JSON.stringify({
          schemaVersion: 4,
          player,
          pills,
          savedAtMs: Date.now(),
          pendingMs: 0,
          devNonce: 1,
        }),
      );
    },
    { player, pills: getInventoryPillCounts(player) },
  );
}
async function saved(page: Page): Promise<PlayerState> {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem("xianxia-local-save-v1")!).player,
  );
}
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).filter({ visible: true });
for (const width of [375, 1280]) {
  test(`拜师与新手纳戒锁定、出售、刷新闭环 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await button(page, "宗门").click();
    await expect(button(page, "拜入青云剑宗")).toBeDisabled();
    await button(page, "天道调试器").click();
    await button(page, "快速升至练气初期 / 发放测试灵石").click();
    await button(page, "收起调试器").click();
    await button(page, "拜入青云剑宗").click();
    await expect(
      page.getByText("外门弟子", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "主导航" })
      .filter({ visible: true })
      .getByRole("button", { name: "内视", exact: true })
      .click();
    await button(page, "纳戒").click();
    await button(page, "查看白色飞剑").click();
    await button(page, "锁定物品").click();
    await button(page, "关闭").click();
    await expect(button(page, "按品质批量出售")).toBeDisabled();
    await page.reload();
    await button(page, "查看白色飞剑").click();
    await expect(button(page, "解锁物品")).toBeVisible();
    await button(page, "解锁物品").click();
    await button(page, "关闭").click();
    await button(page, "按品质批量出售").click();
    await expect(
      page.getByRole("dialog", { name: "出售藏物 · 请核对" }),
    ).toContainText("共 1 件");
    await button(page, "确认出售").click();
    expect((await saved(page)).inventory).toHaveLength(0);
    await page.reload();
    await expect(button(page, "查看白色飞剑")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
  test(`叛门确认、1.8倍交易、核心禁售、洗白、跨派防重领 ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page, ready());
    await page.goto("/");
    await button(page, "宗门").click();
    await button(page, "拜入青云剑宗").click();
    await button(page, "领取每日俸禄 · 50 灵石").click();
    await button(page, "完成采草济人").click();
    await button(page, "购买回春疗伤丹").click();
    await expect(page.locator(".sect-notice")).toContainText("交易完成");
    await page.reload();
    await expect(button(page, "今日俸禄已领")).toBeDisabled();
    await button(page, "叛离青云剑宗").click();
    await button(page, "关闭").click();
    expect((await saved(page)).sect.currentSectId).toBe("qingyun");
    await button(page, "叛离青云剑宗").click();
    await expect(
      page.getByRole("dialog", { name: "叛门 · 一念断承" }),
    ).toContainText("进度将立即清除");
    await button(page, "确认叛门").click();
    const betrayed = await saved(page);
    expect(betrayed.sect.currentSectId).toBe(null);
    expect(betrayed.sect.contribution).toBe(0);
    expect(betrayed.sect.manuals).toEqual({});
    await button(page, "查看青云剑宗坊市").click();
    const shop = page.getByRole("dialog", { name: "青云剑宗 · 坊市" });
    await expect(shop).toContainText("36 灵石");
    await expect(button(page, "购买筑基丹")).toBeDisabled();
    const before = await saved(page);
    await shop
      .getByRole("button", { name: "购买回春疗伤丹", exact: true })
      .click();
    expect((await saved(page)).resources.spiritStone).toBe(
      before.resources.spiritStone - unitsToMicros(36),
    );
    await button(page, "关闭").click();
    const row = page
      .locator(".sect-relations > li")
      .filter({ hasText: "青云剑宗" });
    await row
      .getByRole("button", { name: "赔罪 · 5000 灵石", exact: true })
      .click();
    expect((await saved(page)).sect.sectRelations.qingyun).toBe("neutral");
    await button(page, "查看青云剑宗坊市").click();
    await expect(shop).toContainText("20 灵石");
    await expect(button(page, "购买筑基丹")).toBeEnabled();
    await button(page, "购买筑基丹").click();
    await button(page, "关闭").click();
    await button(page, "拜入霸刀门").click();
    await expect(button(page, "今日俸禄已领")).toBeDisabled();
    await expect(button(page, "今日已完成")).toBeDisabled();
    for (const dark of [true, false]) {
      if (
        (await page.evaluate(() =>
          document.documentElement.classList.contains("dark"),
        )) !== dark
      )
        await button(page, "切换昼夜主题").click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    }
    await page.reload();
    expect((await saved(page)).sect.currentSectId).toBe("badao");
  });
}
test("纳戒五分页、五品质及全分页批量出售保留锁定物品", async ({ page }) => {
  let player = ready();
  for (const [id, n] of [
    ["gift_sword", 1],
    ["healing_pill", 3],
    ["manual_breath", 2],
    ["low_herb", 3],
    ["old_charm", 1],
    ["spirit_marrow", 1],
    ["manual_star_chart", 1],
  ] as const)
    player = addItem(player, id, n).nextState;
  player.inventory[0].locked = true;
  await seed(page, player);
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "主导航" })
    .filter({ visible: true })
    .getByRole("button", { name: "内视", exact: true })
    .click();
  await button(page, "纳戒").click();
  for (const name of ["装备法宝", "丹药", "功法图纸", "材料原石", "奇物信物"]) {
    await page
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .filter({ visible: true })
      .click();
    await expect(page.locator(".inventory-slot").first()).toBeVisible();
  }
  for (const quality of ["凡品", "良品", "上品", "珍品", "灵品"])
    await button(page, quality).click();
  await button(page, "按品质批量出售").click();
  await expect(
    page.getByRole("dialog", { name: "出售藏物 · 请核对" }),
  ).toContainText("共 11 件");
  await button(page, "确认出售").click();
  const after = await saved(page);
  expect(after.inventory).toHaveLength(1);
  expect(after.inventory[0].locked).toBe(true);
  expect(after.resources.spiritStone - player.resources.spiritStone).toBe(
    unitsToMicros(110),
  );
  await page.reload();
  expect((await saved(page)).inventory).toEqual(after.inventory);
});
test("晋升内门后可每日讲道，修为与领取记录真实入账", async ({ page }) => {
  let player = ready();
  player.realm.periodIndex = 2;
  player = joinSect(player, "qingyun").nextState;
  player.sect.contribution = 100;
  await seed(page, player);
  await page.goto("/");
  await button(page, "宗门").click();
  await button(page, "考核晋升").click();
  await expect(
    page.getByText("内门弟子", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await button(page, "聆听长老讲道").click();
  await expect(button(page, "今日已听讲道")).toBeDisabled();
  const after = await saved(page);
  const gained =
    (after.realm.layer - player.realm.layer) *
      expPerLayerMicro(getRealmConfig("qi")) +
    after.realm.cultivationMicro -
    player.realm.cultivationMicro;
  expect(gained).toBeGreaterThanOrEqual(20 * CULTIVATION_MICROS_PER_POINT);
  await page.reload();
  await expect(button(page, "今日已听讲道")).toBeDisabled();
});

for (const sect of SECTS) {
  test(`${sect.name}赠礼终身一次：出售、免费消仇、刷新后重入`, async ({
    page,
  }) => {
    const player = ready();
    player.realm.realmId = "yuanying";
    player.lifespan.base = getRealmConfig("yuanying").baseLifespan;
    player.resources.spiritStone = 0;
    await seed(page, player);
    await page.goto("/");
    await button(page, "宗门").click();
    await button(page, `拜入${sect.name}`).click();
    await page
      .getByRole("navigation", { name: "主导航" })
      .filter({ visible: true })
      .getByRole("button", { name: "内视", exact: true })
      .click();
    await button(page, "纳戒").click();
    await button(page, "按品质批量出售").click();
    await button(page, "确认出售").click();
    const proceeds = (await saved(page)).resources.spiritStone;
    expect(proceeds).toBe(unitsToMicros(5));
    await button(page, "宗门").click();
    for (let cycle = 0; cycle < 2; cycle++) {
      await button(page, `叛离${sect.name}`).click();
      await button(page, "确认叛门").click();
      const relation = page
        .locator(".sect-relations > li")
        .filter({ hasText: sect.name });
      await relation
        .getByRole("button", {
          name: `${getRealmConfig(SECT_CONFIG.intimidationRealm).name}威慑`,
          exact: true,
        })
        .click();
      await page.reload();
      await expect(
        page
          .getByText("（已领取，重入不再发放）", { exact: false })
          .filter({ visible: true }),
      ).toBeVisible();
      await button(page, `拜入${sect.name}`).click();
      await expect(page.locator(".sect-notice")).toContainText("已领取");
      const after = await saved(page);
      expect(after.resources.spiritStone).toBe(proceeds);
      expect(after.inventory).toHaveLength(0);
      expect(after.sect.welcomeGiftClaimed).toEqual([sect.id]);
      expect(after.sect.manuals[sect.exclusiveManualId]).toEqual({
        sectId: sect.id,
        level: 1,
        cultivationMicro: 0,
      });
    }
  });
}

for (const width of [375, 1280]) {
  test(`宗门师承心法直接跳转内视功法配招 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page, joinSect(ready(), 'qingyun').nextState);
    await page.goto('/');
    await button(page, '宗门').click();
    await expect(page.getByText('出战与修炼编排待后续开放。', { exact: false })).toHaveCount(0);
    await button(page, '前往功法配招').click();
    await expect(
      page.getByRole('button', { name: '功法配招', exact: true }).filter({ visible: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: '识海与出战', exact: true })).toBeVisible();
    await expect(
      page
        .getByRole('navigation', { name: '内视与纳戒' })
        .getByRole('button', { name: '内视', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  });
}
