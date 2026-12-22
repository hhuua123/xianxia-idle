import { enterWithPlayer } from './accountHelpers';
import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
const rooms=[['qi',null,null],['foundation','基础闭关','九个月'],['jindan','中级闭关','一年'],['yuanying','高级闭关','一年三个月']] as const;
for(const [realm,name,duration] of rooms)for(const width of [375,1280])for(const dark of [false,true])test(`练功房单屏 ${realm} ${width} ${dark}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId=realm;p.lifespan.base=g.getRealmConfig(realm).baseLifespan;p=g.joinSect(p,'qingyun').nextState;p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1));
 p.mapProgress.lessons=[...g.GUIDE_MODULES];
 const plan=g.getSectRetreatPlan(p);
 await page.setViewportSize({width,height:width===375?600:720});await enterWithPlayer(page, p);if(dark)await toggleTheme(page);await navigateTo(page,'宗门');
 const common=()=>page.locator('.sect-manor').evaluate(el=>({
   rows:['.sect-manor-banner','.sect-duty-strip','.sect-manor-buildings'].map(selector=>{const box=el.querySelector(selector)!.getBoundingClientRect();return {y:box.y,height:box.height};}),
   gap:getComputedStyle(el).rowGap,
 }));
 const expectedCommon=await common();
 if(realm==='foundation'){
  for(const building of g.SECT_CONFIG.buildings){await page.getByRole('button',{name:building.name,exact:true}).click();expect(await common()).toEqual(expectedCommon);}
 }
 await page.getByRole('button',{name:'练功房',exact:true}).click();expect(await common()).toEqual(expectedCommon);const room=page.getByRole('region',{name:'宗门闭关',exact:true});const main=page.locator('.sect-manor.sect-practice');
 await expect(page.getByRole('button',{name:/聆听|宗门闭关/})).toHaveCount(0);await expect(room).not.toContainText(/小时|分钟/);
 await expect(main).toBeInViewport({ratio:1});await expect(room.getByRole('button',{name:'确认闭关',exact:true})).toBeInViewport({ratio:1});
 const checkOverflow=async()=>{expect(await main.evaluate(el=>({x:el.scrollWidth-el.clientWidth,y:el.scrollHeight-el.clientHeight}))).toEqual({x:0,y:0});expect(await room.evaluate(el=>({x:el.scrollWidth-el.clientWidth,y:el.scrollHeight-el.clientHeight}))).toEqual({x:0,y:0});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);};
 await page.screenshot({path:`/private/tmp/retreat-embedded-${realm}-${width}-${dark}.png`});await checkOverflow();
 if(name){await expect(room.getByRole('heading',{name,exact:true})).toBeVisible();await expect(room.locator('.retreat-plan')).toContainText(`${duration}修为`);await expect(room.locator('.retreat-plan')).toHaveCount(1);for(const [,other] of rooms)if(other&&other!==name)await expect(room).not.toContainText(other);
 await page.screenshot({path:`/private/tmp/retreat-single-${realm}-${width}-${dark}.png`});
 await room.getByRole('button',{name:'确认闭关',exact:true}).click();await expect(room.locator('.retreat-countdown')).toBeInViewport({ratio:1});await expect(room.getByRole('button',{name:'闭关中…'})).toBeDisabled();
 const result=page.getByRole('dialog',{name:'闭关圆满',exact:true});await expect(result).toBeVisible();await expect(result).toContainText(name);await expect(result).toContainText((BigInt(plan.gainMicro)/BigInt(g.CULTIVATION_MICROS_PER_POINT)).toLocaleString('zh-CN'));await result.getByRole('button',{name:'关闭',exact:true}).click();await expect(room.getByRole('button',{name:'今日已闭关',exact:true})).toBeDisabled();await expect(room.getByRole('button',{name:'今日已闭关',exact:true})).toBeInViewport({ratio:1});await checkOverflow();
 }else{await expect(room).toContainText('筑基后可入室闭关');await expect(room.locator('.retreat-plan')).toHaveCount(0);await expect(room.getByRole('button',{name:'确认闭关',exact:true})).toBeDisabled();await page.screenshot({path:`/private/tmp/retreat-single-${realm}-${width}-${dark}.png`});}
 await expect(page.getByRole('button',{name:'练功房',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'返回宗门',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'宗门大殿',exact:true}).click();
});

for(const width of [375,1280])test(`深度闭关逐层结算、关窗与云端恢复 ${width}`,async({page})=>{
  let p=g.createInitialPlayerState();
  p.realm.realmId='jindan';
  p.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  p=g.joinSect(p,'qingyun').nextState;
  p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1));
  p.mapProgress.lessons=[...g.GUIDE_MODULES];
  await page.setViewportSize({width,height:width===375?667:720});
  await enterWithPlayer(page,p);
  const press=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  const open=async()=>{
    await navigateTo(page,'宗门');
    await press('练功房');
    await press('深度闭关');
  };
  await open();
  const panel=page.getByRole('dialog',{name:'深度闭关'});
  for(const [i,percent] of [100,130,160].entries()){
    const row=panel.getByRole('listitem').nth(i);
    await expect(row).toContainText(percent+'%');
    await expect(row).toContainText('+'+(i+1)+' 小时');
  }
  await expect(panel.getByRole('button',{name:'挑战第一层'})).toBeInViewport({ratio:1});
  await page.screenshot({path:`/private/tmp/xx-deep-rooms-${width}.png`});
  await press('挑战第一层');
  const report=page.getByRole('dialog',{name:'心障试炼'});
  await expect(report).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeVisible();
  const result=panel.getByRole('status');
  await expect(result).toContainText(/已破第一层|今日已结束/);
  const text=await result.textContent();
  await expect(panel.getByRole('button',{name:'挑战第一层'})).toHaveCount(0);
  await press('回看战报');
  await expect(report).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'确认闭关'})).toBeEnabled();
  await page.reload();
  await expect(page.getByLabel('云山大厅')).toBeVisible();
  await open();
  await expect(result).toHaveText(text!);
  await expect(panel.getByRole('button',{name:'挑战第一层'})).toHaveCount(0);
});
