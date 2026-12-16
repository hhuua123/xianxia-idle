import { enterWithPlayer, storePlayer } from './accountHelpers';
import {test,expect,type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type {PlayerState} from '@xianxia/shared';
import {navigateTo,toggleTheme,inspectAtlasNode} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
const key={keyLow:12,keyHigh:34};
function player(floors=5){
 let p=g.createInitialPlayerState();p.realm.realmId='jindan';p.realm.layer=10;p.lifespan.base=420;
 p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);
 p=g.enableManualTribulation(g.migrateQiEconomyV2(p,2,true));
 p.qiV2!.rootTested=true;p.mapProgress.lessons=[...g.GUIDE_MODULES];
 p=g.applyDailyStaminaReset(p,g.getMapDayKey(Math.floor(Date.now()/1000)));
 for(const slot of g.EQUIPMENT_SLOT_IDS){p=g.addItem(p,`starter_3_${slot}`).nextState;p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;}
 p=g.addItem(p,'tower_token',18).nextState;
 for(let floor=1;floor<=floors;floor++){const r=g.challengeXuanlu(p,floor,floor,key);if(!r.ok||!r.detail.won)throw new Error('invalid fixture');p=r.nextState;}
 return p;
}
async function open(page:Page,p:PlayerState,dark=false){
 await enterWithPlayer(page, p);if(dark)await toggleTheme(page);await navigateTo(page,'大地图');await inspectAtlasNode(page,'玄炉秘境');await page.getByRole('button',{name:'进入玄炉秘境',exact:true}).click();
 await expect(page.getByRole('main',{name:'玄炉秘境',exact:true})).toBeVisible();
}
async function saved(page:Page):Promise<PlayerState>{return storePlayer(page);}
for(const [width,height] of [[375,900],[375,667],[1280,720],[1280,900],[1536,1024]])for(const dark of [false,true])test(`玄炉界面与弹窗扫荡 ${width}x${height} ${dark}`,async({page},info)=>{
 await page.setViewportSize({width,height});await open(page,player(),dark);
 const screen=page.getByRole('main',{name:'玄炉秘境',exact:true});
 await expect(screen.getByRole('navigation',{name:'选择玄炉层数'}).getByRole('button')).toHaveCount(12);
 if(width===375)await screen.getByRole('button',{name:/第 6 层.*掉落/}).click();
 const detail=width===375?page.getByRole('dialog',{name:'守关者与掉落'}):screen;
 await expect(detail.getByRole('heading',{name:'第6层 · 镇炉石傀',exact:true})).toBeVisible();
 await expect(detail.locator('.xuanlu-core-drops li')).toHaveCount(6);
 expect(await detail.locator('.xuanlu-core-drops li').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(16);
 if(width===375)await page.keyboard.press('Escape');
 await expect(screen.locator('.xuanlu-token')).toContainText('18');
 await expect(screen.getByText(/十二重试炼|炼器材料秘境|每层独立随机掉落|本次扫荡/)).toHaveCount(0);
 await expect(screen.getByRole('combobox')).toHaveCount(0);
 expect(await screen.locator('h1').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(26);
 expect(await screen.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 const bad=await screen.locator('img').evaluateAll(images=>images.filter(img=>!(img as HTMLImageElement).complete||!(img as HTMLImageElement).naturalWidth).map(img=>(img as HTMLImageElement).src));expect(bad).toEqual([]);
 await expect(page.locator('.action-notice-stack .is-action-notice')).toHaveCount(0);
 if(width>=1280){
  for(const selector of ['.xuanlu-core-drops','.xuanlu-basic-drops','.xuanlu-sweep-action','.xuanlu-challenge']){
   const b=await screen.locator(selector).boundingBox();expect(b!.y+b!.height).toBeLessThanOrEqual(height);expect(b!.y).toBeGreaterThanOrEqual(0);
  }
 }
 await page.screenshot({path:info.outputPath(`xuanlu-${width}x${height}-${dark}.png`),fullPage:true});
 const before=await saved(page);await screen.getByRole('button',{name:'扫荡已通关层',exact:true}).scrollIntoViewIfNeeded();
 if(width===375)await page.screenshot({path:info.outputPath(`xuanlu-${width}x${height}-${dark}-actions.png`)});
 await screen.getByRole('button',{name:'扫荡已通关层',exact:true}).click();
 const confirm=page.getByRole('dialog',{name:'确认玄炉扫荡',exact:true});await expect(confirm).toContainText('今日唯一一次扫荡机会');
 await expect(confirm.getByLabel('扫荡目标层数')).toHaveText('第 5 层');
 await expect(confirm.getByRole('button',{name:'增加扫荡层数',exact:true})).toBeDisabled();
 if((width===375&&height===667)||(width===1280&&height===720))await page.screenshot({path:info.outputPath(`sweep-dialog-${width}x${height}-${dark}.png`)});
 await confirm.getByRole('button',{name:'减少扫荡层数',exact:true}).click();await expect(confirm.getByLabel('扫荡目标层数')).toHaveText('第 4 层');
 await confirm.getByRole('button',{name:'增加扫荡层数',exact:true}).click();await expect(confirm.getByLabel('扫荡目标层数')).toHaveText('第 5 层');
 await confirm.getByRole('button',{name:'减少扫荡层数',exact:true}).click();
 await page.keyboard.press('Escape');expect(g.countUnlockedItem(await saved(page),'tower_token')).toBe(18);
 await screen.getByRole('button',{name:'扫荡已通关层',exact:true}).click();await expect(confirm.getByLabel('扫荡目标层数')).toHaveText('第 5 层');await confirm.getByRole('button',{name:'确认扫荡',exact:true}).click();
 const loot=page.getByRole('dialog',{name:'玄炉扫荡收获',exact:true});await expect(loot).toBeVisible();await loot.getByRole('button',{name:'关闭',exact:true}).click();
 const after=await saved(page);expect(g.countUnlockedItem(after,'tower_token')).toBe(13);expect(after.stamina).toEqual(before.stamina);expect(g.getXuanluState(after).maxFloor).toBe(5);
 await expect(screen.getByRole('button',{name:'今日已扫荡',exact:true})).toBeDisabled();
 await page.reload();await navigateTo(page,'大地图');await inspectAtlasNode(page,'玄炉秘境');await page.getByRole('button',{name:'进入玄炉秘境',exact:true}).click();await expect(screen.getByRole('button',{name:'今日已扫荡',exact:true})).toBeDisabled();
});
test('令牌不足时仍默认最高层，弹窗可降至可负担层数；边界与实际扣令正确',async({page})=>{
 await page.setViewportSize({width:375,height:667});const p=player(5);p.inventory.find(i=>i.itemId==='tower_token')!.quantity=2;await open(page,p);
 const screen=page.getByRole('main',{name:'玄炉秘境',exact:true});await screen.getByRole('button',{name:'扫荡已通关层',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'确认玄炉扫荡',exact:true}),minus=dialog.getByRole('button',{name:'减少扫荡层数',exact:true}),plus=dialog.getByRole('button',{name:'增加扫荡层数',exact:true});
 await expect(dialog.getByLabel('扫荡目标层数')).toHaveText('第 5 层');await expect(dialog.getByRole('button',{name:'确认扫荡',exact:true})).toBeDisabled();
 for(let n=0;n<4;n++)await minus.click();await expect(dialog.getByLabel('扫荡目标层数')).toHaveText('第 1 层');await expect(minus).toBeDisabled();
 await plus.click();await expect(dialog.getByLabel('扫荡目标层数')).toHaveText('第 2 层');await expect(dialog.getByRole('button',{name:'确认扫荡',exact:true})).toBeEnabled();
 await dialog.getByRole('button',{name:'确认扫荡',exact:true}).click();await expect(page.getByRole('dialog',{name:'玄炉扫荡收获',exact:true})).toContainText('已扫荡 2 层');
 const after=await saved(page);expect(g.countUnlockedItem(after,'tower_token')).toBe(0);expect(g.getXuanluState(after).maxFloor).toBe(5);
});
test('玄炉真实挑战消耗精力，不消耗令牌；锁定和已通层不能重复挑战',async({page})=>{
 await page.setViewportSize({width:1280,height:900});await open(page,player(0));const before=await saved(page),screen=page.getByRole('main',{name:'玄炉秘境',exact:true});
 await screen.getByRole('button',{name:'挑战第1层',exact:true}).click();await expect(page.getByRole('dialog',{name:'玄炉守关战报',exact:true})).toBeVisible();
 const after=await saved(page);expect(g.getXuanluState(after).maxFloor).toBe(1);expect(after.stamina.current).toBe(before.stamina.current-1);expect(g.countUnlockedItem(after,'tower_token')).toBe(18);
 await page.getByRole('button',{name:'跳过直达结算',exact:true}).click();await page.getByRole('dialog',{name:'玄炉守关战报',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
 await screen.getByRole('button',{name:'第12层未解锁',exact:true}).click();await expect(screen.getByRole('button',{name:'请逐层挑战',exact:true})).toBeDisabled();
 await expect(screen.locator('.xuanlu-lore>span')).toHaveText('金丹中期');
 await screen.getByRole('button',{name:'第6层未解锁',exact:true}).click();await expect(screen.locator('.xuanlu-lore>span')).toHaveText('筑基中期');
 await screen.getByRole('button',{name:'第1层已通关',exact:true}).click();await expect(screen.getByRole('button',{name:'本层已通关',exact:true})).toBeDisabled();
});
test('炼气可查看玄炉行程，不能进场挑战或扫荡，旧档无玄炉进度',async({page})=>{
 const p=player(0);p.realm.realmId='qi';p.lifespan.base=130;
 await enterWithPlayer(page,p);await navigateTo(page,'大地图');await inspectAtlasNode(page,'玄炉秘境');
 const itinerary=page.getByRole('dialog',{name:'玄炉秘境 · 行程笺'});
 await expect(itinerary).toContainText('筑基初期开放');
 await itinerary.getByRole('button',{name:'进入玄炉秘境',exact:true}).click();
 await expect(itinerary).toBeVisible();
 await expect(page.getByRole('main',{name:'玄炉秘境',exact:true})).toHaveCount(0);
 expect((await saved(page)).trials.xuanlu).toBeUndefined();
});
