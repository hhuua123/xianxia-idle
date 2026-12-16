import { chooseGameOption } from './gameSelect';
import { enterWithPlayer, storePlayer } from './accountHelpers';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { inspectAtlasNode, navigateTo, toggleTheme } from './lobbyHelpers';

const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const button = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
async function capture(page: Page, name: string) {
  const dir = process.env.REALM_GRADE_EVIDENCE_DIR;
  if (!dir) return;
  mkdirSync(dir,{recursive:true});
  await page.screenshot({path:join(dir,name+'.png'),animations:'disabled'});
}
const rgb = (hex: string) => `rgb(${[1,3,5].map((i)=>parseInt(hex.slice(i,i+2),16)).join(', ')})`;
for (const theme of ['light','dark'] as const) {
  test(`10档 ${theme} token 与实际承托、徽章对比`, async ({page})=>{
    await page.setViewportSize({width:850,height:760});
    await page.goto(`/e2e/fixtures/realmGrades.html?theme=${theme}`);
    for (const row of g.REALM_GRADES) {
      const sample=page.locator(`[data-grade-sample="${row.grade}"]`);
      const badge=sample.locator('.grade-badge');
      const text=sample.locator('.grade-text').first();
      await expect(badge).toHaveText(row.gradeLabel);
      await expect(badge).toHaveCSS('background-color',rgb(row.solid));
      await expect(badge).toHaveCSS('color',rgb(row.onSolid));
      await expect(text).toHaveCSS('color',rgb(row[theme].ink));
      await expect(text).toHaveCSS('background-color',row[theme].nameSurface
        ? rgb(row[theme].nameSurface) : 'rgba(0, 0, 0, 0)');
    }
    await capture(page,`matrix-${theme}`);
  });
}
for (const width of [375,1280]) {
  test(`境界、纳戒双维筛选、复核、丹纹及商盟同源 ${width}px`,async ({page})=>{
    await page.setViewportSize({width,height:width===375?812:800});
    let player=g.createInitialPlayerState();
    player.realm.realmId='qi';
    player.lifespan.base=g.getRealmConfig('qi').baseLifespan;
    for (const id of ['gift_sword','gift_armor','plain_helm','zixiaodi_blade','pojing_pill_2','longevity_foundation:patterned'])
      player=g.addItem(player,id,1).nextState;
    player=g.equipGear(player,1).nextState;
    await enterWithPlayer(page, player);
    await expect(page.locator('.lv2-ledger [data-stat=realm] .grade-text')).toHaveAttribute('data-realm-grade','1');
    await capture(page,`${width}-lobby-light`);
    await navigateTo(page,'内视');
    await expect(page.locator('.ns-realm .grade-text')).toHaveAttribute('data-realm-grade','1');
    await expect(page.locator('.ns-slot').filter({hasText:'飞剑'}).locator('.grade-text')).toHaveAttribute('data-realm-grade','1');
    await capture(page,`${width}-neishi-light`);
    await navigateTo(page,'纳戒');
    const grade = (id: string, value: number) =>
      expect(button(page,`查看${g.getItemConfig(id)!.name}`).locator('.grade-text')).toHaveAttribute('data-realm-grade',String(value));
    await grade('gift_armor',1);
    await grade('plain_helm',0);
    await grade('zixiaodi_blade',2);
    await chooseGameOption(page.getByRole('combobox',{name:'排序'}), 'grade');
    await expect(page.locator('.inventory-list .grade-text').first()).toHaveAttribute('data-realm-grade','2');
    await button(page,'筛选').click();
    const filters=page.getByRole('dialog',{name:'筛选藏物'});
    await filters.getByRole('checkbox',{name:'不入品'}).check();
    await filters.getByRole('checkbox',{name:'普通',exact:true}).check();
    await capture(page,`${width}-filter-light`);
    await button(page,'应用筛选').click();
    await expect(page.locator('.inventory-list li')).toHaveCount(1);
    await grade('plain_helm',0);
    await button(page,'查看'+g.getItemConfig('plain_helm')!.name).click();
    await button(page,'出售此件').click();
    const sale=page.getByRole('dialog',{name:'出售装备 · 请核对'});
    await expect(sale.locator('.grade-text')).toHaveAttribute('data-realm-grade','0');
    await capture(page,`${width}-sale-light`);
    await button(page,'返回调整').click();
    if (width===375) await button(page,'关闭详情').click();
    await page.getByRole('navigation',{name:'纳戒分类'}).getByRole('button',{name:/^丹药/}).click();
    await grade('pojing_pill_2',2);
    await grade('longevity_foundation:patterned',2);
    await navigateTo(page,'修炼');
    await toggleTheme(page);
    await navigateTo(page,'纳戒');
    await page.getByRole('navigation',{name:'纳戒分类'}).getByRole('button',{name:/^丹药/}).click();
    await button(page,`查看${g.getItemConfig('longevity_foundation:patterned')!.name}`).click();
    await expect(page.getByRole('article',{name:'物品详情'})).toContainText('丹纹丹');
    const art = (await page.locator('.inventory-artwork .grade-frame').boundingBox())!;
    const description = (await page.locator('.inventory-description').boundingBox())!;
    expect(art.y + art.height).toBeLessThanOrEqual(description.y);
    await capture(page,`${width}-pill-dark`);
    if (width===375) await button(page,'关闭详情').click();
    await navigateTo(page,'坊市');
    const product=page.locator('.commerce-product .grade-text').first();
    await expect(product).toHaveAttribute('data-realm-grade','1');
    await capture(page,`${width}-market-dark`);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await navigateTo(page,'地图');
    await inspectAtlasNode(page,'青云剑宗');
    await button(page,'查看宗门详情').click();
    const dossier = page.getByRole('dialog',{name:'宗门志 · 青云剑宗'});
    await expect(dossier.locator('.sect-dossier-person .grade-text').first())
      .toHaveAttribute('data-realm-grade','3');
    await expect(dossier.locator('.atlas-dossier-section').filter({hasText:'入门见面礼'}).locator('.grade-text'))
      .toHaveAttribute('data-realm-grade','1');
    await expect(dossier.getByRole('button',{name:'关闭'})).toBeInViewport();
    await capture(page,`${width}-sect-npc-dark`);
    const inventory = await storePlayer(page).then((p) => p.inventory);
    expect(inventory).toEqual(player.inventory);

  });
}

