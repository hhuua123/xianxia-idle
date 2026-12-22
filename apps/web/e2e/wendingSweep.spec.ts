import { enterWithPlayer, storePlayer } from './accountHelpers';
import {test,expect,type Page} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type {PlayerState} from '@xianxia/shared';
import {navigateTo,inspectAtlasNode,toggleTheme} from './lobbyHelpers';
const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
function player(tokens=18,today=0,highest=5){
 let p=g.createInitialPlayerState();p.realm.realmId='jindan';p.lifespan.base=420;p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p=g.applyDailyStaminaReset(p,g.getMapDayKey(Math.floor(Date.now()/1000)));
 p=g.addItem(p,'tower_token',tokens).nextState;p.trials.wendingMaxFloor=highest;p.trials.wendingDailyFloor=today;p.trials.wendingDayKey=p.stamina.lastResetDayKey;
 return p;
}
async function showSweep(page:Page) {
 const sweep=page.locator('.wending-sweep');
 await sweep.scrollIntoViewIfNeeded();
 await expect(sweep).toBeInViewport();
}
async function openDesk(page:Page) {
 if ((page.viewportSize()?.width ?? 1280) > 760) return;
 await page.getByRole('button',{name:/挑战与扫荡/}).click();
 await expect(page.locator('.phone-panel .wending-desk')).toBeVisible();
}
async function open(page:Page,p:PlayerState,dark=false,inspectGuardian=false){
 p.mapProgress.lessons = [...g.GUIDE_MODULES];
  await enterWithPlayer(page, p);if(dark)await toggleTheme(page);await navigateTo(page,'大地图');await inspectAtlasNode(page,'问鼎碑');await page.getByRole('button',{name:'进入问鼎碑',exact:true}).click();
 await expect(page.locator('.wending-tower')).toBeVisible();
 await openDesk(page);
 if(!inspectGuardian)await showSweep(page);
}
async function saved(page:Page):Promise<PlayerState>{return storePlayer(page);}
for(const [width,height] of [[375,667],[1280,720],[1536,1024]])for(const dark of [false,true])test(`问鼎统一字号和弹窗扫荡 ${width}x${height} ${dark}`,async({page})=>{
 await page.setViewportSize({width,height});await open(page,player(),dark,true);const screen=page.locator('.wending-tower');
 const desk=page.locator('.wending-desk');
 expect(await screen.locator('h1').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBe(width===375?20:24);
 expect(await desk.locator('.wending-guardian h3').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBe(20);
 expect(await desk.getByRole('button',{name:'挑战守关',exact:true}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBe(16);
 expect(await screen.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await expect(page.locator('.action-notice-stack .is-action-notice')).toHaveCount(0);
 await page.screenshot({path:`../../docs/gameplay-v4/evidence/wending-refined-${width}x${height}-${dark}.png`,fullPage:true});
 await showSweep(page);
 const sweep=desk.getByRole('button',{name:'扫荡已通关层',exact:true});await sweep.click();const dialog=page.getByRole('dialog',{name:'确认问鼎扫荡',exact:true});
 await expect(dialog.getByLabel('扫荡目标层数')).toHaveText('第 5 层');await expect(dialog.getByRole('button',{name:'增加扫荡层数',exact:true})).toBeDisabled();
 const box=await dialog.boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.y).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width);expect(box!.y+box!.height).toBeLessThanOrEqual(height);
 await page.screenshot({path:`../../docs/gameplay-v4/evidence/wending-dialog-${width}x${height}-${dark}.png`});
 await dialog.getByRole('button',{name:'减少扫荡层数',exact:true}).click();await expect(dialog).toContainText('消耗 4 枚秘境令');await dialog.getByRole('button',{name:'增加扫荡层数',exact:true}).click();await expect(dialog.getByLabel('扫荡目标层数')).toHaveText('第 5 层');
 await dialog.getByRole('button',{name:'减少扫荡层数',exact:true}).click();await page.keyboard.press('Escape');expect(g.countUnlockedItem(await saved(page),'tower_token')).toBe(18);
 await sweep.click();await expect(dialog.getByLabel('扫荡目标层数')).toHaveText('第 5 层');await dialog.getByRole('button',{name:'减少扫荡层数',exact:true}).click();const before=await saved(page);
 await dialog.getByRole('button',{name:'确认扫荡',exact:true}).click();await expect(dialog).toBeHidden();await expect(desk.getByRole('button',{name:'今日已扫荡',exact:true})).toBeDisabled();
 const after=await saved(page);expect(g.countUnlockedItem(after,'tower_token')).toBe(14);expect(g.getWendingDailyFloor(after)).toBe(4);expect(after.trials.wendingMaxFloor).toBe(5);expect(after.stamina).toEqual(before.stamina);
 const reward=g.TRIAL_CONFIG.tower.floors.slice(0,4).reduce((sum,f)=>sum+f.dailyReward!.spiritStones,0);expect(after.resources.spiritStone-before.resources.spiritStone).toBe(g.unitsToMicros(reward));
 await page.reload();await navigateTo(page,'大地图');await inspectAtlasNode(page,'问鼎碑');await page.getByRole('button',{name:'进入问鼎碑',exact:true}).click();await openDesk(page);await showSweep(page);await expect(desk.getByRole('button',{name:'今日已扫荡',exact:true})).toBeDisabled();
});
test('问鼎令牌不足默认最高层，可降到一层并按选择扣令',async({page})=>{
 await page.setViewportSize({width:375,height:667});await open(page,player(2));await page.getByRole('button',{name:'扫荡已通关层',exact:true}).click();
 const d=page.getByRole('dialog',{name:'确认问鼎扫荡',exact:true}),minus=d.getByRole('button',{name:'减少扫荡层数',exact:true});
 await expect(d.getByLabel('扫荡目标层数')).toHaveText('第 5 层');await expect(d.getByRole('button',{name:'确认扫荡',exact:true})).toBeDisabled();
 for(let i=0;i<4;i++)await minus.click();await expect(minus).toBeDisabled();await expect(d.getByLabel('扫荡目标层数')).toHaveText('第 1 层');await d.getByRole('button',{name:'增加扫荡层数',exact:true}).click();
 await d.getByRole('button',{name:'确认扫荡',exact:true}).click();await expect(d).toBeHidden();const p=await saved(page);expect(g.getWendingDailyFloor(p)).toBe(2);expect(g.countUnlockedItem(p,'tower_token')).toBe(0);
});
test('问鼎已有今日进度时，目标为绝对层数，成本只计未登临层',async({page})=>{
 await open(page,player(18,2));await page.getByRole('button',{name:'扫荡已通关层',exact:true}).click();const d=page.getByRole('dialog',{name:'确认问鼎扫荡',exact:true});
 await expect(d).toContainText('扫荡第 3–5 层，消耗 3 枚秘境令');const minus=d.getByRole('button',{name:'减少扫荡层数',exact:true});await minus.click();await minus.click();await expect(minus).toBeDisabled();await expect(d.getByLabel('扫荡目标层数')).toHaveText('第 3 层');await expect(d).toContainText('消耗 1 枚秘境令');
 await d.getByRole('button',{name:'确认扫荡',exact:true}).click();await expect(d).toBeHidden();const p=await saved(page);expect(g.getWendingDailyFloor(p)).toBe(3);expect(g.countUnlockedItem(p,'tower_token')).toBe(17);
});
test('问鼎九十九层上限：今日已到98层只扫末层，目标上下界一致',async({page})=>{
 await open(page,player(18,98,99));await page.getByRole('button',{name:'扫荡已通关层',exact:true}).click();const d=page.getByRole('dialog',{name:'确认问鼎扫荡',exact:true});
 await expect(d.getByLabel('扫荡目标层数')).toHaveText('第 99 层');await expect(d.getByRole('button',{name:'减少扫荡层数',exact:true})).toBeDisabled();await expect(d.getByRole('button',{name:'增加扫荡层数',exact:true})).toBeDisabled();await expect(d).toContainText('消耗 1 枚秘境令');
 await d.getByRole('button',{name:'确认扫荡',exact:true}).click();await expect(d).toBeHidden();const p=await saved(page);expect(g.getWendingDailyFloor(p)).toBe(99);expect(p.trials.wendingMaxFloor).toBe(99);expect(g.countUnlockedItem(p,'tower_token')).toBe(17);
});
test('问鼎今日已登临所有历史层数时无可扫荡入口',async({page})=>{
 await open(page,player(18,5,5));await expect(page.getByRole('button',{name:'暂无可扫荡层',exact:true})).toBeDisabled();
});

for (const [width,height] of [[375,667],[1280,720]]) test(`问鼎自动挑战跨段，在历史最高层收势，不占扫荡 ${width}`, async ({page}, info) => {
  await page.setViewportSize({width,height});
  await open(page,player(18,8,10),false,true);
  const stop = page.getByRole('checkbox',{name:/到历史最高层自动停止/});
  await stop.check();
  await page.screenshot({path:info.outputPath('tower.png')});
  const auto = page.getByRole('button',{name:'自动挑战',exact:true});
  await auto.click();
  const battle = page.getByRole('dialog',{name:'问鼎守关战报'});
  for (const floor of [9,10]) {
    await expect(battle).toContainText(`第 ${floor} 层`);
    await battle.getByRole('button',{name:'跳过直达结算'}).click();
    await expect(battle).toContainText('胜出 · 收势');
  }
  await expect(battle).toContainText('已到历史最高层');
  await battle.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(auto).toBeDisabled();
  await stop.uncheck();
  await expect(auto).toBeEnabled();
  const p = await saved(page);
  expect(g.getWendingDailyFloor(p)).toBe(10);
  expect(g.countUnlockedItem(p,'tower_token')).toBe(18);
  expect(p.trials.wendingSweepDay).not.toBe(p.stamina.lastResetDayKey);
});

test('问鼎自动挑战默认可破纪录，关闭战报即停', async ({page}) => {
  await open(page,player(18,0,1),false,true);
  await page.getByRole('button',{name:'自动挑战',exact:true}).click();
  const battle = page.getByRole('dialog',{name:'问鼎守关战报'});
  await expect(battle).toContainText('第 1 层');
  await battle.getByRole('button',{name:'跳过直达结算'}).click();
  await expect(battle).toContainText('第 2 层');
  await battle.getByRole('button',{name:'停止自动挑战并关闭'}).click();
  await page.waitForTimeout(2000);
  await expect(battle).toBeHidden();
  expect((await saved(page)).trials.wendingMaxFloor).toBe(2);
});

test('问鼎自动挑战战败后保留结算，不再次请求', async ({page}) => {
  await open(page,player(18,96,99),false,true);
  await page.getByRole('button',{name:'自动挑战',exact:true}).click();
  const battle = page.getByRole('dialog',{name:'问鼎守关战报'});
  await battle.getByRole('button',{name:'跳过直达结算'}).click();
  await expect(battle).toContainText('惜败');
  await expect(battle.getByRole('button',{name:'关闭',exact:true})).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(battle).toContainText('惜败');
  expect(g.getWendingDailyFloor(await saved(page))).toBe(96);
});

test('问鼎自动挑战等待服务端确认和自然收势，每层只打一场', async ({page}) => {
  await page.setViewportSize({width:1280,height:800});
  await open(page,player(18,0,2),false,true);
  const floors: number[] = [];
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/api/sync/gongfa-v1', async route => {
    const command = route.request().postDataJSON().actions.at(-1)?.command;
    if (command?.type === 'tower') {
      floors.push(command.floor);
      if (command.floor === 1) await waiting;
    }
    await route.continue();
  });
  await page.getByRole('checkbox',{name:/到历史最高层自动停止/}).check();
  const battle = page.getByRole('dialog',{name:'问鼎守关战报'});
  await page.getByRole('button',{name:'自动挑战',exact:true}).click();
  try {
    await expect.poll(() => floors.length).toBe(1);
    await page.waitForTimeout(1500);
    expect(floors).toEqual([1]);
    await expect(battle).toBeHidden();
  } finally { resume(); }
  await expect(battle).toContainText('第 1 层');
  await battle.getByRole('button',{name:'4 倍速'}).click();
  await expect(battle).toContainText('胜出 · 收势',{timeout:15000});
  expect(floors).toEqual([1]);
  await expect(battle).toContainText('第 2 层');
  await battle.getByRole('button',{name:'跳过直达结算'}).click();
  await expect(battle).toContainText('已到历史最高层');
  await page.waitForTimeout(2000);
  expect(floors).toEqual([1,2]);
});
