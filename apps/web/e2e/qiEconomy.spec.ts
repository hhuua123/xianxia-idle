import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { navigateTo, toggleTheme } from './lobbyHelpers';
import { qiBrowserFixtures, qiFixtureClock } from './qiEconomyFixtures';

const fixtures = qiBrowserFixtures();
const button = (page: Page,name:string)=>page.getByRole('button',{name,exact:true});
const primary = 'xianxia-local-save-gongfa-v1-r1';
async function open(page: Page, scenario: keyof typeof fixtures, width: number, height: number) {
  await page.setViewportSize({width,height});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.install({time:qiFixtureClock-1000});
  await page.clock.pauseAt(qiFixtureClock);
  await page.addInitScript(({player,awayMs,key})=>{
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({
      schemaVersion:9,player,savedAtMs:Date.now()-awayMs,pendingMs:0,devNonce:1,revision:1,
    }));
  },{...fixtures[scenario],key:primary});
  await page.goto('/');
}
async function capture(page: Page,name:string) {
  const dir = process.env.QI_EVIDENCE_SCREENSHOTS;
  if (!dir) return;
  mkdirSync(dir,{recursive:true});
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(dir,name+'.png'),animations:'disabled'});
}
const saved = (page: Page) => page.evaluate(key=>JSON.parse(localStorage.getItem(key)!).player,primary);

test('375×812 night: pool locked, inherited roots and explicit micro-unit archival withdrawal', async ({page})=>{
  await open(page,'archive',375,812);
  await toggleTheme(page);
  await navigateTo(page,'灵根');
  await button(page,'金灵根').click();
  await expect(page.getByText('已有阶位继续生效',{exact:false})).toBeVisible();
  await capture(page,'01_roots_375x812_night');
  await button(page,'查看聚灵阵 ›').click();
  await expect(page.getByText('第 20 重开启灵池')).toBeVisible();
  await expect(page.getByRole('heading',{name:'历史封存'})).toBeVisible();
  const wood = page.locator('.lg-withdraw-row').filter({hasText:'灵木'});
  await wood.getByRole('button',{name:'预览提满'}).click();
  await expect(wood.getByText('1 微单位',{exact:false})).toBeVisible();
  await wood.getByRole('button',{name:'确认提取'}).scrollIntoViewIfNeeded();
  await capture(page,'02_escrow_375x812_night');
  await wood.getByRole('button',{name:'确认提取'}).click();
  await expect.poll(async()=>(await saved(page)).qiEconomy.escrow.wood).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading',{name:'五行灵根'})).toBeVisible();
});

test('1280×800 day: pool preview, cancel, 80000 transfer, root quote and cap',async({page})=>{
  await open(page,'reserve',1280,800);
  await navigateTo(page,'灵根');
  await button(page,'查看共鸣详情 ›').click();
  await expect(page.getByText('减免2%',{exact:false})).toBeVisible();
  await capture(page,'03_resonance_1280x800');
  await page.keyboard.press('Escape');
  await button(page,'查看聚灵阵 ›').click();
  const pool = page.getByRole('progressbar',{name:'灵池储备'});
  await expect(pool).toHaveAttribute('aria-valuenow','200000');
  await capture(page,'04a_array_pools_1280x800');
  await button(page,'预览提满').click();
  await button(page,'取消预览').click();
  expect((await saved(page)).spiritQi).toBe(10000);
  await page.getByLabel('指定整数灵气').fill('80000');
  await button(page,'预览指定数量').click();
  await button(page,'确认提取').scrollIntoViewIfNeeded();
  await capture(page,'04_pool_preview_1280x800');
  await button(page,'确认提取').click();
  await expect(pool).toHaveAttribute('aria-valuenow','120000');
  await page.keyboard.press('Escape');
  await button(page,'水灵根').click();
  await expect(page.getByText('五行共鸣减免 2%',{exact:false})).toBeVisible();
  await expect(page.getByText('19,600',{exact:false}).first()).toBeVisible();
  const final = await saved(page);
  expect(final.spiritQi).toBe(90000);
  expect(final.qiEconomy.reserve).toBe(120000);
  if (process.env.QI_EVIDENCE_SCREENSHOTS) writeFileSync(join(process.env.QI_EVIDENCE_SCREENSHOTS,'pool-transfer.json'),
    JSON.stringify({before:{base:10000,reserve:200000},after:{base:final.spiritQi,reserve:final.qiEconomy.reserve}},null,2));
});

