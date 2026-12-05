import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { mkdirSync } from 'node:fs';
import { toggleTheme } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
const stamp = 1800000000000;
for (const width of [375, 1280]) for (const dark of [false, true]) {
  test(`integer lobby details and debug ${width} ${dark ? 'dark' : 'light'}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    await page.clock.install({ time: stamp });
    await page.clock.pauseAt(new Date(stamp + 100));
    const p = g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp),stamp,true);
    p.realm = { realmId:'qi', periodIndex:0, layer:4, cultivationMicro:(1234n * BigInt(g.CULTIVATION_MICROS_PER_POINT) + 123n).toString() };
    p.cultivationV3!.ledger.openingMicro = String(p.realm.cultivationMicro);
    p.lifespan.base = 130;
    p.qiV2!.rootTested = true; // 此用例覆盖已测灵角色；未测灵时按现行规则不显示突破按钮。
    p.resources.spiritStone = g.unitsToMicros(12345);
    await page.addInitScript(player => localStorage.setItem('xianxia-local-save-gongfa-v1-r1', JSON.stringify({schemaVersion:9,revision:1,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1})),p);
    await page.goto('/');
    if (dark) await toggleTheme(page);
    const amount = page.locator('[data-stat="cultivation"] > div > strong');
    await expect(amount).toHaveText('1,234');
    await expect(page.locator('[data-stat=realm] strong')).toHaveText('练气前期四层');
    await expect(page.getByText('余额 / 本层晋升所需')).toHaveCount(0);
    await expect(page.locator('.cultivation-round-progress')).toContainText('修炼效率：');
    await expect(page.locator('.cultivation-round-progress')).not.toContainText('5秒一轮');
    const timer=page.locator('.jade-progress-track-text');
    await expect(timer).toHaveText('00:05');
    await expect(page.locator('.cultivation-round-progress [role=progressbar]')).toHaveAttribute('aria-valuenow','100');
    await page.clock.runFor(1000);
    await expect(timer).toHaveText('00:04');
    await expect(page.locator('.cultivation-round-progress [role=progressbar]')).toHaveAttribute('aria-valuenow','80');
    const track=page.locator('.cultivation-round-progress .jade-progress-track');
    expect((await track.boundingBox())!.height).toBe(24);
    await expect(page.getByRole('button',{name:'突破',exact:true})).toBeDisabled();
    const needed=(BigInt(g.getCultivationProgress(p).nextCostMicro!)/BigInt(g.CULTIVATION_MICROS_PER_POINT)).toLocaleString('zh-CN');
    await expect(page.getByText(`修为不足突破 · 需 ${needed} 修为`,{exact:true})).toBeVisible();
    const breakthrough = page.getByRole('button',{name:'突破',exact:true});
    await expect(breakthrough).toHaveCSS('opacity','1');
    expect(await breakthrough.evaluate(el=>getComputedStyle(el,'::before').display)).toBe('block');
    await expect(breakthrough).toBeInViewport({ratio:1});
    await expect(page.getByText('12,345',{exact:true})).toHaveText('12,345');
    for (const selector of ['.lobby-stat-label', '.jade-progress-label']) {
      const label = page.locator(selector).filter({has:page.locator('.game-info')}).first();
      await expect(label).toHaveCSS('gap','20px');
    }
    await expect(page.getByRole('button',{name:'修为来源详情',exact:true})).toHaveCSS('width','22px');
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
    await page.getByRole('button',{name:'天道调试器',exact:true}).click();
    await page.getByRole('button',{name:'10倍速',exact:true}).click();
    await expect(page.getByRole('button',{name:'10倍速',exact:true})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button',{name:'20倍速',exact:true}).click();
    await expect(page.getByRole('button',{name:'20倍速',exact:true})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button',{name:'1倍速',exact:true}).click();
  });
}
