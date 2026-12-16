import { chooseGameOption } from './gameSelect';
import { test, expect, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { inspectAtlasNode, navigateTo } from './lobbyHelpers';

const game = ('default' in shared ? shared.default : shared) as typeof shared;
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

function playerWithGear() {
  const state = game.testSpiritRoots(game.createInitialPlayerState(), 7, 19).nextState;
  state.mapProgress.lessons = game.availableLessons(state);
  return game.addItem(state, 'gift_sword', 2).nextState;
}
test('安装模式下背景覆盖安全区，控件留在可用区域，纵向拖动不带动文档', async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await enterWithPlayer(page, playerWithGear(), {autoFlush:false});
  await page.addStyleTag({content: 'html.game-viewport {--screen-top: 54px; --screen-bottom: 34px;}'});
  for (const [width, height] of [[390,844],[375,667],[430,932]]) {
    await page.setViewportSize({width,height});
    const scene = page.locator('.lv2-scene');
    await expect.poll(() => scene.boundingBox()).toEqual({x:0,y:0,width,height});
    expect((await page.locator('.lv2-topbar').boundingBox())!.y).toBe(54);
    await expect(page.locator('.lv2-topbar')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    expect(await page.locator('#root').evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
    const log = (await page.locator('.lv2-log').boundingBox())!;
    expect(log.y + log.height).toBeLessThanOrEqual(height-34);
    expect(await page.evaluate(() => {
      scrollTo(0,100);
      return [scrollY, document.documentElement.scrollHeight, getComputedStyle(document.body).overscrollBehaviorY];
    })).toEqual([0,height,'none']);
    await page.screenshot({path:info.outputPath('lobby-'+width+'.png'), animations:'disabled'});
  }
  expect(await page.evaluate(() => {
    const target = document.querySelector('.lv2-stage')!;
    const drag = (node: Element, dx: number, dy: number) => {
      const event = (name: string, x: number, y: number) => {
        const e = new Event(name,{bubbles:true,cancelable:true});
        Object.defineProperty(e,'touches',{value:[{clientX:x,clientY:y}]});
        node.dispatchEvent(e);
        return e.defaultPrevented;
      };
      event('touchstart',100,100);
      return event('touchmove',100+dx,100+dy);
    };
    const list = document.createElement('div');
    list.style.cssText='height:50px;overflow-y:auto';
    list.innerHTML='<div style="height:200px"></div>';
    document.body.append(list);
    const checks = [drag(target,0,12),drag(target,0,-12),drag(target,12,0),drag(list,0,12),drag(list,0,-12)];
    list.scrollTop=150;
    checks.push(drag(list,0,-12),drag(list,0,12));
    list.remove();
    return checks;
  })).toEqual([true,true,false,true,false,true,false]);
});

for (const mode of ['sell','cancel','network','changed','leave'] as const) test('离开天川后收到慢战报，出售清单 '+mode, async ({ page }, info) => {
  const player = playerWithGear();
  await enterWithPlayer(page, player, {autoFlush:false});
  await navigateTo(page,'地图');
  await btn(page,'天川主城 · 行程').tap();
  await page.getByText('进入天川主城',{exact:true}).tap();
  const story = page.locator('dialog.story');
  await story.getByRole('toolbar').getByText('跳过').tap();
  await story.getByRole('alertdialog').getByText('跳过',{exact:true}).tap();
  const fight = btn(page,'迎战');
  await expect(fight).toBeEnabled();
  let release!: () => void;
  const wait = new Promise<void>(r => { release=r; });
  let inBattle = false;
  const sales: number[][] = [];
  await page.route('**/api/sync/gongfa-v1', async route => {
    const body = route.request().postDataJSON();
    const last = body.actions.at(-1);
    if (last?.kind === 'sellEquipmentInstances') sales.push(last.instanceIds);
    if (last?.command?.type !== 'streetFight') return route.continue();
    inBattle = true;
    await wait;
    if (mode==='network') return route.fulfill({status:503,json:{message:'busy'}});
    const response=await route.fetch();
    const json=await response.json();
    if (mode==='changed') json.state.inventory[0].locked=true;
    return route.fulfill({response,json});
  });
  try {
    await fight.tap();
    await expect.poll(()=>inBattle).toBe(true);
    await btn(page,'返回舆图').tap();
    await navigateTo(page,'纳戒');
    if (mode==='sell') {
      await btn(page,'批量出售装备').tap();
      await btn(page,'选中全部可售 2 件').tap();
      await btn(page,'复核出售').tap();
    } else {
      await page.locator('.inventory-row').first().tap();
      await btn(page,'出售此件').tap();
    }
    await btn(page,'确认出售').tap();
    await expect(btn(page,'取消等待')).toBeVisible();
    await expect(page.locator('dialog.inventory-dialog[open]')).toHaveCount(0);
    await expect(page.locator('.action-status-stack')).toContainText('结算后出售');
    expect(sales).toHaveLength(0);
    if (mode==='cancel') await btn(page,'取消等待').tap();
    if (mode==='leave') { await btn(page,'返回大厅').tap(); await navigateTo(page,'纳戒'); }
    if (mode==='sell') await page.screenshot({path:info.outputPath('pending.png')});
    release();
    if (mode==='network') {
      await expect(btn(page,'重新同步')).toBeVisible();
      await expect(page.getByText('上次结算尚未完成。',{exact:false})).toBeVisible();
    } else {
      if(mode==='sell') await expect.poll(()=>sales.length).toBe(1);
      const after = await settledPlayer(page);
      expect(after.mapProgress.tianchuanCleared).toBe(1);
      if (mode==='changed') await expect(page.getByText(/本次确认已失效/)).toBeVisible();
      for(const {instanceId} of player.inventory)
        expect(after.inventory.some(i=>i.instanceId===instanceId)).toBe(mode!=='sell');
    }
    expect(sales).toEqual(mode==='sell'?[player.inventory.map(i=>i.instanceId)]:[]);
    await expect(page.locator('.inventory-workspace')).toBeVisible();
    await expect(btn(page,'跳过直达结算')).toHaveCount(0);
    await expect(page.locator('.is-action-notice').filter({hasText:/上一笔|处理中|已同步|已确认|操作成功/})).toHaveCount(0);
    if (mode==='sell') {
      await btn(page,'返回大厅').tap();
      await btn(page,'设置').tap();
      await btn(page,'查看最近战报').tap();
      await expect(btn(page,'跳过直达结算')).toBeVisible();
    }
  } finally { release(); }
});

for (const leave of [false,true]) test('问鼎碑等待回执时' + (leave?'切换云阶保留新选择':'停留原层只播放一次'), async ({page}) => {
  await page.setViewportSize({width:1280,height:800});
  let player = playerWithGear();
  player.realm.realmId = 'jindan';
  player.realm.layer = 10;
  player.lifespan.base = game.getRealmConfig('jindan').baseLifespan;
  player.mapProgress.lessons = game.availableLessons(player);
  for (const slot of game.EQUIPMENT_SLOT_IDS) {
    player = game.addItem(player, 'starter_3_' + slot).nextState;
    player = game.equipGear(player, player.inventory.at(-1)!.instanceId).nextState;
  }
  await enterWithPlayer(page,player,{autoFlush:false});
  await navigateTo(page,'大地图');
  await inspectAtlasNode(page,'问鼎碑');
  await btn(page,'进入问鼎碑').click();
  // 移动随首战一起提交，在收到挑战回执后再检查云端位置。
  await expect(btn(page,'挑战守关')).toBeEnabled();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release=resolve; });
  let sent = false;
  await page.route('**/api/sync/gongfa-v1', async route => {
    if (route.request().postDataJSON().actions.at(-1)?.command?.type === 'tower') {
      sent=true;
      await wait;
    }
    await route.continue();
  });
  try {
    await btn(page,'挑战守关').click();
    await expect.poll(()=>sent).toBe(true);
    const chapter = page.getByRole('combobox', { name: '所观云阶', exact: true });
    if (leave) await chooseGameOption(chapter, '1');
    release();
    const settled = await settledPlayer(page);
    expect(settled.mapProgress.currentMapNodeId).toBe('wending');
    expect(game.getWendingDailyFloor(settled)).toBe(1);
    const skip = btn(page,'跳过直达结算');
    if (leave) {
      await expect(chapter).toHaveAttribute('data-value', '1');
      await expect(page.locator('.wending-steps [aria-pressed=true]')).toHaveAttribute('aria-label',/^第10层/);
      await expect(skip).toHaveCount(0);
    } else {
      await expect(skip).toHaveCount(1);
      await skip.click();
      await page.locator('.battle-modal').getByRole('button',{name:'关闭',exact:true}).click();
      await expect(skip).toHaveCount(0);
      await expect(page.locator('.wending-steps [aria-pressed=true]')).toHaveAttribute('aria-label',/^第2层/);
    }
  } finally { release(); }
});

