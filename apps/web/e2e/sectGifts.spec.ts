import {test,expect,type Page} from '@playwright/test';
import * as shared from '@xianxia/shared';
import {navigateTo} from './lobbyHelpers';
const g=('default' in shared?shared.default:shared) as typeof shared;
async function saved(page:Page){return page.evaluate(async()=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path) as typeof import('../src/stores/gameStore');return useGameStore.getState().player;});}
for(const [width,height] of [[375,667],[1280,800]])test(`multi gift compact ${width}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;
 p=g.migrateQiEconomyV2(g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,0),1),2),3,true);
 for(const id of ['lingcao_1','jingpo_1','lingcao_2','jingpo_2','yaodan_1','yaorou_1','yaodan_2','yaorou_2'])p=g.addItem(p,id,100).nextState;
 expect(g.validPlayerSaveState(p)).toBe(true);
 await page.setViewportSize({width,height});
 await page.addInitScript(player=>localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:9,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1})),p);
 await page.goto('/');await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'送礼',exact:true}).click();
 const modal=page.locator('.sect-conversation-gift-view');
 await expect(modal.locator('.sect-conversation-actions')).toHaveCount(0);
 const names=['lingcao_1','jingpo_1'].map(id=>g.getItemConfig(id)!.name);
 for(const name of names)await modal.getByRole('checkbox',{name:new RegExp(name)}).check();
 await modal.getByRole('spinbutton',{name:`${names[0]}赠礼数量`}).fill('3');
 await expect(modal.locator('.sect-conversation-offer')).toContainText('已选 2 种 · 4 份');
 await expect(modal.getByRole('button',{name:/确认赠与/})).toBeInViewport({ratio:1});
 expect(await modal.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.screenshot({path:`/tmp/gifts-${width}.png`});
 const before=await saved(page);
 await modal.getByRole('button',{name:/确认赠与/}).click();
 await expect.poll(async()=>g.getAlchemy(await saved(page)).actionId).toBe(g.getAlchemy(before).actionId+1);
 const after=await saved(page);
 expect(g.countUnlockedItem(after,'lingcao_1')).toBe(g.countUnlockedItem(before,'lingcao_1')-3);
 expect(g.countUnlockedItem(after,'jingpo_1')).toBe(g.countUnlockedItem(before,'jingpo_1')-1);
 await expect(modal.getByRole('button',{name:/确认赠与/})).toBeDisabled();
});

// TODO(cloud-only): 原用例依赖已删除的本地跳时（saveLocal/simulateOffline），需服务端测试时钟后再恢复。
for(const [width,realm] of [[375,'foundation'],[1280,'foundation'],[375,'qi']] as const)test.fixme(`timed alchemy and capped gifts ${width} ${realm}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId=realm;p.lifespan.base=g.getRealmConfig(realm).baseLifespan;p=g.joinSect(p,'qingyun').nextState;
 p=g.migrateQiEconomyV2(g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,0),1),2),3,true);
 p.alchemy={...g.freshAlchemy(),rank:1,apprenticed:true,learnedRecipes:[realm==='qi'?'qi_pet':'foundation_breakthrough'],affinity:{'qingyun:alchemy':4999}};
 p.caveFacilityLevels.garden=50;
 p.resources.herb=g.unitsToMicros(2000);p.resources.spiritStone=g.unitsToMicros(10000);
 for(const id of ['lingcao_1','jingpo_1','lingcao_2','jingpo_2','yaodan_1','yaorou_1'])p=g.addItem(p,id,100).nextState;
 expect(g.validAlchemy(p),'alchemy').toBe(true);expect(g.validNumericState(p),'numeric').toBe(true);expect(g.validPlayerSaveState(p),'save').toBe(true);
 await page.setViewportSize({width,height:800});
 await page.addInitScript(player=>{if(!localStorage.getItem('gift-timer-seeded')){localStorage.setItem('gift-timer-seeded','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:9,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));}},p);
 await page.goto('/');await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'送礼',exact:true}).click();
 const modal=page.locator('.sect-conversation-gift-view'),name=g.getItemConfig('lingcao_1')!.name;
 await modal.getByRole('checkbox',{name:new RegExp(name)}).check();await modal.getByRole('spinbutton',{name:`${name}赠礼数量`}).fill('10');
 await expect(modal.locator('.sect-conversation-offer')).toContainText('将退回 9 份');await modal.getByRole('button',{name:/确认赠与/}).click();
 await expect.poll(async()=>g.getAlchemy(await saved(page)).affinity['qingyun:alchemy']).toBe(5000);
 expect(g.countUnlockedItem(await saved(page),'lingcao_1')).toBe(99);
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();
 if(realm==='qi')await page.getByRole('navigation',{name:'丹药类别'}).getByRole('button',{name:'灵兽',exact:true}).click();
 const timer=page.getByRole('region',{name:'炼丹倒计时'});
 const initialStageHeight=await page.locator('.alch-stage').evaluate(el=>el.clientHeight);
 expect(await timer.evaluate(el=>el.getBoundingClientRect().height)).toBe(68);
 await page.getByRole('button',{name:'增加一炉',exact:true}).click();await page.getByRole('button',{name:'引火开炉',exact:true}).click();
 expect(await page.locator('.alch-stage').evaluate(el=>el.clientHeight)).toBe(initialStageHeight);
 expect(await timer.evaluate(el=>el.getBoundingClientRect().height)).toBe(68);
 if(realm==='qi'){await page.getByRole('navigation',{name:'丹药类别'}).getByRole('button',{name:'破境',exact:true}).click();await expect(timer).toBeVisible();}
 await expect(timer).toContainText('0 / 2 炉');await expect(page.getByRole('button',{name:'炼制中…',exact:true})).toBeDisabled();
 expect(g.countUnlockedItem(await saved(page),realm==='qi'?'alchemy_qi_pet':'pojing_pill_2')).toBe(0);
 await page.reload();await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();
 await expect(timer).toContainText('0 / 2 炉');
 const progressed=g.applyTimeTick(await saved(page),900).nextState;
 await page.evaluate(async player=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path) as typeof import('../src/stores/gameStore');await (useGameStore.getState() as unknown as {saveLocal:(x:unknown)=>Promise<void>}).saveLocal({player});},progressed);
 await expect(timer).toContainText('1 / 2 炉');expect(g.countUnlockedItem(await saved(page),realm==='qi'?'alchemy_qi_pet':'pojing_pill_2')).toBeGreaterThanOrEqual(8);
 await timer.scrollIntoViewIfNeeded();await page.screenshot({path:`/tmp/alchemy-timer-${width}.png`});
 const completed=g.applyTimeTick(await saved(page),900).nextState;await page.evaluate(async player=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path) as typeof import('../src/stores/gameStore');await (useGameStore.getState() as unknown as {saveLocal:(x:unknown)=>Promise<void>}).saveLocal({player});},completed);await expect(timer).toContainText('尚未开炉');expect(await timer.evaluate(el=>el.getBoundingClientRect().height)).toBe(68);expect(await page.locator('.alch-stage').evaluate(el=>el.clientHeight)).toBe(initialStageHeight);
});
