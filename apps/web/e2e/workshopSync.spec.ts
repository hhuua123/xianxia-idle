import { test, expect, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;

async function workshop(page: Page, width: number, forge: boolean) {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'foundation';
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  p = g.joinSect(p, 'qingyun').nextState;
  if (forge) {
    p = g.migrateQiEconomyV2(g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,0),1),2),3,true);
    p.qiV2!.rootTested = true;
    p.caveFacilityLevels.mine = 50;
    p.resources.iron = g.unitsToMicros(2000);
    p.forging = {...g.freshForging(), rank:1, apprenticed:true};
    for (const m of g.FORGING.recipes[0].materials) p = g.addItem(p, m.itemId, m.quantity*2).nextState;
    p = g.addItem(p, 'xuanhuo_cauldron').nextState;
  } else {
    p.sect.rank = 2;
    p.resources.herb = g.unitsToMicros(6000);
    p.alchemy = {...g.freshAlchemy(), learnedRecipes:['foundation_breakthrough'], rank:1, apprenticed:true};
    for (const id of ['lingcao_2','jingpo_2']) p = g.addItem(p, id, 100).nextState;
  }
  p.resources.spiritStone = g.unitsToMicros(10000);
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p = g.addItem(p, 'starter_2_weapon').nextState;
  await page.setViewportSize({width, height:850});
  // 不能用测试环境的 1.5 秒自动保存，否则会掩盖正式客户端的六分钟等待。
  await enterWithPlayer(page, p, {autoFlush:false});
  await navigateTo(page, '宗门');
  await page.getByRole('button',{name:forge?'炼器房':'炼丹房',exact:true}).click();
  await page.getByRole('button',{name:forge?'进入炼器房':'开炉炼丹',exact:true}).click();
  if (width === 375) await page.getByRole('button',{name:'备料开炉'}).click();
}

async function equip(page: Page) {
  return page.evaluate(async () => {
    const path = '/src/stores/gameStore.ts';
    const {useGameStore} = await import(path) as typeof import('../src/stores/gameStore');
    const store = useGameStore.getState();
    const gear = store.player.inventory.find(i=>i.itemId==='starter_2_weapon')!;
    return store.skillAction({type:'gear',instanceId:gear.instanceId}).pending;
  });
}

for (const forge of [true,false]) test((forge?'炼器':'炼丹')+'不被普通换装队列锁住，丢包后自动找回同一笔开炉', async ({page}) => {
  await workshop(page, forge?375:1280, forge);
  const start = page.getByRole('button',{name:forge?'开炉炼器':'引火开炉',exact:true});
  await expect(start).toBeEnabled();
  expect(await equip(page)).toBe(true);
  await expect(start).toBeEnabled({timeout:1500});
  await expect(page.getByText(/尚有事务待确认|结果尚未确认/)).toHaveCount(0);
  let gearSaved = false;
  const requests: string[] = [];
  await page.route('**/api/sync/gongfa-v1', async route => {
    const body = route.request().postDataJSON();
    if (body.actions.some((a:shared.ClientAction) => a.kind==='skill' && a.command.type==='gear')) {
      expect(body.actions).toHaveLength(1);
      const response = await route.fetch();
      gearSaved = response.ok();
      return route.fulfill({response});
    }
    if (!body.actions.some((a:shared.ClientAction) => a.kind==='growth' && a.command.type===(forge?'forging':'alchemy')))
      return route.continue();
    expect(gearSaved).toBe(true);
    expect(body.actions).toHaveLength(1);
    requests.push(body.qiRequestId);
    if (requests.length === 1) {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      return route.abort('failed');
    }
    return route.continue();
  });
  await start.click();
  if (forge) await page.getByRole('dialog',{name:'确认炼器'}).getByRole('button',{name:'确认',exact:true}).click();
  await expect(page.locator('.action-status-stack')).toContainText('结果尚未确认');
  await expect(page.locator('.alch-ignite')).toBeDisabled();
  await expect.poll(() => requests.length,{timeout:7000}).toBe(2);
  await expect(page.locator('.action-status-stack')).toHaveCount(0);
  expect(requests[0]).toBeTruthy();
  expect(requests[0]).toBe(requests[1]);
  await expect(page.getByRole('dialog',{name:'确认炼器'})).toBeHidden();
  await expect.poll(()=>page.evaluate(async forge=>{
    const path = '/src/stores/gameStore.ts';
    const {useGameStore} = await import(path) as typeof import('../src/stores/gameStore');
    const {player} = useGameStore.getState();
    return [player.equipmentSlots.weapon?.itemId, (forge?player.forging:player.alchemy)?.actionId];
  },forge)).toEqual(['starter_2_weapon',1]);
});
