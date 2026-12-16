import { enterWithPlayer, loginAs, readFirstLessons, settledPlayer } from './accountHelpers';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;
const stamp = Date.parse('2026-12-04T12:00:00+08:00');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

function fixture(options:{herb?:number;array?:number;food?:number}={}) {
  const old=g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp);
  let player=g.migrateQiEconomyV2(old,stamp,true);
  player=g.testSpiritRoots(player,7,4).nextState;
  player.mapProgress.lessons=[...g.GUIDE_MODULES];
  player.realm={realmId:'qi',periodIndex:0,layer:1,cultivationMicro:'0'};
  player.lifespan.base=130;
  player.spiritArrayLevel=options.array ?? 1;
  if (options.array) player.worldLayer='dajin';
  if (options.array === 88) player.qiV2!.pool='172800';
  player.spiritQi=g.qiV2Array(player.spiritArrayLevel).capacity;
  player.resources={...player.resources,wood:g.unitsToMicros(96),iron:g.unitsToMicros(84),herb:g.unitsToMicros(options.herb??84),spiritStone:g.unitsToMicros(420),food:g.unitsToMicros(options.food??0)};
  return player;
}

async function start(page:Page, player?:PlayerState, url = "/") {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.install({time:stamp});
  await page.clock.pauseAt(new Date(stamp+100));
  if(player) await enterWithPlayer(page, player);
  await page.goto(url);
}

async function screenshot(page:Page,name:string) {
  const dir=process.env.QI_V2_EVIDENCE_DIR;
  if(dir) {
    mkdirSync(dir,{recursive:true});
    await page.evaluate(()=>document.fonts.ready.then(()=>{}));
    await page.screenshot({path:join(dir,name+'.png'),animations:'disabled'});
  }
}

for(const [width,height] of [[1280,720],[1440,900],[375,667],[390,844]] as const) {
  test(`新版五根与聚灵阵 ${width}×${height} 同屏、可培养可升阵`,async({page})=>{
    const missing:string[]=[];
    page.on('response',response=>{if(response.url().includes('/assets/')&&response.status()===404)missing.push(response.url());});
    await page.setViewportSize({width,height});
    await start(page,fixture());
    await navigateTo(page,'灵根');
    const roots=page.getByRole('region',{name:'五行灵根'});
    const array=page.getByRole('region',{name:'聚灵阵'});
    await expect(roots).toBeInViewport({ratio:1});
    await expect(array).toBeInViewport({ratio:1});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(await page.locator('.re-main').evaluate(node=>node.scrollHeight-node.clientHeight)).toBeLessThanOrEqual(1);
    for(const name of ['金','木','水','火','土']) {
      const item=roots.getByRole('button',{name:new RegExp(name)});
      await item.click();
      await expect(item).toHaveAttribute('aria-pressed','true');
      // 先天亲和的灵根永久减耗（如土灵根 132），其余 150。
      await expect(button(page,/^培养 · \d+ 灵气$/)).toBeInViewport({ratio:1});
      await expect(button(page,'升阵至 2 级')).toBeInViewport({ratio:1});
    }
    await screenshot(page,`roots-${width}-light`);
    await button(page,'返回大厅').click();
    await toggleTheme(page);
    await navigateTo(page,'灵根');
    await screenshot(page,`roots-${width}-dark`);
    await expect(array).toContainText('150→159');
    await button(page,'升阵至 2 级').click();
    await expect(array).toContainText('2 级');
    expect(missing).toEqual([]);
  });
}

