import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const [width,height] of [[375,600],[375,667],[1280,720],[1440,900]])for(const dark of [false,true])for(const supplied of [false,true]) {
 test(`渡劫准备单屏 ${width}x${height} ${dark?'dark':'light'} ${supplied?'有丹':'无丹'}`,async({page})=>{
  const now=Date.now();let p=g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true));
  p.realm={realmId:'qi',periodIndex:2,layer:10,cultivationMicro:'0'};p.lifespan.base=130;p.qiV2!.rootTested=true;
  if(supplied){p=g.addItem(p,'pojing_pill_2',10).nextState;p=g.addItem(p,'alchemy_foundation_demon',10).nextState;}
  const plan=g.getTribulationPlan(p)!;p.realm.cultivationMicro=(BigInt(plan.costMicro)*2n).toString();p.cultivationV3!.ledger.openingMicro=p.realm.cultivationMicro;
  await page.addInitScript(player=>localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:9,revision:1,player,devNonce:1,pendingMs:0,savedAtMs:Date.now()})),p);
  await page.setViewportSize({width,height});await page.goto('/');if(dark)await toggleTheme(page);
  await page.getByRole('button',{name:/^渡劫破关$/}).click();const dialog=page.getByRole('dialog',{name:'渡劫准备 · 练气',exact:true});await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button',{name:'确认渡劫',exact:true})).toBeInViewport({ratio:1});await expect(dialog.getByRole('button',{name:'再想想',exact:true})).toBeInViewport({ratio:1});
  const geometry=await dialog.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,overflowX:el.scrollWidth-el.clientWidth,overflowY:el.scrollHeight-el.clientHeight};});
  expect(geometry.x).toBeGreaterThanOrEqual(0);expect(geometry.y).toBeGreaterThanOrEqual(0);expect(geometry.right).toBeLessThanOrEqual(width);expect(geometry.bottom).toBeLessThanOrEqual(height);expect(geometry.overflowX).toBeLessThanOrEqual(1);expect(geometry.overflowY).toBeLessThanOrEqual(1);
  const demon=dialog.getByRole('region',{name:'心魔试炼准备'});await expect(demon).toContainText('确认投入的丹药不退还');const heading=await demon.getByRole('heading',{name:'心魔试炼',exact:true}).boundingBox();expect(heading!.height).toBeLessThan(30);
  if(supplied){await demon.getByRole('button',{name:'多服一颗心魔丹',exact:true}).click();await expect(demon).toContainText('强度 115%');await demon.getByRole('button',{name:'少服一颗心魔丹',exact:true}).click();}
  else await expect(demon.getByRole('button',{name:'多服一颗心魔丹',exact:true})).toBeDisabled();
  await page.screenshot({path:`/private/tmp/tribulation-preparation-${width}-${height}-${dark}-${supplied}.png`,fullPage:true});await dialog.getByRole('button',{name:'再想想',exact:true}).click();await expect(dialog).not.toBeVisible();
 });
}
