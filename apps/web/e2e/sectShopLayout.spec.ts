import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
test.use({actionTimeout:10000});
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const viewport of [{width:375,height:900},{width:768,height:600},{width:1280,height:720},{width:1440,height:900}])for(const dark of [false,true])test(`炼器商店商品不被返回按钮遮挡 ${viewport.width}x${viewport.height} ${dark}`,async({page})=>{
 test.setTimeout(30000);
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1));p.resources.spiritStone=g.unitsToMicros(100000);
 await page.addInitScript(player=>{if(localStorage.getItem('shop-layout-seeded'))return;localStorage.setItem('shop-layout-seeded','yes');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:8,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);
 await page.setViewportSize(viewport);await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');
 await page.getByRole('button',{name:'炼器房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'炼器物资',exact:true}).click();
 const shop=page.locator('.sect-conversation-shop'),merchant=shop.getByRole('region',{name:'器鼎购置',exact:true});
 const buy=merchant.getByRole('button',{name:'购入炉鼎',exact:true}),back=shop.getByRole('button',{name:'返回会面',exact:true});
 await buy.scrollIntoViewIfNeeded();await expect(buy).toBeInViewport();
 const card=await merchant.locator('article').boundingBox(),footer=await shop.locator('.sect-conversation-actions').boundingBox();
 expect(card).not.toBeNull();expect(footer).not.toBeNull();expect(card!.y+card!.height).toBeLessThanOrEqual(footer!.y+1);
 for(const target of [buy,merchant.locator('article>img')]){
  const box=await target.boundingBox();expect(box).not.toBeNull();expect(box!.y+box!.height).toBeLessThanOrEqual(footer!.y+1);
 }
 const buyVisible=await buy.evaluate(button=>{const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!hit&&button.contains(hit);});expect(buyVisible).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(viewport.width);
 await page.screenshot({path:`/private/tmp/sect-shop-layout-${viewport.width}-${viewport.height}-${dark}.png`});
 await buy.click();const confirm=page.getByRole('dialog',{name:'确认购买',exact:true});await expect(confirm).toBeVisible();await page.keyboard.press('Escape');await expect(confirm).toBeHidden();
 await back.scrollIntoViewIfNeeded();await back.click();await expect(shop).toHaveCount(0);await expect(page.getByRole('button',{name:'炼器物资',exact:true})).toBeVisible();
});
