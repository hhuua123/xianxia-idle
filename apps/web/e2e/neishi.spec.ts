import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const button = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
const saved = (page:Page):Promise<PlayerState> =>
  page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);
function fixture() {
  let s = g.createInitialPlayerState();
  s.realm = {realmId:'yuanying',periodIndex:0,layer:1,cultivationMicro:0};
  s.lifespan.base=g.getRealmConfig(s.realm.realmId).baseLifespan;
  s.age=29.6;
  s.spiritRoots.fateRemark='天生土灵根';
  s.spiritRoots.affinity=['earth'];
  s.spiritRoots.stages={metal:2,wood:2,water:2,fire:2,earth:2};
  s = g.joinSect(s,'qingyun').nextState;
  for (const id of ['plain_helm','gift_armor','plain_ring','plain_necklace','gift_boots']) {
    const added = g.addItem(s,id);
    if (!added.ok) throw new Error(added.reason);
    s=g.equipGear(added.nextState,added.detail.instanceIds[0]).nextState;
  }
  const sword = s.inventory.find((item)=>item.itemId==='gift_sword')!;
  s=g.equipGear(s,sword.instanceId).nextState;
  s.equipmentSlots.weapon!.enhanceLevel=2;
  for (const id of ['gift_sword','gift_sword','gift_saber','baiyushan_blade','zixiaodi_blade','plain_boots']) {
    s=g.addItem(s,id).nextState;
  }
  s.inventory.find((item)=>item.itemId==='baiyushan_blade')!.locked=true;
  s.inventory.find((item)=>item.itemId==='zixiaodi_blade')!.enhanceLevel=1;
  s.natalArtifact={...s.natalArtifact,unlocked:true,level:1,experience:40};
  s.resources.iron=g.unitsToMicros(250);
  expect(g.validLoadoutState(s)).toBe(true);
  return s;
}
async function seed(page:Page, state:PlayerState) {
  await page.addInitScript((player)=>{
    if (localStorage.getItem('xianxia-local-save-v1')) return;
    localStorage.setItem('xianxia-local-save-v1',JSON.stringify({
      schemaVersion:7,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1,
    }));
  },state);
}
async function capture(page:Page, screen:string) {
  const dir=process.env.NEISHI_EVIDENCE_DIR;
  if (!dir) return;
  mkdirSync(dir,{recursive:true});
  await page.evaluate(async ()=>{
    await document.fonts.ready;
    const images=[...document.querySelectorAll<HTMLImageElement>('.neishi-shell img')];
    await Promise.allSettled(images.map((image)=>image.decode()));
  });
  await page.screenshot({path:join(dir,screen+'.png'),animations:'disabled'});
  if (screen.startsWith('1920-') && !screen.endsWith('dark')) {
    const anchors=await page.evaluate(()=>Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>('[data-ns-anchor],.ns-compare,.ns-sources,.ns-compare-result .ns-primary')].map((el)=>{
        const {x,y,width,height}=el.getBoundingClientRect();
        return [el.dataset.nsAnchor ?? el.className,[x,y,width,height]];
      }),
    ));
    writeFileSync(join(dir,screen+'-anchors.json'),JSON.stringify(anchors,null,2));
  }
}

