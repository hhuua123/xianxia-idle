import {test,expect,type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,inspectAtlasNode} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
async function seed(page:Page,stamina=10){
 let p=g.createInitialPlayerState();p.realm.realmId='yuanying';p.lifespan.base=g.getRealmConfig('yuanying').baseLifespan;
 p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p=g.applyDailyStaminaReset(p,g.getMapDayKey(Math.floor(Date.now()/1000)));p.stamina.current=stamina;p.stamina.reserve=0;
 p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin.exploration=g.MAP_CONFIG.explorationMax;p.mapProgress.realms.qingshilin.bossDefeated=true;
 await page.addInitScript(player=>{if(localStorage.getItem('auto-battle-seeded'))return;localStorage.setItem('auto-battle-seeded','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:8,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);
 await page.goto('/');await navigateTo(page,'大地图');await inspectAtlasNode(page,'青石林');
 await page.getByRole('button',{name:'开启自动历练',exact:true}).click();
}
for(const width of [375,1280])test(`自动历练等待演出并连续播放，关闭停止 ${width}`,async({page})=>{
 test.setTimeout(60000);await page.setViewportSize({width,height:800});await seed(page);
 const battle=page.getByRole('dialog',{name:'自动历练战报',exact:true}),counter=page.locator('.auto-expedition [role=status]');
 await expect(battle).toBeVisible();await battle.getByRole('button',{name:'暂停回放'}).click();
 await page.waitForTimeout(5200);await expect(counter).toContainText('已历练 1 场');
 await battle.getByRole('button',{name:'继续回放'}).click();await expect(counter).toContainText('已历练 2 场',{timeout:25000});
 await battle.getByRole('button',{name:'跳过直达结算'}).click();await expect(counter).toContainText('已历练 3 场');
 await battle.getByRole('button',{name:'停止自动历练并关闭'}).click();await page.waitForTimeout(2500);await expect(counter).toContainText('已历练 3 场');await expect(battle).not.toBeVisible();
 await page.getByRole('button',{name:'查看最近战报'}).click();await battle.getByRole('button',{name:'跳过直达结算'}).click();await page.waitForTimeout(2000);await expect(counter).toContainText('已历练 3 场');
});
test('精力用尽后停止，保留最后一场结算',async({page})=>{
 await seed(page,1);const battle=page.getByRole('dialog',{name:'自动历练战报',exact:true});await expect(battle).toBeVisible();await battle.getByRole('button',{name:'跳过直达结算'}).click();
 await expect(page.locator('.auto-expedition [role=status]')).toContainText('精力不足');await expect(battle).toBeVisible();await expect(battle.getByRole('heading',{name:'胜出 · 收势'})).toBeVisible();await battle.getByRole('button',{name:'关闭',exact:true}).click();await expect(page.getByRole('button',{name:'开启自动历练',exact:true})).toBeDisabled();
});
test('同地图切档立即停自动，不在新档额外开战',async({page})=>{
 await seed(page);const battle=page.getByRole('dialog',{name:'自动历练战报',exact:true});await expect(battle).toBeVisible();await battle.getByRole('button',{name:'暂停回放'}).click();
 const nonce=await page.evaluate(async()=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path);const state=useGameStore.getState();const player=structuredClone(state.player);useGameStore.setState({player,inventorySaveEpoch:state.inventorySaveEpoch+1});return player.mapProgress.actionNonce as number;});
 await expect(battle).not.toBeVisible();await expect(page.getByRole('button',{name:'开启自动历练',exact:true})).toBeVisible();await page.waitForTimeout(2500);
 expect(await page.evaluate(async()=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path);return useGameStore.getState().player.mapProgress.actionNonce as number;})).toBe(nonce);
});
