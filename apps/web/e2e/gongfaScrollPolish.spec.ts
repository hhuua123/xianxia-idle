import { enterWithPlayer } from './accountHelpers';
import {type Page} from '@playwright/test';
async function readyImages(page:Page) {
 await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.querySelectorAll<HTMLImageElement>('.gongfa-config img,.ns-main img')].map(i=>i.decode()));});
}
import {test,expect} from '@playwright/test';
import * as shared from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in shared?shared.default:shared) as typeof shared;
for(const [width,height] of [[375,812],[1280,720],[1366,768],[1920,1080]]) for(const dark of [false,true]) test(`scroll formation and compact neishi ${width} ${dark}`,async({page})=>{
 await page.setViewportSize({width,height});
 const now=Date.now();
 let p=g.createInitialPlayerState();p.realm={realmId:'qi',periodIndex:0,layer:1,cultivationMicro:0};p.lifespan.base=g.getRealmConfig('qi').baseLifespan;
 p=g.joinSect(p,'yuling').nextState;
 g.grantGongfa(p,'gf_yuling_attack_white');g.grantGongfa(p,'gf_yuling_defense_white');
 p.skills.activeSkillIds=['gf_yuling_attack_white'];
 p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,now),now),now,true);
 await enterWithPlayer(page, p);if(dark)await toggleTheme(page);
 await navigateTo(page,'功法');
 await expect(page.getByText('浏览六派图鉴')).toHaveCount(0);
 await expect(page.locator('.gongfa-origin-stage .gongfa-tier-name')).toHaveAttribute('data-tier','green');
 await page.getByRole('button',{name:'攻击功法',exact:true}).click();
 await expect(page.locator('.gongfa-formation-slots>li')).toHaveCount(3);
 await expect(page.locator('.gongfa-formation [data-locked=true]')).toHaveCount(2);
 await expect(page.locator('.gongfa-form-orb img')).toHaveCount(1);
 await readyImages(page);
 await page.screenshot({path:`/private/tmp/gongfa-scroll-attack-${width}-${dark}.png`});
 await page.getByRole('button',{name:'更换功法',exact:true}).click();
 await page.locator('.gongfa-choice').filter({hasText:'凝炁玄芒诀'}).getByRole('button').click();
 await expect(page.locator('.gongfa-formation h4').first()).toContainText('凝炁玄芒诀');
 await page.getByRole('button',{name:'防御功法',exact:true}).click();
 await expect(page.locator('.gongfa-formation-slots>li')).toHaveCount(2);
 await readyImages(page);
 await page.screenshot({path:`/private/tmp/gongfa-scroll-defense-${width}-${dark}.png`});
 await page.getByRole('button',{name:'更换功法',exact:true}).click();
 await page.locator('.gongfa-choice').filter({hasText:'生息护灵诀'}).getByRole('button',{name:'卸下',exact:true}).click();
 await expect(page.locator('.gongfa-formation h4').first()).toContainText('虚位待招');
 await page.locator('.gongfa-learned-list>li').filter({hasText:'抱元灵障诀'}).getByRole('button',{name:'护持',exact:true}).click();
 await expect(page.locator('.gongfa-formation h4').first()).toContainText('抱元灵障诀');
 await navigateTo(page,'内视');
 await expect(page.locator('[data-ns-stat]')).toHaveCount(11);
 if(width>=951) expect(await page.locator('.ns-main').evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true);
 await readyImages(page);
 await page.screenshot({path:`/private/tmp/neishi-compact-${width}-${dark}.png`});
 // 本命法宝筑基方开（crafting.json artifact.unlockRealm），练气角色的内视分页里没有这一项。
 await expect(page.getByRole('navigation',{name:'内视分页'}).getByRole('button',{name:'本命法宝',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
