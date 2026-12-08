import {test,expect} from '@playwright/test';
import {navigateTo,inspectAtlasNode} from './lobbyHelpers';
import * as module from '@xianxia/shared';
const g=('default' in module?module.default:module) as typeof module;

for(const width of [375,1280]) {
  test(`图鉴神通演出与详情 ${width}px`,async({page},info)=>{
    await page.setViewportSize({width,height:900});
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('/?battlePreview=1&ally=1&monsters=CGM_059,CGM_065,CGM_044&signatures=1&scene=map.qingshilin');
    await expect(page.locator('.xl-scene')).toBeVisible();
    await page.getByRole('button',{name:'暂停回放',exact:true}).click();
    await page.locator('.xl-seal[data-unit="enemy-3"]').click();
    const detail=page.getByRole('dialog',{name:'寄雷空心柏详情',exact:true});
    await expect(detail).toContainText('招牌神通');await expect(detail).toContainText('空木寄霆');await expect(detail).toContainText('蓄雷征兆');
    for(const dark of [false,true]){
      await page.evaluate(value=>document.documentElement.classList.toggle('dark',value),dark);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({path:info.outputPath(`signature-detail-${width}-${dark?'dark':'light'}.png`),fullPage:true});
    }
    await detail.getByRole('button',{name:'关闭',exact:true}).click();
    await page.getByRole('button',{name:'跳过直达结算',exact:true}).click();
    const closed=page.locator('.xl-fulllog:not([open]) > summary');if(await closed.count())await closed.click();
    const log=page.getByRole('log',{name:'逐回合战报',exact:true});
    await expect(log).toContainText('六棱封寒');await expect(log).toContainText('空木寄霆');await expect(log).toContainText('蓄势');
    await expect(log).toContainText('3层护盾');
    await page.locator('.xl-seal[data-unit="enemy"]').click();
    const ward=page.getByRole('dialog',{name:'太素雪胎详情',exact:true});await expect(ward).toContainText('六棱封寒');
    expect(errors).toEqual([]);
  });

  test(`真实秘境神通战报、跳过与重载不重算 ${width}px`,async({page},info)=>{
    await page.setViewportSize({width,height:900});
    let p=g.createInitialPlayerState();p.realm.realmId='qi';p.realm.layer=10;p.lifespan.base=g.getRealmConfig('qi').baseLifespan;
    p=g.applyDailyStaminaReset(p,g.getMapDayKey(Math.floor(Date.now()/1000)));
    for(const slot of ['weapon','armor','helm','ring','boots','necklace']){p=g.addItem(p,`starter_1_${slot}`).nextState;p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;}
    p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin.exploration=49;
    while(g.getExpeditionGuardian(p,'qingshilin')!.leader.monsterId!=='CGM_048')p.mapProgress.actionNonce++;
    await page.addInitScript(player=>{if(localStorage.getItem('monster-ability-seeded'))return;localStorage.setItem('monster-ability-seeded','1');localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:7,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));},p);
    await page.goto('/');await navigateTo(page,'地图');await inspectAtlasNode(page,'青石林');
    const entry=page.getByRole('button',{name:/^(进入|继续)山中历练$/});if(await entry.count())await entry.click();
    await page.getByRole('button',{name:'挑战守关 Boss · 1 精力',exact:true}).click();
    const report=page.getByRole('dialog',{name:'守关 Boss',exact:true});await expect(report).toBeVisible();
    const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);
    const before=await saved();
    await page.getByRole('button',{name:'跳过直达结算',exact:true}).click();
    const closed=report.locator('.xl-fulllog:not([open]) > summary');if(await closed.count())await closed.click();
    await expect(report.getByRole('log',{name:'逐回合战报'})).toContainText('旋沙迷目');
    await expect(report.getByRole('log',{name:'逐回合战报'})).toContainText('命中降低');
    const after=await saved();expect(after.mapProgress).toEqual(before.mapProgress);expect(after.resources).toEqual(before.resources);
    await report.screenshot({path:info.outputPath(`signature-dungeon-${width}.png`)});
    await page.reload();expect((await saved()).mapProgress).toEqual(after.mapProgress);
  });
}
