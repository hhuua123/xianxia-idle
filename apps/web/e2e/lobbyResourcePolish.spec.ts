import { enterWithPlayer } from './accountHelpers';
import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { mkdirSync } from 'node:fs';
import { toggleTheme } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
const stamp = 1800000000000;
for (const width of [375, 1280]) for (const dark of [false, true]) {
  test(`integer lobby details and debug ${width} ${dark ? 'dark' : 'light'}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    const p = g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp),stamp,true);
    p.realm = { realmId:'qi', periodIndex:0, layer:4, cultivationMicro:(1234n * BigInt(g.CULTIVATION_MICROS_PER_POINT) + 123n).toString() };
    p.cultivationV3!.ledger.openingMicro = String(p.realm.cultivationMicro);
    p.lifespan.base = 130;
    p.qiV2!.rootTested = true; // 此用例覆盖已测灵角色；未测灵时按现行规则不显示突破按钮。
    p.resources.spiritStone = g.unitsToMicros(12345);
    await enterWithPlayer(page, p);
    if (dark) await toggleTheme(page);
    // 新版大厅（lobby-v2）：修为整数简写、境界在命笺；旧「5秒一轮」读条已移除，修炼由服务端按时间结算。
    const amount = page.locator('[data-stat=cultivation] strong');
    await expect(amount).toHaveText(/^1,2\d\d$/);
    await expect(page.locator('[data-stat=realm]')).toHaveText('练气前期四层');
    await expect(page.getByText('余额 / 本层晋升所需')).toHaveCount(0);
    const action = page.getByRole('region', { name: '修炼操作' });
    await expect(action).toContainText('修炼效率');
    // 修为未足时主按钮为「静心修炼中」，不可点。
    const primary = action.locator('.lv2-primary');
    await expect(primary).toHaveText('静心修炼中');
    await expect(primary).toBeDisabled();
    await expect(primary).toBeInViewport({ratio:1});
    await expect(page.locator('[data-stat=spiritStone]')).toHaveAttribute('title', '12,345');
    await expect(page.getByRole('button',{name:'修为来源详情',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'修为来源详情',exact:true}).click();
    const details=page.getByRole('dialog',{name:'修为来源详情'});
    await expect(details).toContainText('基础修炼');
    await expect(details).toContainText('聚灵阵加成');
    await expect(details).toContainText('总计');
    await expect(details).not.toContainText(/\d+\.\d+/);
    mkdirSync('/private/tmp/lobby-resource-polish',{recursive:true});
    await page.screenshot({path:`/private/tmp/lobby-resource-polish/lobby-${width}-${dark?'dark':'light'}.png`});
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    for (const name of ['寿元详情','修为详情']) {
      await page.getByRole('button',{name,exact:true}).click();
      const sheet = page.getByRole('dialog',{name,exact:true});
      await expect(sheet).toBeInViewport({ratio:1});
      const rect = await sheet.boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(12);
      expect(rect!.y).toBeGreaterThanOrEqual(12);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width - 11);
      expect(rect!.y + rect!.height).toBeLessThanOrEqual((width === 375 ? 812 : 800) - 11);
      if(name === '寿元详情') await page.screenshot({path:`/private/tmp/lobby-resource-polish/lifespan-${width}-${dark?'dark':'light'}.png`});
      await page.keyboard.press('Escape');
    }
    await page.screenshot({path:`/private/tmp/lobby-resource-polish/clean-${width}-${dark?'dark':'light'}.png`});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    // 本地调试器（倍速）已随单机模式删除，纯云端无对应入口。
  });
}
