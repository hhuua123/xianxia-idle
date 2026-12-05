import {test,expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
const out='/private/tmp/tribulation-v1';mkdirSync(out,{recursive:true});
for(const [width,height] of [[375,812],[1280,800]]) for(const dark of [false,true]) for(const gate of ['layer','period','realm'] as const) {
 test(`${gate} ${width} ${dark?'dark':'light'} real manual ceremony and persisted cooldown`,async({page})=>{
  const mod=await import('@xianxia/shared');const g=('default' in mod?mod.default:mod) as typeof mod;
  const stamp=1800000000000;await page.clock.install({time:stamp});await page.clock.pauseAt(new Date(stamp));
  const player=g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp),stamp,true));
  player.realm={realmId:'qi',periodIndex:gate==='realm'?2:0,layer:gate==='layer'?1:10,cultivationMicro:'0'};player.lifespan.base=130; player.qiV2!.rootTested=true;
  const plan=g.getTribulationPlan(player)!;
  const amount=BigInt(plan.costMicro)*2n;player.realm.cultivationMicro=amount.toString();player.cultivationV3!.ledger.openingMicro=amount.toString();
  // Light = success; dark = failure. Seeds only belong to test fixtures, never production UI.
  const success=!dark;let devNonce=1;
  while((g.keyedUniform(0x1a2b3c4d,0x5e6f7081,devNonce)<plan.successRate)!==success) devNonce++;
  await page.setViewportSize({width,height});
  await page.addInitScript(({player,devNonce,dark})=>{
   const key='xianxia-local-save-gongfa-v1-r1';
   if(!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({schemaVersion:9,revision:1,player,devNonce,pendingMs:0,savedAtMs:Date.now()}));
   if(dark) localStorage.setItem('xianxia-theme','dark');
  },{player,devNonce,dark});
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/',{waitUntil:'networkidle'});await page.clock.runFor(300);
  if(dark) await page.evaluate(()=>document.documentElement.classList.add('dark'));
  await page.getByRole('button',{name:new RegExp(`^${plan.thunderCount}道天雷`)}).click();
  const prep=page.getByRole('dialog',{name:/渡劫准备/});await expect(prep).toContainText(`${Math.round(plan.baseRate*100)}%`);
  await expect(prep).toContainText('20%');await expect(prep).toContainText(/10\s*分钟/);
  await expect(prep.getByRole('checkbox')).toBeDisabled();
  await expect(prep.locator('.tribulation-chance strong')).toHaveText(`${Math.round(plan.successRate*100)}%`);
  await expect(prep.getByRole('button',{name:'再想想'})).toBeInViewport();
  await page.screenshot({path:`${out}/${gate}-${width}-${dark?'dark':'light'}-prepare.png`,animations:'disabled'});
  await prep.getByRole('button',{name:'确认渡劫',exact:true}).click();
  const process=page.getByRole('dialog',{name:'渡劫天雷',exact:true});
  await expect(process.locator('.tribulation-marks > span')).toHaveCount(plan.thunderCount);
  await page.clock.runFor(500);
  await expect(process.locator('.is-lit')).toHaveCount(1);
  await page.screenshot({path:`${out}/${gate}-${width}-${dark?'dark':'light'}-process.png`,animations:'disabled'});
  await page.clock.runFor(plan.thunderCount * 1000);
  // React commits the final strike before scheduling its visual tail.
  await page.clock.runFor(900);
  const result=page.getByRole('dialog',{name:success?(gate==='realm'?'境界晋升':'破境成功'):'渡劫受挫',exact:true});
  await expect(result).toBeVisible();
  if(!success) {await expect(result).toContainText('静养10分钟');await expect(result).not.toContainText('速度减半');}
  await page.screenshot({path:`${out}/${gate}-${width}-${dark?'dark':'light'}-result.png`,animations:'disabled'});
  await result.getByRole('button',{name:success?'稳固道心':'静心疗伤'}).click();
  if(!success) {
   await expect(page.getByText(/虚弱调息中/)).toBeVisible();
   await expect(page.locator('.breakthrough-wait button')).toBeDisabled();
   await page.reload({waitUntil:'networkidle'});await page.clock.runFor(300);
   await expect(page.getByText(/虚弱调息中/)).toBeVisible();
  }
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);
  expect(saved.realm).toMatchObject(success?plan.target:{realmId:'qi',periodIndex:player.realm.periodIndex,layer:player.realm.layer});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);
 });
}