for (const [width,height] of [[1920,1080],[1366,768],[1280,720],[375,812]]) {
  test(`内视四状态 ${width}×${height}`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'reduce'});
    const original=fixture();
    await seed(page,original);
    await page.goto('/');
    await navigateTo(page,'内视');
    await expect(page.locator('[data-ns-stat]')).toHaveCount(11);
    await expect(page.locator('.ns-active-skills button')).toHaveCount(3);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await capture(page,`${width}-overview`);
    if(width===375){
      await page.getByRole('button',{name:'查看攻击来源'}).scrollIntoViewIfNeeded();
      await capture(page,'375-overview-stats');
    }
    await button(page,'管理武器').click();
    const compare=page.getByRole('dialog',{name:'更换武器'});
    const sword=original.inventory.find((item)=>item.itemId==='baiyushan_blade')!;
    await button(page,`比较白羽飞剑 #${sword.instanceId}`).click();
    await expect(compare).toContainText('锁定 · 可穿戴');
    await expect(compare).toContainText('新装备继承 +2');
    await expect(button(page,'换上白羽飞剑')).toBeEnabled();
    expect((await saved(page)).equipmentSlots.weapon).toEqual(original.equipmentSlots.weapon);
    await capture(page,`${width}-compare`);
    if(width===1920) {
      const enhanced=original.inventory.find((item)=>item.itemId==='zixiaodi_blade')!;
      await button(page,`比较紫霄法剑 #${enhanced.instanceId}`).click();
      await expect(button(page,'换上紫霄法剑')).toBeDisabled();
      await button(page,`比较白羽飞剑 #${sword.instanceId}`).click();
      await button(page,'前往纳戒查看本部位 ›').click();
      await expect(page.getByRole('navigation',{name:'装备部位'}).getByRole('button',{name:'武器',exact:true})).toHaveAttribute('aria-pressed','true');
      await button(page,'返回内视').click();
      await expect(button(page,'换上白羽飞剑')).toBeEnabled();
    }
    await page.keyboard.press('Escape');
    await expect(compare).toHaveCount(0);
    await button(page,'查看攻击来源').click();
    const traced=page.getByRole('dialog',{name:'攻击来源'});
    await expect(traced).toContainText('境界与基础');
    await expect(traced).toContainText('武器 · 飞剑');
    await capture(page,`${width}-sources`);
    await page.keyboard.press('Escape');
    await expect(traced).toHaveCount(0);
    await expect(button(page,'查看攻击来源')).toBeFocused();
    await button(page,'本命法宝').click();
    const iron = page.getByRole('textbox',{name:'投入玄铁'});
    if(width===1920){
      const geometry = [
        ['iron-quantity',1121,729,184,39],
        ['iron-input',1160,729,106,39],
        ['iron-preset-10',1333,729,91,39],
        ['iron-preset-50',1437,729,91,39],
        ['iron-preset-100',1541,729,91,39],
      ] as const;
      for(const [anchor,x,y,anchorWidth,anchorHeight] of geometry){
        const bounds = await page.locator(`[data-ns-anchor="${anchor}"]`).boundingBox();
        if(!bounds) throw new Error(`Missing layout anchor: ${anchor}`);
        const expectedBox = {x,y,width:anchorWidth,height:anchorHeight};
        for(const key of ['x','y','width','height'] as const){
          const expected = expectedBox[key];
          const actual = bounds[key];
          expect(Math.abs(actual-expected),`${anchor} ${key}: ${actual}, expected ${expected}`).toBeLessThanOrEqual(8);
        }
      }
    }
    const materials=original.inventory.filter((item)=>item.itemId==='gift_sword');
    for (const item of materials) await page.getByRole('checkbox',{name:`吞噬选择飞剑实例${item.instanceId}`}).check();
    await iron.fill('10');
    await expect(page.getByRole('region',{name:'温养材料'})).toContainText('+40');
    await expect(page.locator('.ns-experience')).toContainText('温养后本阶 30 / 100');
    if(width===375){
      const decrease = button(page,'减少玄铁');
      const increase = button(page,'增加玄铁');
      const protection = page.locator('.ns-include-enhanced');
      const hitAreas: Record<string,{width:number;height:number}> = {};
      for(const [name,control] of [['decrease',decrease],['increase',increase],['protection',protection]] as const){
        const hitArea = await control.boundingBox();
        if(!hitArea) throw new Error(`Missing hit area: ${name}`);
        expect(hitArea.width).toBeGreaterThanOrEqual(44);
        expect(hitArea.height).toBeGreaterThanOrEqual(44);
        hitAreas[name] = {width:hitArea.width,height:hitArea.height};
      }
      await increase.click();
      await expect(iron).toHaveValue('11');
      await decrease.click();
      await expect(iron).toHaveValue('10');
      const enhanced = original.inventory.find((item)=>item.itemId==='zixiaodi_blade')!;
      const candidate = page.getByRole('checkbox',{name:`吞噬选择紫霄法剑实例${enhanced.instanceId}`});
      await expect(candidate).toBeDisabled();
      const labelWidth = hitAreas.protection.width;
      await protection.click({position:{x:labelWidth-12,y:22}});
      await expect(candidate).toBeEnabled();
      await protection.click({position:{x:labelWidth-12,y:22}});
      await expect(candidate).toBeDisabled();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      expect(await page.locator('.ns-main').evaluate((el)=>el.scrollWidth)).toBeLessThanOrEqual(
        await page.locator('.ns-main').evaluate((el)=>el.clientWidth),
      );
      const evidenceDir = process.env.NEISHI_EVIDENCE_DIR;
      if(evidenceDir){
        writeFileSync(join(evidenceDir,'375-nurture-hit-areas.json'),JSON.stringify(hitAreas,null,2));
      }
      await page.locator('.ns-main').evaluate((el)=>{el.scrollTop=0;});
      await capture(page,'375-nurture-vessel');
      await button(page,'复核温养').scrollIntoViewIfNeeded();
    }
    await capture(page,`${width}-nurture`);
    await button(page,'复核温养').click();
    await expect(page.getByRole('dialog',{name:'确认温养材料'})).toContainText('不可撤销');
    await page.keyboard.press('Escape');
    await expect(button(page,'复核温养')).toBeEnabled();
    expect((await saved(page)).natalArtifact.experience).toBe(40);
    expect((await saved(page)).inventory).toEqual(original.inventory);
    if(width===1920){
      await button(page,'返回大厅').click();
      await toggleTheme(page);
      await navigateTo(page,'内视');
      await capture(page,'1920-overview-dark');
    }
  });
}

