import { enterWithPlayer } from './accountHelpers';
import {test,expect} from '@playwright/test';
import * as shared from '@xianxia/shared';
import {navigateTo} from './lobbyHelpers';
const g=('default' in shared?shared.default:shared) as typeof shared;
for(const width of [375,1280]) test(`灵兽图鉴隐藏未解锁形态 ${width}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='qi';p.lifespan.base=g.getRealmConfig('qi').baseLifespan;
 p=g.joinSect(p,'qingyun').nextState;
 // 灵兽 V3 领养带随机资质，须给定种子（此处只为预置存档，任意固定值即可）。
 const adopt=g.executePetAction(p,g.queryPetOffer(p,{type:'starter',speciesId:'wolf'}).action,{},{keyLow:1,keyHigh:2});
 expect(adopt.ok).toBe(true);p=adopt.nextState;
 await enterWithPlayer(page, p);
 await page.setViewportSize({width,height:900});await page.goto('/');await navigateTo(page,'灵兽');
 await page.getByRole('button',{name:/^图鉴/}).click(); // V3 灵兽苑分区为按钮
 await expect(page.locator('.pet-codex-form:enabled')).toHaveCount(1);
 await expect(page.locator('.pet-codex-form:disabled')).toHaveCount(23);
 await expect(page.locator('.pet-codex-form:disabled img')).toHaveCount(0);
 await expect(page.locator('.pet-codex')).not.toContainText('逐风灵狼');
 await expect(page.locator('.pet-codex-form:enabled')).toContainText('青狼');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`/private/tmp/pet-codex-locked-${width}.png`,fullPage:true});
 await page.locator('.pet-codex-form:enabled').click();await expect(page.locator('.pet-codex-detail')).toBeVisible();
});
