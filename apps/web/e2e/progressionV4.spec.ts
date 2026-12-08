import {test,expect,type Page} from '@playwright/test';
import * as module from '@xianxia/shared';
import type {PlayerState,CombatStatId} from '@xianxia/shared';
import {navigateTo,inspectAtlasNode,toggleTheme} from './lobbyHelpers';
test.use({actionTimeout:10000});
const g=('default' in module?module.default:module) as typeof module;
function player(){
 let p=g.createInitialPlayerState();p.realm.realmId='jindan';p.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
 p=g.joinSect(p,'qingyun').nextState;p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);
 p.resources.spiritStone=g.unitsToMicros(100000);p.resources.iron=g.unitsToMicros(100000);
 p.forging={...g.freshForging(),apprenticed:true,rank:1,manualRanks:[1]};
 p.alchemy={...g.freshAlchemy(),apprenticed:true,rank:1,learnedRecipes:g.ALCHEMY.recipes.filter(r=>r.rank===1).map(r=>r.id)};
 for(const slot of g.EQUIPMENT_SLOT_IDS)p=g.addItem(p,`forge_${slot}_core`,1).nextState;
 for(const [id,n]of [['yaogu_2',100],['yaodan_2',100],['refine_stone',2],['tower_token',5],['map_token',30]] as const)p=g.addItem(p,id,n).nextState;
 p.trials.wendingMaxFloor=5;p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin={exploration:30,bossDefeated:true,claimedMilestones:[10,20,30]};
 return p;
}
async function seed(page:Page){await page.addInitScript(p=>{if(localStorage.getItem('v4-seeded'))return;localStorage.setItem('v4-seeded','yes');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:8,player:p,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},player());}
async function saved(page:Page):Promise<PlayerState>{return page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);}
async function clean(page:Page,width:number){expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);await expect.poll(()=>page.locator('img').evaluateAll(imgs=>imgs.filter((i):i is HTMLImageElement=>i instanceof HTMLImageElement).filter(i=>i.getBoundingClientRect().width>0&&(!i.complete||i.naturalWidth===0)).map(i=>i.src))).toEqual([]);}
for(const width of [375,1280])for(const dark of [false,true])test(`V4丹器详情、洗练、99层和地图扫荡 ${width} ${dark}`,async({page})=>{
 test.setTimeout(90000);await seed(page);await page.setViewportSize({width,height:1000});await page.goto('/');if(dark)await toggleTheme(page);
 await navigateTo(page,'内视');await expect(page.locator('.ns-stamina')).toContainText('精力');await expect(page.getByRole('button',{name:'本命法宝',exact:true})).toHaveCount(0);await expect(page.getByRole('region',{name:'本命法宝摘要'})).toHaveCount(0);await clean(page,width);
 await navigateTo(page,'宗门');await page.getByRole('button',{name:'宗门坊市',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'购买物资',exact:true}).click();
 await expect(page.getByRole('heading',{name:'宗门物资',exact:true})).toHaveCount(0);await expect(page.getByRole('heading',{name:'每日扫荡令',exact:true})).toHaveCount(0);await page.getByRole('navigation',{name:'坊市品类'}).getByRole('button',{name:'扫荡令',exact:true}).click();await expect(page.locator('.market-goods-grid article')).toHaveCount(2);await page.getByRole('button',{name:'购买地图扫荡令',exact:true}).click();const purchase=page.getByRole('dialog',{name:'确认兑换',exact:true});await purchase.getByLabel('数量',{exact:true}).fill('2');await purchase.getByRole('button',{name:'确认购入',exact:true}).click();await expect(purchase).toBeHidden();await clean(page,width);await expect(page.locator('.floating-text.is-action-notice')).toHaveCount(0,{timeout:8000});await page.screenshot({path:`../../docs/gameplay-v4/evidence/market-${width}-${dark}.png`,fullPage:true});await page.getByRole('button',{name:'返回宗门',exact:true}).click();await page.getByRole('button',{name:'炼器房',exact:true}).click();await page.getByRole('button',{name:'进入炼器房',exact:true}).click();
 const gearName=g.getItemConfig('commerce_foundation_weapon')!.name;
 await page.getByRole('button',{name:`选择${gearName}`,exact:true}).click();await expect(page.getByRole('dialog',{name:'装备详情',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:`查看${gearName}详情`,exact:true}).click();await expect(page.getByRole('dialog',{name:'装备详情',exact:true})).toContainText('攻击');await page.getByRole('button',{name:'关闭详情',exact:true}).click();
 await page.getByRole('button',{name:'开炉炼器',exact:true}).click();await page.getByRole('dialog',{name:'确认炼器',exact:true}).getByRole('button',{name:'确认',exact:true}).click();
 const made=page.getByRole('dialog',{name:'器成 · 淬火收锋',exact:true});await expect(made).toContainText('%');await made.getByRole('button',{name:'关闭',exact:true}).click();
 const before=(await saved(page)).inventory.find(i=>i.forgedRolls)!;
 await page.locator('.forge-refine summary').click();await page.getByRole('button',{name:'消耗洗练石 · 洗练',exact:true}).click();await page.getByRole('dialog',{name:'确认师承事务',exact:true}).getByRole('button',{name:'确认',exact:true}).click();
 const refined=page.getByRole('dialog',{name:'洗练完成',exact:true});await expect(refined).toContainText('属性已提升');await refined.getByRole('button',{name:'关闭',exact:true}).click();
 const after=(await saved(page)).inventory.find(i=>i.instanceId===before.instanceId)!;for(const [id,n]of Object.entries(before.forgedRolls!))expect(after.forgedRolls![id as CombatStatId]).toBe(Math.min(12000,n+200));
 await clean(page,width);await expect(page.locator('.floating-text.is-action-notice')).toHaveCount(0,{timeout:8000});await page.screenshot({path:`../../docs/gameplay-v4/evidence/forge-${width}-${dark}.png`,fullPage:true});await page.getByRole('button',{name:'返回宗门',exact:true}).click();
 await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();const pillName=g.getItemConfig(g.ALCHEMY.recipes.find(r=>r.rank===1&&r.category==='breakthrough')!.itemId)!.name;
 await page.getByRole('button',{name:`选择${pillName}`,exact:true}).click();await expect(page.getByRole('dialog',{name:'丹药详情',exact:true})).toHaveCount(0);await page.getByRole('button',{name:`查看${pillName}详情`,exact:true}).click();await expect(page.getByRole('dialog',{name:'丹药详情',exact:true})).toContainText('渡劫成功率');await page.getByRole('button',{name:'关闭详情',exact:true}).click();await page.getByRole('button',{name:'返回丹堂',exact:true}).click();
 await navigateTo(page,'大地图');await inspectAtlasNode(page,'问鼎碑');await page.getByRole('button',{name:'进入问鼎碑',exact:true}).click();
 await expect(page.locator('.wending-guardian')).toContainText('筑基');await expect(page.locator('#wending-chapter option')).toHaveCount(11);await clean(page,width);await expect(page.locator('.floating-text.is-action-notice')).toHaveCount(0,{timeout:8000});await page.screenshot({path:`../../docs/gameplay-v4/evidence/tower-${width}-${dark}.png`,fullPage:true});
 await page.getByRole('button',{name:'扫荡已通关层',exact:true}).click();await page.getByRole('dialog',{name:'确认问鼎扫荡',exact:true}).getByRole('button',{name:'确认扫荡',exact:true}).click();await expect(page.locator('.wending-progress')).toContainText('5');await expect(page.getByRole('button',{name:'今日已扫荡',exact:true})).toBeDisabled();expect(g.countUnlockedItem(await saved(page),'tower_token')).toBe(0);
 await page.getByRole('button',{name:'返回山河图',exact:true}).click();await inspectAtlasNode(page,g.SECRET_REALMS[0].name);await page.getByRole('button',{name:'前往此处',exact:true}).click();
 const stamina=(await saved(page)).stamina.current;await page.getByRole('button',{name:'扫荡 ×1',exact:true}).click();await expect(page.getByRole('dialog',{name:'历练所得',exact:true})).toContainText('地图扫荡令 1 枚');await page.getByRole('button',{name:'收入行囊',exact:true}).click();expect((await saved(page)).stamina.current).toBe(stamina);
 await page.getByRole('button',{name:'开启自动历练',exact:true}).click();await expect(page.getByRole('region',{name:'自动历练'})).toContainText('已历练 1 场');await page.getByRole('button',{name:'停止自动历练',exact:true}).click();expect((await saved(page)).stamina.current).toBe(stamina-1);await clean(page,width);
});
