import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PlayerState } from '@xianxia/shared';

test.skip(!process.env.VITE_CULTIVATION_RULES_EFFECTIVE_AT, 'Use pnpm test:browser:cultivation-v12');

function currentSave(page: Page): Promise<PlayerState | null> {
  return page.evaluate(() => {
    const saved = localStorage.getItem('xianxia-local-save-gongfa-v1-r1');
    return saved === null ? null : JSON.parse(saved).player;
  });
}

for (const width of [375, 1280]) {
  test(`real standalone teaching path and sect entry at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    const instant = new Date('2026-12-02T00:00:00Z');
    await page.clock.install({ time: instant });
    await page.clock.pauseAt(new Date(instant.getTime() + 1000));
    await page.goto('/');
    const folder = process.env.CULTIVATION_V12_EVIDENCE_DIR;
    const screenshot = async (state: string) => {
      if (folder) await mkdir(folder, {recursive:true});
      const name = `${width}-${state}.png`;
      await page.screenshot({path:folder ? join(folder,name) : info.outputPath(name), animations:'disabled'});
    };
    await expect.poll(() => currentSave(page)).toMatchObject({numericVersion:3,cultivationRulesVersion:2,
      realm:{realmId:'mortal',layer:1,cultivationMicro:'0'}});
    await page.getByRole('button',{name:'测灵根 · 窥探天机'}).click();
    await expect(page.getByRole('button',{name:'测灵根 · 窥探天机'})).toHaveCount(0);
    for (const [seconds, name, stage, realm, period] of [
      [60,'踏入锻体','mortal','body',0], [240,'突破至锻体中期','body-early','body',1],
      [420,'突破至锻体后期','body-middle','body',2], [720,'引气入体 · 踏入练气','body-late','qi',0],
    ] as const) {
      const gate = page.getByRole('button',{name,exact:true});
      await page.clock.runFor(seconds * 1000 - 1);
      await expect(gate).toHaveCount(0);
      await page.clock.runFor(1);
      await expect(gate).toBeVisible();
      await screenshot(stage);
      await gate.click();
      const ceremony = page.getByRole('dialog').filter({has:page.getByRole('button',{name:'稳固道心'})});
      await expect(ceremony.getByRole('heading', {name: realm === 'qi' || period === 0 ? '境界晋升' : '破境成功'})).toBeVisible();
      await ceremony.getByRole('button',{name:'稳固道心'}).click();
      await expect.poll(() => currentSave(page)).toMatchObject({
        realm:{realmId:realm,periodIndex:period,layer:1,cultivationMicro:'0'},
        injury:{active:false},
      });
    }
    await expect.poll(() => currentSave(page)).toMatchObject({age:16.2,cultivationV3:{ledger:{spentMicro:'518400000'}}});
    await expect(page.getByRole('button',{name:'初入练气 · 前往选宗'})).toBeVisible();
    await screenshot('qi-entry');
    await page.getByRole('button',{name:'初入练气 · 前往选宗'}).click();
    await expect(page.getByRole('button',{name:'拜入青云剑宗',exact:true})).toBeEnabled();
    await screenshot('sect-choice');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
