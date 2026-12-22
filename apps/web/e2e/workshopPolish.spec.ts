import { enterWithPlayer, storePlayer } from './accountHelpers';
import {test,expect,type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type {PlayerState} from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
function player(){
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=220;p=g.joinSect(p,'qingyun').nextState;p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);
 p.resources.spiritStone=g.unitsToMicros(25000);p.resources.iron=g.unitsToMicros(7200);p.forging={...g.freshForging(),apprenticed:true,rank:1,manualRanks:[1]};
 p=g.addItem(p,'yaogu_2',12).nextState;p=g.addItem(p,'yaodan_2',10).nextState;return p;
}
async function seed(page:Page,p:PlayerState,dark=false){
 p.mapProgress.lessons=[...g.GUIDE_MODULES];await enterWithPlayer(page, p);if(dark)await toggleTheme(page);await navigateTo(page,'宗门');
}
async function saved(page:Page):Promise<PlayerState>{return storePlayer(page);}
async function forge(page:Page){await page.getByRole('button',{name:'炼器房',exact:true}).click();await page.getByRole('button',{name:'进入炼器房',exact:true}).click();}
for(const [width,height]of [[375,667],[1280,720]])for(const dark of [false,true])test(`丹师商店分类与炼器滚动及缺料原因 ${width} ${dark}`,async({page})=>{
 await page.setViewportSize({width,height});await seed(page,player(),dark);await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();
 const shop=page.getByRole('region',{name:'长老丹药铺',exact:true});await expect(shop.getByRole('navigation',{name:'长老商店分类'}).getByRole('button')).toHaveCount(3);await expect(page.getByRole('heading',{name:'长老直售',exact:true})).toHaveCount(0);
 await expect(shop.getByText('青阳炼丹炉',{exact:true})).toHaveCount(0);const expected=g.ALCHEMY.shop.filter(x=>g.ALCHEMY.recipes.find(r=>r.id===x.recipeId)?.rank===1).length;
 const cards=shop.locator('.alchemy-shop-list article');
 const manuals=new Set<string>();
 await expect(cards).toHaveCount(expected);
 await cards.last().scrollIntoViewIfNeeded();
 await expect(cards.last()).toBeInViewport();
 for(const name of await cards.locator('h4').allTextContents())manuals.add(name);
 expect(manuals.size).toBe(expected);
 await expect(page.locator('.action-notice-stack .is-action-notice')).toHaveCount(0);await page.screenshot({path:`../../docs/workshop-ui-refinement/evidence/alchemy-manual-${width}-${dark}.png`,fullPage:true});
 await shop.getByRole('button',{name:'购买丹药',exact:true}).click();await shop.getByRole('navigation',{name:'货架品阶'}).getByRole('button',{name:'练气',exact:true}).click();
 await shop.getByRole('button',{name:'破境',exact:true}).click();
 const qi=g.getAlchemyPillOffers(player()).find(x=>x.realmId==='qi' && g.getItemConfig(x.itemId)?.name==='练气破境丹')!,before=await saved(page);await expect(shop.locator('article')).toHaveCount(1);await shop.locator('article').getByRole('button',{name:'购买练气破境丹',exact:true}).click();const confirm=page.getByRole('dialog',{name:'购入灵丹',exact:true});await expect(confirm).toBeHidden();
 const bought=await saved(page);expect(g.countUnlockedItem(bought,qi.itemId)).toBe(g.countUnlockedItem(before,qi.itemId)+1);expect(before.resources.spiritStone-bought.resources.spiritStone).toBe(g.unitsToMicros(qi.price));await expect(shop.locator('article')).toContainText(`今日可购 ${qi.dailyLimit-1} / ${qi.dailyLimit}`);
 await expect(page.locator('.action-notice-stack .is-action-notice')).toHaveCount(0);await page.screenshot({path:`../../docs/workshop-ui-refinement/evidence/alchemy-pill-${width}-${dark}.png`,fullPage:true});
 await shop.getByRole('button',{name:'购买丹炉',exact:true}).click();await expect(shop.locator('.alchemy-shop-list')).toHaveCount(0);await expect(shop.getByRole('navigation',{name:'货架品阶'})).toHaveCount(0);await expect(shop.locator('article')).toHaveCount(1);await expect(shop).toContainText('地火租金降低20%');
 await shop.getByRole('button',{name:'购入炉鼎',exact:true}).click();const tool=page.getByRole('dialog',{name:'确认购买',exact:true});await expect(tool).toBeHidden();await expect(shop.getByRole('button',{name:'已持有',exact:true})).toBeDisabled();expect(g.hasWorkshopTool(await saved(page),'alchemy')).toBe(true);
 await expect(page.locator('.action-notice-stack .is-action-notice')).toHaveCount(0);await page.screenshot({path:`../../docs/workshop-ui-refinement/evidence/alchemy-furnace-${width}-${dark}.png`,fullPage:true});
 await page.getByRole('button',{name:'返回会面',exact:true}).click();await page.keyboard.press('Escape');await forge(page);
 if(width===375)await page.getByRole('button',{name:'备料开炉',exact:true}).click();
 const frame=page.getByRole('region',{name:'炼器材料与开炉',exact:true}),scroll=frame.locator('.phone-sheet');
 await expect(frame.getByRole('status')).toHaveText('缺少太白剑髓 ×1。');await expect(frame.getByRole('button',{name:'开炉炼器',exact:true})).toBeDisabled();await expect(frame.locator('.forge-refine')).not.toHaveAttribute('open');await expect(frame).not.toContainText('每项基础属性独立随机为');
 expect(await frame.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 if(width>=1000){const f=await frame.boundingBox(),s=await scroll.boundingBox();expect(s!.y-f!.y).toBeGreaterThanOrEqual(50);expect(f!.y+f!.height-(s!.y+s!.height)).toBeGreaterThanOrEqual(34);expect(await frame.evaluate(el=>el.scrollTop)).toBe(0);}
 await frame.getByRole('status').scrollIntoViewIfNeeded();await expect(page.locator('.action-notice-stack .is-action-notice')).toHaveCount(0);await page.screenshot({path:`../../docs/workshop-ui-refinement/evidence/forge-status-${width}-${dark}.png`,fullPage:true});
 await frame.locator('summary').click();await expect(frame.getByText('暂无可洗练装备。',{exact:true})).toBeVisible();if(width>=1000){await scroll.evaluate(el=>{el.scrollTop=60;});expect(await frame.evaluate(el=>el.scrollTop)).toBe(0);}
 await frame.screenshot({path:`../../docs/workshop-ui-refinement/evidence/forge-scrolled-${width}-${dark}.png`});
});
for(const issue of ['rank','realm','ore','rent']as const)test(`炼器禁用原因明确显示 ${issue}`,async({page})=>{
 let p=player();p=g.addItem(p,'forge_weapon_core',1).nextState;
 if(issue==='rank')p.forging={...g.freshForging(),apprenticed:true};if(issue==='ore')p.resources.iron=0;if(issue==='rent')p.resources.spiritStone=0;
 await page.setViewportSize({width:1280,height:720});await seed(page,p);
 if(issue==='rank'){
  await page.getByRole('button',{name:'炼器房',exact:true}).click();
  await expect(page.getByText(/晋升一品后可打造装备/)).toBeVisible();
  await expect(page.getByRole('button',{name:/请教岑泊石/})).toBeEnabled();
  await page.getByRole('button',{name:'进入炼器房'}).click();
  await expect(page.locator('#forge-craft-status')).toContainText('当前为炼器学徒');
  await expect(page.getByRole('button',{name:'开炉炼器',exact:true})).toBeDisabled();
  return;
 }
 await forge(page);if(issue==='realm')await page.getByRole('navigation',{name:'炼器品阶'}).getByRole('button',{name:'三品',exact:true}).click();
 const status=page.locator('#forge-craft-status');await expect(status).toContainText(issue==='realm'?'需达到元婴境界':issue==='ore'?'洞府玄铁还缺 800':'地火租金还缺 100 灵石');await expect(page.getByRole('button',{name:'开炉炼器',exact:true})).toBeDisabled();
});
