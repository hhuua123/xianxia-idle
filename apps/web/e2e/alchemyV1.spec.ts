import { enterWithPlayer, settledPlayer, loginAs } from './accountHelpers';
import {test,expect} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const width of [375,1280])for(const dark of [false,true])test(`丹堂真实制丹与刷新 ${width} ${dark}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p.sect.rank=2;
 p.alchemy={...g.freshAlchemy(),learnedRecipes:['foundation_breakthrough'],rank:1,apprenticed:true};p.resources.herb=g.unitsToMicros(6000);p.resources.spiritStone=g.unitsToMicros(10000);

 for(const id of ['lingcao_2','jingpo_2'])p=g.addItem(p,id,100).nextState;
 p.mapProgress.lessons=[...g.GUIDE_MODULES];
 await enterWithPlayer(page, p);
 await page.setViewportSize({width,height:width===1280?800:900});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();
 await expect(page.locator('.alchemy-workshop')).toBeVisible();
 for(const kind of ['丹炉','地火']){
  await page.getByRole('button',{name:`更换${kind}`,exact:true}).click();
  const picker=page.getByRole('dialog',{name:`更换${kind}`,exact:true});
  await expect(picker.getByRole('region',{name:`自有${kind}`})).toContainText('无');
  await expect(picker.getByRole('region',{name:'当前使用'})).toContainText(kind==='丹炉'?'宗门公用丹炉':'宗门地火');
  if(kind==='丹炉')await picker.getByRole('button',{name:'返回炼丹',exact:true}).click();else await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();await expect(page.locator('.alchemy-workshop')).toBeVisible();
 }
 if(width===375) {
  await page.getByRole('button',{name:'丹方录',exact:true}).click();
  await expect(page.getByLabel('丹方目录')).toBeVisible();
  await page.getByRole('button',{name:'备料开炉'}).click();
  await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeInViewport();
 }
 await expect(page.getByRole('button',{name:'引火开炉',exact:true})).toBeEnabled();
 // 炼丹改为计时：每炉 15 分钟由服务端按时间结算，开炉后只生成炼丹任务（每炉 8–12 颗）。
 await page.getByRole('button',{name:'引火开炉',exact:true}).click();await expect(page.locator('.action-notice-stack')).toContainText(/已开炉 · 共\d+炉，每炉15分钟/);
 const before=await settledPlayer(page);const job=before.alchemy!.job!;expect(job.recipeId).toBe('foundation_breakthrough');expect(job.quantities.length).toBeGreaterThan(0);
 for(const q of job.quantities){expect(q).toBeGreaterThanOrEqual(8);expect(q).toBeLessThanOrEqual(12);}
 if(width===375){
   await expect(page.getByRole('region',{name:'炼丹倒计时'})).toBeInViewport();
   await page.getByRole('button',{name:'备料开炉'}).click();
 }
 await page.getByRole('button',{name:'培草 · 前往洞府',exact:true}).click();await page.getByRole('button',{name:'返回丹堂',exact:true}).click();await expect(page.locator('.alchemy-furnace h2')).toContainText('筑基破境丹');
 if(width===1280){const box=await page.getByRole('button',{name:'炼制中…',exact:true}).boundingBox();expect(box!.x+box!.width).toBeLessThanOrEqual(width);expect(box!.y+box!.height).toBeLessThanOrEqual(800);}
 await page.screenshot({path:`/private/tmp/alchemy-${width}-${dark?'dark':'light'}.png`,fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.reload();await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'查看丹炉',exact:true}).click();const after=await settledPlayer(page);expect(after.alchemy!.job!.quantities).toEqual(job.quantities);expect(after.alchemy!.lastReceipt).toEqual(before.alchemy!.lastReceipt);
 await page.getByRole('button',{name:'返回丹堂',exact:true}).click();await expect(page.getByText('备礼请益',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'拜师与考核',exact:true}).click();await expect(page.getByRole('button',{name:'领取心得 · 参加考核',exact:true})).toBeDisabled();
});

test('真实HTTP炼丹缺回执→刷新→丹堂核对原请求，版本、动作、材料和成丹只变化一次',async({page})=>{
 await page.goto('/');await loginAs(page, 'browser_alchemy', 'browser-alchemy-password');await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();
 await page.getByRole('button',{name:'备料开炉'}).click();
 let damage=true;const requests:unknown[]=[];let committed:any;
 await page.route('**/api/sync/gongfa-v1',async route=>{
  const body=route.request().postDataJSON();const isAlchemy=body.actions?.some((a:any)=>a.kind==='growth'&&a.command.type==='alchemy');
  const response=await route.fetch();const data=await response.json();
  if(isAlchemy){requests.push(body);committed=data;if(damage)data.actionResults=[];}
  await route.fulfill({response,json:data});
 });
 await page.getByRole('button',{name:'引火开炉',exact:true}).click();await expect(page.locator('.action-status-stack')).toContainText('结果尚未确认');
 const original=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-online-session-v1')!));expect(original.pendingActions).toHaveLength(1);expect(original.alchemySent).toBe(true);
 // 纯云端：刷新后回执仍未确认，读档页停住并保留原请求，经「重新连接」重发核对。
 await page.reload();await expect(page.getByRole('status')).toContainText('丹堂回执未确认');
 damage=false;await page.getByRole('button',{name:'重新连接',exact:true}).click();
 await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'查看丹炉',exact:true}).click();
 await page.getByRole('button',{name:'备料开炉'}).click();
 // 炼丹为计时任务，核对成功后炉中正在炼制。
 await expect(page.getByRole('button',{name:'炼制中…',exact:true})).toBeVisible();
 const recovered=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-online-session-v1')!));expect(recovered.pendingActions).toEqual([]);expect(recovered.version).toBe(original.version+1);expect(recovered.state.resources.herb).toBe(original.state.resources.herb-g.unitsToMicros(800));expect(recovered.state.alchemy.lastReceipt.batches).toBe(1);expect(recovered.state.alchemy.lastReceipt).toEqual(committed.state.alchemy.lastReceipt);
 for(const r of requests)expect(r).toEqual(requests[0]);
 await page.screenshot({path:'/private/tmp/alchemy-online-recovered.png',fullPage:true});
});
