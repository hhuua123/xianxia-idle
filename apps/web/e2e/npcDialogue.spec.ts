import {test,expect,type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
async function seed(page:Page){let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=220;p=g.joinSect(p,'qingyun').nextState;p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p.resources.spiritStone=g.unitsToMicros(100000);await page.addInitScript(player=>{if(localStorage.getItem('npc-dialogue-seeded'))return;localStorage.setItem('npc-dialogue-seeded','yes');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:8,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);}
for(const width of [375,1280])for(const dark of [false,true])test(`RPG底部对话、话题和事务往返 ${width} ${dark}`,async({page})=>{
 await seed(page);await page.setViewportSize({width,height:900});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();const trigger=page.getByRole('button',{name:'与其交流',exact:true});await trigger.click();
 const dialog=page.getByRole('dialog',{name:'与楚明炉交流',exact:true}),panel=dialog.locator('.npc-dialogue-panel'),choices=dialog.getByRole('navigation',{name:'对话选项'});
 await expect(dialog).toBeVisible();await expect(panel.getByRole('img',{name:'楚明炉',exact:true})).toBeVisible();await expect(panel.locator('blockquote')).toContainText('一炉十份药');await expect(choices.getByRole('button')).toHaveCount(5);
 const bounds=await dialog.boundingBox(),box=await panel.boundingBox(),menu=await choices.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);expect(box!.y+box!.height).toBeGreaterThan(830);expect(box!.y+box!.height).toBeLessThanOrEqual(900);expect(menu!.y+menu!.height).toBeLessThanOrEqual(box!.y);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.screenshot({path:`../../docs/npc-dialogue/evidence/dialogue-${width}-${dark}.png`});
 const before=await page.evaluate(()=>localStorage.getItem('xianxia-local-save-gongfa-v1-r1'));
 await choices.getByRole('button',{name:'交谈',exact:true}).click();await choices.getByRole('button',{name:'谈及师门',exact:true}).click();await expect(panel.locator('blockquote')).toHaveText(g.getSectConfig('qingyun')!.motto);expect(await page.evaluate(()=>localStorage.getItem('xianxia-local-save-gongfa-v1-r1'))).toBe(before);
 await choices.getByRole('button',{name:'返回选项',exact:true}).click();await panel.getByRole('button',{name:'人物小记',exact:true}).click();await expect(panel.locator('blockquote')).not.toHaveText(g.getSectConfig('qingyun')!.buildingNpcs.alchemy[0].dialogue);await choices.getByRole('button',{name:'返回选项',exact:true}).click();
 await choices.getByRole('button',{name:'丹方与丹药',exact:true}).click();await expect(page.locator('.npc-dialogue')).toHaveCount(0);await expect(page.getByRole('region',{name:'长老直售',exact:true})).toBeVisible();await dialog.getByRole('button',{name:'返回会面',exact:true}).click();await expect(panel).toBeVisible();
 await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(trigger).toBeFocused();
 await trigger.click();await dialog.getByRole('button',{name:'结束会面',exact:true}).click();await expect(dialog).toBeHidden();
});
test('非丹器NPC沿用同一底部对话，商店仍可进入',{tag:'@dialogue'},async({page})=>{
 await seed(page);await page.setViewportSize({width:1280,height:800});await page.goto('/');await navigateTo(page,'宗门');await page.getByRole('button',{name:'宗门坊市',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();const dialog=page.getByRole('dialog',{name:'与余晚舟交流',exact:true});await expect(dialog.locator('.npc-dialogue-panel')).toBeVisible();await expect(dialog.getByRole('button',{name:'送礼',exact:true})).toHaveCount(0);await dialog.getByRole('button',{name:'购买物资',exact:true}).click();await expect(page.getByRole('region',{name:'宗门坊市货架'})).toBeVisible();await expect(dialog).toBeHidden();
});