test('1280×800 night: 三级仓阻断阵31，真实洞府升阶与返回',async({page})=>{
  await open(page,'warehouse',1280,800);
  await toggleTheme(page);
  await navigateTo(page,'灵根');
  await button(page,'查看聚灵阵 ›').click();
  await expect(button(page,'升级聚灵阵')).toBeDisabled();
  await expect(page.getByText('需 4 级仓，容量差 100')).toHaveCount(3);
  await capture(page,'05_array_warehouse_gate_1280x800_night');
  await button(page,'前往洞府 · 林场').click();
  const forest = page.getByRole('region',{name:'林场详情'});
  await expect(forest).toBeVisible();
  await expect(forest.getByText('432',{exact:false}).first()).toBeVisible();
  await capture(page,'06_cave_full_1280x800_night');
  await forest.getByRole('button',{name:'升阶设施'}).click();
  await expect.poll(async()=>(await saved(page)).caveFacilityLevels.forest).toBe(4);
  await button(page,'返回聚灵阵').click();
  await expect(page.getByText('需 4 级仓，容量差 100')).toHaveCount(2);
});

test('375×812: 功法正式报价超过容量时无法提交', async ({page})=>{
  await open(page,'skill',375,812);
  await navigateTo(page,'功法');
  const card = page.locator('.gongfa-book-select').filter({hasText:'青冥御炁经'});
  // The white common book has an 80 Qi quote. The sect's green origin uses the full 600/900/1350 sequence.
  await card.first().click();
  const detail = page.getByRole('dialog').filter({has:page.getByText('修炼条件与费用',{exact:true})});
  await expect(detail).toContainText('本次费用 600 灵气');
  for (const expected of [900,1350]) {
    await button(page,'消耗灵气升层').click();
    await page.getByRole('dialog',{name:'确认修炼功法'}).getByRole('button',{name:'确认',exact:true}).click();
    await expect(detail).toContainText('本次费用 '+expected.toLocaleString('zh-CN')+' 灵气');
    if (expected === 900) {
      const current = await saved(page);
      expect(Object.values(current.skills.learned).some((skill: unknown)=>(skill as {level:number}).level===2)).toBe(true);
      await page.clock.fastForward(25*60*1000);
    }
  }
  await expect(detail).toContainText('基础池容量至少需聚灵阵第 2 重');
  await expect(button(page,'消耗灵气升层')).toBeDisabled();
  await capture(page,'07_gongfa_capacity_375x812');
});

test('375×812: 48 小时出关纪要分列基础、灵池、损失',async({page})=>{
  await open(page,'offline',375,812);
  const ledger = page.getByRole('dialog',{name:'出关纪要'});
  await expect(ledger).toBeVisible();
  await expect(ledger).toContainText('基础灵气入账');
  await expect(ledger).toContainText('灵池储备入账');
  await expect(ledger).toContainText('灵气溢出损失');
  await expect(ledger.getByText('灵气结算时间',{exact:true}).locator('..')).toContainText('48 小时');
  await expect(ledger.getByText('修为结算时间',{exact:true}).locator('..')).toContainText('48 小时');
  await expect(ledger.getByText('洞府、奇遇及差事计收益时间',{exact:true}).locator('..')).toContainText('24 小时');
  await expect(ledger).not.toContainText('其他资源');
  await expect.poll(async()=>(await saved(page)).qiEconomy.lost).toBe('1110400');
  await capture(page,'08_offline_375x812');
  await ledger.getByRole('button',{name:'关闭'}).click();
  await navigateTo(page,'灵根');
  await button(page,'查看聚灵阵 ›').click();
  await expect(page.getByRole('progressbar',{name:'灵池储备'})).toHaveAttribute('aria-valuenow','1500000');
  await expect(page.getByText('累计损失 1,110,400 灵气',{exact:false})).toBeVisible();
  await capture(page,'09_full_pool_375x812');
});

