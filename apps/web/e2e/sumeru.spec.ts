import { enterWithPlayer } from './accountHelpers';
import { test, expect } from '@playwright/test';
for(const [width,height] of [[1536,1024],[1280,720],[1366,768],[375,667],[375,812],[768,1024]])for(const mode of ['preparation','battle','result'])test(`${mode} ${width}x${height}`,async({page})=>{
  await page.setViewportSize({width,height});
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`/?sumeruPreview=${mode}`);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(()=>Promise.all(Array.from(document.images).map(img=>img.decode().catch(()=>undefined))));
  expect(errors).toEqual([]);
  expect(await page.locator('dialog img').evaluateAll(imgs=>imgs.every(img=>(img as HTMLImageElement).naturalWidth>0))).toBe(true);
  expect(await page.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
  expect(await page.locator('dialog.sumeru-dialog').evaluate(el=>el.scrollHeight<=el.clientHeight+2)).toBe(true);
  const primary=page.locator(mode==='preparation'?'.sumeru-footer .sumeru-jade':mode==='battle'?'.sumeru-strike':'.sumeru-header-end [aria-label="返回须弥渡"]');
  const box=await primary.boundingBox();expect(box).not.toBeNull();expect(box!.y+box!.height).toBeLessThanOrEqual(height);
  expect(await page.locator('.sumeru-paper').evaluate(el=>el.scrollHeight<=el.clientHeight+2)).toBe(true);
  await page.screenshot({path:`/private/tmp/sumeru-${mode}-${width}x${height}.png`,fullPage:true});
  await page.getByRole('button',{name:'奖励说明',exact:true}).click();
  const rewards=page.getByRole('dialog',{name:'镇压奖励说明',exact:true});
  await expect(rewards).toContainText('对镇渊玄蛟造成 10% 伤害');
  await expect(rewards).toContainText('上品弟子招募卷 × 1');
  await expect(rewards).toContainText('珍品弟子招募卷 × 1');
  await page.getByRole('button',{name:'知道了',exact:true}).click();
  if(mode==='preparation'){
    if (width <= 760) await page.getByRole('button', {name: /^灵宠上阵/}).click();
    await expect(page.locator('.sumeru-slots>button')).toHaveCount(9);
    await page.locator('.sumeru-slots>button').first().click();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.sumeru-overlay')).toHaveCount(0);
    await expect(page.locator('dialog.sumeru-dialog')).toBeVisible();
    await page.locator('.sumeru-slots>button').first().click();
    await page.getByRole('button',{name:'撤下此阵位灵宠'}).click();
    await expect(page.locator('.sumeru-section-title')).toContainText('5 / 9');
    await page.getByRole('button',{name:'开始镇压',exact:true}).click();
    await expect(page.getByRole('button',{name:/破绽出剑/})).toBeVisible();
    await page.getByRole('button',{name:'返回玉真子对话'}).click();
    await page.getByRole('button',{name:'结算本次奖励'}).click();
    await expect(page.getByRole('heading',{name:'镇压告一段落'})).toBeVisible();
    await page.getByRole('button',{name:'返回须弥渡'}).click();
    await expect(page.getByRole('button',{name:'今日已挑战'})).toBeDisabled();
  }
});
import * as shared from '@xianxia/shared';
import {navigateTo} from './lobbyHelpers';
const g=('default' in shared?shared.default:shared) as typeof shared;
test('真实坊市入口、金丹目标过滤、刷新续战、每日次数',async({page})=>{
  const p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;p.mapProgress.lessons=[...g.GUIDE_MODULES];p.realm.realmId='jindan';p.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  await enterWithPlayer(page, p);await navigateTo(page,'坊市');await page.getByRole('navigation',{name:'外苑地点'}).getByRole('button',{name:/须弥渡/}).click();await page.getByRole('button',{name:'镇压异兽',exact:true}).click();
  await expect(page.getByRole('heading',{name:'噬空雷犼'})).toHaveCount(0);await page.getByRole('button',{name:'开始镇压',exact:true}).click();await expect(page.getByRole('button',{name:/破绽出剑/})).toBeVisible();
  await expect(page.locator('.sumeru-countdown')).toHaveCount(0);await page.waitForTimeout(280);await page.getByRole('button',{name:/破绽出剑/}).click();
  const journal=await page.evaluate(()=>Object.entries(sessionStorage).filter(([k])=>k.startsWith('sumeru:')));expect(journal).toHaveLength(1);expect(JSON.parse(journal[0][1])).toHaveLength(1);
  await page.reload();await navigateTo(page,'坊市');await page.getByRole('navigation',{name:'外苑地点'}).getByRole('button',{name:/须弥渡/}).click();await page.getByRole('button',{name:'继续镇压',exact:true}).click();await expect(page.getByRole('button',{name:/破绽出剑/})).toBeVisible();
  expect(await page.evaluate(()=>Object.entries(sessionStorage).filter(([k])=>k.startsWith('sumeru:')))).toEqual(journal);
  await page.getByRole('button',{name:'返回玉真子对话'}).click();await page.getByRole('button',{name:'暂离须弥渡'}).click();await expect(page.locator('dialog.sumeru-dialog')).toHaveCount(0);await page.getByRole('button',{name:'继续镇压',exact:true}).click();
  await page.getByRole('button',{name:'返回玉真子对话'}).click();await page.getByRole('button',{name:'结算本次奖励'}).click();await expect(page.getByRole('heading',{name:'镇压告一段落'})).toBeVisible();await page.getByRole('button',{name:'返回须弥渡'}).click();await expect(page.getByRole('button',{name:'今日已挑战'})).toBeDisabled();
});

