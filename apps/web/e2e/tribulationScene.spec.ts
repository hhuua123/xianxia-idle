import { enterWithPlayer, storePlayer } from './accountHelpers';
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { TRIBULATION_ROUND_MS, TRIBULATION_CHARGE_MS } from '../src/components/game/tribulationRitual';
const out='/private/tmp/tribulation-scene';
mkdirSync(out,{recursive:true});
for(const [width,height] of [[375,667],[390,844],[1280,720],[1440,900]]) for(const dark of [false,true]) {
  test(`三态实景 ${width}x${height} ${dark?'dark':'light'}`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.clock.install();
    await page.clock.pauseAt(new Date());
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    const requests:string[]=[];
    page.on('request',r=>{if(r.url().includes('/api/')) requests.push(r.url());});
    await page.goto('/?tribulationPreview=1',{waitUntil:'networkidle'});
    await page.clock.runFor(400);
    await page.getByRole('button',{name:'重播',exact:true}).click();
    await expect(page.getByText('叩玄初雷',{exact:true})).toBeVisible();
    if(dark) await page.getByRole('button',{name:'深色',exact:true}).click();
    const baseline=await page.evaluate(()=>JSON.stringify(localStorage));
    await page.clock.runFor(1300);
    await expect(page.locator('.tribulation-marks .is-lit')).toHaveCount(1);
    await page.screenshot({animations:'disabled',path:`${out}/${width}-${height}-${dark?'dark':'light'}-process.png`});
    await page.clock.runFor(16700);
  // React commits the final strike before scheduling its visual tail.
  await page.clock.runFor(900);
    await expect(page.getByRole('heading',{name:'渡劫成道'})).toBeVisible();
    await expect(page.getByRole('button',{name:'稳固道心'})).toBeInViewport();
    await expect(page.locator('.tribulation-content')).toContainText('本命法宝温养');
    await page.screenshot({animations:'disabled',path:`${out}/${width}-${height}-${dark?'dark':'light'}-success.png`});
    await page.getByRole('button',{name:'受挫',exact:true}).click();
    await page.clock.runFor(18000);
  // React commits the final strike before scheduling its visual tail.
  await page.clock.runFor(900);
    await expect(page.getByRole('heading',{name:'渡劫受挫 · 道体受损'})).toBeVisible();
    await expect(page.getByRole('button',{name:'静心疗伤'})).toBeInViewport();
    await page.screenshot({animations:'disabled',path:`${out}/${width}-${height}-${dark?'dark':'light'}-fail.png`});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(await page.evaluate(()=>JSON.stringify(localStorage))).toBe(baseline);
    expect(errors).toEqual([]);expect(requests).toEqual([]);
    expect(await page.locator('.tribulation-painting img').evaluateAll(imgs=>imgs.every(i=>(i as HTMLImageElement).naturalWidth>0))).toBe(true);
  });
}
test('等待回执、低动效与重播计时隔离',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.install();await page.clock.pauseAt(new Date());
  await page.goto('/?tribulationPreview=1',{waitUntil:'networkidle'});
    await page.clock.runFor(400);
    await page.getByRole('button',{name:'重播',exact:true}).click();
  await page.getByRole('button',{name:'等待回执'}).click();
  await page.clock.runFor(18000);
  // React commits the final strike before scheduling its visual tail.
  await page.clock.runFor(900);
  await expect(page.getByText('凝神聚气…')).toBeVisible();
  await expect(page.getByRole('button',{name:'返回大厅'})).toHaveCount(0);
  await expect(page.locator('.tribulation-strike')).toHaveCSS('display','none');
  await page.clock.runFor(9400);
  await expect(page.getByRole('button',{name:'返回大厅'})).toBeVisible();
  await page.getByRole('button',{name:'成道',exact:true}).click();
  await page.clock.runFor(1000);
  await page.getByRole('button',{name:'受挫',exact:true}).click();
  await page.clock.runFor(TRIBULATION_ROUND_MS/2);
  await expect(page.getByRole('heading',{name:'叩玄初雷'})).toBeVisible();
  await page.clock.runFor(18000);
  // React commits the final strike before scheduling its visual tail.
  await page.clock.runFor(900);
  await expect(page.getByRole('heading',{name:'渡劫受挫 · 道体受损'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'渡劫成道'})).toHaveCount(0);
});
test('真实游戏演出：迟回执不伪造成败，超时返回',async({page})=>{
  await page.clock.install();await page.clock.pauseAt(new Date());
  // 云端版须先建号登录才进得了大厅。
  await enterWithPlayer(page);
  await page.clock.runFor(400);
  await expect(page.locator('.lobby-v2')).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event('xianxia-tribulation-process')));
  const dialog=page.getByRole('dialog',{name:'渡劫天雷',exact:true});
  await expect(dialog).toBeVisible();
  await page.clock.runFor(6000);await page.clock.runFor(900);
  await expect(dialog).toContainText('凝神聚气…');
  await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
  await page.clock.runFor(9400);
  await dialog.getByRole('button',{name:'返回大厅'}).click();
  await expect(dialog).not.toBeVisible();
});
for (const success of [true,false]) test(`真实渡劫结算与演出 ${success?'成功':'失败'}`,async({page})=>{
  const module=await import('@xianxia/shared');
  const g=('default' in module?module.default:module) as typeof module;
  const stamp=1800000000000;
  await page.clock.install({time:stamp});await page.clock.pauseAt(new Date(stamp+100));
  let player=g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp),stamp,true));
  player.qiV2!.rootTested=true;
  player.mapProgress.lessons=[...g.GUIDE_MODULES];
  player.realm={realmId:'qi',periodIndex:2,layer:10,cultivationMicro:'0'};
  const cost=BigInt(g.getCultivationLayer(player.realm,2).nextCostPoints!)*BigInt(g.CULTIVATION_MICROS_PER_POINT);
  player.realm.cultivationMicro=(cost*12n/10n).toString();player.cultivationV3!.ledger.openingMicro=player.realm.cultivationMicro;player.lifespan.base=130;
  // 大境界须先胜心魔：带 10 颗心魔丹全部服下；预置按真实心魔战与雷劫整体判定成败。
  const demonPillId=g.getTribulationPlan(player)!.demonPillId!;
  player=g.addItem(player,demonPillId,10).nextState;
  const plan=g.getTribulationPlan(player,0,10)!;
  await enterWithPlayer(page, player, [{rate:plan.successRate,success,tribulation:{pillCount:0,demonPillCount:10}}]);
  await page.clock.runFor(400);
  const action=page.getByRole('region',{name:'修炼操作'});
  await expect(action).toContainText(`${plan.thunderCount}道天雷`);
  await action.getByRole('button',{name:/^渡劫/}).click();
  const prep=page.getByRole('dialog',{name:/渡劫准备/});
  for(let i=0;i<10;i++) await prep.getByRole('button',{name:'多服一颗心魔丹',exact:true}).click();
  const submit = prep.getByRole('button',{name:'确认渡劫',exact:true});
  await expect(submit).toBeDisabled();
  await expect(submit).toContainText('3 秒');
  for (let i = 0; i < 3; i++) await page.clock.runFor(1000);
  await expect(submit).toBeEnabled();
  await prep.getByRole('button',{name:'确认渡劫',exact:true}).click();
  const demon=page.getByRole('dialog',{name:'心魔试炼',exact:true});
  await expect(demon).toBeVisible();
  await demon.getByRole('button',{name:'跳过直达结算',exact:true}).click();
  await demon.getByRole('button',{name:'关闭',exact:true}).click();
  const process=page.getByRole('dialog',{name:'渡劫天雷',exact:true});
  await expect(process).toBeVisible();
  await page.clock.runFor(TRIBULATION_ROUND_MS+TRIBULATION_CHARGE_MS);await expect(process).toBeVisible();
  await expect(process.locator('.tribulation-marks .is-lit')).toHaveCount(2);
  await page.clock.runFor(plan.thunderCount*TRIBULATION_ROUND_MS);
  // React commits the final strike before scheduling its visual tail.
  await page.clock.runFor(900);
  const result=page.getByRole('dialog',{name:success?'境界晋升':'渡劫受挫',exact:true});
  await expect(result).toBeVisible();
  await result.getByRole('button',{name:success?'稳固道心':'静心疗伤'}).click();
  await expect(result).not.toBeVisible();
  const saved=await storePlayer(page);
  expect(saved.realm.realmId).toBe(success?'foundation':'qi');
  expect(saved.injury.active).toBe(false);
  expect(saved.tribulation!.weaknessRemainingMs>0).toBe(!success);
});

