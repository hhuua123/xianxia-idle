import { enterWithPlayer, storePlayer, loginAs } from './accountHelpers';
import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const width of [375,1280])for(const dark of [false,true])test(`长老丹方购买、持方炼丹、限售 ${width} ${dark}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p.sect.rank=2;
 p.alchemy={...g.freshAlchemy(),rank:1,apprenticed:true};p.resources.herb=g.unitsToMicros(6000);p.resources.spiritStone=g.unitsToMicros(10000);for(const id of ['lingcao_2','jingpo_2'])p=g.addItem(p,id,100).nextState;
 p.mapProgress.lessons=[...g.GUIDE_MODULES];
 await enterWithPlayer(page, p);
 await page.setViewportSize({width,height:900});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();if(width===375)await page.getByRole('button',{name:'备料开炉',exact:true}).click();await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeDisabled();await expect(page.getByText('尚未掌握此丹方，请向炼丹长老购买',{exact:true})).toBeVisible();await page.getByRole('button',{name:'返回丹堂',exact:true}).click();
 await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();
 const shop=page.getByRole('region',{name:'长老丹药铺'}),card=shop.locator('article').filter({hasText:'筑基破境丹'});
 await card.getByRole('button',{name:'查看筑基破境丹丹方',exact:true}).click();if(width===375){await expect(page.getByRole('dialog',{name:'丹药货品详情',exact:true})).toBeVisible();await page.keyboard.press('Escape');}await shop.getByRole('navigation',{name:'货架类别'}).getByRole('button',{name:'心魔',exact:true}).click();await expect(card).toHaveCount(0);await shop.getByRole('navigation',{name:'货架类别'}).getByRole('button',{name:'全部',exact:true}).click();
 await card.getByRole('button',{name:'购得丹方',exact:true}).click();await expect(page.getByRole('dialog',{name:'请授丹方',exact:true})).toHaveCount(0);await expect(card.getByRole('button',{name:'已掌握',exact:true})).toBeDisabled();
 await shop.getByRole('button',{name:'购买丹药',exact:true}).click();const pill=shop.locator('article').filter({hasText:'筑基破境丹'});
 await pill.getByLabel('筑基破境丹购买数量',{exact:true}).fill('3');
 await pill.getByRole('button',{name:'购买筑基破境丹',exact:true}).click();
 await expect(pill).toContainText('今日可购 0 / 3');await expect(pill.getByRole('button',{name:'购买筑基破境丹',exact:true})).toBeDisabled();
 const state=await storePlayer(page);expect(state.resources.spiritStone).toBe(g.unitsToMicros(8410));expect(state.alchemy!.learnedRecipes).toEqual(['foundation_breakthrough']);expect(state.alchemy!.crafted).toEqual({});
 await page.getByRole('dialog',{name:/交流/}).evaluate(el=>{el.scrollTop=0;});if(width===1280)expect((await page.getByRole('dialog',{name:/交流/}).boundingBox())!.width).toBeGreaterThan(1000);await page.screenshot({path:`/private/tmp/alchemy-shop-${width}-${dark?'dark':'light'}.png`,fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'结束会面'}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();if(width===375)await page.getByRole('button',{name:'备料开炉',exact:true}).click();await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeEnabled();await page.getByRole('button',{name:'引火开炉',exact:true}).click();await expect(page.getByRole('region',{name:'炼丹倒计时'})).toBeVisible();
 await page.reload();await navigateTo(page,'宗门');await expect(page.getByRole('region',{name:'师门子页',exact:true})).toBeVisible();await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();await expect(card.getByRole('button',{name:'已掌握',exact:true})).toBeDisabled();
});

test('真实HTTP购丹缺回执→刷新→长老核对原请求，只扣费发货一次',async({page})=>{
 await page.goto('/');await loginAs(page, 'browser_alchemy', 'browser-alchemy-password');
 async function openShop(){await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();await page.getByRole('button',{name:'购买丹药',exact:true}).click();}
 await openShop();
 await page.getByRole('navigation',{name:'货架类别'}).getByRole('button',{name:'灵兽',exact:true}).click();
 let damage=true;const requests:unknown[]=[];let committed:sharedModule.SyncResponse|undefined;
 await page.route('**/api/sync/gongfa-v1',async route=>{const body=route.request().postDataJSON();const response=await route.fetch();const data=await response.json();if(body.actions?.some((a:{kind:string;command?:{type:string;intent?:{type:string}}})=>a.kind==='growth'&&a.command?.type==='alchemy'&&a.command.intent?.type==='buyPill')){requests.push(body);committed=structuredClone(data);if(damage)data.actionResults=[];}await route.fulfill({response,json:data});});
 await page.locator('.alchemy-shop-list article').filter({hasText:'兽脉固基丹'}).getByRole('button',{name:'购买兽脉固基丹',exact:true}).click();const modal=page.getByRole('dialog',{name:/交流/});await expect(modal.getByRole('status').filter({hasText:'尚未确认'})).toBeVisible();
 await modal.getByRole('button',{name:'核对原请求'}).click({trial:true});
 const before=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-online-session-v1')!));expect(before.pendingActions).toHaveLength(1);expect(before.alchemySent).toBe(true);
 // 灵兽破境丹已更名「兽脉固基丹」。纯云端：刷新后读档页先重发原请求核对，回执完整后才进入游戏。
 damage=false;await page.reload();await openShop();
 await expect(page.getByRole('button',{name:'核对原请求',exact:true})).toHaveCount(0);
 const after=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-online-session-v1')!));expect(after.pendingActions).toEqual([]);expect(after.version).toBe(before.version+1);expect(after.state.resources.spiritStone).toBe(before.state.resources.spiritStone-g.unitsToMicros(85));expect(after.state.alchemy.lastReceipt).toEqual(committed!.state.alchemy!.lastReceipt);for(const r of requests)expect(r).toEqual(requests[0]);
});

test('旧开发存档取消炼丹资格，物品和已服丹记录保留',async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p.sect.rank=2;p.alchemy={...g.freshAlchemy(),rank:3,apprenticed:true,used:{alchemy_foundation_health:2}};delete p.alchemy.rulesVersion;p=g.addItem(p,'alchemy_foundation_pet',7).nextState;
 p.mapProgress.lessons=[...g.GUIDE_MODULES];
 await enterWithPlayer(page, p);await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();await expect(page.getByRole('button',{name:'尚未拜师',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeDisabled();
 const saved=await storePlayer(page);expect(saved.alchemy).toMatchObject({rulesVersion:2,rank:0,apprenticed:false,learnedRecipes:[],used:{alchemy_foundation_health:2}});expect(g.countUnlockedItem(saved,'alchemy_foundation_pet')).toBe(7);
});
