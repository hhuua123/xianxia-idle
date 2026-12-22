import { enterWithPlayer, storePlayer } from './accountHelpers';
import {test,expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {fmtPercent} from '../src/lib/format';
const out='/private/tmp/tribulation-v1';mkdirSync(out,{recursive:true});
for(const [width,height] of [[375,812],[1280,800]]) for(const dark of [false,true]) for(const gate of ['layer','period','realm'] as const) {
 test(`${gate} ${width} ${dark?'dark':'light'} real manual ceremony and persisted cooldown`,async({page})=>{
  const mod=await import('@xianxia/shared');const g=('default' in mod?mod.default:mod) as typeof mod;
  const stamp=1800000000000;await page.clock.install({time:stamp});await page.clock.pauseAt(new Date(stamp));
  const player=g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp),stamp,true));
  player.realm={realmId:'qi',periodIndex:gate==='realm'?2:0,layer:gate==='layer'?1:10,cultivationMicro:'0'};player.lifespan.base=130; player.qiV2!.rootTested=true;
  player.mapProgress.lessons=[...g.GUIDE_MODULES];
  const base=g.getTribulationPlan(player)!;
  const amount=BigInt(base.costMicro)*2n;player.realm.cultivationMicro=amount.toString();player.cultivationV3!.ledger.openingMicro=amount.toString();
  // 破境丹按境界区分（练气破境丹），每颗 +10%。大境界关卡带丹并服满（成功率不到 100%，失败仍可预置）；小关不带丹，验证空纳戒提示。
  const pillId=base.pillId!,pillName=g.getItemConfig(pillId)!.name;
  const pills=gate==='realm'?Math.min(2,base.maxPills-1):0;
  // 大境界须先胜心魔：带 10 颗心魔丹全部服下（强度 70%），预置时按真实心魔战与雷劫整体判定成败。
  const demons=gate==='realm'?10:0;
  let stocked=pills?g.addItem(player,pillId,pills).nextState:player;
  if(demons) stocked=g.addItem(stocked,base.demonPillId!,demons).nextState;
  Object.assign(player,stocked);
  const plan=g.getTribulationPlan(player,pills)!;
  // Light = success; dark = failure. Seeds only belong to test fixtures, never production UI.
  const success=!dark;
  await page.setViewportSize({width,height});
  if(dark) await page.addInitScript(()=>localStorage.setItem('xianxia-theme','dark'));
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await enterWithPlayer(page,player,[{rate:plan.successRate,success,tribulation:{pillCount:pills,demonPillCount:demons}}]);await page.clock.runFor(300);
  if(dark) await page.evaluate(()=>document.documentElement.classList.add('dark'));
  await expect(page.getByRole('region',{name:'修炼操作'})).toContainText(`${plan.thunderCount}道天雷`);
  await page.getByRole('region',{name:'修炼操作'}).getByRole('button',{name:/^渡劫/}).click();
  const prep=page.getByRole('dialog',{name:/渡劫准备/});await expect(prep).toContainText(`${Math.round(plan.baseRate*100)}%`);
  await expect(prep).toContainText('20%');await expect(prep).toContainText(/10\s*分钟/);
  const more=prep.getByRole('button',{name:'多服一颗',exact:true});
  if(pills) {
   await expect(prep.locator('.tribulation-chance strong')).toHaveText(fmtPercent(base.successRate));
   await prep.getByRole('button',{name:'满'}).click();
   await expect(prep.getByRole('group',{name:`服用${pillName}`}).locator('output')).toHaveText(String(pills));
   await expect(more).toBeDisabled();
   await expect(prep).toContainText(`破境丹 +${fmtPercent(plan.pillBonus)}`);
   const demon=prep.getByRole('button',{name:'多服一颗心魔丹',exact:true});
   for(let i=0;i<demons;i++) await demon.click();
   await expect(prep.getByRole('region',{name:'心魔试炼准备'})).toContainText('强度 70%');
  } else {
   await expect(more).toBeDisabled();
   await expect(prep).toContainText(`纳戒中没有${pillName}`);
  }
  await expect(prep.locator('.tribulation-chance strong')).toHaveText(fmtPercent(plan.successRate));
  // 弹窗在 800px 高视口内需滚动，按钮须可滚动到达。
  await prep.getByRole('button',{name:'再想想'}).scrollIntoViewIfNeeded();
  await expect(prep.getByRole('button',{name:'再想想'})).toBeInViewport();
  await page.screenshot({path:`${out}/${gate}-${width}-${dark?'dark':'light'}-prepare.png`,animations:'disabled'});
  await expect(prep.getByRole('button',{name:'确认渡劫',exact:true})).toBeEnabled();
  await prep.getByRole('button',{name:'确认渡劫',exact:true}).click();
  if(demons) {
   // 大境界先放心魔试炼战报；看完（或跳过）再引天雷。
   const demonReport=page.getByRole('dialog',{name:'心魔试炼',exact:true});
   await expect(demonReport).toBeVisible();
   await demonReport.getByRole('button',{name:'跳过直达结算',exact:true}).click();
   await demonReport.getByRole('button',{name:'关闭',exact:true}).click();
  }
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
  if(success&&gate==='realm'){
   const arrival=page.getByRole('dialog',{name:'大道新境'});
   await expect(arrival).toContainText('600');
   await expect(arrival).toContainText('天川拍卖会');
   await arrival.locator('img.arrival-art').evaluate(node=>(node as HTMLImageElement).decode());
   await page.screenshot({path:test.info().outputPath('arrival.png')});
   await arrival.getByRole('button',{name:'继续修行'}).click();
  }
  if(!success) {
   const action=page.getByRole('region',{name:'修炼操作'});
   // 练气一层处于入门引导（择宗问道），只提示「天劫余威未散」；其余关卡显示虚弱倒计时。
   const weak=/虚弱调息中|天劫余威未散/;
   await expect(action).toContainText(weak);
   if(gate!=='layer') await expect(action.getByRole('button',{name:'调息之中',exact:true})).toBeDisabled();
   await page.reload({waitUntil:'networkidle'});await page.clock.runFor(300);
   await expect(action).toContainText(weak);
  }
  const saved=await storePlayer(page);
  expect(saved.inventory.filter((i:{itemId:string})=>i.itemId===pillId)).toEqual([]);
  expect(saved.realm).toMatchObject(success?plan.target:{realmId:'qi',periodIndex:player.realm.periodIndex,layer:player.realm.layer});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);
 });
}