test('渡劫准备与仪式结果独立读取当前与目标境界品级', async ({page}) => {
  await page.setViewportSize({width:1280,height:800});
  const at = new Date('2026-11-30T08:00:00Z');
  await page.clock.install({time:at});
  await page.clock.pauseAt(new Date(at.getTime()+1000));
  const stamp = at.getTime();
  const state = g.enableManualTribulation(g.migrateQiEconomyV2(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), stamp), stamp), stamp, true));
  state.realm={realmId:'qi',periodIndex:2,layer:10,cultivationMicro:'0'};
  state.lifespan.base=g.getRealmConfig('qi').baseLifespan;
  state.qiV2!.rootTested=true;
  state.mapProgress.lessons=[...g.GUIDE_MODULES];
  const base = g.getTribulationPlan(state)!;
  state.realm.cultivationMicro=base.costMicro;
  state.cultivationV3!.ledger.openingMicro=base.costMicro;
  const save=g.addItem(state,base.demonPillId!,10).nextState;
  const plan=g.getTribulationPlan(save,0,10)!;
  await enterWithPlayer(page, save, [{rate:plan.successRate,success:true,tribulation:{pillCount:0,demonPillCount:10}}]);
  await page.clock.runFor(400);
  await page.getByRole('region',{name:'修炼操作'}).getByRole('button',{name:/^渡劫/}).click();
  const preparation=page.getByRole('dialog',{name:/渡劫准备/});
  await expect(preparation.locator('.grade-text').filter({hasText:'练气'}).first()).toHaveAttribute('data-realm-grade','1');
  await capture(page,'1280-tribulation-light');
  for (let i = 0; i < 10; i++) await preparation.getByRole('button',{name:'多服一颗心魔丹'}).click();
  for (let i = 0; i < 3; i++) await page.clock.runFor(1000);
  await preparation.getByRole('button',{name:'确认渡劫',exact:true}).click();
  const demon=page.getByRole('dialog',{name:'心魔试炼'});
  await demon.getByRole('button',{name:'跳过直达结算'}).click();
  await demon.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'渡劫天雷'})).toBeVisible();
  await page.clock.runFor(30000);
  await page.clock.runFor(900);
  const ceremony=page.getByRole('dialog',{name:'境界晋升'});
  await expect(ceremony.getByRole('heading',{name:'渡劫成道'})).toBeVisible();
  await expect(ceremony.locator('.tribulation-path .grade-text').first()).toHaveAttribute('data-realm-grade','1');
  await expect(ceremony.locator('.tribulation-path .grade-text').last()).toHaveAttribute('data-realm-grade','2');
  await capture(page,'1280-tribulation-result-light');
});