test('已通关秘境和重返天川时移动随首战提交，自动历练与迎战无需手动同步', async ({page}) => {
  await page.setViewportSize({width:1280,height:800});
  const p = playerWithGear();
  p.realm.realmId='qi';
  p.lifespan.base=game.getRealmConfig('qi').baseLifespan;
  p.mapProgress.lessons=game.availableLessons(p);
  p.mapProgress.realms.qingshilin={exploration:30,bossDefeated:true,claimedMilestones:[]};
  p.story={version:1,completed:{prologue:'humble',tianchuan:'promise'}};
  await enterWithPlayer(page,p,{autoFlush:false});
  await navigateTo(page,'大地图');
  await inspectAtlasNode(page,'青石林');
  await btn(page,'前往此处').click();
  await expect(btn(page,'开启自动历练')).toBeEnabled();
  await btn(page,'开启自动历练').click();
  const battle = page.getByRole('dialog', {name:'自动历练战报'});
  await expect(battle).toBeVisible();
  await battle.getByRole('button', {name:'停止自动历练并关闭'}).click();
  expect((await settledPlayer(page)).mapProgress.currentMapNodeId).toBe('qingshilin');
  await inspectAtlasNode(page,'天川主城');
  await btn(page,'进入天川主城').click();
  await expect(btn(page,'迎战')).toBeEnabled();
  await btn(page,'迎战').click();
  await expect(page.locator('.battle-modal[open]')).toHaveCount(1);
  expect((await settledPlayer(page)).mapProgress.currentMapNodeId).toBe(game.MAP_START_NODE_ID);
});
