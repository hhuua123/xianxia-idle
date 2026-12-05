import {test,expect,type Page} from '@playwright/test';
import * as shared from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
const g=('default'in shared?shared.default:shared) as typeof shared;
const now=1800000000000,key='xianxia-local-save-gongfa-v1-r1';
const farmCost=g.CAVE_BALANCE_V2_LEVELS[10].farm.upgrade,fmt=(n:number)=>n.toLocaleString('en-US');
function create(){
 const p=g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true));
 p.realm={...p.realm,realmId:'foundation',periodIndex:0,layer:1};p.lifespan.base=220;p.spiritArrayLevel=20;
 p.spiritQi=100;p.qiV2!.rootTested=true;p.qiV2!.pool='1000';p.qiV2!.poolEscrow='222';
 for(const id of g.CAVE_V2_IDS)p.caveFacilityLevels[id]=11;
 // Balance V2: farm 11→12 costs 2,160 wood; 199 wood remains for the (unchanged) array price.
 p.resources={...p.resources,wood:g.unitsToMicros(farmCost+199),iron:g.unitsToMicros(133),herb:g.unitsToMicros(133),spiritStone:g.unitsToMicros(505)};
 return p;
}
async function start(page:Page,p:shared.PlayerState){
 await page.clock.install({time:now});await page.clock.pauseAt(new Date(now));
 await page.addInitScript(({p,key})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schemaVersion:9,revision:1,player:p,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},{p,key});
 await page.goto('/');await page.clock.runFor(300);
}
for(const width of [375,1280])for(const dark of [false,true])test(`joint prices and manual pool ${width} ${dark}`,async({page})=>{
 await page.setViewportSize({width,height:width===375?812:800});
 await start(page,create());if(dark)await toggleTheme(page);
 await navigateTo(page,'洞府');await page.getByRole('button',{name:'灵田',exact:true}).click();
 const farm=page.getByRole('region',{name:'灵田',exact:true});
 await expect(farm.getByText(`灵木 ${fmt(farmCost+199)} / ${fmt(farmCost)} · 驻守上限 +2`,{exact:true})).toBeVisible();
 await expect(farm).toContainText(fmt(g.CAVE_BALANCE_V2_LEVELS[10].farm.capacity));
 await page.screenshot({path:`/private/tmp/joint-cave-${width}-${dark}.png`,fullPage:true});
 await farm.getByRole('button',{name:'扩建仓储',exact:true}).click();
 await expect(farm.getByRole('heading')).toContainText('12 级');
 const afterFarm=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!).player,key);
 expect(afterFarm.resources.wood).toBe(g.unitsToMicros(199));
 await navigateTo(page,'灵根');
 const array=page.getByRole('region',{name:'聚灵阵',exact:true});
 await expect(array.getByRole('group',{name:'布阵材料 持有 / 所需'}).getByRole('button')).toHaveCount(4);
 await expect(array.getByRole('button',{name:'前往灵脉筹备布阵灵石'})).toContainText('505 / 505');
 await expect(array).toContainText('69,120');
 await page.screenshot({path:`/private/tmp/joint-array-${width}-${dark}.png`,fullPage:true});
 await page.getByRole('button',{name:'提取 / 兑换 ›'}).click();
 const pool=page.getByRole('dialog',{name:'灵池',exact:true});
 await expect(pool).toContainText('可存八小时产量');
 await pool.getByRole('button',{name:'提取 354 至主阵',exact:true}).click();
 await expect(pool.getByRole('status')).toContainText('已完成提取');
 await expect(pool).toContainText('646');
 await expect(pool.getByRole('button',{name:'主阵已满或灵池暂无可提取灵气'})).toBeDisabled();
 const result=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!).player,key);
 expect([result.spiritQi,result.qiV2.pool,result.qiV2.poolEscrow]).toEqual([454,'646','222']);
 await page.screenshot({path:`/private/tmp/joint-pool-${width}-${dark}.png`,fullPage:true});
 await page.keyboard.press('Escape');
 await array.getByRole('button',{name:'升阵至 21 级'}).click();
 await expect(array).toContainText('21 级');
 const upgraded=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!).player,key);
 expect(upgraded.resources.spiritStone).toBe(0);expect(upgraded.resources.wood).toBe(g.unitsToMicros(84));
 expect(upgraded.resources.iron).toBe(g.unitsToMicros(32));
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('exact stone shortage prevents payment; source return restores focus',async({page})=>{
 const p=create();p.resources.spiritStone=g.unitsToMicros(504);await start(page,p);await navigateTo(page,'灵根');
 const array=page.getByRole('region',{name:'聚灵阵',exact:true});
 await expect(array.getByRole('button',{name:'升阵至 21 级'})).toBeDisabled();
 await expect(array).toContainText('灵石尚未备齐');
 await array.getByRole('button',{name:'前往灵脉筹备布阵灵石'}).click();
 await expect(page.getByRole('region',{name:'灵脉',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'返回聚灵阵'}).click();
 await expect(array.getByRole('button',{name:'前往灵脉筹备布阵灵石'})).toBeFocused();
 await page.screenshot({path:'/private/tmp/joint-array-shortage.png',fullPage:true});
});

test('online array receipt loss survives refresh; retry charges once and pool transfer uses authoritative receipt',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'设置',exact:true}).click();
 const auth=page.getByRole('dialog',{name:'系统设置'});
 await auth.getByLabel('账号',{exact:true}).fill('browser_joint_economy');
 await auth.getByLabel('密码',{exact:true}).fill('browser-joint-password');
 await auth.getByRole('button',{name:'登录云籍',exact:true}).click();await expect(auth).toBeHidden();
 await navigateTo(page,'灵根');
 const array=page.getByRole('region',{name:'聚灵阵',exact:true});
 const requests:unknown[]=[];let committed:shared.SyncResponse|undefined;let outage=true;
 await page.route('**/api/sync/gongfa-v1',async route=>{
  const payload=route.request().postDataJSON();
  if(!payload.actions.some((action:{kind:string})=>action.kind==='upgradeArray'))return route.continue();
  requests.push(payload);
  if(committed && outage)return route.fulfill({status:503,json:{message:'fixture outage continues'}});
  const response=await route.fetch();
  if(!committed){
   expect(response.status()).toBe(200);committed=await response.json();
   return route.fulfill({status:503,json:{message:'fixture: committed response lost'}});
  }
  return route.fulfill({response});
 });
 await array.getByRole('button',{name:'升阵至 21 级',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'服务暂忙'})).toBeVisible();
 await expect(array.getByRole('heading',{name:'聚灵阵 20 级',exact:true})).toBeVisible();
 await expect(array.getByRole('button',{name:'升阵至 21 级',exact:true})).toBeDisabled();
 await page.screenshot({path:'/private/tmp/joint-online-unconfirmed.png',fullPage:true});
 await page.reload();await navigateTo(page,'灵根');
 await expect(page.getByRole('button',{name:'核对同步',exact:true})).toBeVisible();
 const recovered=page.waitForResponse(r=>r.url().includes('/api/sync/gongfa-v1') &&
  r.request().postDataJSON()?.actions?.some((a:{kind:string})=>a.kind==='upgradeArray') && r.status()===200);
 outage=false;
 await page.getByRole('button',{name:'核对同步',exact:true}).click();
 const body=await (await recovered).json() as shared.SyncResponse;
 await expect(array.getByRole('heading',{name:'聚灵阵 21 级',exact:true})).toBeVisible();
 // Reload resumes the original request; explicit retry resumes it again after the outage.
 expect(requests).toHaveLength(3);expect(requests[1]).toEqual(requests[0]);expect(requests[2]).toEqual(requests[0]);
 expect(body.version).toBe(committed!.version);
 expect(body.actionResults).toEqual(committed!.actionResults);
 expect(body.state.resources).toMatchObject({wood:0,iron:0,herb:0,spiritStone:0});
 await page.getByRole('button',{name:'提取 / 兑换 ›',exact:true}).click();
 const pool=page.getByRole('dialog',{name:'灵池',exact:true});
 const transfer=page.waitForResponse(r=>r.url().includes('/api/sync/gongfa-v1') &&
  r.request().postDataJSON()?.actions?.some((a:{kind:string})=>a.kind==='withdrawQi') && r.status()===200);
 await pool.getByRole('button',{name:/^提取 .* 至主阵$/}).click();
 const result=await (await transfer).json() as shared.SyncResponse;
 const receipt=result.actionResults?.[0] as {from:string;resource:string;transferred:number};
 expect(receipt).toMatchObject({from:'pool',resource:'qi'});expect(receipt.transferred).toBeGreaterThan(0);
 expect(result.state.qiV2?.pool).toBe(String(1000-receipt.transferred));
 expect(result.state.resources.spiritStone).toBe(0);
 await expect(pool.getByRole('status')).toContainText('取回已确认');
 await page.screenshot({path:'/private/tmp/joint-online-recovered.png',fullPage:true});
});
