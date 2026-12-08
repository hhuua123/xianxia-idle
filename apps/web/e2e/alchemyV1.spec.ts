import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const width of [375,1280])for(const dark of [false,true])test(`丹堂真实制丹与刷新 ${width} ${dark}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p.sect.rank=2;
 p.alchemy={...g.freshAlchemy(),learnedRecipes:['foundation_breakthrough'],rank:1,apprenticed:true};p.resources.herb=g.unitsToMicros(6000);p.resources.spiritStone=g.unitsToMicros(10000);

 for(const id of ['lingcao_2','jingpo_2'])p=g.addItem(p,id,100).nextState;
 await page.addInitScript(player=>{if(localStorage.getItem('alchemy-fixture'))return;localStorage.setItem('alchemy-fixture','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:7,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);
 await page.setViewportSize({width,height:width===1280?800:900});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();
 await expect(page.locator('.alchemy-workshop')).toBeVisible();await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeEnabled();
 for(const kind of ['丹炉','地火']){
  await page.getByRole('button',{name:`更换${kind}`,exact:true}).click();
  const picker=page.getByRole('dialog',{name:`更换${kind}`,exact:true});
  await expect(picker.getByRole('region',{name:`自有${kind}`})).toContainText('无');
  await expect(picker.getByRole('region',{name:'当前使用'})).toContainText(kind==='丹炉'?'宗门公用丹炉':'宗门地火');
  if(kind==='丹炉')await picker.getByRole('button',{name:'返回炼丹',exact:true}).click();else await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();await expect(page.locator('.alchemy-workshop')).toBeVisible();
 }
 await page.getByRole('button',{name:'引火开炉',exact:true}).click();await expect(page.locator('.action-notice-stack')).toContainText('开炉成丹');await page.getByRole('dialog',{name:'丹成 · 炉火暂歇'}).getByRole('button',{name:'关闭',exact:true}).click();
 const before=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);expect(before.alchemy.lastReceipt.quantity).toBeGreaterThanOrEqual(8);expect(before.alchemy.lastReceipt.quantity).toBeLessThanOrEqual(12);
 await page.getByRole('button',{name:'培草 · 前往洞府',exact:true}).click();await page.getByRole('button',{name:'返回丹堂 · 继续配药',exact:true}).click();await expect(page.locator('.alchemy-furnace h2')).toContainText('筑基破境丹');
 if(width===1280){const box=await page.getByRole('button',{name:'引火开炉',exact:true}).boundingBox();expect(box!.x+box!.width).toBeLessThanOrEqual(width);expect(box!.y+box!.height).toBeLessThanOrEqual(800);}
 await page.screenshot({path:`/private/tmp/alchemy-${width}-${dark?'dark':'light'}.png`,fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.reload();await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();const after=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);expect(after.alchemy.lastReceipt).toEqual(before.alchemy.lastReceipt);
 await page.getByRole('button',{name:'返回丹堂',exact:true}).click();await expect(page.getByText('备礼请益',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'拜师与考核',exact:true}).click();await expect(page.getByRole('button',{name:'领取心得 · 参加考核',exact:true})).toBeDisabled();
});

test('真实HTTP炼丹缺回执→刷新→丹堂核对原请求，版本、动作、材料和成丹只变化一次',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'设置',exact:true}).click();const settings=page.getByRole('dialog',{name:'系统设置'});
 await settings.getByLabel('账号',{exact:true}).fill('browser_alchemy');await settings.getByLabel('密码',{exact:true}).fill('browser-alchemy-password');await settings.getByRole('button',{name:'登录云籍',exact:true}).click();await expect(settings).toBeHidden();await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();
 let damage=true;const requests:unknown[]=[];let committed:any;
 await page.route('**/api/sync/gongfa-v1',async route=>{
  const body=route.request().postDataJSON();const isAlchemy=body.actions?.some((a:any)=>a.kind==='growth'&&a.command.type==='alchemy');
  const response=await route.fetch();const data=await response.json();
  if(isAlchemy){requests.push(body);committed=data;if(damage)data.actionResults=[];}
  await route.fulfill({response,json:data});
 });
 await page.getByRole('button',{name:'引火开炉',exact:true}).click();await expect(page.locator('.action-notice-stack')).toContainText('未确认');
 const original=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-online-session-v1')!));expect(original.pendingActions).toHaveLength(1);expect(original.alchemySent).toBe(true);
 await page.reload();await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'核对原请求',exact:true})).toBeVisible();
 damage=false;await page.getByRole('button',{name:'核对原请求',exact:true}).click();await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeEnabled();
 const recovered=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-online-session-v1')!));expect(recovered.pendingActions).toEqual([]);expect(recovered.version).toBe(original.version+1);expect(recovered.state.resources.herb).toBe(original.state.resources.herb-g.unitsToMicros(800));expect(recovered.state.alchemy.lastReceipt.batches).toBe(1);expect(recovered.state.alchemy.lastReceipt).toEqual(committed.state.alchemy.lastReceipt);
 for(const r of requests)expect(r).toEqual(requests[0]);
 await page.screenshot({path:'/private/tmp/alchemy-online-recovered.png',fullPage:true});
});
