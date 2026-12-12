import { test,expect } from '@playwright/test';
import * as engine from '@xianxia/shared';
import {enterWithPlayer,storePlayer} from './accountHelpers';
const g=('default' in engine?engine.default:engine) as typeof engine;
for(const width of [375,1280]) test('天机指引与天川入门 '+width,async({page},info)=>{
  test.setTimeout(90000);
  await page.setViewportSize({width,height:width===375?667:800});
  const p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
  await enterWithPlayer(page,p,{autoFlush:false});
  const guide=page.locator('.guide-sheet');
  await expect(guide).toBeVisible();
  await page.screenshot({path:info.outputPath('guide.png')});
  await guide.getByText('稍后').click();
  await expect(page.locator('.lv2-landmark,.lv2-quick-item')).toHaveCount(0);
  await page.locator('.guide-resume').click();
  for (const title of ['灵根','功法','内视','纳戒','洞府','坊市','地图']) {
    await expect(guide.locator('h2')).toHaveText(title);
    await guide.locator('.guide-next').click();
  }
  await expect(guide).toBeHidden();
  await expect(page.locator('.lv2-landmark')).toHaveCount(3);
  await expect(page.locator('.lv2-quick-item')).toHaveCount(4);
  await page.screenshot({path:info.outputPath('lobby.png')});
  await page.locator('.lv2-landmark.is-map').click();
  if(width === 375) await page.getByRole('button',{name:'天川主城 · 行程'}).click();
  await page.getByText('进入天川主城',{exact:true}).click();
  const story=page.locator('dialog.story');
  await story.getByRole('toolbar').getByText('跳过').click();
  await story.getByRole('alertdialog').getByText('跳过',{exact:true}).click();
  const fight=page.getByRole('button',{name:'迎战'});
  await expect(fight).toBeEnabled();
  await expect(page.locator('.atlas-shell .game-back')).toHaveCount(1);
  await page.screenshot({path:info.outputPath('city.png')});
  for(let i=1;i<=(width===375?1:10);i++){
    await fight.click();
    const skip=page.getByRole('button',{name:'跳过直达结算'});
    await expect(skip).toBeVisible();
    await expect(page.locator('.xl-night')).toHaveAttribute('src','/assets/ui/market_gate_bg.webp');
    if(await skip.isEnabled()) await skip.click();
    await expect(page.locator('.battle-settlement')).toBeVisible();
    await page.getByRole('button',{name:'关闭',exact:true}).last().click();
    expect((await storePlayer(page)).mapProgress.tianchuanCleared).toBe(i);
  }
  await page.reload();
  const back=page.getByRole('button',{name:'返回大厅',exact:true});
  await expect(back.or(page.getByLabel('云山大厅'))).toBeVisible();
  if(await back.isVisible()) await back.click();
  expect((await storePlayer(page)).mapProgress.tianchuanCleared).toBe(width===375?1:10);
  await expect(page.locator('.lv2-landmark')).toHaveCount(3);
  if(width===1280){
    await expect(guide.locator('h2')).toHaveText('道友');
    await guide.getByText('前往道友').click();
    await expect(page.locator('.friends-destinations')).toContainText('苏若竹');
  }else await expect(guide).toBeHidden();
});
for(const [ratio,status] of [[0.9,'warning'],[1.01,'decay']] as const) test('练气指引与年龄 '+status,async({page})=>{
  const p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
  p.mapProgress.lessons=g.availableLessons(p);
  p.realm.realmId='qi';
  p.lifespan.base=g.getRealmConfig('qi').baseLifespan;
  p.age=Math.floor(p.lifespan.base*ratio);
  await enterWithPlayer(page,p);
  await expect(page.locator('[data-age]')).toHaveAttribute('data-age',status);
  const guide=page.locator('.guide-sheet');
  for(const title of ['师门','灵兽']){
    await expect(guide.locator('h2')).toHaveText(title);
    await guide.locator('.guide-next').click();
  }
  await expect(page.locator('.lv2-landmark')).toHaveCount(4);
  await expect(page.locator('.lv2-quick-item')).toHaveCount(5);
  await expect(page.locator('.lv2-quick')).not.toContainText('道友');
});