test('满成功率直接渡劫，下一层有风险时先选丹',async({page})=>{
 const mod=await import('@xianxia/shared');const g=('default'in mod?mod.default:mod) as typeof mod;
 const now=1800000000000;
 await page.clock.install({time:now});await page.clock.pauseAt(new Date(now));
 const p=g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true));
 p.realm={realmId:'qi',periodIndex:0,layer:1,cultivationMicro:'0'};p.qiV2!.rootTested=true;p.mapProgress.lessons=[...g.GUIDE_MODULES];
 p.breakthroughFailCount=1;
 const plan=g.getTribulationPlan(p)!;
 expect(plan.successRate).toBe(1);
 p.realm.cultivationMicro=p.cultivationV3!.ledger.openingMicro=(BigInt(plan.costMicro)*10n).toString();
 await enterWithPlayer(page,p);await page.clock.runFor(300);
 await page.getByRole('region',{name:'修炼操作'}).getByRole('button',{name:/^渡劫/}).click();
 const storm=page.getByRole('dialog',{name:'渡劫天雷',exact:true});
 await expect(storm).toBeVisible();
 await expect(page.getByRole('button',{name:'确认渡劫'})).toHaveCount(0);
 await page.clock.runFor(4000);await page.clock.runFor(950);
 await page.getByRole('button',{name:'继续突破'}).click();
 // 历劫底蕴已用掉，下一层不再必成，须回到渡劫准备。
 const prep=page.getByRole('dialog',{name:/渡劫准备/});
 await expect(prep).toBeVisible();
 await expect(prep.getByRole('group',{name:/^服用/})).toBeVisible();
 await expect(storm).toBeHidden();
});
