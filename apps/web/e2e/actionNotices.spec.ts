import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const width of [375,1280])for(const dark of [false,true])test(`公共上浮提示：购丹方、弹窗内可见、淡出与重复购买 ${width} ${dark}`,async({page})=>{
 test.setTimeout(45000);
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p.sect.rank=2;p.alchemy={...g.freshAlchemy(),rank:1,apprenticed:true};p.resources.spiritStone=g.unitsToMicros(25000);
 await page.addInitScript(player=>{if(localStorage.getItem('action-notice-seeded'))return;localStorage.setItem('action-notice-seeded','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:8,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);
 await page.setViewportSize({width,height:width===375?667:800});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();
 const shop=page.getByRole('region',{name:'长老丹药铺'}),card=shop.locator('article').filter({hasText:'筑基破境丹'});
 await card.getByRole('button',{name:'购得丹方',exact:true}).click();await page.getByRole('dialog',{name:'请授丹方',exact:true}).getByRole('button',{name:'确认购买',exact:true}).click();
 const notice=page.locator('.floating-text.is-action-notice').filter({hasText:'丹方已掌握，可前往丹房配药'});
 await expect(notice).toHaveCount(1);await expect(notice).toHaveCSS('opacity','1');await expect(notice).toHaveCSS('animation-name','action-notice-rise');await expect(notice).toBeInViewport({ratio:1});await expect(shop.getByText('丹方已掌握，可前往丹房配药',{exact:true})).toHaveCount(0);
 expect(await page.locator('.floating-text-layer').evaluate(el=>el.matches(':popover-open'))).toBe(true);await expect(page.getByRole('dialog',{name:/交流/})).toBeVisible();await expect(card.getByRole('button',{name:'已掌握',exact:true})).toBeDisabled();
 const firstY=(await notice.boundingBox())!.y;await page.screenshot({path:`/private/tmp/action-notice-manual-${width}-${dark}.png`});
 await expect.poll(()=>notice.evaluate(el=>Number(getComputedStyle(el).opacity))).toBeLessThan(.9);expect((await notice.boundingBox())!.y).toBeLessThan(firstY);await expect(notice).toHaveCount(0,{timeout:6500});
 await shop.getByRole('button',{name:'购买丹药',exact:true}).click();const pill=shop.locator('article').filter({hasText:'筑基破境丹'});
 async function buy(){await pill.getByRole('button',{name:'购入一颗',exact:true}).click();await page.getByRole('dialog',{name:'购入灵丹',exact:true}).getByRole('button',{name:'确认购买',exact:true}).click();}
 await buy();await buy();const repeated=page.locator('.floating-text.is-action-notice').filter({hasText:'购得 筑基破境丹 1颗，已收入纳戒'});await expect(repeated).toHaveCount(1);await expect(repeated).toHaveCount(0,{timeout:6500});await buy();await expect(repeated).toHaveCount(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
});
test('重置存档后成功提示属于新角色，旧提示清理不会抹掉同文案的新提示',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'天道调试器',exact:true}).click();
 const result=page.locator('.floating-text.is-action-notice').filter({hasText:'本地存档已重置，已返回大厅。'});
 await page.getByRole('button',{name:'一键重置存档',exact:true}).click();await expect(result).toHaveCount(1);await expect(result).toHaveCSS('opacity','1');await expect(result).toHaveCount(0,{timeout:6500});
 await page.getByRole('button',{name:'一键重置存档',exact:true}).click();await expect(result).toHaveCount(1);await expect(result).toHaveCSS('opacity','1');
});