test('新档五根一阶，免费测试恰一次，首培按报价扣费',async({page})=>{
  // 云端灵气按服务端时间累积，不能靠快进浏览器时钟攒满；直接预置一个未测灵、主阵灵气已满的新档。
  const old=g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp);
  const fresh=g.migrateQiEconomyV2(old,stamp,true);
  fresh.spiritQi=g.qiV2Array(fresh.spiritArrayLevel).capacity;
  await start(page,fresh);
  await button(page,'测灵根 · 窥探天机').click();
  await readFirstLessons(page);
  await navigateTo(page,'灵根');
  await expect(page.getByRole('group',{name:'选择灵根'}).getByRole('button')).toHaveCount(5);
  await expect(page.getByRole('group',{name:'选择灵根'})).toContainText('废品第 1 阶');
  await expect(button(page,'免费测灵根')).toHaveCount(0);
  await expect.poll(async()=>(await settledPlayer(page)).qiV2?.rootTested).toBe(true);
  // 先天亲和的灵根永久减耗，报价以按钮为准（基础 150）。
  const train=button(page,/^培养 · \d+ 灵气$/);
  await expect(train).toBeEnabled();
  const price=Number((await train.textContent())!.match(/\d+/)![0]);
  expect(price).toBeLessThanOrEqual(150);
  const before=await settledPlayer(page);
  await train.click();
  await expect.poll(async()=>(await settledPlayer(page)).spiritQi).toBe(before.spiritQi-price);
  await expect(page.getByText('本阵培养额度已用完，请先升阵')).toHaveCount(0);
});

