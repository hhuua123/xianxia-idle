import { enterWithPlayer } from './accountHelpers';
import {test,expect,type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme,inspectAtlasNode} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
function player() {
 let p=g.createInitialPlayerState();p.realm.realmId='yuanying';p.lifespan.base=720;p=g.joinSect(p,'qingyun').nextState;
 p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p.resources.spiritStone=g.unitsToMicros(100000);p.resources.iron=g.unitsToMicros(100000);p.sect.rank=3;
 p.alchemy={...g.freshAlchemy(),apprenticed:true,rank:1,learnedRecipes:g.ALCHEMY.recipes.filter(r=>r.rank===1).map(r=>r.id)};
 for(const slot of g.EQUIPMENT_SLOT_IDS)p=g.addItem(p,`forge_${slot}_core`,1).nextState;
 p.forging={...g.freshForging(),apprenticed:true,rank:1,manualRanks:[1]};p=g.addItem(p,'yaogu_2',200).nextState;p=g.addItem(p,'yaodan_2',100).nextState;
 p.mapProgress.lessons=[...g.GUIDE_MODULES];
 return p;
}
async function seed(page:Page) {await enterWithPlayer(page, player());}
async function noOverflow(page:Page,width:number) {expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);await expect.poll(()=>page.locator('img').evaluateAll(imgs=>imgs.filter((i):i is HTMLImageElement=>i instanceof HTMLImageElement).filter(i=>i.getBoundingClientRect().width>0&&(!i.complete||i.naturalWidth===0)).map(i=>i.src))).toEqual([]);}
for(const width of [375,1280])for(const dark of [false,true])test(`闭关、炼器、禁地与独立问鼎 ${width} ${dark?'dark':'light'}`,async({page})=>{
 test.setTimeout(60000);await seed(page);await page.setViewportSize({width,height:1000});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');
 await page.getByRole('button',{name:'练功房',exact:true}).click();
 const room=page.getByRole('region',{name:'宗门闭关',exact:true});await expect(room).toContainText('深度闭关');await expect(room).toContainText('一年三个月修为');await expect(room).not.toContainText('基础闭关');
 await room.getByRole('button',{name:'确认闭关',exact:true}).click();await expect(room.locator('.retreat-countdown')).toContainText('3');await expect(room.getByRole('button',{name:'闭关中…',exact:true})).toBeDisabled();
 await expect(page.getByRole('dialog',{name:'闭关圆满',exact:true})).toBeVisible();await expect(page.locator('.retreat-result')).toContainText('修为已入账');await page.getByRole('dialog',{name:'闭关圆满',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
 await page.screenshot({path:`/private/tmp/gameplay-v3-retreat-${width}-${dark}.png`,fullPage:true});
 await page.getByRole('button',{name:'炼器房',exact:true}).click();await page.getByRole('button',{name:'进入炼器房',exact:true}).click();if(width===375)await page.getByRole('button',{name:'六器谱',exact:true}).click();await expect(page.getByRole('heading',{name:'六器谱',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'师承与晋级',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'强化与法宝',exact:true})).toHaveCount(0);await expect(page.locator('.forge-page')).not.toContainText('境界不足，筑基、金丹、元婴依次解锁');
 await page.getByRole('button',{name:'查看沉霞剑详情',exact:true}).click();const gear=page.getByRole('dialog',{name:'装备详情',exact:true});await expect(gear).toContainText(g.getItemConfig('commerce_foundation_weapon')!.description);await expect(gear).toContainText('攻击');await expect(gear).toContainText('装备本体（+0）');await page.screenshot({path:`/private/tmp/workshop-gear-detail-${width}-${dark}.png`,fullPage:true});await page.keyboard.press('Escape');await expect(gear).not.toBeVisible();await expect(page.locator('.forge-page')).toBeVisible();
 if(width===375)await page.getByRole('button',{name:'备料开炉'}).click();
 await page.getByRole('button',{name:'查看沉霞剑属性与介绍',exact:true}).click();await expect(gear).toBeVisible();await gear.getByRole('button',{name:'关闭详情',exact:true}).click();
 await expect(page.locator('.forge-stage')).toHaveCSS('background-image',/sect-v3\/forging-chamber\.webp/);await expect(page.locator('.alch-materials')).toContainText('二品妖丹');await noOverflow(page,width);await page.screenshot({path:`/private/tmp/gameplay-v3-forge-${width}-${dark}.png`,fullPage:true});
 await page.getByRole('button',{name:'开炉炼器',exact:true}).click();const confirmation=page.getByRole('dialog',{name:'确认炼器',exact:true});await confirmation.getByRole('button',{name:'确认',exact:true}).click();
 // 每件炼制 5 秒，器成后取回云端回执才弹出结果。
 await expect(page.getByRole('dialog',{name:'器成 · 淬火收锋'})).toContainText('沉霞剑',{timeout:15000});await page.getByRole('dialog',{name:'器成 · 淬火收锋'}).getByRole('button',{name:'查看沉霞剑属性与介绍',exact:true}).click();await expect(gear).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'器成 · 淬火收锋'})).toBeVisible();await page.getByRole('dialog',{name:'器成 · 淬火收锋'}).getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'返回宗门',exact:true}).click();
 await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();if(width===375)await page.getByRole('button',{name:'丹方录',exact:true}).click();await page.getByRole('button',{name:'查看筑基破境丹详情',exact:true}).click();const pill=page.getByRole('dialog',{name:'丹药详情',exact:true});await expect(pill).toContainText('渡劫成功率');await expect(pill).toContainText(`+${g.POJING.bonusPerPill*100} 个百分点`);await pill.getByRole('button',{name:'关闭详情',exact:true}).click();
 await page.getByRole('navigation',{name:'丹药类别',exact:true}).getByRole('button',{name:'属性',exact:true}).click();await page.getByRole('button',{name:'查看筑基养元丹详情',exact:true}).click();await expect(pill).toContainText('永久提升生命');await expect(pill).toContainText('永久 +3');await page.screenshot({path:`/private/tmp/workshop-pill-detail-${width}-${dark}.png`,fullPage:true});await page.keyboard.press('Escape');if(width===375)await page.getByRole('button',{name:'丹炉',exact:true}).click();await page.getByRole('button',{name:'查看筑基养元丹属性与介绍',exact:true}).click();await expect(pill).toBeVisible();await pill.getByRole('button',{name:'关闭详情',exact:true}).click();await page.getByRole('button',{name:'返回丹堂',exact:true}).click();
 await page.getByRole('button',{name:'宗门禁地',exact:true}).click();await page.getByRole('button',{name:'进入宗门禁地',exact:true}).click();await page.locator('.mf-inner').click();await expect(page.locator('.trial-forbidden')).toBeVisible();await expect(page.getByRole('navigation',{name:'选择试炼层数'}).getByRole('button')).toHaveCount(6);await noOverflow(page,width);const box=await page.locator('.trial-forbidden').boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width);await page.screenshot({path:`/private/tmp/gameplay-v3-forbidden-${width}-${dark}.png`,fullPage:true});await page.getByRole('button',{name:'返回禁地外围',exact:true}).click();await page.getByRole('button',{name:'返回宗门',exact:true}).click();
 await navigateTo(page,'大地图');await inspectAtlasNode(page,'问鼎碑');await page.getByRole('button',{name:'进入问鼎碑',exact:true}).click();await expect(page.locator('.trial-tower')).toBeVisible();await expect(page.getByRole('navigation',{name:'选择试炼层数'}).getByRole('button')).toHaveCount(9);await noOverflow(page,width);await page.screenshot({path:`/private/tmp/gameplay-v3-tower-${width}-${dark}.png`,fullPage:true});
 await page.getByRole('button',{name:'返回山河图',exact:true}).click();await expect(page.locator('.trial-tower')).toHaveCount(0);
});