test('阵19、20与双满分别展示收集去向和实际损失',async({browser})=>{
  for (const [level, reserveBefore, loss, title] of [
    [19,0,'0','基础池已满，灵池尚未开启'],
    [20,0,'0','基础池已满，灵池继续收集'],
    [20,75000,'0','基础池与灵池已满'],
  ] as const) {
    const context=await browser.newContext({viewport:{width:375,height:812},reducedMotion:'reduce'});
    try {
      const page=await context.newPage();
      const player=qiBrowserFixtures().reserve.player;
      const shared=await import('@xianxia/shared');
      const g=('default' in shared ? shared.default : shared) as typeof shared;
      const array=g.getQiArrayLevel(level);
      player.spiritArrayLevel=level;
      player.spiritQi=array.baseCapacity;
      player.qiEconomy!.reserve=reserveBefore;
      player.qiEconomy!.lost=loss;
      await page.clock.install({time:qiFixtureClock-1000});
      await page.clock.pauseAt(qiFixtureClock);
      await page.addInitScript(({player,key})=>localStorage.setItem(key,JSON.stringify({
        schemaVersion:9, player, revision:1, devNonce:1, pendingMs:0, savedAtMs:Date.now(),
      })),{player,key:primary});
      await page.goto('/');
      await toggleTheme(page);
      await navigateTo(page,'灵根');
      await expect(page.getByText(title,{exact:true})).toBeVisible();
      await capture(page,'r5-overview-'+level+'-'+reserveBefore);
      await button(page,'查看聚灵阵 ›').click();
      await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
      await expect(page.getByText('累计损失 0 灵气')).toBeVisible();
      await page.clock.runFor(5000);
      if (level===20 && reserveBefore===0) {
        await expect(page.getByRole('progressbar',{name:'灵池储备'})).toHaveAttribute('aria-valuenow','15');
        await expect(page.getByText('累计损失 0 灵气')).toBeVisible();
      } else {
        await expect(page.getByText(/累计损失 (14|15) 灵气/)).toBeVisible();
      }
      await capture(page,'r5-detail-'+level+'-'+reserveBefore);
    } finally {await context.close();}
  }
});

test('跨灵气切点的出关纪要分列两段与实际受限渠道', async({page})=>{
  const configured=Date.parse(process.env.VITE_QI_ECONOMY_EFFECTIVE_AT ?? '');
  test.skip(!Number.isSafeInteger(configured),'需配置冻结预览的灵气切点');
  const player=qiBrowserFixtures().offline.player;
  delete player.qiEconomyRulesVersion;
  delete player.qiEconomy;
  player.spiritArrayLevel=1;
  const hour=3600000;
  await page.setViewportSize({width:1280,height:800});
  await page.clock.install({time:configured+42*hour-1000});
  await page.clock.pauseAt(configured+42*hour);
  await page.addInitScript(({player,key,at})=>localStorage.setItem(key,JSON.stringify({
    schemaVersion:8,player,revision:1,devNonce:1,pendingMs:0,savedAtMs:at,
  })),{player,key:primary,at:configured-6*hour});
  await page.goto('/');
  const ledger=page.getByRole('dialog',{name:'出关纪要'});
  await expect(ledger.getByText('修为结算时间',{exact:true}).locator('..')).toContainText('48 小时');
  await expect(ledger.getByText('切版后灵气结算时间',{exact:true}).locator('..')).toContainText('42 小时');
  await expect(ledger.getByText('切版前灵气计收益时间',{exact:true}).locator('..')).toContainText('6 小时');
  await expect(ledger.getByText('洞府、奇遇及差事计收益时间',{exact:true}).locator('..')).toContainText('24 小时');
  await expect(ledger).not.toContainText('其他资源');
  await capture(page,'r6-cross-cutover-1280x800');
});