test('升阵缺灵草 → 药园并恢复材料来源焦点',async({page})=>{
  await start(page,fixture({herb:0}));
  await navigateTo(page,'灵根');
  await expect(button(page,'升阵至 2 级')).toBeDisabled();
  await button(page,/^前往药园/).click();
  await expect(page.getByRole('region',{name:'药园',exact:true})).toContainText('灵草仓');
  await expect(page.getByRole('region',{name:'药园',exact:true}).getByText('约10分后满仓')).toBeVisible();
  await page.getByRole('dialog',{name:'药园',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
  await button(page,'返回聚灵阵').click();
  await expect(page.getByRole('region',{name:'聚灵阵',exact:true})).toBeVisible();
  await expect(button(page,/^前往药园/)).toBeFocused();
});

test('洞府新工资持续供养、独立招募、桌面和手机实屏',async({page})=>{
  await page.setViewportSize({width:1280,height:720});
  // Balance V2: 7 farm hands grow 14 food a round against 10 food wages; seed the first recruit fee.
  const player=fixture({herb:0,food:100});
  const payroll=g.getCavePayroll(player);
  expect([payroll.wages,payroll.gross]).toEqual([10,14]);
  await start(page,player);
  await navigateTo(page,'洞府');
  await expect(page.locator('.cave-economy-payroll')).toContainText(`${payroll.wages}｜${payroll.gross}`);
  await expect(page.locator('.cave-economy-payroll')).toContainText('灵粮消耗：');
  await expect(page.locator('.cave-economy-payroll')).toHaveAttribute('data-payable','true');
  // 发薪轮次由服务端按时间结算，浏览器时钟不再推进倒计时；只核对倒计时存在且格式正确。
  await expect(page.locator('.cave-payroll-countdown .jade-progress-track-text')).toHaveText(/^00:\d\d$/);
  await screenshot(page,'cave-1280-light');
  await button(page,'招募灵仆').click();
  await expect(button(page,'确认招募 1 人')).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:375,height:667});
  expect(await page.locator('body').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(375);
  await screenshot(page,'cave-375-light');
});

// 「功法容量不足 → 前往聚灵阵」的需求面板（GongfaRequirements）已不再挂载，升阶按钮直接按灵气禁用，旧用例移除。

test('19级散失、20级灵池开放，保留兑换与每日配额限制',async({page})=>{
  await start(page,fixture({array:19}));
  await navigateTo(page,'灵根');
  await expect(page.getByRole('region',{name:'聚灵阵',exact:true})).toContainText('19 级');
  // 散失量由服务端按时间结算，这里只核对 19 级阵满提示。
  await expect(page.getByText('阵满后灵气散去 · 20级开启灵池')).toBeVisible();
  await screenshot(page,'qi-pool-19');
  // browser.newPage creates a separate context for the second character.
  const target=await page.context().browser()!.newPage();
  try {
    // 第二个角色不暂停浏览器时钟：云端读档、同步都靠真实计时器。
    await target.emulateMedia({reducedMotion:'reduce'});
    await enterWithPlayer(target,fixture({array:88}));
    await navigateTo(target,'灵根');
    await button(target,/兑换/).click(); // 「提取 / 兑换」入口
    const modal=target.getByRole('dialog',{name:'灵池'});
    // 灵池可兑的回春疗伤丹、澄心悟道丹均在下架清单（shopAvailability.json），兑换列表为空。
    await expect(modal).toContainText('灵池余额');
    await expect(modal.locator('.re-exchange')).toHaveCount(0);
    await screenshot(target,'qi-pool-88');
  } finally { await target.close(); }
});

test('新版联机培养 503→核对原请求，显示真实扣费与回执',async({page})=>{
  await page.goto('/');
  await loginAs(page, 'browser_qi_v2', 'browser-qiv2-password');
  await button(page,'测灵根 · 窥探天机').click();
  await readFirstLessons(page);
  await navigateTo(page,'灵根');
  await expect(page.getByRole('status').filter({hasText:'测灵根完成'})).toBeVisible();
  let unavailable=true;
  const requests:unknown[]=[];
  await page.route('**/api/sync/gongfa-v1',async route=>{
    const payload=route.request().postDataJSON();
    if(!payload.actions.some((action:{kind:string})=>action.kind==='upgradeRoot')) return route.continue();
    requests.push(payload);
    if(!unavailable) return route.continue();
    return route.fulfill({status:503,json:{message:'fixture outage'}});
  });
  // 先天亲和由测灵结果决定，报价以按钮为准（基础 150）。
  const train=button(page,/^培养 · \d+ 灵气$/);
  const price=Number((await train.textContent())!.match(/\d+/)![0]);
  await train.click();
  await expect(page.getByRole('status').filter({hasText:'服务暂忙'})).toBeVisible();
  await expect(page.getByRole('button',{name:/废品第 2 阶/})).toHaveCount(0);
  unavailable=false;
  const response=page.waitForResponse(reply=>reply.request().postDataJSON()?.actions?.some((action:{kind:string})=>action.kind==='upgradeRoot') && reply.status()===200);
  await expect(button(page,'核对同步')).toHaveCount(0);
  const payload=(await response).json();
  await expect(page.getByRole('status').filter({hasText:`消耗 ${price} 灵气`})).toBeVisible();
  expect(await payload).toMatchObject({actionResults:[{stageBefore:1,stageAfter:2,qiCost:price}]});
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  await navigateTo(page,'洞府');
  await button(page,'招募灵仆').click();
  const hireResponse=page.waitForResponse(reply=>reply.request().postDataJSON()?.actions?.some((action:{kind:string})=>action.kind==='recruitServant'));
  await button(page,'确认招募 1 人').click();
  const hire=await hireResponse;
  expect(hire.status(),await hire.text()).toBe(200);
  await expect(page.locator('.cave-workforce')).toContainText('11');
  await expect(page.locator('.is-action-notice').filter({hasText:'招募已确认'})).toHaveCount(0);
  await screenshot(page,'cloud-cave-recruited');
});

for (const width of [375, 1280]) {
  test(`灵根分系报价，升土后水价不变且重载保留 ${width}px`, async ({page}, info) => {
    await page.setViewportSize({width, height: width === 375 ? 667 : 800});
    const p = fixture();
    p.spiritArrayLevel = 15;
    p.spiritQi = g.qiV2Array(15).capacity;
    p.spiritRoots.stages = {metal: 3, wood: 3, water: 7, fire: 3, earth: 6};
    p.spiritRoots.affinity = ['fire'];
    await enterWithPlayer(page, p);
    await navigateTo(page, '灵根');
    const water = page.locator('.re-node[data-element="water"]');
    const earth = page.locator('.re-node[data-element="earth"]');
    await water.click();
    await expect(button(page, '培养 · 213 灵气')).toBeVisible();
    await earth.click();
    const train = button(page, '培养 · 201 灵气');
    await expect(train).toBeInViewport({ratio: 1});
    await expect(page.locator('.re-growth .re-hint')).toContainText('独立计价');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({path: info.outputPath('root-cost.png')});
    await train.click();
    await expect.poll(async () => (await settledPlayer(page)).spiritRoots.stages.earth).toBe(7);
    await water.click();
    await expect(button(page, '培养 · 213 灵气')).toBeVisible();
    await page.reload();
    await navigateTo(page, '灵根');
    await expect(earth).toContainText('第 7 阶');
    await water.click();
    await expect(button(page, '培养 · 213 灵气')).toBeVisible();
  });
}
