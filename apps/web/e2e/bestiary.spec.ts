import { chooseGameOption } from './gameSelect';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import {test,expect,type Page} from '@playwright/test';
import {navigateTo,inspectAtlasNode} from './lobbyHelpers';
import * as module from '@xianxia/shared';
import type {PlayerState} from '@xianxia/shared';
const g=('default' in module?module.default:module) as typeof module;
function player(ids:string[]=[]){
  const p=g.createInitialPlayerState();p.mapProgress.tianchuanCleared=g.TIANCHUAN.stages.length;p.bestiary={version:1,seenIds:ids,historyVersion:1};p.realm.realmId='yuanying';p.realm.periodIndex=4;
  p.lifespan.base=g.getRealmConfig('yuanying').baseLifespan;
  return g.applyDailyStaminaReset(p,g.getMapDayKey(Math.floor(Date.now()/1000)));
}
async function seed(page:Page,p:PlayerState){
  p.mapProgress.lessons=[...g.GUIDE_MODULES];
  await enterWithPlayer(page, p);
}
// 云端版要等回执落地才算结算完成。
async function saved(page:Page){return settledPlayer(page) as Promise<PlayerState>;}
async function open(page:Page){await page.goto('/');await navigateTo(page,'图鉴');await expect(page.getByRole('heading',{name:'异闻录',exact:true})).toBeVisible();}
for(const [width,height] of [[375,667],[1280,720],[1440,900],[1728,1117]]){
  test(`首页全部快捷入口完整可见且图鉴可点击 ${width}x${height}`,async({page},info)=>{
    await page.setViewportSize({width,height});await seed(page,player());await page.goto('/');
    const nav=page.getByRole('navigation',{name:'随身玉简',exact:true});
    await expect(nav.getByRole('button')).toHaveCount(6);
    // 随身玉简现为坊市、纳戒、内视、灵根、灵兽、道友；图鉴收进内视分页。
    for(const name of ['坊市','纳戒','内视','灵根','灵兽','道友']){
      const entry=nav.getByRole('button',{name,exact:true});
      await expect(entry).toBeInViewport({ratio:1});
      const label=entry.locator('.lv2-quick-label');await expect(label).toBeInViewport({ratio:1});
      expect(await label.evaluate(el=>{
        const r=el.getBoundingClientRect(),target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return !!target&&el.closest('button')?.contains(target);
      })).toBe(true);
    }
    await page.screenshot({path:info.outputPath(`bestiary-home-${width}x${height}.png`)});
    await nav.getByRole('button',{name:'内视',exact:true}).click();
    await page.getByRole('navigation',{name:'内视分页',exact:true}).getByRole('button',{name:'图鉴',exact:true}).click();
    await expect(page.getByRole('heading',{name:'异闻录',exact:true})).toBeVisible();
  });
}
for(const width of [375,1280]){
  test(`旧档已通关生灵直接补录，无需重新交战 ${width}px`,async({page},info)=>{
    await page.setViewportSize({width,height:900});const p=player(['CGM_001']);
    delete p.bestiary!.historyVersion;
    p.mapProgress.realms.qingshilin={exploration:g.MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};
    if(width===375){delete p.mapProgress.expeditionRulesVersion;p.mapProgress.realms.qingshilin.exploration=50;}
    const row=g.BESTIARY_HISTORY.realms[0],ids=[...new Set(['CGM_001',...row.enemies,row.boss])].sort();
    await seed(page,p);await open(page);
    await expect(page.getByLabel('图鉴收录进度')).toContainText(`${ids.length} / 120`);
    await expect(page.locator('button.bestiary-card').first()).not.toContainText('？？？');
    for(const id of ids)await expect(page.getByRole('button',{name:`查看${g.getMonster(id)!.name}`,exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'查看抱砂獭',exact:true})).toHaveCount(0);
    await page.screenshot({path:info.outputPath(`bestiary-history-${width}.png`)});
    await page.reload();await navigateTo(page,'图鉴');
    await expect(page.getByLabel('图鉴收录进度')).toContainText(`${ids.length} / 120`);
    expect((await saved(page)).bestiary).toEqual({version:1,historyVersion:1,seenIds:ids});
    expect((await saved(page)).resources.spiritStone).toBe(p.resources.spiritStone);
  });
  test(`图鉴封印、筛选分页与无泄漏 ${width}px`,async({page},info)=>{
    await page.setViewportSize({width,height:900});await seed(page,player());await open(page);
    await expect(page.getByLabel('图鉴收录进度')).toContainText('0 / 120');
    const capacity = width === 375 ? 15 : 12;
    await expect(page.locator('.bestiary-grid>li')).toHaveCount(capacity);
    const frame = await page.locator('.bestiary-pagination').boundingBox();
    expect(frame!.y + frame!.height).toBeLessThanOrEqual(900);
    await expect(page.locator('.bestiary-page img[src*="/monsters/"]')).toHaveCount(0);
    await expect(page.getByText('苔眉麂',{exact:true})).toHaveCount(0);
    const columns=await page.locator('.bestiary-grid>li').evaluateAll(els=>new Set(els.slice(0,6).map(el=>Math.round(el.getBoundingClientRect().left))).size);
    expect(columns).toBe(width===375?3:4);
    await page.getByRole('button',{name:'下一页',exact:true}).click();await expect(page.getByRole('navigation',{name:'图录分页'})).toContainText('第 2 / ' + Math.ceil(120 / capacity) + ' 页');
    expect(await page.locator('.bestiary-pagination').boundingBox()).toEqual(frame);
    await expect(page.locator('.bestiary-page')).not.toContainText(/CGM_\d+/);
    await expect(page.locator('.bestiary-card.is-locked h3').first()).toHaveText('？？？');
    await chooseGameOption(page.getByRole('combobox', { name: '图录篇章', exact: true }), 'chuanguo');await expect(page.getByLabel('图鉴收录进度')).toContainText('0 / 117');
    await page.getByRole('searchbox').fill('吞日烬胎');await expect(page.getByRole('heading',{name:'未有相应记录'})).toBeVisible();
    await expect(page.locator('img[src*="CGM_058"]')).toHaveCount(0);
    await page.getByRole('button',{name:'清除筛选',exact:true}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({path:info.outputPath(`bestiary-empty-${width}.png`),fullPage:true});
  });
  test(`图鉴纸色明暗、真实详情与手机焦点 ${width}px`,async({page},info)=>{
    await page.setViewportSize({width,height:900});const ids=['CGM_001','CGM_002','CGM_003','CGM_006','CGM_008','CGM_048','CGM_059','CGM_094'];
    await seed(page,player(ids));await open(page);
    await expect(page.getByLabel('图鉴收录进度')).toContainText('8 / 120');
    await expect(page.locator('.bestiary-page img[src*="CGM_010"]')).toHaveCount(0);
    const card=page.getByRole('button',{name:'查看苔眉麂',exact:true});await card.click();
    const detail=width===375?page.getByRole('dialog',{name:'生灵详情',exact:true}):page.getByRole('complementary',{name:'生灵详情',exact:true});
    await expect(detail).not.toContainText(/CGM_\d+|？？？/);
    await expect(detail).toContainText(g.getMonster('CGM_001')!.lore);await expect(detail).toContainText('苔间掠影');
    const source=g.getBestiaryDropSources('CGM_001')[0];await expect(detail).toContainText(g.getItemConfig(source.items[0].itemId)!.name);
    for(const dark of [false,true]){
      await page.evaluate(d=>document.documentElement.classList.toggle('dark',d),dark);
      // 卡片背景有短暂的主题过渡；等待目标色，避免把过渡帧当成深色模式。
      await expect.poll(()=>card.evaluate(el=>{
        const value=getComputedStyle(el).backgroundColor;
        const values=value.startsWith('color(srgb')?value.match(/[\d.]+/g)!.slice(0,3).map(Number).map(x=>x*255):value.match(/[\d.]+/g)!.slice(0,3).map(Number);
        return Math.max(...values)<50;
      })).toBe(dark);
      await expect.poll(()=>page.locator('.bestiary-card').evaluateAll(els=>els.flatMap(el=>el.getAnimations()).filter(a=>a.playState==='running').length)).toBe(0);
      await info.attach(`theme-${width}-${dark?'dark':'light'}.json`,{body:JSON.stringify(await page.locator('.bestiary-card').evaluateAll(els=>els.slice(0,10).map(el=>({className:el.className,bg:getComputedStyle(el).backgroundColor,variable:getComputedStyle(el).getPropertyValue('--bg-card')}))),null,2),contentType:'application/json'});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({path:info.outputPath(`bestiary-detail-${width}-${dark?'dark':'light'}.png`),fullPage:width===1280});
    }
    if(width===375){
      await detail.evaluate(el=>{el.scrollTop=el.scrollHeight;});
      const close=detail.getByRole('button',{name:'关闭详情',exact:true});
      await expect(close).toBeInViewport();
      await detail.screenshot({path:info.outputPath('bestiary-detail-375-scrolled.png')});
      await close.click();await expect(detail).not.toBeVisible();await expect(card).toBeFocused();
      await card.click();await page.keyboard.press('Escape');await expect(detail).not.toBeVisible();await expect(card).toBeFocused();
    }
    else await expect(page.getByRole('dialog',{name:'生灵详情'})).not.toBeVisible();
    await page.getByRole('searchbox').fill('苔间掠影');await expect(page.getByRole('button',{name:'查看苔眉麂',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'查看抱砂獭',exact:true})).toHaveCount(0);
    await page.getByRole('searchbox').fill('');await page.getByRole('group',{name:'解锁筛选'}).getByRole('button',{name:'已解锁',exact:true}).click();
    await expect(page.locator('.bestiary-grid>li')).toHaveCount(ids.length);
    await page.reload();await navigateTo(page,'图鉴');expect((await saved(page)).bestiary?.seenIds).toEqual(ids);
    await expect(page.getByLabel('图鉴收录进度')).toContainText('8 / 120');
  });
  test(`真实战斗与历练自动解锁并刷新保留 ${width}px`,async({page},info)=>{
    await page.setViewportSize({width,height:900});const p=player();p.realm.realmId='qi';p.realm.periodIndex=2;p.realm.layer=10;p.lifespan.base=g.getRealmConfig('qi').baseLifespan;p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin.exploration=g.MAP_CONFIG.explorationMax-1;
    // 「一键历练」改为消耗地图扫荡令的扫荡。
    const stocked=g.addItem(p,'map_token',10).nextState;
    await seed(page,stocked);await page.goto('/');await navigateTo(page,'地图');await inspectAtlasNode(page,'青石林');
    const entry=page.getByRole('button',{name:/^(进入|继续)山中历练$/});if(await entry.count())await entry.click();
    await page.getByRole('button',{name:'挑战守关 Boss · 1 精力',exact:true}).click();await page.getByRole('button',{name:'跳过直达结算',exact:true}).click();
    const report=page.getByRole('dialog',{name:'守关 Boss',exact:true});await report.getByRole('button',{name:'关闭',exact:true}).click();
    const back=page.getByRole('button',{name:'返回山河舆图',exact:true});if(await back.count())await back.click();
    const won=await saved(page);expect(won.bestiary!.seenIds).toHaveLength(3);
    await navigateTo(page,'图鉴');await expect(page.getByLabel('图鉴收录进度')).toContainText('3 / 120');
    for(const id of won.bestiary!.seenIds)await expect(page.getByRole('button',{name:`查看${g.getMonster(id)!.name}`,exact:true})).toBeVisible();
    await navigateTo(page,'地图');await inspectAtlasNode(page,'青石林');
    await page.getByRole('button',{name:'扫荡 ×5',exact:true}).click();
    const loot=page.getByRole('dialog',{name:'历练所得',exact:true});await expect(loot.getByRole('region',{name:'本次历练见闻'})).toBeVisible();
    const after=await saved(page);expect(after.bestiary!.seenIds.length).toBeGreaterThanOrEqual(3);expect(after.bestiary!.seenIds.length).toBeLessThanOrEqual(8);
    await loot.screenshot({path:info.outputPath(`bestiary-sightings-${width}.png`)});await loot.getByRole('button',{name:'收入行囊',exact:true}).click();
    await page.reload();expect((await saved(page)).bestiary).toEqual(after.bestiary);
  });
}