test('装备变化使确认失效，返回纳戒后重新核对或换装，并保留继承和锁',async({page})=>{
  const original=fixture();
  await seed(page,original);
  await page.goto('/');
  await navigateTo(page,'内视');
  const candidate=original.inventory.find(({itemId})=>itemId==='baiyushan_blade')!;
  const old=original.equipmentSlots.weapon!;
  await button(page,'管理武器').click();
  await button(page,`比较白羽飞剑 #${candidate.instanceId}`).click();
  await button(page,'前往纳戒查看本部位 ›').click();
  await button(page,'查看白羽飞剑').click();
  await button(page,'解锁物品').click();
  await button(page,'锁定物品').click();
  await button(page,'穿戴装备').click();
  await button(page,'返回内视').click();
  await expect(page.getByRole('dialog',{name:'更换武器'})).toContainText('原选装备已不在纳戒');
  const player=await saved(page);
  expect(player.equipmentSlots.weapon).toMatchObject({instanceId:candidate.instanceId,locked:true,enhanceLevel:2});
  expect(player.inventory.find(({instanceId})=>instanceId===old.instanceId)?.enhanceLevel).toBe(0);
});

for (const mode of ['retry','lost'] as const) {
  test(`在线温养 ${mode} 保持原请求，离页返回仍等待权威回执`,async({page})=>{
    await page.setViewportSize({width:1280,height:720});
    await page.goto('/');
    await button(page,'设置').click();
    const auth=page.getByRole('dialog',{name:'系统设置'});
    await auth.getByLabel('账号',{exact:true}).fill('browser_nurture_'+mode);
    await auth.getByLabel('密码',{exact:true}).fill('browser-nurture-password');
    await auth.getByRole('button',{name:'登录云籍',exact:true}).click();
    await expect(auth).not.toBeVisible();
    await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
    await navigateTo(page,'内视');
    await button(page,'本命法宝').click();
    const payloads:unknown[]=[];
    const session = ():Promise<{version:number;state:PlayerState;pendingActions:unknown[]}> =>
      page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-online-session-v1')!));
    const before=await session();
    let finish!:()=>void;
    const deferred=new Promise<void>((resolve)=>{finish=resolve;});
    await page.route('**/api/sync/gongfa-v1',async(route)=>{
      const body=route.request().postDataJSON();
      if(!body.actions.some((action:{kind:string;command?:{type:string}})=>action.kind==='growth'&&action.command?.type==='artifact'))
        return route.continue();
      payloads.push(body);
      if(payloads.length>1) return route.continue();
      await deferred;
      if(mode==='retry') return route.fulfill({status:503,body:'busy'});
      const committed=await route.fetch();
      expect(committed.status()).toBe(200);
      expect((await committed.json()).actionResults[0]).toMatchObject({
        kind:'artifact-feed',instanceIds:[1,2],iron:10,experience:40,
      });
      return route.abort();
    });
    for (const id of [1,2]) await page.getByRole('checkbox',{name:`吞噬选择飞剑实例${id}`}).check();
    await page.getByRole('textbox',{name:'投入玄铁'}).fill('10');
    await button(page,'复核温养').click();
    await button(page,'确认温养').click();
    await expect(page.getByRole('status').filter({hasText:'正在等待温养回执'})).toBeVisible();
    await expect(button(page,'等待温养回执')).toBeDisabled();
    expect((await session()).state.inventory).toEqual(before.state.inventory);
    expect((await session()).state.resources.iron).toBe(before.state.resources.iron);
    await button(page,'返回大厅').click();
    await navigateTo(page,'内视');
    await button(page,'本命法宝').click();
    await expect(page.getByRole('status').filter({hasText:'2 件装备 / 10 份玄铁'})).toBeVisible();
    finish();
    await expect(button(page,'重试同步')).toBeVisible();
    await button(page,'重试同步').click();
    await expect(page.getByRole('status').filter({hasText:mode==='retry'?'温养完成':'权威状态已刷新'})).toBeVisible();
    const after=await session();
    expect(payloads).toHaveLength(2);
    expect(payloads[0]).toEqual(payloads[1]);
    expect(after.pendingActions).toEqual([]);
    expect(after.version).toBe(before.version+1);
    expect(after.state.natalArtifact).toMatchObject({unlocked:true,level:1,experience:40});
    expect(after.state.inventory).toHaveLength(0);
    expect(after.state.resources.iron).toBe(g.unitsToMicros(90));
    if(mode==='lost') await expect(page.getByText(/温养完成/)).toHaveCount(0);
  });
}

