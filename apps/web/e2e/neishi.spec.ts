import { enterWithPlayer, storePlayer } from './accountHelpers';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const button = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
const saved = (page:Page):Promise<PlayerState> =>
  storePlayer(page);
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
  state.mapProgress.lessons=[...g.GUIDE_MODULES];
  if(state.qiV2) state.qiV2.rootTested=true;
  await enterWithPlayer(page, state);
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
  test(`内视人物、换装与来源 ${width}×${height}`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'reduce'});
    const original=fixture();
    await seed(page,original);
    await page.goto('/');
    await navigateTo(page,'内视');
    await expect(page.locator('[data-ns-stat]')).toHaveCount(11);
    if (width===375) await button(page,'功法配招').click();
    await expect(page.locator('.ns-active-skills button')).toHaveCount(3);
    if (width===375) await page.keyboard.press('Escape');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await capture(page,`${width}-overview`);
    await button(page,'属性详情').click();
    await page.locator('.ns-stat-picker').getByRole('button',{name:'暴击',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'暴击来源'})).toBeVisible();
    await page.keyboard.press('Escape');
    if(width===375){
      await expect(button(page,'查看攻击来源')).toBeInViewport({ratio:1});
      await capture(page,'375-overview-stats');
    }
    await button(page,'管理武器').click();
    const compare=page.getByRole('dialog',{name:'更换武器'});
    await expect(compare.locator('.ns-current-next>div').first().locator('.ns-bonus').first()).toBeVisible();
    expect((await compare.boundingBox())!.height).toBeLessThan(height*.9);
    const sword=original.inventory.find((item)=>item.itemId==='baiyushan_blade')!;
    if (width===375) await compare.getByRole('button',{name:/下一页/}).click();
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
    await expect(button(page,'本命法宝')).toBeVisible();
    await expect(page.getByRole('region',{name:'本命法宝摘要'})).toBeVisible();
    await expect(button(page,'进入温养 ›')).toHaveCount(0);
    await expect(button(page,'复核温养')).toHaveCount(0);
    const legacyArtifact=traced.locator('.ns-source-list article').filter({hasText:original.natalArtifact.name});
    await button(page,'查看攻击来源').click();
    await expect(legacyArtifact).toHaveCount(1);
    await expect(legacyArtifact.getByRole('button')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await button(page,'道藏').click();
    await expect(page.locator('.ns-codex')).toBeVisible();
    await button(page,'人物').click();
    expect((await saved(page)).natalArtifact).toEqual(original.natalArtifact);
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
  if (page.viewportSize()!.width <= 760)
    await page.getByRole('navigation',{name:'候选装备翻页'}).getByRole('button',{name:/下一页/}).click();
  await button(page,`比较白羽飞剑 #${candidate.instanceId}`).click();
  await button(page,'前往纳戒查看本部位 ›').click();
  await button(page,'查看白羽飞剑').click();
  await button(page,'解锁物品').click();
  await button(page,'锁定物品').click();
  await button(page,'穿戴装备').click();
  await button(page,'返回内视').click();
  await expect(page.getByRole('dialog',{name:'更换武器'}).getByRole('alert')).toContainText('候选或属性已变化');
  await expect(button(page,'请选择候选装备')).toBeDisabled();
  const player=await saved(page);
  expect(player.equipmentSlots.weapon).toMatchObject({instanceId:candidate.instanceId,locked:true,enhanceLevel:2});
  expect(player.inventory.find(({instanceId})=>instanceId===old.instanceId)?.enhanceLevel).toBe(0);
});

for (const width of [375,1280]) {
  test(`已达境界未激活法宝仍显示入口 ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:812});
    const original=fixture();original.natalArtifact=g.createInitialPlayerState().natalArtifact;
    await seed(page,original);await page.goto('/');await navigateTo(page,'内视');
    await expect(button(page,'本命法宝')).toBeVisible();
    await expect(page.getByRole('region',{name:'本命法宝摘要'})).toBeVisible();
    await expect(button(page,'复核温养')).toHaveCount(0);
    expect((await saved(page)).natalArtifact).toEqual(original.natalArtifact);
    await capture(page,`${width}-artifact-closed`);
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
    await expect(compare.locator('.ns-power-change')).toHaveText(/战力(提升|降低|不变)/);
    await expect(compare).toContainText('新装备继承 +2');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await capture(page,`attribute-${width}-gear-compare`);
  });
}

for(const width of [375,1280])for(const realm of ['qi','foundation','jindan'] as const)test(`法宝境界入口恢复 ${realm} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:812});
 const p=g.createInitialPlayerState();p.realm={...p.realm,realmId:realm};p.lifespan.base=g.getRealmConfig(realm).baseLifespan;
 await seed(page,p);await page.goto('/');await navigateTo(page,'内视');
 const entry=button(page,'本命法宝');
 if(realm==='qi'){await expect(entry).toHaveCount(0);return;}
 await expect(entry).toBeVisible();await expect(page.getByRole('region',{name:'本命法宝摘要'})).toContainText('待激活');
 await button(page,'前往温养 ›').click();await expect(page.getByRole('heading',{name:p.natalArtifact.name})).toBeVisible();
 if (width===375) {
   await button(page,'选择材料 · 温养').click();
   await button(page,'玄铁与复核').click();
 }
 await expect(button(page,'复核温养')).toBeVisible();
 if (width===375) await page.keyboard.press('Escape');
 expect(await page.locator('.ns-main').evaluate(el=>el.scrollTop)).toBe(0);
 await page.screenshot({path:`/private/tmp/artifact-restored-${realm}-${width}.png`});
 await button(page,'人物').click();await entry.click();await expect(page.locator('.ns-nurture')).toBeVisible();
});
