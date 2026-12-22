import { enterWithPlayer } from './accountHelpers';
import {test,expect,type Page} from '@playwright/test';
import * as shared from '@xianxia/shared';
import {navigateTo} from './lobbyHelpers';
test.use({actionTimeout:10000});
const g=('default' in shared?shared.default:shared) as typeof shared;
async function seed(page:Page,width:number){
 let p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;p.mapProgress.lessons=[...g.GUIDE_MODULES];p.mapProgress.tianchuanCleared=g.TIANCHUAN.stages.length;p.realm.realmId='foundation';p.lifespan.base=220;p=g.joinSect(p,'qingyun').nextState;
 p.sect.rank=3;p=g.migrateQiEconomyV2(g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,0),1),2),3,true);
 p=g.executePetAction(p,g.createPetAction(p,{type:'starter',speciesId:'wolf'}),{},{keyLow:4,keyHigh:9}).nextState;
 p.alchemy={...g.freshAlchemy(),apprenticed:true,rank:1,learnedRecipes:g.ALCHEMY.recipes.filter(r=>r.rank===1).map(r=>r.id)};
 p.forging={...g.freshForging(),apprenticed:true,rank:1,manualRanks:[1]};
 expect(g.validPlayerSaveState(p)).toBe(true);
 await page.setViewportSize({width,height:900});await enterWithPlayer(page, p);await page.evaluate(()=>document.fonts.ready);
}
async function bounds(page:Page,selector:string){return page.locator(selector).evaluate(el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height};});}
async function contained(page:Page,label:string){
 const metrics=await page.locator('.lobby-subview').evaluate(el=>{const b=el.getBoundingClientRect();return{x:b.x,right:b.right,width:innerWidth,overflow:el.scrollWidth-el.clientWidth};});
 expect.soft(metrics.x,`${label}: left`).toBeGreaterThanOrEqual(0);expect.soft(metrics.right,`${label}: right`).toBeLessThanOrEqual(metrics.width+1);expect.soft(metrics.overflow,`${label}: shell overflow`).toBeLessThanOrEqual(1);
}
for(const width of [375,1280,1600]){
 test(`sect buildings, people and task frames ${width}`,async({page})=>{
  await seed(page,width);await navigateTo(page,'宗门');
  const shell=await bounds(page,'.sect-shell');let visits=0;
  const buildings=page.locator('.sect-manor-buildings button');const count=await buildings.count();
  for(let b=0;b<count;b++){
   if(await buildings.nth(b).isDisabled())continue;
   await buildings.nth(b).click();
   const people=page.locator('.sect-manor-people li button');
   for(let n=0;n<await people.count();n++){
    if(await people.nth(n).isVisible())await people.nth(n).click();const frame=await bounds(page,'.sect-manor-service');
    const headerHeight=await page.locator('.sect-manor-npc').evaluate(el=>el.getBoundingClientRect().height);
   const tabs=page.locator('.sect-manor-tasks button');
    for(let t=0;t<Math.max(1,await tabs.count());t++){
     if(await tabs.count())await tabs.nth(t).click();visits++;
     const label=`building ${b} person ${n} task ${t}`;
     expect.soft(await bounds(page,'.sect-shell'),label).toEqual(shell);
     expect.soft(await bounds(page,'.sect-manor-service'),label).toEqual(frame);
     expect.soft(await page.locator('.sect-manor-npc').evaluate(el=>el.getBoundingClientRect().height),`${label}: NPC height`).toBe(headerHeight);
     await contained(page,label);
     const overflow=await page.locator('.sect-manor-service').evaluate(el=>el.scrollWidth-el.clientWidth);
     expect.soft(overflow,`${label}: service overflow`).toBeLessThanOrEqual(1);
    }
   }
  }
  console.log(`Sect ${width}: ${visits} states`);
  await page.screenshot({path:`/tmp/layout-sect-${width}.png`});
 });
 test(`other page navigation and tabs ${width}`,async({page})=>{
  await seed(page,width);
  for(const name of ['功法','洞府','地图','坊市','纳戒','内视','灵根','灵兽','图鉴']){
   await navigateTo(page,name);await contained(page,name);const frame=await bounds(page,'.lobby-subview');
   const panels:Record<string,string[]>={功法:['.gongfa-content'],洞府:['.cave-main'],地图:['.atlas-content'],坊市:['.commerce-work'],纳戒:['.inventory-ledger'],内视:['.ns-main'],灵根:['.re-main','.re-roots'],灵兽:['.pet-main','.pet-center','.pv-growth'],图鉴:['.bestiary-workspace','.bestiary-collection']};
   const initial=new Map<string,{x:number;y:number;width:number;height:number}>();
   for(const selector of panels[name])if(await page.locator(selector).count())initial.set(selector,await bounds(page,selector));
   // Visit nested navigation before its parent so switching views cannot hide unvisited tabs.
   const groups=page.locator('.lobby-subview nav:has(button[aria-pressed],button[aria-selected]), .bestiary-filter-group, .re-scene');
   let visited=0;
   for(let n=await groups.count()-1;n>=0;n--){
    const group=groups.nth(n),tabs=group.locator('button[aria-pressed],button[aria-selected]');
    const count=await tabs.count();
    for(let i=0;i<count;i++){
     const tab=tabs.nth(i);if(await tab.isDisabled())continue;
     const label=await tab.getAttribute('aria-label')||await tab.textContent();
     await tab.click();visited++;await contained(page,`${name}/${label}`);
     expect.soft(await bounds(page,'.lobby-subview'),`${name}/${label}`).toEqual(frame);
     for(const [selector,box] of initial){
      if(!await page.locator(selector).count())continue; // A different view may replace the entire inner layout.
      expect.soft(await bounds(page,selector),`${name}/${label}: ${selector}`).toEqual(box);
      expect.soft(await page.locator(selector).evaluate(el=>el.scrollWidth-el.clientWidth),`${name}/${label}: ${selector} overflow`).toBeLessThanOrEqual(1);
     }
    }
   }
   console.log(`${width} ${name}: ${visited} tab states, ${initial.size} inner panels`);
  }
 });
}
for(const width of [375,1280,1600])test(`sect catalogues and workshops ${width}`,async({page})=>{
 await seed(page,width);await navigateTo(page,'宗门');
 for(const [building,action] of [['藏书阁','学习功法'],['宗门坊市','购买物资']]){
  await page.getByRole('navigation',{name:'宗门建筑'}).getByRole('button',{name:building,exact:true}).click();
  await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:action,exact:true}).click();
  await contained(page,building);const frame=await bounds(page,'.sect-library-page');
  const tabs=page.locator('.sect-library-page nav button');const count=await tabs.count();
  for(let i=0;i<count;i++){if(await tabs.nth(i).isDisabled())continue;await tabs.nth(i).click();await contained(page,building);expect.soft(await bounds(page,'.sect-library-page'),building).toEqual(frame);}
  await page.screenshot({path:`/tmp/layout-${building}-${width}.png`});
  await page.getByRole('button',{name:'返回宗门',exact:true}).click();
 }
 for(const building of ['炼丹房','炼器房']){
  await page.getByRole('navigation',{name:'宗门建筑'}).getByRole('button',{name:building,exact:true}).click();await page.getByRole('button',{name:building==='炼丹房'?'开炉炼丹':`进入${building}`,exact:true}).click();
  const frame=await bounds(page,'.alch-layout');
  // 操作按钮会打开另一界面，先检查当前页签，再切换配方类型。
  const tabs=page.locator('.alch-page nav button[aria-pressed]:visible');
  const labels=(await tabs.allTextContents()).reverse();
  for(const label of labels){const button=tabs.filter({hasText:label}).first();await button.click();expect.soft(await bounds(page,'.alch-layout'),`${building}/${label}`).toEqual(frame);}
  expect.soft(await page.locator('.alch-page').evaluate(el=>el.scrollWidth-el.clientWidth),building).toBeLessThanOrEqual(1);
  await contained(page,building);await page.screenshot({path:`/tmp/layout-${building}-${width}.png`});await page.getByRole('button',{name:building==='炼丹房'?'返回丹堂':'返回宗门',exact:true}).click();
 }
});
