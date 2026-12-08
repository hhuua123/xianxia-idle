import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme,inspectAtlasNode} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const width of [375,1280])for(const dark of [false,true])test(`副本宝箱进度整数显示且按原轮次领取 ${width} ${dark}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='qi';p.lifespan.base=g.getRealmConfig('qi').baseLifespan;p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p.mapProgress.realms.qingshilin.exploration=10;p.mapProgress.currentMapNodeId='qingshilin';
 await page.addInitScript(player=>{if(localStorage.getItem('chest-label-seeded'))return;localStorage.setItem('chest-label-seeded','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:8,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);
 await page.setViewportSize({width,height:800});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'大地图');await inspectAtlasNode(page,'青石林');
 const boxes=page.locator('.map-chests');await expect(boxes).toBeVisible();
 for(const percent of [33,67,100]){const chest=boxes.getByRole('button',{name:`领取${percent}%宝箱`,exact:true});await expect(chest).toBeVisible();await expect(chest).toContainText(`${percent}%`);expect(await chest.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);}
 await expect(boxes).not.toContainText(/\d+\.\d/);await expect(boxes.getByRole('button',{name:'领取67%宝箱',exact:true})).toBeDisabled();
 await boxes.screenshot({path:`/private/tmp/map-chest-integers-${width}-${dark}.png`});
 await boxes.getByRole('button',{name:'领取33%宝箱',exact:true}).click();await expect(boxes.getByRole('button',{name:'领取33%宝箱',exact:true})).toBeDisabled();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player.mapProgress.realms.qingshilin.claimedMilestones)).toEqual([10]);
 await page.getByRole('button',{name:/^(进入|继续)山中历练$/}).click();const expedition=page.locator('.expedition-dialog');
 for(const percent of [33,67,100])await expect(expedition.getByRole('button',{name:`领取${percent}%宝箱`,exact:true})).toBeVisible();
});