for (const width of [375,1280]) {
  test(`属性 V1 前期小数、来源和强化比较 ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:width===375 ? 812 : 800});
    let state=g.createInitialPlayerState();
    state.realm={realmId:'qi',periodIndex:0,layer:2,cultivationMicro:0};
    state.lifespan.base=g.getRealmConfig('qi').baseLifespan;
    state=g.joinSect(state,'qingyun').nextState;
    state=g.equipGear(state,state.inventory.find((item)=>item.itemId==='gift_sword')!.instanceId).nextState;
    state.equipmentSlots.weapon!.enhanceLevel=2;
    state=g.addItem(state,'baiyushan_blade').nextState;
    await seed(page,state);
    await page.goto('/');
    await navigateTo(page,'内视');
    const attack=page.locator('[data-ns-stat="attack"] .ns-number');
    const formatted=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
    const correct=g.computeCombatStats(state).attack;
    await expect(attack).toHaveText(formatted.format(correct));
    expect(correct - Math.floor(correct)).toBeGreaterThan(0);
    await button(page,'查看攻击来源').click();
    const trace=page.getByRole('dialog',{name:'攻击来源'});
    await expect(trace).toContainText('装备本体（+0）');
    await expect(trace).toContainText('强化 +2');
    await expect(trace).toContainText('48.36');
    await capture(page,`attribute-${width}-attack-sources`);
    await page.keyboard.press('Escape');
    await expect(button(page,'查看攻击来源')).toBeFocused();
    await button(page,'管理武器').click();
    const candidate=state.inventory.find((item)=>item.itemId==='baiyushan_blade')!;
    await button(page,`比较白羽飞剑 #${candidate.instanceId}`).click();
    const compare=page.getByRole('dialog',{name:'更换武器'});
    await expect(compare).toContainText('当前贡献');
    await expect(compare).toContainText('新装备继承 +2');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await capture(page,`attribute-${width}-gear-compare`);
  });
}
