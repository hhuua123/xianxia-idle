import {test,expect,type Page} from '@playwright/test';
import * as shared from '@xianxia/shared';
import {navigateTo} from './lobbyHelpers';
const g=('default' in shared?shared.default:shared) as typeof shared;
async function saved(page:Page){return page.evaluate(async()=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path) as typeof import('../src/stores/gameStore');return useGameStore.getState().player;});}
for(const width of [375,1280])test(`forging controls and countdown ${width}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=220;p=g.joinSect(p,'qingyun').nextState;
 p=g.migrateQiEconomyV2(g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,0),1),2),3,true);
 p.caveFacilityLevels.mine=50;p.resources.iron=g.unitsToMicros(2000);p.resources.spiritStone=g.unitsToMicros(10000);p.forging={...g.freshForging(),rank:1,apprenticed:true};
 for(const m of g.FORGING.recipes[0].materials)p=g.addItem(p,m.itemId,m.quantity*2).nextState;p=g.addItem(p,'xuanhuo_cauldron',1).nextState;expect(g.validPlayerSaveState(p)).toBe(true);
 await page.setViewportSize({width,height:800});await page.addInitScript(player=>{if(!localStorage.getItem('forge-timer-seeded')){localStorage.setItem('forge-timer-seeded','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:9,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));}},p);
 await page.goto('/');await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼器房',exact:true}).click();await page.getByRole('button',{name:'进入炼器房',exact:true}).click();
 const timer=page.getByRole('region',{name:'炼器倒计时'});await expect(timer).toContainText('尚未开炉');const height=await page.locator('.forge-stage').evaluate(el=>el.clientHeight);
 await page.getByRole('button',{name:'更换器鼎',exact:true}).click();const picker=page.getByRole('dialog',{name:'更换器鼎',exact:true});await page.screenshot({path:`/tmp/forge-picker-${width}.png`});await picker.getByRole('button',{name:'使用宗门公用器鼎',exact:true}).click();await expect(picker).toBeHidden();expect(g.getForging(await saved(page)).furnace).toBe('public');
 await page.getByRole('button',{name:'更换器鼎',exact:true}).click();await picker.getByRole('button',{name:'使用玄火器鼎 · 租金减免10%',exact:true}).click();await expect(picker).toBeHidden();expect(g.getForging(await saved(page)).furnace).toBe('owned');
 await page.getByRole('button',{name:'更换地火',exact:true}).click();await expect(page.getByRole('dialog',{name:'更换地火',exact:true})).toContainText('尚未拥有自己的地火');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'开炉炼器',exact:true}).click();await page.getByRole('dialog',{name:'确认炼器',exact:true}).getByRole('button',{name:'确认',exact:true}).click();
 await expect(timer).toContainText('炼制中');expect((await saved(page)).inventory.some(i=>i.forgedRolls)).toBe(false);await expect(page.getByRole('button',{name:'更换器鼎',exact:true})).toBeDisabled();expect(await timer.evaluate(el=>el.getBoundingClientRect().height)).toBe(68);expect(await page.locator('.forge-stage').evaluate(el=>el.clientHeight)).toBe(height);
 await page.locator('.alch-stage-column').scrollIntoViewIfNeeded();await page.screenshot({path:`/tmp/forge-timer-${width}.png`});
 await page.reload();await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼器房',exact:true}).click();await page.getByRole('button',{name:'进入炼器房',exact:true}).click();
 await expect.poll(async()=>g.getForging(await saved(page)).job,{timeout:12000}).toBeNull();expect((await saved(page)).inventory.filter(i=>i.forgedRolls)).toHaveLength(1);
 const result=page.getByRole('dialog',{name:'器成 · 淬火收锋',exact:true});if(await result.isVisible())await page.keyboard.press('Escape');await expect(timer).toContainText('尚未开炉');expect(await timer.evaluate(el=>el.getBoundingClientRect().height)).toBe(68);
});
