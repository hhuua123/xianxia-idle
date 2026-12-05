import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {test,expect,type Page} from '@playwright/test';
import * as shared from '@xianxia/shared';
import type {PlayerState} from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';

const g=('default' in shared?shared.default:shared) as typeof shared;
const at=new Date('2026-12-01T12:00:00+08:00');
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
function fixture(tested=true) {
  const p=g.createInitialPlayerState();
  p.spiritQi=g.getSpiritArrayLevel(1).poolCapacity;
  if(!tested) return p;
  for(let key=0;key<1000;key++){
    const out=g.testSpiritRoots(p,key,1);
    if(out.detail?.affinity.join()==='earth') return out.nextState;
  }
  throw new Error('Missing valid earth affinity fixture');
}
async function start(page:Page,p:PlayerState,width:number,height:number){
  await page.setViewportSize({width,height});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.install({time:at});
  await page.clock.pauseAt(new Date(at.getTime()+1000));
  await page.addInitScript((player)=>{
    localStorage.setItem('xianxia-local-save-v1',JSON.stringify({
      schemaVersion:7,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1,
    }));
  },p);
  await page.goto('/');
  await navigateTo(page,'灵根');
}
const saved=(page:Page):Promise<PlayerState>=>page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);

const files={LG01:'01_overview',LG02:'02_milestone_result',LG03:'03_array_upgrade',LG04:'04_resonance'} as const;
type Case=keyof typeof files;
async function capture(page:Page,id:Case|string,width:number,height:number,confirmed=false){
  const dir=process.env.LINGGEN_EVIDENCE_DIR;
  if(!dir) return;
  mkdirSync(dir,{recursive:true});
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await Promise.all([...document.querySelectorAll<HTMLImageElement>('.lg-shell img')].map((img)=>img.decode()));
  });
  const name=(files[id as Case]??id)+`_${width}x${height}`;
  await page.screenshot({path:join(dir,name+'.png'),animations:'disabled'});
  const anchors=await page.evaluate(()=>Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>('[data-lg-anchor]')].map((el)=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return [el.dataset.lgAnchor,[x,y,width,height]];
    }),
  ));
  writeFileSync(join(dir,name+'.json'),JSON.stringify({id,width,height,dpr:1,zoom:100,fixtureTime:at.toISOString(),
    mode:'offline',confirmed,anchors},null,2));
}
async function reachable(page:Page,name:string){
  const control=button(page,name);
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeInViewport();
  const hitArea=await control.boundingBox();
  expect(hitArea?.height).toBeGreaterThanOrEqual(44);
  expect(hitArea?.width).toBeGreaterThanOrEqual(44);
}
async function assertSummaryClearOfNodes(page:Page) {
  const summary=await page.locator('.lg-summaries').boundingBox();
  if(!summary) throw new Error('Missing gathering and resonance summary');
  for(const caption of await page.locator('.lg-orbit-overview .lg-node-copy').all()){
    const bounds=await caption.boundingBox();
    if(!bounds) throw new Error('Missing element description');
    expect(bounds.y+bounds.height).toBeLessThanOrEqual(summary.y-4);
  }
}
for(const [width,height] of [[1920,1080],[1440,900],[1366,768],[375,812]] as const){
  for(const id of Object.keys(files) as Case[]){
    test(`${id} ${width}×${height}`,async({page})=>{
      const errors:string[]=[];
      page.on('pageerror',(error)=>errors.push(error.message));
      page.on('response',(r)=>{if(r.url().includes('/assets/ui/')&&r.status()===404)errors.push(r.url());});
      const p=fixture();
      if(id==='LG03') Object.assign(p.resources,{wood:g.unitsToMicros(18),iron:g.unitsToMicros(32),herb:g.unitsToMicros(10)});
      if(id==='LG04') Object.assign(p.spiritRoots.stages,{metal:10,wood:10,earth:10});
      await start(page,p,width,height);
      if(id==='LG01'){
        await expect(button(page,'觉醒土灵根 · 26 灵气')).toBeEnabled();
        const effects=page.getByRole('region',{name:'本系直接贡献'});
        await expect(effects).toContainText('物抗');
        await expect(effects).toContainText('仙抗');
        await expect(effects).not.toContainText('%');
        if(width>375) await assertSummaryClearOfNodes(page);
      } else if(id==='LG02'){
        await button(page,'觉醒土灵根 · 26 灵气').click();
        await expect(page.getByRole('heading',{name:'✓ 觉醒完成'})).toBeVisible();
        await expect(page.getByText(/共鸣进度 0 \/ 5/)).toBeVisible();
        expect((await saved(page)).spiritQi).toBe(199974);
      } else if(id==='LG03'){
        await button(page,'查看聚灵阵 ›').click();
        await expect(button(page,'升级聚灵阵')).toBeDisabled();
        await expect(page.getByText('40 灵气',{exact:true})).toBeVisible();
        await expect(page.getByText('400,000',{exact:true})).toBeVisible();
        await expect(page.getByText('还差 12 份',{exact:true})).toBeVisible();
      } else {
        await button(page,'查看共鸣详情 ›').click();
        await expect(page.getByText('3 / 5',{exact:true})).toBeVisible();
        expect(await page.locator('.lg-missing-grid article').count()).toBe(2);
      }
      await page.locator('.lg-main').evaluate((el)=>{el.scrollTop=0;});
      await capture(page,id,width,height,id==='LG02');
      const actions={LG01:'觉醒土灵根 · 26 灵气',LG02:'返回培养',LG03:'前往洞府 · 林场',LG04:'前往水灵根'};
      await reachable(page,actions[id]);
      if(width===375 && id==='LG01') await capture(page,'boundary_mobile_action',width,height);
      expect(await page.locator('.lg-main').evaluate(el=>el.scrollWidth===el.clientWidth)).toBe(true);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      expect(errors).toEqual([]);
    });
  }
}
test('1280×720 总览与五系操作可达',async({page})=>{
  await start(page,fixture(),1280,720);
  const group=page.getByRole('group',{name:'五行灵根选择'});
  for(const {name} of g.SPIRIT_ELEMENTS) {
    await group.getByRole('button',{name,exact:true}).click();
    await expect(group.getByRole('button',{name,exact:true})).toHaveAttribute('aria-pressed','true');
  }
  await assertSummaryClearOfNodes(page);
  await capture(page,'smoke_overview',1280,720);
  await reachable(page,'觉醒土灵根 · 26 灵气');
  await reachable(page,'查看共鸣详情 ›');
  expect(await page.locator('.lg-main').evaluate((el)=>el.scrollWidth===el.clientWidth)).toBe(true);
});
test('免费测定、单位、五缺项、Esc 与深墨',async({page})=>{
  await start(page,fixture(false),375,812);
  await capture(page,'boundary_untested',375,812);
  await expect(page.getByRole('button',{name:/觉醒.*灵气/})).toHaveCount(0);
  await button(page,'免费测灵根').click();
  const after=await saved(page);
  expect(after.spiritRoots.affinity.length).toBeGreaterThanOrEqual(1);
  expect(after.spiritRoots.affinity.length).toBeLessThanOrEqual(2);
  expect(new Set(after.spiritRoots.affinity).size).toBe(after.spiritRoots.affinity.length);
  expect(Object.values(after.spiritRoots.stages)).toEqual([0,0,0,0,0]);
  expect(after.spiritQi).toBe(200000);
  await expect(button(page,'免费测灵根')).toHaveCount(0);
  await button(page,'木灵根').click();
  await expect(page.getByRole('region',{name:'本系直接贡献'})).toContainText('0.25');
  await button(page,'水灵根').click();
  await expect(page.getByRole('region',{name:'本系直接贡献'})).toContainText('0.3 个百分点');
  await button(page,'火灵根').click();
  await expect(page.getByRole('region',{name:'本系直接贡献'})).toContainText('0.2 个百分点');
  await button(page,'查看共鸣详情 ›').click();
  const cards=page.locator('.lg-missing-grid article');
  await expect(cards).toHaveCount(5);
  await reachable(page,'培养土灵根 ›');
  await capture(page,'boundary_five_missing',375,812);
  await page.keyboard.press('Escape');
  await expect(button(page,'查看共鸣详情 ›')).toBeFocused();
  await page.keyboard.press('Escape');
  await toggleTheme(page);
  await navigateTo(page,'灵根');
  await capture(page,'boundary_dark',375,812);
});
test('材料微单位与来源往返，衰朽产能与阵法升级不补满',async({page})=>{
  const p=fixture();
  p.resources.wood=g.unitsToMicros(30)-1;
  p.resources.iron=g.unitsToMicros(20);
  p.resources.herb=g.unitsToMicros(10);
  p.age=p.lifespan.base+p.lifespan.bonusYears;
  await start(page,p,1280,720);
  await button(page,'查看聚灵阵 ›').click();
  await expect(button(page,'升级聚灵阵')).toBeDisabled();
  await expect(page.getByTitle('缺少 1 微单位')).toBeVisible();
  await expect(page.getByText(/衰朽有效 1\/秒/)).toBeVisible();
  await button(page,'前往洞府 · 林场').click();
  await expect(page.getByRole('button',{name:/林场/}).first()).toHaveAttribute('aria-pressed','true');
  await button(page,'返回聚灵阵').click();
  await expect(button(page,'升级聚灵阵')).toBeDisabled();
  expect((await saved(page)).resources.wood).toBe(p.resources.wood);
});
test('阵法材料恰好足够，容量增加而余额不补满',async({page})=>{
  const p=fixture();
  Object.assign(p.resources,{wood:g.unitsToMicros(30),iron:g.unitsToMicros(20),herb:g.unitsToMicros(10)});
  await start(page,p,1280,720);
  await button(page,'查看聚灵阵 ›').click();
  await button(page,'升级聚灵阵').click();
  await expect(page.getByRole('status').filter({hasText:'聚灵阵已升至第 2 重'})).toBeVisible();
  const after=await saved(page);
  expect(after.spiritArrayLevel).toBe(2);
  expect(after.spiritQi).toBe(p.spiritQi);
  expect(after.resources).toMatchObject({wood:0,iron:0,herb:0});
});
test('真实 Fastify：免费测定和非首项培养只在权威确认后进入里程碑',async({page})=>{
  await page.setViewportSize({width:1280,height:720});
  await page.goto('/');
  await button(page,'设置').click();
  const auth=page.getByRole('dialog',{name:'系统设置'});
  await auth.getByLabel('账号',{exact:true}).fill('browser_linggen');
  await auth.getByLabel('密码',{exact:true}).fill('browser-linggen-password');
  await auth.getByRole('button',{name:'登录云籍',exact:true}).click();
  await expect(auth).not.toBeVisible();
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
  await navigateTo(page,'灵根');
  const free=page.waitForResponse((r)=>r.url().endsWith('/api/sync/gongfa-v1') && r.request().postDataJSON().actions.some((a:{kind:string})=>a.kind==='testRoots'));
  await button(page,'免费测灵根').click();
  const freeResponse=await free;
  expect(freeResponse.status()).toBe(200);
  const tested=await freeResponse.json();
  await expect(page.getByRole('status').filter({hasText:'测灵根完成'})).toBeVisible();
  expect(tested.state.spiritRoots.affinity).toHaveLength(tested.actionResults[0].affinity.length);
  expect(Object.values(tested.state.spiritRoots.stages)).toEqual([0,0,0,0,0]);
  const element=tested.state.spiritRoots.affinity[0] as PlayerState['spiritRoots']['affinity'][number];
  const name=g.SPIRIT_ELEMENTS.find((it)=>it.id===element)!.name;
  await button(page,name).click();
  const prior=await page.evaluate(async()=>{
    const path='/src/services/syncClient.ts';
    const {syncClient}=await import(/* @vite-ignore */ path);
    return syncClient.queue({kind:'preset',id:'balanced'});
  });
  expect(prior.ok).toBe(true);
  let release!:()=>void;
  const hold=new Promise<void>((resolve)=>{release=resolve;});
  const payloads:unknown[]=[];
  await page.route('**/api/sync/gongfa-v1',async(route)=>{
    const payload=route.request().postDataJSON();
    if(!payload.actions.some((a:{kind:string})=>a.kind==='upgradeRoot')) return route.continue();
    payloads.push(payload);
    await hold;
    return route.continue();
  });
  const grow=button(page,`觉醒${name} · 26 灵气`);
  await grow.dblclick();
  await expect(page.getByRole('status').filter({hasText:'待同步'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'✓ 觉醒完成'})).toHaveCount(0);
  await button(page,'返回大厅').click();
  await navigateTo(page,'灵根');
  await expect(page.getByRole('status').filter({hasText:'待同步'})).toBeVisible();
  const finish=page.waitForResponse((r)=>r.url().endsWith('/api/sync/gongfa-v1') && r.request().postDataJSON().actions.length===2);
  release();
  const confirmed=await finish;
  expect(confirmed.status()).toBe(200);
  expect(payloads).toEqual([{baseVersion:tested.version,clientQiV2:2,clientNumericVersion:3,clientCultivationRulesVersion:2,clientSkillSystemVersion: 'chuanguo-gongfa-v1' as const, clientAttributeRulesVersion:1,clientTribulationRulesVersion:1,actions:[{kind:'preset',id:'balanced'},{kind:'upgradeRoot',element}]}]);
  const server=await confirmed.json();
  expect(server.actionResults[1]).toMatchObject({element,stageBefore:0,stageAfter:1,qiCost:26});
  await expect(page.getByRole('heading',{name:'✓ 觉醒完成'})).toBeVisible();
  await expect(page.getByText(server.state.spiritQi.toLocaleString('zh-CN'),{exact:true}).first()).toBeVisible();
  const output=process.env.LINGGEN_EVIDENCE_DIR;
  if(output){
    await page.screenshot({path:join(output,'online_authoritative_1280x720.png')});
    writeFileSync(join(output,'online_authoritative.json'),JSON.stringify({mode:'Fastify + test memory storage',
      actions:payloads,version:server.version,receipt:server.actionResults[1],qi:server.state.spiritQi},null,2));
  }
});
test('末阶培养激活共鸣，跨品仍保留亲和并使用原价',async({page})=>{
  const p=fixture();
  for(const {id} of g.SPIRIT_ELEMENTS) p.spiritRoots.stages[id]=10;
  p.spiritRoots.stages.earth=9;
  await start(page,p,1366,768);
  await button(page,'培养土灵根 · 255 灵气').click();
  await expect(page.getByRole('status').filter({hasText:'新激活下品五行共鸣 +5%'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'✓ 跨品完成'})).toHaveCount(0);
  await expect(page.getByText('先天亲和',{exact:true}).last()).toBeVisible();
  await button(page,'培养土灵根 · 660 灵气').click();
  await expect(page.getByRole('heading',{name:'✓ 跨品完成'})).toBeVisible();
  await expect(page.getByText(/本次未改变已生效共鸣/)).toBeVisible();
  expect((await saved(page)).spiritRoots.stages.earth).toBe(11);
  await button(page,'返回培养').click();
  await expect(button(page,'土灵根')).toBeFocused();
  await button(page,'返回大厅').click();
  await navigateTo(page,'灵根');
  await expect(page.getByRole('heading',{name:'✓ 跨品完成'})).toHaveCount(0);
});

test('大厅免费测灵根的回执进入灵根页仍显示已确认',async({page})=>{
  await page.setViewportSize({width:1280,height:720});
  await page.goto('/');
  await button(page,'设置').click();
  const auth=page.getByRole('dialog',{name:'系统设置'});
  await auth.getByLabel('账号',{exact:true}).fill('browser_linggen_lobby');
  await auth.getByLabel('密码',{exact:true}).fill('browser-linggen-password');
  await auth.getByRole('button',{name:'登录云籍',exact:true}).click();
  await expect(auth).not.toBeVisible();
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
  await button(page,'测灵根 · 窥探天机').click();
  await expect.poll(()=>page.evaluate(()=>{
    const online=JSON.parse(localStorage.getItem('xianxia-online-session-v1')!);
    return online.state.spiritRoots.fateRemark;
  })).not.toBe('');
  await navigateTo(page,'灵根');
  await expect(page.getByRole('status').filter({hasText:'测灵根完成'})).toBeVisible();
  await expect(page.getByText(/未能确认本次结果/)).toHaveCount(0);
  await expect(button(page,'免费测灵根')).toHaveCount(0);
});
