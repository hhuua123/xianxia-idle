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
  if(player) await page.addInitScript(state=>localStorage.setItem('xianxia-local-save-gongfa-v1-r1',
    JSON.stringify({schemaVersion:9,revision:1,player:state,savedAtMs:Date.now(),pendingMs:0,devNonce:1})),player);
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
      await expect(button(page,'培养 · 150 灵气')).toBeInViewport({ratio:1});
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
    await expect(page.getByRole('status').filter({hasText:'聚灵阵已升至'})).toBeVisible();
    expect(missing).toEqual([]);
  });
}

test('新档五根一阶，免费测试恰一次，首培扣150',async({page})=>{
  await start(page);
  await navigateTo(page,'灵根');
  await expect(page.getByRole('group',{name:'选择灵根'}).getByRole('button')).toHaveCount(5);
  await expect(page.getByRole('group',{name:'选择灵根'})).toContainText('废品第 1 阶');
  await button(page,'免费测灵根').click();
  await expect(page.getByRole('status').filter({hasText:'测灵根完成'})).toBeVisible();
  await page.clock.fastForward(750000);
  await expect(button(page,'培养 · 150 灵气')).toBeEnabled();
  await button(page,'培养 · 150 灵气').click();
  await expect(page.getByRole('status').filter({hasText:'消耗 150 灵气'})).toBeVisible();
  // 不再有培养次数额度：已二阶的土灵根下一价 159 超出 1 级主阵上限，只由灵气上限拦截
  await expect(page.getByText('请先升级聚灵阵')).toBeVisible();
  await expect(page.getByText('本阵培养额度已用完，请先升阵')).toHaveCount(0);
  await expect(button(page,'免费测灵根')).toHaveCount(0);
});

test('升阵缺灵草 → 药园并恢复材料来源焦点',async({page})=>{
  await start(page,fixture({herb:0}));
  await navigateTo(page,'灵根');
  await expect(button(page,'升阵至 2 级')).toBeDisabled();
  await button(page,/^前往药园/).click();
  await expect(page.getByRole('region',{name:'药园',exact:true})).toContainText('灵草仓');
  await expect(page.getByRole('region',{name:'药园',exact:true}).getByText('约10分后满仓')).toBeVisible();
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
  await expect(page.locator('.cave-payroll-countdown .jade-progress-track-text')).toHaveText('00:10');
  await page.clock.runFor(1000);
  await expect(page.locator('.cave-payroll-countdown .jade-progress-track-text')).toHaveText('00:09');
  await expect(page.locator('.cave-payroll-countdown [role=progressbar]')).toHaveAttribute('aria-valuenow',/^(89|90)/);
  await page.clock.fastForward(10000);
  await expect(page.locator('.cave-economy-payroll')).toHaveAttribute('data-payable','true');
  await page.clock.fastForward(10000);
  await expect(page.locator('.cave-economy-payroll')).not.toContainText('本轮可生产');
  await screenshot(page,'cave-1280-light');
  await page.clock.fastForward(20000);
  await button(page,'招募灵仆').click();
  await expect(button(page,'确认招募 1 人')).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:375,height:667});
  expect(await page.locator('body').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(375);
  await screenshot(page,'cave-375-light');
});

test('功法容量不足进入合并页，聚灵阵与返回功法保留上下文',async({page})=>{
  let player=fixture();
  player=g.joinSect(player,'qingyun').nextState;
  const skillId=Object.keys(player.sect.manuals)[0];
  const skill=g.getGongfa(skillId)!;
  for(let level=1;level<3;level++) {
    player.spiritQi=150;
    const raised=g.upgradeSkill(player,skillId);
    if(!raised.ok) throw new Error('Cannot prepare sect manual fixture: '+raised.reason);
    player=raised.nextState;
  }
  player=g.equipOriginSkill(player,skillId).nextState;
  await start(page,player);
  await navigateTo(page,'功法');
  await button(page,new RegExp(skill.name)).last().click();
  await expect(page.getByText('聚灵阵容量',{exact:true})).toBeVisible();
  await button(page,'前往聚灵阵').last().click();
  await expect(page.getByRole('region',{name:'五行灵根'})).toBeVisible();
  await expect(button(page,'升阵至 2 级')).toBeFocused();
  await button(page,'返回功法').click();
  await expect(page.getByRole('heading',{name:skill.name,exact:true}).last()).toBeVisible();
});

test('19级散失、20级灵池开放，保留兑换与每日配额限制',async({page})=>{
  await start(page,fixture({array:19}));
  await navigateTo(page,'灵根');
  await expect(page.getByRole('region',{name:'聚灵阵',exact:true})).toContainText('19 级');
  await page.clock.fastForward(5000);
  await expect(page.getByText('阵满后灵气散去 · 20级开启灵池')).toBeVisible();
  await expect(page.getByText('灵气 +0 · 散失 9')).toBeVisible();
  await screenshot(page,'qi-pool-19');
  // browser.newPage creates a separate context for the second character.
  const target=await page.context().browser()!.newPage();
  try {
    await start(target,fixture({array:88}),page.url());
    await navigateTo(target,'灵根');
    await button(target,/兑换/).click();
    const modal=target.getByRole('dialog',{name:'灵池'});
    await modal.getByText(/悟道丹/).locator('../..').getByRole('button',{name:'选择'}).click();
    await button(target,/消耗 .* 兑换 1 枚/).click();
    await expect(modal.getByRole('status')).toContainText('兑换成功');
    await expect(modal.getByText('今日剩 0 枚',{exact:false})).toBeVisible();
    await screenshot(target,'qi-pool-88');
  } finally { await target.close(); }
});

test('新版联机培养 503→核对原请求，显示真实扣费与回执',async({page})=>{
  await page.goto('/');
  await button(page,'设置').click();
  const auth=page.getByRole('dialog',{name:'系统设置'});
  await auth.getByLabel('账号',{exact:true}).fill('browser_qi_v2');
  await auth.getByLabel('密码',{exact:true}).fill('browser-qiv2-password');
  await auth.getByRole('button',{name:'登录云籍',exact:true}).click();
  await expect(auth).toBeHidden();
  await navigateTo(page,'灵根');
  await button(page,'免费测灵根').click();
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
  await button(page,'培养 · 150 灵气').click();
  await expect(page.getByRole('status').filter({hasText:'服务暂忙'})).toBeVisible();
  await expect(page.getByRole('button',{name:/废品第 2 阶/})).toHaveCount(0);
  unavailable=false;
  const response=page.waitForResponse(reply=>reply.request().postDataJSON()?.actions?.some((action:{kind:string})=>action.kind==='upgradeRoot') && reply.status()===200);
  await button(page,'核对同步').click();
  const payload=(await response).json();
  await expect(page.getByRole('status').filter({hasText:'消耗 150 灵气'})).toBeVisible();
  expect(await payload).toMatchObject({actionResults:[{stageBefore:1,stageAfter:2,qiCost:150}]});
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  await navigateTo(page,'洞府');
  await button(page,'招募灵仆').click();
  const hireResponse=page.waitForResponse(reply=>reply.request().postDataJSON()?.actions?.some((action:{kind:string})=>action.kind==='recruitServant'));
  await button(page,'确认招募 1 人').click();
  const hire=await hireResponse;
  expect(hire.status(),await hire.text()).toBe(200);
  await expect(page.getByRole('status').filter({hasText:'招募已确认'})).toBeVisible();
  await expect(page.locator('.cave-workforce')).toContainText('11');
  await screenshot(page,'cloud-cave-recruited');
});
