import { test, expect } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
const saved=(page:import('@playwright/test').Page)=>page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player as sharedModule.PlayerState);
function player(realm:sharedModule.RealmId='foundation') {
 let p=g.createInitialPlayerState();p.realm.realmId=realm;p.lifespan.base=g.getRealmConfig(realm).baseLifespan;
 p=g.joinSect(p,'qingyun').nextState;p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1));
 p.resources.spiritStone=g.unitsToMicros(100000);p.sect.contribution=10000;p.sect.rank=2;
 p.spiritRoots.stages.fire=realm==='qi'?6:16;
 for(const [id,n] of [['pojing_pill_2',3],['lingcao_2',30],['jingpo_2',10],['yaogu_2',20],['yaodan_2',4],['yaorou_2',30],['retreat_1h',2]] as const)p=g.addItem(p,id,n).nextState;
 return p;
}
async function seed(page:import('@playwright/test').Page,p:sharedModule.PlayerState) {
 await page.addInitScript(initial=>{if(localStorage.getItem('sect-v2-seeded'))return;localStorage.setItem('sect-v2-seeded','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:8,player:initial,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);
}
for(const width of [375,1280])for(const dark of [false,true])test(`宗门交付、境界差事、每日闭关与贡献装备 ${width} ${dark}`,async({page})=>{
 const p=player();await seed(page,p);await page.setViewportSize({width,height:1000});await page.goto('/');if(dark)await toggleTheme(page);
 await navigateTo(page,'宗门');
 await page.locator('.sect-manor-people button').filter({hasText:g.getSectConfig('qingyun')!.buildingNpcs.hall.find(n=>n.id==='steward')!.name}).click();
 await expect(page.getByRole('button',{name:'灵材捐献',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'今日悬赏',exact:true}).click();
 const board=page.getByRole('region',{name:'悬赏交付',exact:true});await expect(board.locator('.sect-delivery')).toHaveCount(6);
 await expect(board).toContainText('筑基');await expect(board).not.toContainText('练气品阶');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 if(width===1280)expect(await board.locator('.sect-delivery-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(3);
 await page.screenshot({path:`/private/tmp/sect-v2-bounty-${width}-${dark?'dark':'light'}.png`,fullPage:true});
 await board.getByRole('button',{name:'交付丹堂济急·筑基',exact:true}).click();await page.getByRole('dialog',{name:'确认悬赏交付'}).getByRole('button',{name:'确认交付',exact:true}).click();
 expect((await saved(page)).sect.contribution).toBe(p.sect.contribution+150);
 await expect(board.getByRole('button',{name:'交付丹堂济急·筑基',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'宗门差事',exact:true}).click();const choices=page.getByRole('group',{name:'选择宗门差事'});await expect(choices.getByRole('button')).toHaveCount(6);await expect(choices).toContainText('云台巡检');await expect(choices).not.toContainText('太清守阙');
 await choices.getByRole('button').filter({hasText:'地火司炉'}).click();await page.getByRole('button',{name:'开始差事',exact:true}).click();expect((await saved(page)).sect.activeDuty?.dutyId).toBe('foundation_fire');
 await page.screenshot({path:`/private/tmp/sect-v2-duties-${width}-${dark?'dark':'light'}.png`,fullPage:true});
 await page.getByRole('button',{name:'练功房',exact:true}).click();const room=page.getByRole('region',{name:'宗门闭关',exact:true});await expect(room).toContainText('九个月修为');await room.getByRole('button',{name:'确认闭关',exact:true}).click();await expect(page.getByRole('dialog',{name:'闭关圆满',exact:true})).toBeVisible();await page.getByRole('dialog',{name:'闭关圆满',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await expect(room.getByRole('button',{name:'今日已闭关',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'宗门坊市',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'购买物资',exact:true}).click();
 const market=page.getByRole('region',{name:'宗门坊市货架'});await market.getByRole('button',{name:'筑基',exact:true}).click();await market.getByRole('navigation',{name:'坊市品类'}).getByRole('button',{name:'装备',exact:true}).click();await expect(market.locator('.market-goods-grid article')).toHaveCount(6);await expect(market.locator('.market-goods-grid')).toContainText('贡献');await expect(market).not.toContainText('素制头冠');
 const name=g.getItemConfig('commerce_foundation_weapon')!.name;await market.getByRole('button',{name:`购买${name}`,exact:true}).click();const before=await saved(page);await page.getByRole('dialog',{name:'确认兑换'}).getByRole('button',{name:'确认购入',exact:true}).click();const after=await saved(page);expect(after.sect.contribution).toBe(before.sect.contribution-600);expect(after.resources.spiritStone).toBe(before.resources.spiritStone);
 await expect(page.locator('.floating-text')).toHaveCount(0,{timeout:8000});await page.screenshot({path:`/private/tmp/sect-v2-market-${width}-${dark?'dark':'light'}.png`,fullPage:true});
 await page.reload();await navigateTo(page,'宗门');expect((await saved(page)).sect.retreatDay).toBe(after.sect.retreatDay);
});
for(const width of [375,1280])test(`长老破境丹、炼丹炉与炼器鼎商店 ${width}`,async({page})=>{
 const p=player();await seed(page,p);await page.setViewportSize({width,height:1000});await page.goto('/');await navigateTo(page,'宗门');
 await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();
 const direct=page.getByRole('region',{name:'长老直售',exact:true});await expect(direct).toContainText('一品破境丹');await expect(direct).toContainText('青阳炼丹炉');await direct.getByRole('button',{name:'购入炉鼎',exact:true}).click();await page.getByRole('dialog',{name:'确认购买',exact:true}).getByRole('button',{name:'确认购买',exact:true}).click();await expect(direct.getByRole('button',{name:'已持有',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'购买丹药',exact:true}).click();await expect(page.locator('.alchemy-shop-list')).toContainText('筑基破境丹');
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'炼器房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'炼器物资',exact:true}).click();const materialShop=page.getByRole('region',{name:'炼器材料与洗练石',exact:true});await materialShop.getByRole('button',{name:'购买太白剑髓',exact:true}).click();const daily=page.getByRole('dialog',{name:'购买每日物资',exact:true});await daily.getByLabel('数量',{exact:true}).fill('3');await daily.getByRole('button',{name:'确认购买',exact:true}).click();await expect(daily).toBeHidden();await expect(materialShop.getByRole('button',{name:'购买太白剑髓',exact:true})).toBeDisabled();expect(g.countUnlockedItem(await saved(page),'forge_weapon_core')).toBe(3);await materialShop.getByRole('button',{name:'购买洗练石',exact:true}).click();await daily.getByRole('button',{name:'确认购买',exact:true}).click();await expect(daily).toBeHidden();expect(g.countUnlockedItem(await saved(page),'refine_stone')).toBe(1);const forge=page.getByRole('region',{name:'器鼎购置',exact:true});await expect(forge).toContainText('玄火炼器鼎');await forge.getByRole('button',{name:'购入炉鼎',exact:true}).click();await page.getByRole('dialog',{name:'确认购买',exact:true}).getByRole('button',{name:'确认购买',exact:true}).click();await expect(forge.getByRole('button',{name:'已持有',exact:true})).toBeDisabled();
 await page.screenshot({path:`/private/tmp/sect-v2-forge-${width}.png`,fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
});
for(const width of [375,1280])test(`金丹交付闭关令、一年静室修为与纳戒用令 ${width}`,async({page})=>{
 let p=player('jindan');p=g.addItem(p,'pojing_pill_3',1).nextState;
 await seed(page,p);await page.setViewportSize({width,height:1000});await page.goto('/');await navigateTo(page,'宗门');
 await page.locator('.sect-manor-people button').filter({hasText:g.getSectConfig('qingyun')!.buildingNpcs.hall.find(n=>n.id==='steward')!.name}).click();await page.getByRole('button',{name:'今日悬赏',exact:true}).click();
 await page.getByRole('button',{name:'交付入定机缘·金丹',exact:true}).click();await page.getByRole('dialog',{name:'确认悬赏交付'}).getByRole('button',{name:'确认交付',exact:true}).click();
 expect(g.countUnlockedItem(await saved(page),'retreat_1h')).toBe(3);
 await expect(page.locator('.action-notice-stack')).toContainText('1小时闭关令');
 await page.getByRole('button',{name:'练功房',exact:true}).click();await expect(page.getByRole('region',{name:'宗门闭关'})).toContainText('一年修为');await page.getByRole('button',{name:'确认闭关',exact:true}).click();await expect(page.getByRole('dialog',{name:'闭关圆满',exact:true})).toBeVisible();await page.getByRole('dialog',{name:'闭关圆满',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
 const before=await saved(page),expected=g.getTimedCultivationPlan(before,3600).gainMicro;
 await navigateTo(page,'纳戒');await page.getByRole('navigation',{name:'纳戒分类'}).getByRole('button').filter({hasText:g.ITEM_CATEGORIES.find(c=>c.id==='pill')!.name}).click();
 await page.getByRole('button',{name:'查看1小时闭关令',exact:true}).click();await expect(page.getByRole('button',{name:'使用闭关令',exact:true})).toBeEnabled();await page.getByRole('button',{name:'使用闭关令',exact:true}).click();
 const after=await saved(page);expect(g.countUnlockedItem(after,'retreat_1h')).toBe(2);expect(BigInt(after.cultivationV3!.ledger.retreatMicro!)-BigInt(before.cultivationV3!.ledger.retreatMicro!)).toBe(BigInt(expected));expect(after.sect.retreatDay).toBe(before.sect.retreatDay);
});