test('预览三六九雷切换：真实节点、雷数与重播隔离',async({page})=>{
 await page.setViewportSize({width:375,height:812});
 await page.clock.install();await page.clock.pauseAt(new Date());
 await page.goto('/?tribulationPreview=1&thunder=3',{waitUntil:'networkidle'});
 await page.clock.runFor(400);
 const baseline=await page.evaluate(()=>JSON.stringify(localStorage));
 for(const [label,count,source] of [['三雷 · 晋层',3,'练气前期一层'],['六雷 · 破境',6,'练气前期十层'],['九雷 · 渡劫',9,'练气后期十层']] as const) {
  await page.getByRole('button',{name:label,exact:true}).click();
  await expect(page.locator('.tribulation-marks > span')).toHaveCount(count);
  await expect(page.locator('.tribulation-process-path')).toContainText(source);
  await expect(page.locator('.tribulation-marks .is-lit')).toHaveCount(0);
  await page.clock.runFor(1300);
  await expect(page.locator('.tribulation-marks .is-lit')).toHaveCount(1);
 }
 await page.getByRole('button',{name:'三雷 · 晋层',exact:true}).click();
 await page.clock.runFor(6000);await page.clock.runFor(900);
 await expect(page.getByRole('heading',{name:'破境成功',exact:true})).toBeVisible();
 await page.clock.runFor(10000);
 await expect(page.getByRole('heading',{name:'渡劫成道',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.stringify(localStorage))).toBe(baseline);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
 test(`逐雷名号与一秒节拍 ${reducedMotion}`,async({page})=>{
  await page.setViewportSize({width:1280,height:800});
  await page.emulateMedia({reducedMotion});
  await page.clock.install();await page.clock.pauseAt(new Date());
  await page.goto('/?tribulationPreview=1&thunder=9',{waitUntil:'networkidle'});
  await page.clock.runFor(400);
  await page.getByRole('button',{name:'重播',exact:true}).click();
  const names=['叩玄初雷','洗髓青雷','淬骨罡雷','照心赤雷','破妄紫雷','归元真雷','太虚寂雷','阴阳劫雷','九霄问道雷'];
  const descriptions=new Set<string>();
  for(let i=0;i<names.length;i++) {
   const verse=page.locator('.tribulation-verse');
   await expect(verse.getByRole('heading',{name:names[i],exact:true})).toBeVisible();
   await expect(verse).toHaveAttribute('data-phase','gathering');
   await expect(page.locator('.tribulation-marks .is-lit')).toHaveCount(i);
   const lore=await verse.locator('.tribulation-lore').innerText();
   expect(lore.length).toBeGreaterThan(30);descriptions.add(lore);
   await expect(verse.locator('.tribulation-lore')).toBeInViewport();
   await page.clock.runFor(TRIBULATION_CHARGE_MS-1);
   await expect(page.locator('.tribulation-marks .is-lit')).toHaveCount(i);
   await page.clock.runFor(1);
   await expect(page.locator('.tribulation-marks .is-lit')).toHaveCount(i+1);
   await expect(verse).toHaveAttribute('data-phase','echo');
   await page.clock.runFor(TRIBULATION_ROUND_MS-TRIBULATION_CHARGE_MS-1);
   await expect(verse.getByRole('heading',{name:names[i],exact:true})).toBeVisible();
   await expect(page.getByRole('heading',{name:'渡劫成道',exact:true})).toHaveCount(0);
   await page.clock.runFor(1);
  }
  expect(descriptions.size).toBe(9);
  await expect(page.getByRole('heading',{name:'渡劫成道',exact:true})).toBeVisible();
 });
}
