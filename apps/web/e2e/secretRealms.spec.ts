import {test,expect} from '@playwright/test';
for(const width of [375,1280])for(const dark of [false,true])test(`地图与扫雷交互 ${width} ${dark}`,async({page})=>{
 await page.setViewportSize({width,height:900});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/?secretRealmsPreview=map');if(dark)await page.evaluate(()=>document.documentElement.classList.add('dark'));
 await expect(page.getByRole('heading',{name:'七境洞天'})).toBeVisible();await expect(page.locator('.secret-destination')).toHaveCount(7);
 await page.evaluate(()=>Promise.all(Array.from(document.images).map(i=>i.decode().catch(()=>{}))));
 await page.screenshot({path:`../../docs/secret-realms-v2/map-${width}-${dark}.png`,fullPage:true});
 await page.getByRole('button',{name:/四层妖塔/}).click();await page.getByRole('button',{name:'布阵 · 第1层'}).click();
 await expect(page.locator('.secret-mine-cell')).toHaveCount(49);await page.getByRole('button',{name:'封印标记',exact:true}).click();
 await page.getByRole('button',{name:'第1行第1列，未探查',exact:true}).click();await expect(page.getByRole('button',{name:'第1行第1列，已标记',exact:true})).toHaveText('封');
 await page.getByRole('button',{name:'第1行第1列，已标记',exact:true}).click();await page.getByRole('button',{name:'探查阵位',exact:true}).click();
 await page.getByRole('button',{name:'第4行第4列，未探查',exact:true}).click();await expect(page.getByRole('button',{name:'第4行第4列，相邻0处煞气',exact:true})).toBeVisible();
 await page.screenshot({path:`../../docs/secret-realms-v2/tower-${width}-${dark}.png`,fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
});
test('自动挑战逐层播放战斗，演出结束后续层，六层后停止',async({page})=>{
 test.setTimeout(60000);await page.goto('/?secretRealmsPreview=ice');await page.getByRole('button',{name:'自动挑战',exact:true}).click();
 const battle=page.getByRole('dialog',{name:'秘境守关战报',exact:true});
 for(let floor=1;floor<=6;floor++){
  await expect(battle).toBeVisible();await expect(battle.locator('.scroll-modal-title')).toContainText(`冰凤岛 · 第${floor}层`);
  await expect(battle.locator('.xl-night')).toHaveAttribute('src','/assets/secret-realms/ice.webp');
  if(floor===1){await page.waitForTimeout(1400);await expect(page.locator('.secret-progress')).toContainText('1/6');}
  if(floor!==2)await battle.getByRole('button',{name:'跳过直达结算'}).click();
  await expect(battle.getByRole('heading',{name:'胜出 · 收势'})).toBeVisible({timeout:20000});
  if(floor<6)await expect(battle.locator('.scroll-modal-title')).toContainText(`第${floor+1}层`,{timeout:10000});
 }
 await battle.getByRole('button',{name:'关闭',exact:true}).click();
 await expect(page.getByRole('button',{name:'本轮已通关',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'返回秘境地图'}).click();await page.getByRole('button',{name:/冰凤岛/}).click();await expect(page.getByRole('button',{name:'本轮已通关',exact:true})).toBeDisabled();
});
test('关闭自动战斗会停止续层，手动挑战也播放战斗',async({page})=>{
 await page.goto('/?secretRealmsPreview=ice');await page.getByRole('button',{name:'自动挑战',exact:true}).click();
 const battle=page.getByRole('dialog',{name:'秘境守关战报',exact:true});await expect(battle).toBeVisible();
 await battle.getByRole('button',{name:'停止自动挑战并关闭'}).click();await page.waitForTimeout(2300);
 await expect(page.locator('.secret-progress')).toContainText('1/6');await expect(battle).not.toBeVisible();
 await page.getByRole('button',{name:'挑战第2层',exact:true}).click();await expect(battle).toBeVisible();await expect(battle.locator('.scroll-modal-title')).toContainText('第2层');
 await battle.getByRole('button',{name:'跳过直达结算'}).click();await expect(battle.getByRole('heading',{name:'胜出 · 收势'})).toBeVisible();
 await page.waitForTimeout(2300);await expect(battle).toBeVisible();await expect(page.locator('.secret-progress')).toContainText('2/6');
});
test('大地图入口在筑基后期与金丹前期之间上方，可进入专门地图',async({page})=>{
 await page.setViewportSize({width:1280,height:900});await page.goto('/?secretRealmsPreview=entrance');await expect(page.getByRole('button',{name:'进入秘境地图'})).toBeVisible();
 const pos=await page.locator('.atlas-daily-entrance').evaluate(e=>({left:(e as HTMLElement).style.left,top:(e as HTMLElement).style.top}));expect(pos).toEqual({left:'3455px',top:'320px'});
 await expect(page.locator('.atlas-secret-portal')).toHaveCSS('width','68px');await page.locator('.atlas-secret-portal').evaluate(async e=>{await (e as HTMLImageElement).decode();});await page.evaluate(()=>Promise.all(Array.from(document.images).map(i=>i.decode().catch(()=>{}))));await page.screenshot({path:'../../docs/secret-realms-v2/entrance-1280.png'});
 await page.getByRole('button',{name:'进入秘境地图'}).click();await expect(page.getByRole('heading',{name:'七境洞天'})).toBeVisible();
});

for (const width of [375,1280]) test('法宝秘境逐次确认重置 '+width, async ({page},info)=>{
  await page.setViewportSize({width,height:width===375?667:800});
  await page.goto('/?secretRealmsPreview=ice');
  const reset=page.locator('.secret-reset');
  await expect(reset).toBeDisabled();
  const sweep=page.locator('.secret-sweep');
  await expect(sweep).toBeDisabled();
  for(let n=1;n<=3;n++){
    await page.getByRole('button',{name:'挑战第'+n+'层'}).click();
    const battle=page.getByRole('dialog',{name:'秘境守关战报',exact:true});
    await battle.getByRole('button',{name:'跳过直达结算'}).click();
    await battle.getByRole('button',{name:'关闭',exact:true}).click();
  }
  for(const cost of ['2000 灵石','5 仙缘']){
    await expect(reset).toBeInViewport({ratio:1});
    await expect(reset).toContainText(cost);
    await page.screenshot({path:info.outputPath('reset.png')});
    await reset.click();
    const dialog=page.getByRole('dialog',{name:'重置秘境'});
    await expect(dialog).toContainText(cost);
    await dialog.getByRole('button',{name:'取消'}).click();
    await expect(page.locator('.secret-progress')).toContainText('3/6');
    await reset.click();
    await page.screenshot({path:info.outputPath('confirm.png')});
    await dialog.getByRole('button',{name:'确认重置'}).click();
    await expect(page.locator('.secret-progress')).toContainText('0/6');
    await expect(sweep).toBeInViewport({ratio:1});
    await expect(sweep).toContainText('第1～3层');
    await page.screenshot({path:info.outputPath('sweep-'+cost.slice(0,1)+'.png')});
    await sweep.click();
    const loot=page.getByRole('dialog',{name:'扫荡完成'});
    await expect(loot).toContainText('400');
    await expect(loot).toContainText('玄冰魄');
    await page.screenshot({path:info.outputPath('loot.png')});
    await loot.getByRole('button',{name:'收下'}).click();
    await expect(sweep).toBeDisabled();
    await expect(page.getByRole('button',{name:'挑战第4层'})).toBeEnabled();
    await expect(page.getByRole('dialog',{name:'秘境守关战报'})).toHaveCount(0);
  }
  await expect(reset).toHaveText('今日重置已用尽');
  await expect(reset).toBeDisabled();
});