test('剑指针逐帧连续移动，显示尺寸清晰',async({page})=>{
  await page.setViewportSize({width:1280,height:720});await page.goto('/?sumeruPreview=battle');
  await expect(page.getByRole('button',{name:/破绽出剑/})).toBeEnabled();await expect(page.locator('.sumeru-sword')).toBeVisible();
  const samples=await page.locator('.sumeru-sword').evaluate(async el=>{
    const frames:{x:number;t:number}[]=[];
    await new Promise<void>(resolve=>{const sample=(t:number)=>{frames.push({x:new DOMMatrix(getComputedStyle(el).transform).m41,t});if(frames.length>=40)resolve();else requestAnimationFrame(sample);};requestAnimationFrame(sample);});return frames;
  });
  expect(new Set(samples.map(f=>f.x)).size).toBeGreaterThan(32);
  const image=await page.locator('.sumeru-sword').boundingBox();expect(image!.width).toBeGreaterThanOrEqual(200);expect(image!.height).toBeGreaterThanOrEqual(90);
  // No teleport beyond continuous movement speed, including the track's turnaround.
  const width=await page.locator('.sumeru-timing').evaluate(el=>el.clientWidth);
  for(let i=1;i<samples.length;i++)expect(Math.abs(samples[i].x-samples[i-1].x)).toBeLessThanOrEqual(width*.68*(samples[i].t-samples[i-1].t+12)/1000+2);
});

for(const width of [1280,375])test(`完整单蛇、三档反馈与结束按钮 ${width}`,async({page})=>{
  await page.clock.install();await page.setViewportSize({width,height:width===375?667:720});await page.goto('/?sumeruPreview=battle&sumeruPets=snake');
  await expect(page.locator('.sumeru-combat-pet')).toHaveCount(1);
  const pet=page.locator('.sumeru-combat-pet img');await expect(pet).toHaveCSS('object-fit','contain');
  const bounds=await pet.boundingBox(),arena=await page.locator('.sumeru-arena').boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(arena!.x);expect(bounds!.y).toBeGreaterThanOrEqual(arena!.y);
  expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(arena!.x+arena!.width+1);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(arena!.y+arena!.height+1);
  await expect(page.locator('.sumeru-countdown')).toHaveCount(0);
  for(const judge of ['perfect','good','miss']){
    await page.waitForTimeout(300);
    await page.evaluate(async judge=>new Promise<void>((resolve,reject)=>{
      const started=performance.now();const seek=()=>{
        const track=document.querySelector<HTMLElement>('.sumeru-timing')!,sword=track.querySelector<HTMLElement>('.sumeru-sword')!,zone=track.querySelector<HTMLElement>('.sumeru-perfect-zone')!;
        const cursor=(new DOMMatrix(getComputedStyle(sword).transform).m41+sword.clientWidth/2)/track.clientWidth*100;
        const center=parseFloat(zone.style.left)+parseFloat(zone.style.width)/2,delta=Math.abs(cursor-center);
        if((judge==='perfect'&&delta<1)||(judge==='good'&&delta>10.5&&delta<12)||(judge==='miss'&&delta>30)){document.querySelector<HTMLButtonElement>('.sumeru-strike')!.click();resolve();}
        else if(performance.now()-started>8000)reject(Error('timing zone not reached'));else requestAnimationFrame(seek);
      };requestAnimationFrame(seek);
    }),judge);
    await expect(page.locator(`.sumeru-strike-event.judge-${judge} .sumeru-verdict`)).toBeVisible();
    await expect(page.locator('.sumeru-button-pulse')).toHaveCount(1);
    await page.waitForTimeout(120);
    await page.screenshot({path:`/private/tmp/sumeru-feedback-${judge}-${width}.png`});
  }
  await page.clock.fastForward(46000);
  const settle=page.getByRole('button',{name:/领取战报/});await expect(settle).toBeVisible();
  expect(await settle.evaluate(el=>Array.from(el.children).every(child=>{const a=el.getBoundingClientRect(),b=child.getBoundingClientRect();return b.left>=a.left&&b.right<=a.right&&b.top>=a.top&&b.bottom<=a.bottom;}))).toBe(true);
  expect(await page.locator('dialog.sumeru-dialog').evaluate(el=>el.scrollHeight<=el.clientHeight+2)).toBe(true);
  await page.screenshot({path:`/private/tmp/sumeru-ended-${width}.png`});
});

test('入场3秒倒计时不扣战斗时间，倒计时期间不能出剑',async({page})=>{
 await page.setViewportSize({width:375,height:667});await page.goto('/?sumeruPreview=battle');
 await expect(page.getByRole('status',{name:'开战倒计时 3 秒'})).toBeVisible();
 await expect(page.getByRole('button',{name:/凝神待战/})).toBeDisabled();
 await page.keyboard.press('Space');await expect(page.locator('.sumeru-strike-event')).toHaveCount(0);
 await page.screenshot({path:'/private/tmp/sumeru-countdown-375.png'});
 await expect(page.getByRole('status',{name:'开战倒计时 2 秒'})).toBeVisible();
 await expect(page.getByRole('status',{name:'开战倒计时 1 秒'})).toBeVisible();
 await expect(page.getByRole('progressbar',{name:'异兽气血'})).toHaveAttribute('aria-valuenow','100');
 await expect(page.locator('.sumeru-countdown')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/破绽出剑/})).toBeEnabled();
 await expect(page.locator('.sumeru-enemy-status')).toContainText('剩余 45 息');
});
